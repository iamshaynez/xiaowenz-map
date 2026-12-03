"""The landmarks of a city: where each is, how each is built, and how the camera is set to look at it.

Which landmarks a city has is said in cities/<id>/landmarks.json: a table where each landmark names the mapped
feature it stands on (a pagoda's outline, the viewpoint node, the bridge's way), and gives by hand what is not in
the map: the dimensions of the buildings put together by hand (kits), how far around them the mapped buildings are
cleared away, the camera of the fly-to, and the one-line note. A landmark may carry `parts`, built with it (the six
bridges of a causeway), and may `place` itself on one side of its feature. No coordinate is typed from memory: this
module looks each feature up in the map.

build() writes two lists: data/work/<id>/landmarks.json with longitude and latitude, for the data report, and
data/baked/<id>/landmarks.json for the app, on the map's metres. place() then stands them on the ground, writing
into the baked list the height of the ground under each, read the way the app reads it from a tile: the camera of a
flight is set from it before the tile is loaded.

Usage: python -m pixelcity.landmarks <city>
"""
import json
import math
import sys

import numpy
import shapely

from .bake import surface
from .city import TILE_M, of
from .osm_extract import Layers

TABLE = "landmarks.json"
PART_KEYS = ("title", "lon", "lat", "at", "angle", "kit", "clear", "clearSpan", "clearPoly")
SIDES = ("east",)          # the sides of its feature a landmark may be placed on, besides its middle (see standing)

# The city's other places of note, collected by rule (D100's M10): the stadium, museum, campus, great
# station, great park or peak that the map names, each with a flight of its own — found by search like a
# landmark of the list, marked on the map, but hidden from the menu and never flown by the tour. Nothing
# here is hand-checked; the note says so. (kind_key, kind, 标签, smallest footprint m² (0 = points too), most per city)
AUTO_RULES = (
    ("leisure", "stadium", "体育场馆", 10000, 8),
    ("tourism", "museum", "博物馆", 0, 25),
    ("tourism", "zoo", "动物园", 0, 4),
    ("tourism", "theme_park", "游乐园", 0, 4),
    ("amenity", "university", "大学", 20000, 12),
    ("amenity", "college", "学院", 20000, 8),
    ("railway", "station", "火车站", 8000, 8),          # a station with a great hall; metro stops have no such ground
    ("leisure", "park", "公园", 80000, 10),
    ("leisure", "garden", "园林", 30000, 8),
    ("natural", "peak", "山峰", 0, 12),
    ("historic", "monument", "纪念地", 0, 8),
    ("historic", "memorial", "纪念地", 0, 8),
    ("amenity", "marketplace", "市场", 8000, 6),
    ("amenity", "theatre", "剧院", 0, 6),
    ("leisure", "sports_centre", "体育中心", 20000, 8),
    ("amenity", "hospital", "医院", 40000, 10),
)
AUTO_GROUP = "自动"
AUTO_NEAR_CURATED_M = 250.0     # a place this close to one of the list's landmarks is that landmark's ground
AUTO_SIZE_SCALE = 2600.0        # a flight's pixel scale from the footprint: ~2.2 at 80 m across, ~0.8 at 1 km


def auto(c, osm, rows, log=print):
    """The auto-collected landmarks of the city: named places the map itself vouches for, appended to the
    list with `hidden` (search finds them as landmarks; the menu and the tour do not show them)."""
    west, south, east, north = c.bounds()              # the region proper: the search index keeps things inside it and a 1 km edge
    bounds = (west - 900.0, south - 900.0, east + 900.0, north + 900.0)
    curated = []
    for row in rows:
        px, py = c.project(row["lon"], row["lat"])
        curated.append((float(px), float(py)))
    out = []
    taken = {}
    for kind_key, kind, label, min_area, most in AUTO_RULES:
        picks = []
        for geom, tags in osm.places:
            if tags.get("kind_key") != kind_key or tags.get("kind") != kind or not tags.get("name"):
                continue
            area = 0.0 if geom.geom_type == "Point" else geom.area
            if area < min_area:
                continue
            at = geom if geom.geom_type == "Point" else geom.representative_point()
            if not (bounds[0] <= at.x <= bounds[2] and bounds[1] <= at.y <= bounds[3]):
                continue                                   # a great polygon clipping the corner stands mostly outside
            score = (100.0 if tags.get("wikidata") or tags.get("wikipedia") else 0.0) + min(area, 400000.0) / 4000.0
            picks.append((score, at.x, at.y, area, str(tags["name"]).strip()))
        picks.sort(key=lambda pick: (-pick[0], pick[4]))
        taken_kind = sum(1 for row in out if row["label"] == label)
        for score, x, y, area, name in picks:
            if taken_kind >= most:
                break
            taken_kind += 1
            if any((x - px) ** 2 + (y - py) ** 2 < AUTO_NEAR_CURATED_M ** 2 for px, py in curated):
                continue
            if name in taken and abs(taken[name] - (x + y)) < 500.0:
                continue
            taken[name] = x + y
            out.append({"name": name, "label": label, "x": float(x), "y": float(y), "area": area})
    out.sort(key=lambda row: (row["label"], -row["area"], row["name"]))
    seen = set()
    added = []
    for row in out:
        if row["name"] in seen:
            continue
        seen.add(row["name"])
        scale = 1.6 if not row["area"] else max(0.7, min(2.2, AUTO_SIZE_SCALE / max(80.0, row["area"] ** 0.5)))
        lon, lat = (float(v) for v in c.unproject(row["x"], row["y"]))
        added.append({"title": row["name"], "group": AUTO_GROUP, "lon": round(lon, 6), "lat": round(lat, 6),
                      "x": row["x"], "y": row["y"], "z": 0.0,
                      "view": {"scale": round(scale, 2)}, "note": f"自动收录的地标：OSM 标签认出的{row['label']}（未手工核对）。",
                      "id": f"99-{len(added) + 1:02d}", "auto": True, "hidden": True, "label": row["label"],
                      "source": "OpenStreetMap 标签（自动收录，未手工核对）"})
    kinds = {}
    for row in added:
        kinds[row["label"]] = kinds.get(row["label"], 0) + 1
    log("auto landmarks: " + str(len(added)) + " (" + ", ".join(f"{label} {n}" for label, n in kinds.items()) + ")")
    return added


def cleared_around(c, path=None):
    """-> ("poly", polygon) or [(x, y, radius)] or [(x, y, radius, half length, angle)]: the ground, in world
    metres, around landmarks built by hand inside which nothing mapped is drawn: a pagoda's own outline, a
    bridge's deck and the lines along it, a whole plot re-built by hand. A disc for what stands in one place;
    for a bridge, which is mapped as a line, a corridor from its middle for `half length` each way along
    `angle`, `radius` to each side; for a row with `clearPoly` (lon/lat corners) the polygon itself, so that
    the neighbours just outside it keep their houses."""
    data = json.loads((path or c.work / "landmarks.json").read_text(encoding="utf-8"))
    areas = []
    for row in data["landmarks"]:
        for item in [row, *row.get("parts", [])]:
            if item.get("clearPoly"):
                areas.append(("poly", shapely.Polygon([c.project(lon, lat) for lon, lat in item["clearPoly"]])))
                continue
            if not item.get("clear"):
                continue
            x, y = c.project(item["lon"], item["lat"])
            if item.get("clearSpan") and item.get("angle") is not None:
                areas.append((float(x), float(y), float(item["clear"]), float(item["clearSpan"]), float(item["angle"])))
            else:
                areas.append((float(x), float(y), float(item["clear"])))
    return areas


def cleared_mask(cx, cy, areas):
    """Which of these points (world metres, arrays) lie in any of the areas of cleared_around()."""
    inside = numpy.zeros(len(cx), dtype=bool)
    for area in areas:
        if area[0] == "poly":
            inside |= shapely.contains_xy(area[1], cx, cy)
            continue
        x, y, radius = area[:3]
        dx, dy = cx - x, cy - y
        if len(area) == 3:
            inside |= dx * dx + dy * dy <= radius * radius
            continue
        half, angle = area[3], area[4]
        along = dx * math.cos(angle) + dy * math.sin(angle)
        across = -dx * math.sin(angle) + dy * math.cos(angle)
        inside |= (numpy.abs(along) <= half) & (numpy.abs(across) <= radius)
    return inside


def find(osm, layer, name, wanted=None):
    """The mapped feature: the largest one called exactly `name` whose tag `wanted[0]` has the value `wanted[1]`."""
    features = [(g, t) for g, t in getattr(osm, layer) if t.get("name") == name]
    hits = [(g, t) for g, t in features if wanted is None or t.get(wanted[0]) == wanted[1]] or features   # the tag if it is there, else the name alone
    if not hits:
        raise SystemExit(f"landmark not found in the map: {layer} {name}")
    size = lambda g: g.length if g.geom_type in ("LineString", "MultiLineString") else g.area if g.geom_type != "Point" else 0.0
    return max(hits, key=lambda gt: size(gt[0]))[0]


def placed(geom):
    """The point a landmark stands on, and for a line the direction it runs in (radians, from the map's x axis)."""
    if geom.geom_type in ("LineString", "MultiLineString"):
        longest = max(getattr(geom, "geoms", [geom]), key=lambda p: p.length)
        a, b = longest.coords[0], longest.coords[-1]
        middle = longest.interpolate(0.5, normalized=True)
        return float(middle.x), float(middle.y), math.atan2(b[1] - a[1], b[0] - a[0]), longest.length / 2
    c = geom.centroid
    return float(c.x), float(c.y), None, None


def standing(geom, where):
    """The point a landmark stands on: its own middle (placed), or with `where` ({side, share}) the representative
    point of that share of one side of its feature: a landmark of the east part of a great park stands in that part.
    -> (x, y, angle, half length), the last two None for what does not run as a line."""
    if not where:
        return placed(geom)
    if where["side"] not in SIDES:
        raise SystemExit(f"a landmark can be placed on the {', '.join(SIDES)} of its feature so far, not {where['side']!r}")
    west, south, east, north = geom.bounds
    part = shapely.box(west + float(where["share"]) * (east - west), south, east, north).intersection(geom)
    point = part.representative_point()
    return float(point.x), float(point.y), None, None


def entry(c, osm, group, row):
    """One landmark of the table, as the app reads it, stood on the feature it names and placed by longitude and
    latitude. A row that says `at` ([lon, lat]) stands there instead — for what the map draws but does not name
    (Asakusa's main hall has no name on it); the coordinate is still the map's own, measured off its outline."""
    if row.get("at") is not None:
        x, y = (float(v) for v in c.project(row["at"][0], row["at"][1]))
        angle, span = None, None
        where = f"the map, measured at {row['at'][0]}, {row['at'][1]}"
    else:
        x, y, angle, span = standing(find(osm, row["layer"], row["name"], row.get("tag")), row.get("place"))
        where = f"OpenStreetMap: {row['layer']} “{row['name']}”"
    if row.get("angle") is not None:
        angle = row["angle"]                    # an angle said in the table wins (a gate facing the walls' own way)
    lon, lat = c.unproject(x, y)
    view = row.get("view", {"scale": 0})          # a part is not flown to on its own: no view is given for it
    item = {"title": row["title"], "group": group, "lon": round(float(lon), 6), "lat": round(float(lat), 6),
            "view": {"scale": view["scale"], **{key: value for key, value in view.items() if key != "scale"}},
            "note": row.get("note", ""), "source": where}
    if angle is not None:
        item["angle"] = round(float(angle), 5)
    if row.get("kit"):
        # what is built by hand clears the ground around it; a landmark that is only flown to clears nothing
        item["kit"], item["clear"] = row["kit"], row.get("clear", 0)
    if row.get("clearPoly"):
        item["clearPoly"] = row["clearPoly"]    # the whole plot it stands on is built by hand
    if row.get("kit") and row.get("clear") and span is not None:
        item["clearSpan"] = round(float(span) + 2.0, 1)      # the whole length of the line the model stands on
    return item


def part(item):
    """A landmark that goes with another one: only what places and builds it."""
    return {key: item[key] for key in PART_KEYS if key in item}


def build(c, log=print):
    """Look the city's landmarks up in the map and stand them on it: the list with longitude and latitude for the
    data report, and the same for the app, on the map's metres."""
    osm = Layers.load(c.work / "osm.pkl")
    table = c.curated(TABLE)
    if table is None:
        raise SystemExit(f"{c.folder} has no {TABLE}: the landmarks of a city are said there")
    table = json.loads(table.read_text(encoding="utf-8"))
    groups = table["groups"]
    rows = []
    for row in table["landmarks"]:
        if row["group"] not in groups:
            raise SystemExit(f"the landmark {row['title']!r} is in the group {row['group']!r}, which is not among the city's: {', '.join(groups)}")
        rows.append(entry(c, osm, row["group"], row))
    for row, said in zip(rows, table["landmarks"], strict=True):
        gen = said.get("gen")
        if gen:                                  # a plan measured from the map (the palace, the square, the airports)
            from . import airport as airport_plan
            from . import palace
            module = {"palace": palace, "square": palace, "airport": airport_plan}[gen]
            getattr(module, f"plan_{gen}")(c, osm, row, said, log=log)
    counters = {}                                   # ids: the group's number, then the order within it
    for row, said in zip(rows, table["landmarks"], strict=True):
        counters[row["group"]] = counters.get(row["group"], 0) + 1
        row["id"] = f"{groups.index(row['group']) + 1}-{counters[row['group']]:02d}"
        row["parts"] = [part(entry(c, osm, row["group"], sub)) for sub in said.get("parts", [])]
    rows += auto(c, osm, rows, log=log)            # the map's own places of note, after the list's own
    out = c.work / "landmarks.json"
    out.write_text(json.dumps({"_comment": f"Written by pixelcity.landmarks from cities/{c.id}/{TABLE}: the landmarks with where the map puts them.",
                               "groups": groups, "landmarks": rows}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"{len(rows)} landmarks -> {out}")
    # and the same for the app, placed on the map: world metres instead of longitude and latitude
    c.baked.mkdir(parents=True, exist_ok=True)
    baked = c.baked / "landmarks.json"
    baked.write_text(json.dumps([forApp(c, row) for row in rows], ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"-> {baked}")
    return rows


def forApp(c, row):
    """A landmark as the app loads it: on the map's metres, with what places and builds it and nothing else."""
    x, y = c.project(row["lon"], row["lat"])
    item = {key: row[key] for key in ("id", "title", "group", "note", "view", "angle", "kit", "clear", "clearSpan", "hidden", "plan") if key in row}
    item.update(x=float(x), y=float(y), parts=[forApp(c, {**part, "id": "", "group": row["group"]}) for part in row.get("parts", [])])
    return item


def place(c, grid, info, log=print):
    """Stand the landmarks on the ground: write into the baked list the height of the ground under each, read
    the way the app reads it from a tile. The camera of a flight is set from it before the tile is loaded."""
    from .bake import TERRAIN_CELLS
    ground = surface(grid, info, TILE_M / TERRAIN_CELLS)        # what the app's renderer will read under the landmark
    path = c.baked / "landmarks.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    for row in rows:
        for item in [row, *row.get("parts", [])]:
            item["ground"] = round(float(ground([item["x"]], [item["y"]])[0]), 2)
    path.write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"{len(rows)} landmarks placed on the ground -> {path}")


if __name__ == "__main__":
    build(of(sys.argv))
