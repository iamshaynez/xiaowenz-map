"""OpenStreetMap extract -> layers, as lists of (shapely geometry in world metres, tags).

Everything the map needs is pulled out once and pickled, so the later steps never touch the PBF again.
Buildings, water and land cover arrive as finished polygons: osmium's area manager assembles closed
ways and multipolygon relations before they reach `area()`.

Usage: python -m pixelcity.osm_extract <city> [file.osm.pbf]
"""
import pickle
import sys
import time
from pathlib import Path

import numpy
import osmium
import shapely
from shapely.geometry import Point
from shapely.ops import nearest_points

from . import brands
from .city import of
from .sources import ensure, osm_files

# --- what is kept, by layer -----------------------------------------------------------------------
# Tags worth carrying along for every kind of object.
NAME_TAGS = ("name", "name:en", "name:zh", "alt_name", "old_name", "official_name", "wikidata", "wikipedia")
BUILDING_TAGS = ("building", "building:part", "height", "building:levels", "min_height", "layer", "amenity", "shop", "tourism", "historic", "religion",
                 "office", "start_date", "architect", "building:colour", "building:material", "roof:shape", "roof:colour", "addr:street", "addr:housenumber",
                 "aeroway")
ROAD_TAGS = ("highway", "bridge", "tunnel", "layer", "lanes", "oneway", "width", "maxspeed", "motorroad", "service", "toll", "sidewalk", "cycleway", "surface")
RAIL_TAGS = ("railway", "bridge", "tunnel", "layer", "usage", "service", "gauge", "electrified")
WATER_TAGS = ("natural", "water", "waterway", "landuse", "layer", "tunnel", "intermittent", "salt")
WATERLINE_TAGS = ("waterway", "width", "tunnel", "layer", "intermittent")
LAND_TAGS = ("landuse", "natural", "leisure", "amenity", "place", "boundary", "power", "man_made", "tourism", "highway", "layer", "leaf_type", "protect_class",
             "aeroway", "ref")
AEROWAY_TAGS = ("aeroway", "ref", "width", "surface", "name")

ROAD_KINDS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "pedestrian", "service",
              "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "track", "footway", "path", "cycleway", "steps", "road"}
RAIL_KINDS = {"rail", "light_rail", "subway", "tram", "monorail", "funicular", "narrow_gauge"}
WATERLINE_KINDS = {"river", "stream", "canal", "ditch", "drain"}
# land use values that are water rather than land
WATER_LANDUSE = {"reservoir", "basin"}
NATURAL_WATER = {"water", "bay", "strait"}
NATURAL_LAND = {"wood", "scrub", "heath", "moor", "grassland", "sand", "bare_rock", "scree", "shingle", "wetland", "beach", "glacier"}
LEISURE_LAND = {"park", "garden", "nature_reserve", "golf_course", "pitch", "playground", "track", "recreation_ground", "dog_park", "sports_centre", "stadium",
                "marina", "water_park", "hiking_area", "picnic_site", "summer_camp", "resort"}
AMENITY_LAND = {"grave_yard", "school", "university", "college", "hospital", "kindergarten", "prison", "place_of_worship", "events_venue", "exhibition_centre",
                "conference_centre", "research_institute", "public_building", "bus_station", "ferry_terminal", "police", "fire_station", "townhall", "courthouse",
                "theatre", "library", "marketplace", "arts_centre", "parking", "bicycle_parking", "motorcycle_parking", "taxi", "social_facility", "monastery"}
POWER_LAND = {"plant", "substation", "generator", "switchgear", "transformer"}
MADE_LAND = {"works", "wastewater_plant", "water_works", "pier", "wharf", "drydock", "mineshaft"}
TOURISM_LAND = {"zoo", "theme_park", "aquarium"}

# named things worth a label or a lookup by name, on points and on areas
PLACE_VALUES = {
    "place": {"city", "town", "suburb", "quarter", "neighbourhood", "village", "island", "islet", "square"},
    "tourism": {"attraction", "viewpoint", "museum", "artwork", "zoo", "theme_park", "aquarium"},
    "historic": None,
    "natural": {"peak", "hill", "saddle", "cape", "volcano", "spring", "cave_entrance"},
    "man_made": {"tower", "lighthouse", "water_tower", "communications_tower", "chimney", "mast", "windmill", "bridge", "observatory", "cross", "works", "pier", "wharf", "flagpole"},
    "leisure": {"park", "garden", "stadium", "marina", "nature_reserve", "sports_centre", "track", "slipway", "golf_course", "resort"},
    "amenity": {"theatre", "arts_centre", "library", "marketplace", "fountain", "townhall", "courthouse", "hospital", "university", "college", "school",
                "kindergarten", "place_of_worship", "bus_station", "ferry_terminal", "events_venue", "exhibition_centre", "conference_centre", "prison",
                "ranger_station", "research_institute", "public_building", "monastery", "boat_rental"},
    "railway": {"station", "halt", "subway_entrance", "tram_stop"},
    "public_transport": {"station", "stop_area"},
    "shop": {"mall", "department_store"},
    "office": {"government", "association"},
    "boundary": {"marker", "national_park", "protected_area"},
}
PLACE_KEYS = tuple(PLACE_VALUES)

# street furniture the map has real points for: the bake carries them to the tiles and the page builds
# its signals, shelters, benches and shopfronts from them where they exist (its own rules fill the gaps).
# Values are the kinds the app's furniture section knows (world/furniture.js reads the same numbers).
FURNITURE_KINDS = {"traffic_signals": 0, "crossing": 1, "bus_stop": 2, "bench": 3, "waste_basket": 4, "bicycle_parking": 5,
                   "parking": 6, "bollard": 7, "gate": 8, "street_cabinet": 9, "power": 10, "information": 11,
                   "subway_entrance": 12, "motorcycle_parking": 13, "stop": 15, "give_way": 16, "street_lamp": 17}
POI_KIND = 20                     # a shop or eatery mapped as a point: a signboard of its category's colour

# structures the page builds little models for (a stadium's bowl, a ferris wheel, a cooling tower): the
# bake writes them to facilities.json and the page stands its kits on them, as it does for landmarks
FACILITY_KINDS = {"leisure": ("stadium",), "attraction": ("ferris_wheel",),
                  "man_made": ("chimney", "cooling_tower", "silo", "storage_tank", "gasometer"),
                  "aeroway": ("helipad",)}

# The categories of shopfront city life the map draws a signboard for: what a POI point is. The number is
# what the bake writes into the tile's NODE section (the category byte); the page paints the signboard in
# the category's colour (names into the central palette, all already there) and searches by the label.
# OSM's own coverage decides how many of each a city gets: China's food-and-drink lives mostly on
# amenity=*, so the amenity table carries more than half of what the shop table once did alone.
POI_CATEGORIES = {
    "food":     (0, "餐饮", "brand_red"),
    "cafe":     (1, "咖啡茶饮", "awning_green"),
    "market":   (2, "便利超市", "brand_blue"),
    "retail":   (3, "零售", "brand_gold"),
    "pharmacy": (4, "药店", "panel_white"),
    "bank":     (5, "银行邮局", "brand_navy"),
    "hotel":    (6, "住宿", "brand_orange"),
    "leisure":  (7, "健身娱乐", "glass_teal"),
    "culture":  (8, "文化", "awning_red"),
    "service":  (9, "生活服务", "concrete_pale"),
}
POI_AMENITY = {
    "restaurant": "food", "fast_food": "food", "food_court": "food", "bar": "food", "pub": "food", "ice_cream": "food",
    "cafe": "cafe",
    "pharmacy": "pharmacy", "bank": "bank", "atm": "bank", "post_office": "bank",
    "cinema": "culture", "theatre": "culture", "nightclub": "culture", "arts_centre": "culture",
    "fuel": "service", "clinic": "service", "dentist": "service", "doctors": "service", "veterinary": "service",
    "car_repair": "service", "car_wash": "service", "driving_school": "service", "travel_agent": "service",
    "coworking_space": "service", "funeral_directors": "service",
    "internet_cafe": "leisure",
}
POI_TOURISM = {"hotel": "hotel", "motel": "hotel", "guest_house": "hotel", "hostel": "hotel", "apartment": "hotel",
               "museum": "culture", "gallery": "culture"}
POI_LEISURE = {"fitness_centre", "swimming_pool", "sports_centre", "dance", "bowling_alley", "escape_game",
               "amusement_arcade", "miniature_golf", "trampoline_park", "tanning"}
POI_HEALTHCARE = {"pharmacy": "pharmacy", "clinic": "service", "dentist": "service", "doctor": "service",
                  "physiotherapist": "service", "optometrist": "service", "psychotherapist": "service", "veterinary": "service",
                  "blood_donation": "service", "sample_collection": "service", "midwife": "service"}
POI_SHOP = {"convenience": "market", "supermarket": "market", "greengrocer": "market", "kiosk": "market",
            "beverages": "market", "alcohol": "market",
            "bakery": "food", "pastry": "food", "deli": "food", "bread": "food", "chocolate": "food", "coffee": "cafe", "tea": "cafe",
            "pet": "service", "laundry": "service", "dry_cleaning": "service", "tailor": "service", "repair": "service",
            "electronics_repair": "service", "car_repair": "service", "car": "service", "car_parts": "service"}
# a shop of another kind is retail; a shop said only as shop=yes too
POI_SHOP_DEFAULT = "retail"
# tags that say the shop is gone: no signboard for what has shut (the buildings' own shutters tell that story)
POI_GONE_PREFIXES = ("disused:", "abandoned:", "was:", "demolished:", "construction:", "proposed:")



class Layers:
    def __init__(self):
        self.buildings = []     # polygons: every building
        self.roads = []         # lines: every highway way
        self.road_areas = []    # polygons: pedestrian streets, squares and platforms
        self.rail = []          # lines: railways
        self.water = []         # polygons: lakes, rivers, canals, ponds, reservoirs
        self.water_lines = []   # lines: streams and narrow canals mapped as centrelines
        self.land = []          # polygons: land use and cover, parks, woods, campuses, squares
        self.places = []        # points and polygons with a name worth showing
        self.furniture = []     # points: street furniture the map has real nodes for (signals, crossings, benches, POIs)
        self.brands = []        # points: the chain-brand shops the table in brands.py knows (pixelcity.brands)
        self.facilities = []    # points and polygons: the structures the page builds models for (osm_extract.FACILITY_KINDS)
        self.aeroway_lines = []  # lines: runways and taxiways mapped as centrelines (the airport's measures, pixelcity.airport)
        self.aeroway_points = []  # points: aeroway gates, control towers and beacons the map has real nodes for
        self.meta = {}

    def save(self, path):
        with open(path, "wb") as f:
            pickle.dump(self, f, protocol=pickle.HIGHEST_PROTOCOL)

    @staticmethod
    def load(path):
        with open(path, "rb") as f:
            return pickle.load(f)


def pick(tags, keys):
    return {t.k: t.v for t in tags if t.k in NAME_TAGS or t.k in keys}


def place_kind(tags):
    """(key, value) of the first place-worthy tag, or None."""
    for key, values in PLACE_VALUES.items():
        if key in tags and (values is None or tags[key] in values):
            return key, tags[key]
    return None


def poi_category(tags):
    """Which category of shopfront life (a number into POI_CATEGORIES) these tags name, or None.
    A brand shop is not one (it gets its own signboard from the brands layer); a shop tagged as gone
    (disused:* and friends) is not one either."""
    keys = (key.k if hasattr(key, "k") else key for key in tags)      # osmium's tags iterate as Tag records, a dict as strings
    if any(key.startswith(POI_GONE_PREFIXES) for key in keys):
        return None
    amenity, shop, tourism, leisure, healthcare, craft = (tags.get(key) for key in ("amenity", "shop", "tourism", "leisure", "healthcare", "craft"))
    for value, kind in ((amenity, POI_AMENITY.get(amenity)), (tourism, POI_TOURISM.get(tourism)),
                        (healthcare, POI_HEALTHCARE.get(healthcare))):
        if kind is not None:
            return POI_CATEGORIES[kind][0]
    if leisure in POI_LEISURE:
        return POI_CATEGORIES["leisure"][0]
    if craft:
        return POI_CATEGORIES["service"][0]
    if shop and shop not in ("mall", "department_store"):
        return POI_CATEGORIES[POI_SHOP.get(shop, POI_SHOP_DEFAULT)][0]
    return None


def is_water(tags):
    return (tags.get("natural") in NATURAL_WATER or "water" in tags or tags.get("waterway") == "riverbank"
            or tags.get("landuse") in WATER_LANDUSE)


def is_land(tags):
    return bool("landuse" in tags or tags.get("natural") in NATURAL_LAND or tags.get("leisure") in LEISURE_LAND
                or tags.get("amenity") in AMENITY_LAND or tags.get("power") in POWER_LAND or tags.get("man_made") in MADE_LAND
                or tags.get("tourism") in TOURISM_LAND or tags.get("place") in ("island", "islet")
                or tags.get("boundary") in ("protected_area", "national_park") or tags.get("highway") in ("services", "rest_area")
                or tags.get("aeroway") in ("runway", "taxiway", "apron", "aerodrome"))


def facility(tags):
    """-> (key, value) when these tags name a structure the page builds a model for, or None."""
    for key, values in FACILITY_KINDS.items():
        if tags.get(key) in values:
            return key, tags[key]
    return None


def facility_religion(tags):
    """-> 'church' or 'mosque' when a place of worship says which, else None: the page crowns the
    building with a spire or a dome (a religion named on a building or on its amenity)."""
    religion = tags.get("religion") or (str(tags.get("denomination") or "").lower(),)[0]
    if religion in ("christian",):
        return "church"
    if religion in ("muslim",):
        return "mosque"
    return None


class Extractor(osmium.SimpleHandler):
    def __init__(self, city):
        super().__init__()
        self.city = city
        self.layers = Layers()
        self.wkb = osmium.geom.WKBFactory()
        self.west, self.south, self.east, self.north = city.world_bounds()
        self.seen = {"node": 0, "way": 0, "area": 0}
        self.dropped = {"broken_geometry": 0}

    def _to_world(self, geom):
        return shapely.transform(geom, lambda xy: numpy.column_stack(self.city.project(xy[:, 0], xy[:, 1])), include_z=False)

    def _in_region(self, geom):
        minx, miny, maxx, maxy = geom.bounds
        return not (maxx < self.west or minx > self.east or maxy < self.south or miny > self.north)

    def _polygon(self, area):
        geom = self._to_world(shapely.from_wkb(self.wkb.create_multipolygon(area)))
        if geom.is_empty:
            raise ValueError("empty multipolygon")
        return geom.make_valid() if not geom.is_valid else geom

    def _brand_tags(self, tags, brand):
        """The tags a brand shop carries: the store's own name when the map gives one worth keeping, the brand
        as an alt_name (what the search finds it by besides), and what is needed to label and colour it."""
        brand_id, matched = brand
        name = str(tags.get("name") or "").strip()
        if not brands.meaningful(name):
            name = brands.display(brand_id)
        kind_key = next((key for key in brands.SHOP_KEYS if tags.get(key) in brands.SHOP_VALUES), "shop")
        return {"name": name, "alt_name": brands.display(brand_id) if name != brands.display(brand_id) else "",
                "brand_id": brand_id, "kind_key": kind_key, "kind": tags.get(kind_key, "")}

    def _brand_point(self, geom, tags, brand):
        """A brand shop mapped as an area stands at the point of its wall nearest its middle, pushed a metre
        out, so that its signboard stands at the facade and not inside the building; a node where it is."""
        if geom.geom_type == "Point":
            at = geom
        else:
            middle = shapely.centroid(geom)
            wall = nearest_points(geom.boundary, middle)[0]
            if wall.equals_exact(middle, 1e-9):
                wall = geom.representative_point()
            dx, dy = wall.x - middle.x, wall.y - middle.y
            away = (dx * dx + dy * dy) ** 0.5 or 1.0
            at = Point(wall.x + dx / away, wall.y + dy / away)
        self.layers.brands.append((at, self._brand_tags(tags, brand)))

    def node(self, n):
        self.seen["node"] += 1
        tags = n.tags
        if not len(tags):
            return
        x, y = (float(v) for v in self.city.project(n.location.lon, n.location.lat))
        if not (self.west <= x <= self.east and self.south <= y <= self.north):
            return
        brand = brands.of(tags)
        if brand is not None:
            self.layers.brands.append((Point(x, y), self._brand_tags(tags, brand)))
        # street furniture and POIs mapped as points: the page's signals, benches and shopfronts stand
        # on these where the map has them. The POI's own name rides along for the search; the other
        # street furniture has none. A shop of one of the table's brands gets only the brand's signboard.
        kind = FURNITURE_KINDS.get(tags.get("highway", "")) if "highway" in tags else None
        if kind is None:
            kind = FURNITURE_KINDS.get(tags.get("barrier", "")) if "barrier" in tags else None
        if kind is None and tags.get("man_made") == "street_cabinet":
            kind = FURNITURE_KINDS["street_cabinet"]
        if kind is None and tags.get("power") == "pole":
            kind = FURNITURE_KINDS["power"]
        if kind is None and tags.get("tourism") == "information":
            kind = FURNITURE_KINDS["information"]
        if kind is None and tags.get("railway") == "subway_entrance":
            kind = FURNITURE_KINDS["subway_entrance"]
        if kind is None:
            kind = FURNITURE_KINDS.get(tags.get("amenity", "")) if "amenity" in tags else None
        category = poi_category(tags) if brand is None else None
        if kind is not None or category is not None:
            name = str(tags.get("name") or "").strip()
            stored_kind = POI_KIND if kind is None else kind
            self.layers.furniture.append((Point(x, y), stored_kind, 255 if kind is not None else category,
                                          name if category is not None else ""))
        found = facility(tags)
        if found:
            self.layers.facilities.append((Point(x, y), pick(tags, tuple(FACILITY_KINDS) + ("name", "name:en"))))
        if tags.get("aeroway") in ("gate", "control_tower", "beacon"):
            self.layers.aeroway_points.append((Point(x, y), pick(tags, AEROWAY_TAGS)))
        found = place_kind(tags)
        if not found:
            return
        t = pick(tags, PLACE_KEYS)
        t["kind_key"], t["kind"] = found
        self.layers.places.append((Point(x, y), t))

    def way(self, w):
        self.seen["way"] += 1
        tags = w.tags
        if not len(tags) or not any(k in tags for k in ("highway", "railway", "waterway", "aeroway")):
            return
        try:
            geom = self._to_world(shapely.from_wkb(self.wkb.create_linestring(w)))
        except Exception:
            self.dropped["broken_geometry"] += 1
            return
        if not self._in_region(geom):
            return
        L = self.layers
        if tags.get("highway") in ROAD_KINDS and tags.get("area") != "yes":
            L.roads.append((geom, pick(tags, ROAD_TAGS)))
        elif tags.get("aeroway") in ("runway", "taxiway", "jetway", "stopline", "road_dropoff", "road_pickup"):
            L.aeroway_lines.append((geom, pick(tags, AEROWAY_TAGS)))
        elif tags.get("railway") in RAIL_KINDS:
            L.rail.append((geom, pick(tags, RAIL_TAGS)))
        elif tags.get("waterway") in WATERLINE_KINDS:
            L.water_lines.append((geom, pick(tags, WATERLINE_TAGS)))

    def area(self, a):
        self.seen["area"] += 1
        tags = a.tags
        if not len(tags):
            return
        brand = brands.of(tags)
        building = "building" in tags and tags["building"] != "no"
        road = tags.get("area") == "yes" and (tags.get("highway") in ROAD_KINDS or tags.get("place") == "square")
        water = is_water(tags)
        land = is_land(tags)
        found = place_kind(tags)
        if not (building or road or water or land or found or brand):
            return
        try:
            geom = self._polygon(a)
        except Exception:
            self.dropped["broken_geometry"] += 1
            return
        if geom.is_empty or not self._in_region(geom):
            return
        L = self.layers
        if brand is not None:
            self._brand_point(geom, tags, brand)
        if building:
            L.buildings.append((geom, pick(tags, BUILDING_TAGS)))
        elif road:
            L.road_areas.append((geom, pick(tags, ("highway", "place", "bridge", "tunnel", "layer", "surface", "ref"))))
        elif water:
            L.water.append((geom, pick(tags, WATER_TAGS)))
        elif land:
            L.land.append((geom, pick(tags, LAND_TAGS)))
        if found and "name" in tags:
            L.places.append((geom, {**pick(tags, PLACE_KEYS), "kind_key": found[0], "kind": found[1]}))


def extract(city, path, log=print):
    """-> Layers: everything the city needs from the extract at `path` — one file, or a list of them where the
    region reaches across an extract's border and the city is built from two. Several extracts are first merged
    into one file (data/work/<city>/osm-merged.osm.pbf, kept for the later steps): an extract's border is a state
    line, and the water that crosses it (New York Bay's multipolygon, whose member ways lie in both states'
    files) only assembles when the pieces are read together. -> in the city's world metres."""
    paths = [path] if isinstance(path, (str, Path)) else [Path(one) for one in path]
    t0 = time.time()
    if len(paths) == 1:
        source = paths[0]
    else:
        source = city.work / "osm-merged.osm.pbf"
        if not source.exists() or source.stat().st_size < 1 << 20:      # 空壳（半途崩掉的）视同没有
            source.unlink(missing_ok=True)
            log(f"merging {len(paths)} extracts -> {source.name}")
            reader = osmium.MergeInputReader()
            for p in paths:
                reader.add_file(str(p))
            writer = osmium.io.Writer(str(source))
            try:
                reader.apply_to_reader(osmium.io.Reader(str(paths[0])), writer)
            except BaseException:
                writer.close()
                source.unlink(missing_ok=True)
                raise
            writer.close()
        log(f"the merged extract is there ({source.stat().st_size / 1e6:.0f} MB)")
    ex = Extractor(city)
    # the area manager needs every node location; flex_mem keeps them in memory
    ex.apply_file(str(source), idx="flex_mem")
    dedup_brands(ex.layers)
    layers = ex.layers
    layers.meta = {"sources": [str(p) for p in paths], "seconds": round(time.time() - t0, 1), "seen": ex.seen, "dropped": ex.dropped}
    log(f"read {len(paths)} extract(s) in {layers.meta['seconds']} s: {ex.seen}, dropped {ex.dropped}; {len(layers.brands)} brand shops")
    return layers


def dedup_brands(layers):
    """One shop of a brand every 30 m: the door's node and the outline's facade often both carry the brand."""
    seen, kept = set(), []
    for at, tags in layers.brands:
        cell = (tags["brand_id"], round(at.x / 30), round(at.y / 30))
        if cell in seen:
            continue
        seen.add(cell)
        kept.append((at, tags))
    layers.brands = kept


if __name__ == "__main__":
    c = of(sys.argv)
    ensure(c)
    src = sys.argv[2] if len(sys.argv) > 2 else osm_files(c)
    c.work.mkdir(parents=True, exist_ok=True)
    layers = extract(c, src)
    out = c.work / "osm.pkl"
    layers.save(out)
    for name in ("buildings", "roads", "road_areas", "rail", "water", "water_lines", "land", "places", "aeroway_lines", "aeroway_points"):
        print(f"{name:<12} {len(getattr(layers, name)):>8}")
    print(f"{'brands':<12} {len(layers.brands):>8}")
    print("->", out, f"{out.stat().st_size / 1048576:.0f} MB")
