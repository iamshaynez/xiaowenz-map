"""The shops and services OpenStreetMap does not know about: street life beyond the map.

OpenStreetMap's China coverage of shops is real but thin — a fraction of the storefronts a city has.
Two open POI datasets fill part of the gap, both in WGS-84 (no offset to correct) and both fetched by
this module without a key:

  Overture Places   release parquet on AWS S3 (Apache-2.0 / CDLA-Permissive). Name, taxonomy, brand
                    (with a wikidata id), operating status. Coverage in mainland cities is modest but real.
  Foursquare OS Places  Hugging Face, gated by a terms-acceptance: set HF_TOKEN in .env to fetch it.
                    Denser where it has coverage at all.

  (高德/百度 would have the most of any source, but their free quotas are a few thousand calls a
  month — a city needs tens of thousands of queries, so they stay out; DATA-SOURCES.md has the note.)

Usage:
  python -m pixelcity.pois <city> fetch       download what is missing into data/raw/pois/<city>/
  python -m pixelcity.pois <city> merge       fold the downloaded places into the city's osm.pkl
  (build_all runs `merge` as its own step; `fetch` stays manual, it is a one-time download per source release)

merge() reads the city's osm.pkl, appends to its `furniture` (POI points, kind 20 with a category) and
`brands` (where a place's name is one of the table's brands, pixelcity/brands.py), and saves it back.
Closed places are dropped; places the map already has (within 25 m of one of ours, or the same name
within 60 m) are dropped; the rest become signboards and search entries like OSM's own.
"""
import json
import os
import re
import sys
import time

import numpy
import shapely
from shapely.geometry import Point
from shapely.strtree import STRtree

from . import brands
from .city import RAW, of
from .osm_extract import POI_CATEGORIES, POI_KIND, Layers

OVERTURE_RELEASE = "2026-11-18.0"
OVERTURE_URL = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=places/type=place/*.zstd.parquet"
FOURSQUARE_RELEASE = "2026-11-17"
FOURSQUARE_REPO = "https://huggingface.co/datasets/foursquare/fsq-os-places/resolve/main"
FOURSQUARE_GLOB = f"{FOURSQUARE_REPO}/release/dt%3D{FOURSQUARE_RELEASE}/places/parquet/places_*.parquet"
MARGIN_DEG = 0.02               # the city's box plus this, so edge tiles keep their corner shops
NEAR_SAME_M = 25.0              # a place of theirs this close to one of ours is the same shop
NEAR_SAME_NAME_M = 60.0         # ... or this close and called the same

# The overture taxonomy, as we say it (our category numbers are osm_extract.POI_CATEGORIES's).
# Matched on the primary category, then the last word of the hierarchy, whichever answers first.
TAXONOMY = {
    "restaurant": "food", "asian_restaurant": "food", "chinese_restaurant": "food", "ramen_shop": "food",
    "noodle_shop": "food", "fast_food": "food", "burger_restaurant": "food", "pizza_restaurant": "food",
    "bar": "food", "pub": "food", "ice_cream_shop": "food", "dessert_shop": "food", "bakery": "food",
    "dim_sum_restaurant": "food", "hotpot_restaurant": "food", "bbq_joint": "food", "food_court": "food",
    "coffee_shop": "cafe", "bubble_tea_shop": "cafe", "tea_house": "cafe", "juice_bar": "cafe",
    "convenience_store": "market", "supermarket": "market", "grocery_store": "market", "greengrocer": "market",
    "pharmacy": "pharmacy", "drugstore": "pharmacy",
    "bank": "bank", "atm": "bank", "post_office": "bank",
    "hotel": "hotel", "motel": "hotel", "hostel": "hotel", "guest_house": "hotel", "bed_and_breakfast": "hotel",
    "gym": "leisure", "fitness_center": "leisure", "sports_center": "leisure", "swimming_pool": "leisure",
    "bowling_alley": "leisure", "amusement_park": "leisure", "arcade": "leisure", "escape_room": "leisure",
    "movie_theater": "culture", "theater": "culture", "museum": "culture", "art_gallery": "culture",
    "concert_hall": "culture", "nightclub": "culture", "library": "culture",
    "gas_station": "service", "car_repair": "service", "car_wash": "service", "car_dealer": "service",
    "dry_cleaning": "service", "laundromat": "service", "pet_store": "service", "pet_groomer": "service",
    "veterinary": "service", "clinic": "service", "dentist": "service", "doctor": "service",
    "beauty_salon": "service", "barber_shop": "service", "hair_salon": "service", "nail_salon": "service", "spa": "service",
    "mobile_phone_store": "retail", "mobile_phone_repair": "service", "travel_agent": "service", "coworking_space": "service",
    "bookstore": "retail", "clothing_store": "retail", "shoe_store": "retail", "department_store": "retail",
    "shopping_center": "retail", "electronics_store": "retail", "furniture_store": "retail", "florist": "retail",
    "toy_store": "retail", "jewelry_store": "retail", "optician": "retail", "stationery_store": "retail",
    "gift_shop": "retail", "marketplace": "market",
}
# the top of the hierarchy, when no leaf of it is in the table: the nearest trade we draw
HIERARCHY_TOP = {"food": "food", "dining-and-drinking": "food", "shopping-retail": "retail", "shopping": "retail",
                 "health-and-medical": "service", "travel": "hotel", "arts-and-entertainment": "culture",
                 "sports-and-recreation": "leisure", "business-and-professional-services": "service",
                 "community-and-government": "service", "financial-service": "bank", "hotels-and-lodging": "hotel"}
# what a leaf of the taxonomy says by a word of it, checked in order — specific trades first, the
# broad words last ("juice_bar" is a cafe, "smoothie_and_juice_bar" too, but "bar" alone is a drink)
SUBSTRING = (
    (("coffee", "tea_room", "tea_house", "bubble_tea", "juice", "smoothie", "bubble"), "cafe"),
    (("convenience", "supermarket", "grocery", "market", "bodega", "deli_store"), "market"),
    (("pharmacy", "drugstore", "drug_store", "chemist"), "pharmacy"),
    (("bank", "atm", "post_office", "credit_union"), "bank"),
    (("hotel", "lodging", "resort", "inn", "hostel", "guest_house", "motel"), "hotel"),
    (("museum", "gallery", "theater", "theatre", "cinema", "movie", "night_club", "nightclub", "library", "concert"), "culture"),
    (("gym", "fitness", "sport", "bowling", "arcade", "swimming", "recreation", "skate"), "leisure"),
    (("gas_station", "fuel", "car_wash", "car_repair", "automotive_repair", "auto_repair", "tire", "car_dealer", "auto_dealer", "driving"), "service"),
    (("laundry", "cleaning", "salon", "barber", "nail", "spa", "tattoo", "pet", "veterinary", "vet"), "service"),
    (("clinic", "dentist", "doctor", "medical", "hospital", "health"), "service"),
    (("restaurant", "food", "ramen", "noodle", "bbq", "hotpot", "dim_sum", "pizzeria", "dessert", "ice_cream", "bakery", "snack", "drink", "bar", "pub", "eat"), "food"),
    (("book", "clothing", "clothes", "shoe", "jewel", "furniture", "florist", "toy", "optician", "stationery", "gift", "boutique", "store", "shop", "retail", "mall", "electronics", "phone", "camera", "cosmetics", "beauty", "watch", "leather", "bike_shop"), "retail"),
    (("travel", "tour", "ticket", "coworking", "estate", "insurance", "lawyer", "professional", "office"), "service"),
)
JUNK = re.compile(r"^[\dA-Za-z#\-–—· ]+$")
# things that are a place or a landmark rather than a storefront (the search finds them as places,
# the ground and the landmarks draw them): no signboard pole for a whole campus or station
SKIP = {"train_station", "subway_station", "bus_station", "airport", "ferry_station", "park", "national_park",
        "lake", "river", "canal", "beach", "mountain", "historic_site", "monument", "castle",
        "college_university", "university", "school", "hospital", "place_of_worship", "religious_organization",
        "government_building", "city_hall", "courthouse", "police_station", "fire_station",
        "industrial_company", "factory", "manufacturing", "warehouse", "construction_company", "power_plant"}


def meaningful(name):
    return bool(name) and not JUNK.match(name) and not brands.JUNK_NAME.match(name)


def category_of(taxonomy, hierarchy):
    """Our category number for a place's taxonomy, or None where nothing fits."""
    values = [str(value).strip() for value in (taxonomy, *reversed(list(hierarchy or ()))) if value]
    if any(value in SKIP for value in values):
        return None
    for value in values:
        hit = TAXONOMY.get(value)
        if hit is not None:
            return POI_CATEGORIES[hit][0]
    for value in values:
        for words, fallback in SUBSTRING:
            if any(word in value for word in words):
                return POI_CATEGORIES[fallback][0]
    for value in values:
        for top, fallback in HIERARCHY_TOP.items():
            if value.startswith(top):
                return POI_CATEGORIES[fallback][0]
    return None


def brand_of(*names):
    """The brand whose table names one of these strings answers to (a place called 星巴克 (西湖店)
    is a Starbucks however the tag spelled it), or None."""
    for name in names:
        if not name:
            continue
        for brand_id, (_display, aliases, *_rest) in brands.TABLE.items():
            if any(alias in name for alias in aliases):
                return brand_id
    return None


def folder(city):
    return RAW / "pois" / city.id


def duck():
    import duckdb
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2'; SET memory_limit='6GB';")
    return con


def _note(path, said):
    path.with_suffix(path.suffix + ".json").write_text(json.dumps(said, ensure_ascii=False, indent=1), encoding="utf-8")


def fetch_overture(city, log=print):
    """The places of the city's box, straight from the release parquet, into data/raw/pois/<city>/."""
    out = folder(city)
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"overture-{OVERTURE_RELEASE}.parquet"
    west, south, east, north = city.west - MARGIN_DEG, city.south - MARGIN_DEG, city.east + MARGIN_DEG, city.north + MARGIN_DEG
    if path.exists():
        log(f"overture: {path.name} is there ({path.stat().st_size / 1e6:.0f} MB); delete it to fetch again")
        return path
    t0 = time.time()
    con = duck()
    con.execute(f"""
      COPY (
        SELECT id, geometry, names.primary AS name, taxonomy.primary AS taxonomy,
               taxonomy.hierarchy AS hierarchy, brand.names.primary AS brand,
               brand.wikidata AS wikidata, operating_status AS status
        FROM read_parquet('{OVERTURE_URL}', hive_partitioning=false)
        WHERE bbox.xmin >= {west} AND bbox.xmax <= {east} AND bbox.ymin >= {south} AND bbox.ymax <= {north}
      ) TO '{path}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """)
    _note(path, {"source": "Overture Maps Foundation places", "release": OVERTURE_RELEASE,
                 "license": "CDLA-Permissive-2.0", "url": OVERTURE_URL,
                 "fetched": time.strftime("%Y-%m-%d"), "box": [west, south, east, north]})
    log(f"overture: {path.stat().st_size / 1e6:.1f} MB in {time.time() - t0:.0f} s -> {path}")
    return path


def fetch_foursquare(city, log=print):
    """The same box from Foursquare's open places; needs HF_TOKEN in .env (the dataset is gated)."""
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise SystemExit("foursquare: put a Hugging Face token in .env as HF_TOKEN (the dataset asks for a signed acceptance; a free account is enough)")
    out = folder(city)
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"foursquare-{FOURSQUARE_RELEASE}.parquet"
    west, south, east, north = city.west - MARGIN_DEG, city.south - MARGIN_DEG, city.east + MARGIN_DEG, city.north + MARGIN_DEG
    if path.exists():
        log(f"foursquare: {path.name} is there ({path.stat().st_size / 1e6:.0f} MB); delete it to fetch again")
        return path
    t0 = time.time()
    con = duck()
    con.execute("CREATE OR REPLACE SECRET hf (TYPE http, EXTRA_HTTP_HEADERS MAP{'Authorization': 'Bearer " + token + "'});")
    con.execute(f"""
      COPY (
        SELECT fsq_place_id AS id, ST_POINT(longitude, latitude) AS geometry,
               name, fsq_category_labels AS hierarchy, plausibly_open AS status
        FROM read_parquet('{FOURSQUARE_GLOB}', hive_partitioning=false)
        WHERE country = 'CN' AND longitude >= {west} AND longitude <= {east} AND latitude >= {south} AND latitude <= {north}
      ) TO '{path}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """)
    _note(path, {"source": "Foursquare Open Source Places", "release": FOURSQUARE_RELEASE,
                 "license": "Apache-2.0", "url": FOURSQUARE_REPO, "fetched": time.strftime("%Y-%m-%d")})
    log(f"foursquare: {path.stat().st_size / 1e6:.1f} MB in {time.time() - t0:.0f} s -> {path}")
    return path


def load(city, log=print):
    """-> [(point, category, name, brand)], the downloaded places in the city's world metres."""
    rows = []
    home = folder(city)
    for path in sorted(home.glob("*.parquet")) if home.exists() else ():
        try:
            import duckdb
            con = duckdb.connect()
            con.execute("INSTALL spatial; LOAD spatial;")
            if path.name.startswith("foursquare"):
                token = os.environ.get("HF_TOKEN")
                if token:
                    con.execute("CREATE OR REPLACE SECRET hf (TYPE http, EXTRA_HTTP_HEADERS MAP{'Authorization': 'Bearer " + token + "'});")
                query = f"SELECT ST_X(geometry) AS lon, ST_Y(geometry) AS lat, name, NULL AS taxonomy, hierarchy, NULL AS brand, status FROM read_parquet('{path}')"
            else:
                query = f"SELECT ST_X(geometry) AS lon, ST_Y(geometry) AS lat, name, taxonomy, hierarchy, brand, status FROM read_parquet('{path}')"
            table = con.execute(query).fetchall()
        except Exception as error:
            log(f"{path.name}: skipped ({str(error)[:160]})")
            continue
        for lon, lat, name, taxonomy, hierarchy, brand, status in table:
            if status == "closed" or not meaningful(name or ""):
                continue
            x, y = city.project(lon, lat)
            category = category_of(taxonomy, hierarchy)
            if category is None:
                continue
            rows.append((Point(float(x), float(y)), category, str(name).strip(), str(brand).strip()))
    log(f"places from downloaded sources: {len(rows)}")
    return rows


def merge(city, log=print):
    """Fold what the downloaded sources know into the city's osm.pkl, the extract's own points keeping their place."""
    path = city.work / "osm.pkl"
    layers = Layers.load(path)
    incoming = load(city, log=log)
    if not incoming:
        log("nothing to merge (fetch first: python -m pixelcity.pois <city> fetch)")
        return
    # what is already on the map: its own POI and brand points, indexed; and their names
    ours = numpy.asarray([shapely.points([point.x for point, *_ in layers.furniture],
                                         [point.y for point, *_ in layers.furniture])],
                         dtype=object)[0] if layers.furniture else numpy.empty(0, dtype=object)
    brand_points = shapely.points([geom.x for geom, _t in layers.brands], [geom.y for geom, _t in layers.brands]) if layers.brands else numpy.empty(0, dtype=object)
    tree = STRtree(numpy.concatenate([ours, brand_points])) if (len(ours) + len(brand_points)) else None
    by_name = {}
    for point, _kind, _c, name in layers.furniture:
        if name:
            by_name.setdefault(name, []).append(point)
    kept, dupes, branded = [], 0, 0
    for point, category, name, brand_name in incoming:
        if tree is not None and len(tree.query(point, predicate="dwithin", distance=NEAR_SAME_M)):
            dupes += 1
            continue
        if name in by_name and any(point.distance(other) <= NEAR_SAME_NAME_M for other in by_name[name]):
            dupes += 1
            continue
        matched = brand_of(brand_name, name)
        if matched is not None:
            branded += 1
            layers.brands.append((point, {"name": name if brands.meaningful(name) else brands.display(matched),
                                          "alt_name": brands.display(matched), "brand_id": matched,
                                          "kind_key": "shop", "kind": ""}))
        else:
            layers.furniture.append((point, POI_KIND, category, name))
        kept.append(point)
    log(f"merged {len(kept)} places ({branded} as brand shops; {dupes} already on the map)")
    layers.save(path)


def fetch(city, log=print):
    fetch_overture(city, log=log)
    try:
        fetch_foursquare(city, log=log)
    except SystemExit as said:
        log(str(said))


if __name__ == "__main__":
    c = of(sys.argv)
    what = sys.argv[2] if len(sys.argv) > 2 else "fetch"
    if what == "fetch":
        fetch(c)
    elif what == "merge":
        merge(c)
    else:
        raise SystemExit("usage: python -m pixelcity.pois <city> fetch|merge")
