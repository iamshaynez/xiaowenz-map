"""The lines things move along: every street for the cars, the canals and the river for the boats, and a few
routes across a lake for its own boats (cities/<id>/routes.json, where the city has them). Nothing here is drawn; the app
runs vehicles along these lines.

A line is kept whole, however far it runs, and belongs to the tile that holds its middle, as a building
belongs to the tile that holds it: something moving along it never has to be handed over between tiles.

Usage: python -m pixelcity.paths <city>      collects them and reports (the bake collects them itself; nothing is saved)
"""
import struct
import sys
import time

import numpy
import shapely
from shapely.strtree import STRtree

from . import ground
from .city import TILE_M, of

CAR_CLASSES = (ground.ROAD_MAJOR, ground.ROAD_SECONDARY, ground.ROAD_MINOR, ground.ROAD_SERVICE)   # what carries cars carries people too
FOOT_CLASSES = (ground.ROAD_PEDESTRIAN, ground.PATH)
CANAL, RIVER, LAKE = 200, 201, 202                 # classes of the boat routes; far from the ground classes
ROAD_TOLERANCE_M = 1.5                             # centrelines are simplified to this
WATER_TOLERANCE_M = 6.0
MIN_WATER_LINE_M = 150.0
BOAT_WIDTH_M = {CANAL: 6.0, RIVER: 60.0, LAKE: 12.0}   # the room a route gives its boats: a canal is narrow, the river is not

# a street's kind of life, from the city's own circles (city.json "look"): the byte rides in the PATH
# section's spare slot, and the page reads it to thicken or quiet the street. Bit 4 says the mapped way
# carries a painted cycleway lane, and the page lays a strip of green along each edge
STREET_NONE, STREET_COMMERCIAL, STREET_OLD, STREET_TOURIST = 0, 1, 2, 3
STREET_BICYCLE = 16
BICYCLE_LANE_VALUES = ("lane", "track")   # 国内 OSM 对路侧自行车道常用 track


def street_kind_of(city, x, y):
    """Which street-life circle a point of the world sits in: old street first, then commercial, then tourist."""
    from .classify import circles
    for kind, name in ((STREET_OLD, "oldStreet"), (STREET_COMMERCIAL, "commercial"), (STREET_TOURIST, "tourist")):
        for circle in circles(city, name):
            if (x - circle["x"]) ** 2 + (y - circle["y"]) ** 2 <= circle["radius"] ** 2:
                return kind
    return STREET_NONE


def street_kinds(city, osm):
    """-> f(x, y): a street's kind of life at a point of the world. The city's own circles speak first
    (old street, tourist, commercial — cities/<id>/city.json "look"), then the mapped retail and
    commercial blocks: where the map says the shops are, the street sells. Elsewhere, none."""
    from .classify import circles
    ring = []
    for kind, name in ((STREET_OLD, "oldStreet"), (STREET_TOURIST, "tourist"), (STREET_COMMERCIAL, "commercial")):
        for circle in circles(city, name):
            ring.append((kind, circle["x"], circle["y"], circle["radius"]))
    commerce = [geom for geom, tags in getattr(osm, "land", ()) if tags.get("landuse") in ("retail", "commercial")]
    blocks = shapely.union_all(commerce) if commerce else None
    prepared = shapely.prepared.prep(blocks) if blocks is not None and not blocks.is_empty else None

    def at(x, y):
        for kind, cx, cy, radius in ring:
            if (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius:
                return kind
        if prepared is not None and prepared.contains(shapely.Point(x, y)):
            return STREET_COMMERCIAL
        return STREET_NONE
    return at


def collect(ground_data, osm, city, height, lake_routes=(), log=print):
    """-> list of (line, class, width, heights, kind) in world metres; heights: a sampler giving the line's level."""
    lines = []
    kind_of = street_kinds(city, osm)

    def add(line, cls, width, level, tags=None):
        """Keep a line as its parts, each a line of its own: a way cut in two by the region's edge moves nothing across the gap."""
        bicycle = any(tags.get(t) in BICYCLE_LANE_VALUES for t in ("cycleway", "cycleway:both", "cycleway:forward", "cycleway:backward")) if tags else False
        for part in shapely.get_parts(line):
            if not part.is_empty:
                middle = part.interpolate(0.5, normalized=True)
                kind = kind_of(middle.x, middle.y) if cls in CAR_CLASSES + FOOT_CLASSES else STREET_NONE
                if bicycle and cls in CAR_CLASSES:
                    kind |= STREET_BICYCLE
                lines.append((part, int(cls), float(width), level, kind))

    # streets. ground.py kept the centrelines but not the tags; a centreline's middle lies on the mapped
    # way it was cut from, so the way is found again by that (within half a metre, since cutting moves the
    # coordinates in the last decimal; and the shortest of the ways meeting there, for a junction).
    ramps_of = {id(line): ramps for _strip, _cls, line, ramps in ground_data.decks}
    ways = [geom for geom, _ in osm.roads]
    tags_of = [tags for _, tags in osm.roads]
    tree = STRtree(ways) if ways else None
    elevated = 0
    for line, cls, width in ground_data.roads:
        if cls not in CAR_CLASSES + FOOT_CLASSES:
            continue
        simplified = shapely.simplify(line, ROAD_TOLERANCE_M)
        if simplified.length < 12.0:
            continue
        middle = line.interpolate(0.5, normalized=True)
        here = tree.query(middle, predicate="dwithin", distance=0.5) if tree is not None else []
        kinds = [k for k in here if ground.GROUP.get(tags_of[k].get("highway")) == cls]
        tags = tags_of[min(kinds, key=lambda k: ways[k].length)] if kinds else {}
        if ground._elevated(tags):
            # the cars ride the deck's own profile (ground.deck_mesh); a bridge built by hand keeps its level throughout
            add(simplified, cls, width, ground.deck_level(line, height, ramps_of.get(id(line), (False, False))), tags)
            elevated += 1
        else:
            add(simplified, cls, width, height, tags)
    log(f"streets for traffic: {len(lines)} lines, {elevated} of them on bridges or viaducts")
    # canals and the river
    water_lines = 0
    for geom, tags in osm.water_lines:
        kind = tags.get("waterway")
        if kind not in ("canal", "river") or tags.get("tunnel") or geom.length < MIN_WATER_LINE_M:
            continue
        cls = RIVER if kind == "river" else CANAL
        add(shapely.simplify(geom, WATER_TOLERANCE_M), cls, BOAT_WIDTH_M[cls], height)
        water_lines += 1
    log(f"waterways for boats: {water_lines} lines")
    # a lake: the routes are given (cities/<id>/routes.json), and have to lie on open water
    kept = 0
    for route in lake_routes:
        x, y = city.project([p[0] for p in route], [p[1] for p in route])
        line = shapely.LineString(numpy.column_stack([x, y]))
        if shapely.contains_xy(ground_data.water, *shapely.get_coordinates(line).T).all():
            add(line, LAKE, BOAT_WIDTH_M[LAKE], height)
            kept += 1
        else:
            log(f"a lake route leaves the water and was dropped: {route[0]} .. {route[-1]}")
    log(f"routes across open water: {kept}")
    return lines


def section(lines, x0, y0, height_of):
    """-> bytes: u32 count, then per line u16 points, u8 class, u8 street kind, f32 width, f32 length, and per point
    x, y relative to the tile's corner, z, distance from the start of the line (float each)."""
    out = bytearray(struct.pack("<I", len(lines)))
    for line, cls, width, level, kind in lines:
        pts = numpy.asarray(line.coords, dtype="<f8")
        step = numpy.hypot(*numpy.diff(pts, axis=0).T)
        dist = numpy.concatenate([[0.0], numpy.cumsum(step)])
        pts[:, 0] -= x0
        pts[:, 1] -= y0
        z = numpy.broadcast_to(numpy.asarray(level(pts[:, 0] + x0, pts[:, 1] + y0), dtype=float), (len(pts),))
        out += struct.pack("<HBBff", len(pts), cls, kind, width, float(dist[-1]))
        out += numpy.column_stack([pts, z, dist]).astype("<f4").tobytes()
    return bytes(out)


def group_by_tile(lines, tx0, ty0, nx, ny):
    """-> (order, starts): the lines sorted by the tile holding their middle, and where each tile's run begins."""
    mid = numpy.array([line.interpolate(0.5, normalized=True).coords[0] for line, _, _, _, _ in lines]).reshape(-1, 2)
    ix = numpy.clip(numpy.floor(mid[:, 0] / TILE_M).astype(int), tx0, tx0 + nx - 1) - tx0
    iy = numpy.clip(numpy.floor(mid[:, 1] / TILE_M).astype(int), ty0, ty0 + ny - 1) - ty0
    key = ix * ny + iy
    order = numpy.argsort(key, kind="stable")
    return order, numpy.searchsorted(key[order], numpy.arange(nx * ny + 1))


if __name__ == "__main__":
    import json

    from .ground import Ground
    from .osm_extract import Layers
    from .terrain import load as load_terrain

    t0 = time.time()
    c = of(sys.argv)
    work = c.work
    osm = Layers.load(work / "osm.pkl")
    ground_data = Ground.load(work / "ground.pkl")
    grid, info = load_terrain(work / "terrain.bin")
    height = ground.sample_terrain(grid, info)
    routes = c.curated("routes.json")
    lines = collect(ground_data, osm, c, height, json.loads(routes.read_text(encoding="utf-8"))["routes"] if routes else [])
    print(f"{len(lines)} lines, {sum(line.length for line, _, _, _, _ in lines):.0f} km, in {time.time() - t0:.0f} s")
