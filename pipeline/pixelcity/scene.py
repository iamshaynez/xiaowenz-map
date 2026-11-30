"""Bake everything the app loads.

Every file starts with the magic HZT1, a version (u16: 2) and the number of sections. The forms are
compact.py's: numbers in the smallest integers that hold them, and what the page can work out for itself
left out. The page reads them in app/src/world/data.js, which this module's docstrings mirror.

data/baked/<city>/overview.bin: the whole region for the overview tier, small enough to load at start-up.
  GRID  heights on a 125 m grid over the region (int16 metres, north row first)
  MASS  one box per 50 m cell that holds a building: count (u32), then 12 bytes a cell: column, row (i16,
        from the world origin),
        the tallest building's base (i16, 2.5 cm) and height (u16, a centimetre), archetype, wall colour,
        roof colour, seed
  LCV   cells across and up (u16), west and south edge (f64), cell size (f64); then the ground
        class of every 50 m cell (one byte), rows from the north
  URB   the same header; then for every 50 m cell how much of it is built over and how tall (two bytes)
  RIBA  main roads, railways and canals as strips, for drawing as thin lines from far away: parts (u32);
        per part points (u16), class (u8), half width (u8, quarter-metres), the points (x, y: i32 metres
        from the world origin) and a direction per segment (u16, the turn in 65536ths of a circle). The
        page takes each strip's height off GRID, and which side a vertex is on from its place in the quad

data/baked/<city>/tiles/b/<x>_<y>.bin: one file per 1 km tile, loaded when it comes into view at the district tier.
  TERR  heights on a 37 x 37 grid over the tile and two rings (62.5 m) beyond it on every side (int16
        metres, north row first): the page draws the inner 33 x 33 and reads ground heights off the whole
  BASE  the satellite land cover of each terrain cell, as a ground class (one byte), rows from the north
  BLDB  buildings as coarse meshes (outlines simplified to 1.5 m): flat roofs, or a gable or a hip roof
        where a building is given one and its outline fills a rectangle. buildings, corners, indices
        (u32 each), bytes per index (u8); 11 bytes of properties a building (base, height, levels,
        archetype, roof, wall colour, roof colour, seed, flags); 12 bytes a corner (x, y in 4 cm, z in
        2.5 cm, the level part of the normal in two i16, the building it belongs to); the indices
  ROOF  what is put on flat roofs by rule (stair heads, tanks, solar heaters, air-conditioning units), as
        boxes: count (u32), then 11 bytes each: x, y relative to the tile, base, height, half width, half
        depth, wall colour, roof colour. Inferred, not mapped
  WATR  water surfaces: corners once each (x, y in 4 cm, class; the height is the ground's under the
        corner plus the lift of its class, read off TERR), then the triangle indices
  ROAD  carriageways, walkways and railways on the ground: a mesh in the same form
  LAND  parks, woods, farmland, yards and urban ground: a mesh in the same form
  DECK  bridges and viaducts: a mesh in the same form with each corner's height (a deck is not at the
        ground's own height), walls included
  PATH  the lines things move along (streets, canals, the river, routes across a lake), each whole and
        belonging to this tile: count (u32), then per line points (u16), class (u8), spare (u8), width and
        length (f32), and per point x, y relative to the tile, z, distance from the start (f32)
  TREE  the trees of the tile, sorted into squares of 250 m: cells per side (u32), count (u32), where
        each cell's run starts (u32 per cell, and one more), then 7 bytes a tree: x, y relative to the
        tile (i16, 4 cm), species and kind (a byte: 3 bits each), crown radius in half-metres, seed (a
        byte each). The height is the ground's under it, read off TERR
  BRND  the chain-brand shops of the tile (pixelcity/brands.py): count (u32), version (u8, 4), then
        9 bytes each: x, y relative to the tile (i16, 4 cm), the height the board hangs at (i16, 2.5 cm —
        the top of the building the shop stands in), the palette index of the board's colour, of the mark's
        colour, and the brand's number (the atlas of pixel logos, brandmarks.js, is in this order;
        index.json carries it as `brandMarks`).
  PLCE  JSON: the named places of the tile: [name, kind key, kind, x, y]
  META  JSON

Every building and tree belongs to the tile holding it and is drawn whole from there; ground is
drawn wherever it reaches into a tile, so that neighbouring tiles meet.

Usage: python -m pixelcity.scene <city> [--limit N]      (N bakes only the first N tiles, for trying things out)
"""
import json
import math
import pickle
import struct
import sys
import time

import numpy
import shapely

from . import brands, compact, ground
from .osm_extract import POI_CATEGORIES
from .city import MARGIN_M, PALETTE, TILE_M, of, tile_index
from . import trees as tree_data
from .bake import (
    FLAG_CLEARED,
    FORMAT,
    MASS_CELL_M,
    TERRAIN_CELLS,
    buildings_section,
    coarse_grid_section,
    container,
    facade_boxes,
    facade_section,
    massing_section,
    nodes_section,
    roof_boxes_section,
    rooftop_props,
    sites_section,
    surface,
    terrain_section,
    tile_origin,
)
from .buildings import doubles
from .classify import classify, in_historic_villages, in_tea_zones
from .ground import (
    FARMLAND,
    FOREST,
    GRASS,
    kerb_mesh,
    GROUND_COLOURS,
    LAND_CLASSES,
    LIFT,
    PITCH,
    RAIL,
    ROAD_CLASSES,
    ROCK,
    SAND,
    TEA,
    URBAN,
    WATER_CANAL,
    WATER_CLASSES,
    WATER_LAKE,
    WATER_POND,
    WATER_RIVER,
    WATERWAY_WIDTH,
    WETLAND,
    YARD,
    Ground,
    deck_mesh,
    mesh,
)
from .landcover import (
    BARE,
    BUILT,
    CROPLAND,
    GRASSLAND,
    MANGROVE,
    MOSS,
    SHRUB,
    SNOW,
    TREE,
    WATER,
    class_at,
)
from .landcover import WETLAND as COVER_WETLAND
from .landcover import load as load_cover
from .landmarks import cleared_around, cleared_mask
from .osm_extract import Layers
from .paths import collect as collect_paths
from .paths import group_by_tile as group_lines_by_tile
from .paths import section as paths_section
from .terrain import load as load_terrain

# what the satellite map's classes mean on the ground
COVER_TO_GROUND = {TREE: FOREST, SHRUB: FOREST, MANGROVE: FOREST, GRASSLAND: GRASS, CROPLAND: FARMLAND, BUILT: URBAN,
                   BARE: ROCK, SNOW: ROCK, MOSS: ROCK, WATER: WATER_POND, COVER_WETLAND: WETLAND}
# where mapped ground overlaps, the later ones in this list win
GROUND_PRIORITY = (URBAN, YARD, ROCK, SAND, WETLAND, PITCH, GRASS, FARMLAND, TEA, FOREST,
                   *(c for c in ROAD_CLASSES if c != ground.PATH), ground.PATH, RAIL, WATER_POND, WATER_CANAL, WATER_RIVER, WATER_LAKE)
RIBBON_TOLERANCE_M = 6.0
LANDCOVER_TEA = 255         # classes the land-cover map does not have: stand for tea in the tea hills, and for
LANDCOVER_YARD = 254        # the yard of a house in a village of the historic kind
FLAG_ROOFTOP, FLAG_INFERRED_HEIGHT, FLAG_VILLAGE_CAP, FLAG_DATASET_OUTLINE, FLAG_REPLACED_BLOCK = 1, 2, 4, 8, 16
RIBBON_ROAD_CLASSES = (ground.ROAD_MAJOR, ground.ROAD_SECONDARY)


def mesh_section(vertices, indices, height_stored):
    """A mesh of the ground (compact.ground_corners): corner count, index count (u32), bytes per index (u8),
    the corners, then the triangle indices."""
    indices = numpy.asarray(indices, dtype=numpy.int64)
    records, ids, count = compact.ground_corners(vertices, height_stored)
    body, width = compact.indices(ids[indices], count)
    return struct.pack("<IIB", count, len(indices), width) + records + body


def brands_section(shops, bases, x0, y0, colour_index):
    """The brand shops of one tile (pixelcity/brands.py): count (u32), version (u8, 5), then 9 bytes each:
    x, y relative to the tile's corner (i16, 4 cm), the height the board hangs at (i16, 2.5 cm — the top of
    the building the shop stands in, so that the sign rides the roofline and stays seen), and the palette
    index of the board's colour, of the mark's colour, and the brand's number (its place in brands.TABLE —
    the page's atlas of pixel logos, app/src/landmarks/brandmarks.js, is laid out in the same order). The
    version is there so that a page of one bake and tiles of another pass each other by: the reader leaves
    the brands of a version it does not know out, and no sign is drawn. Version 5 is the 73-brand table: a
    page from before it reads no brands at all from these tiles, and this page reads none from a 4-version
    tile (whose mark numbers mean another table)."""
    rows = []
    for (geom, tags), base in zip(shops, bases, strict=True):
        xy = compact.i16([geom.x - x0, geom.y - y0], compact.XY_PER_M, "a brand shop's place in its tile")
        z = compact.i16([base], compact.Z_PER_M, "a brand shop's sign height")
        rows.append(struct.pack("<hhhBBB", int(xy[0]), int(xy[1]), int(z[0]), colour_index[brands.colour(tags["brand_id"])],
                                colour_index[brands.accent(tags["brand_id"])], brands.mark(tags["brand_id"])))
    return struct.pack("<IB", len(rows), 5) + b"".join(rows)


def base_section(city, x0, y0, cover):
    """The ground class at the centre of each terrain cell of a tile, read off the satellite map."""
    step = TILE_M / TERRAIN_CELLS
    across = x0 + (numpy.arange(TERRAIN_CELLS) + 0.5) * step
    up = y0 + (numpy.arange(TERRAIN_CELLS) + 0.5) * step
    xs, ys = numpy.tile(across, TERRAIN_CELLS), numpy.repeat(up, TERRAIN_CELLS)
    classes = reclassify_cover(city, xs, ys, class_at(cover, xs, ys), squares=True).reshape(TERRAIN_CELLS, TERRAIN_CELLS)
    return COVER_TABLE[classes][::-1].tobytes()  # the northern row first


def cell_grid(bounds, cell):
    """Square cells over a box: -> (x0, y0, nx, ny, centres x, centres y) with the centres running north to south."""
    west, south, east, north = bounds
    x0, y0 = float(numpy.floor(west / cell) * cell), float(numpy.floor(south / cell) * cell)
    nx, ny = int(numpy.ceil((east - x0) / cell)), int(numpy.ceil((north - y0) / cell))
    xs = x0 + (numpy.arange(nx) + 0.5) * cell
    ys = y0 + (numpy.arange(ny) + 0.5) * cell
    return x0, y0, nx, ny, xs, ys[::-1]


COVER_TABLE = numpy.zeros(256, dtype=numpy.uint8)
for _source, _target in COVER_TO_GROUND.items():
    COVER_TABLE[_source] = _target
COVER_TABLE[LANDCOVER_TEA] = TEA
COVER_TABLE[LANDCOVER_YARD] = YARD


def reclassify_cover(city, x, y, classes, squares=False):
    """The satellite map's classes, corrected where the place is known: what it takes for trees, or for bare
    ground, in the tea hills is tea; what it takes for built-up land in the historic villages is the yard of a
    house. `squares`: for the base of a tile, which is read cell by cell: its water would come out in squares,
    so it is left to the water the bake lays on as polygons."""
    classes = numpy.array(classes, copy=True)
    tea = in_tea_zones(city, x, y)
    classes[tea & numpy.isin(classes, (TREE, SHRUB, MANGROVE, BARE))] = LANDCOVER_TEA
    classes[in_historic_villages(city, x, y) & (classes == BUILT)] = LANDCOVER_YARD
    if squares:
        classes[classes == WATER] = GRASSLAND
    return classes


def reclassify_ground(city, x, y, cls):
    """The same for a polygon of ground: the scenic area's "forest" is tea in the tea hills."""
    if cls == FOREST and in_tea_zones(city, numpy.array([x]), numpy.array([y]))[0]:
        return TEA
    return cls


def overview_rasters(city, props, areas, ground_data, cover, bounds, height, cell=MASS_CELL_M):
    """LCV and URB: what covers each cell of the overview, and how much of it is built over."""
    x0, y0, nx, ny, xs, ys = cell_grid(bounds, cell)
    cx, cy = numpy.tile(xs, ny), numpy.repeat(ys, nx)
    kinds = COVER_TABLE[reclassify_cover(city, cx, cy, class_at(cover, cx, cy))]
    on_tea = in_tea_zones(city, cx, cy)
    for cls in GROUND_PRIORITY:
        if cls not in ground_data.layers:
            continue
        on_layer = shapely.contains_xy(ground_data.layers[cls], cx, cy)
        if cls == FOREST:
            on_layer &= ~on_tea                    # the scenic area's "forest" is tea in the tea hills
        kinds[on_layer] = cls
    lcv = struct.pack("<HHddd", nx, ny, x0, y0, cell) + kinds.astype("u1").tobytes()

    # built-over share and tallest building of a cell, from the buildings whose centre falls in it
    bx, by = props[:, 9], props[:, 10]
    col = numpy.clip(((bx - x0) / cell).astype(int), 0, nx - 1)
    row = numpy.clip(((y0 + ny * cell - by) / cell).astype(int), 0, ny - 1)
    at = row * nx + col
    cover_share = numpy.zeros(nx * ny)
    tallest = numpy.zeros(nx * ny)
    numpy.add.at(cover_share, at, areas)
    numpy.maximum.at(tallest, at, props[:, 1])
    share = numpy.clip(numpy.rint(255 * numpy.minimum(1.0, cover_share / (cell * cell) * 1.5)), 0, 255)
    # height on a logarithmic scale: 3 m is 0, 1 km would be 255
    tall = numpy.clip(numpy.rint(255 * numpy.log2(1 + tallest / 3.0) / numpy.log2(1 + 1000.0 / 3.0)), 0, 255)
    urb = struct.pack("<HHddd", nx, ny, x0, y0, cell) + numpy.column_stack([share, tall]).astype("u1").tobytes()
    return lcv, urb


def in_water(geoms, water, share=0.6, log=None):
    """-> a mask of the buildings that stand mostly in open water: boats and echoes on the river, not buildings.

    How much of a building is over the water is measured with a lattice of 25 points over its box,
    counted where they fall inside the building. The river's box covers the whole city, so every
    building is tested against it; that is only quick with the river prepared, as the first argument.
    """
    parts = numpy.asarray(shapely.get_parts(water), dtype=object)
    over = numpy.zeros(len(geoms))
    inside = numpy.zeros(len(geoms))
    if not len(parts):
        return over > share
    parts = parts[shapely.area(parts) > 100.0]
    min_x, min_y, max_x, max_y = shapely.bounds(geoms).T
    offsets = numpy.linspace(0.1, 0.9, 5)
    across, up = numpy.meshgrid(offsets, offsets)
    across, up = across.ravel(), up.ravel()
    for part in parts:
        west, south, east, north = part.bounds
        near = numpy.flatnonzero((min_x <= east) & (max_x >= west) & (min_y <= north) & (max_y >= south))
        if not len(near):
            continue
        shapely.prepare(part)
        hits = near[shapely.intersects(part, geoms[near])]
        if not hits.size:
            continue
        west_b, south_b, east_b, north_b = shapely.bounds(geoms[hits]).T
        xs = west_b[:, None] + (east_b - west_b)[:, None] * across
        ys = south_b[:, None] + (north_b - south_b)[:, None] * up
        within = shapely.contains_xy(numpy.repeat(geoms[hits], across.size), xs.ravel(), ys.ravel()).reshape(xs.shape)
        wet = shapely.contains_xy(part, xs.ravel(), ys.ravel()).reshape(xs.shape)
        over[hits] += (within & wet).sum(axis=1)
        inside[hits] = numpy.maximum(inside[hits], within.sum(axis=1))
    return (inside > 0) & (over > share * inside)


def within(x, y, areas):
    """Whether a point (world metres) lies in any of the areas of landmarks.cleared_around()."""
    return bool(cleared_mask(numpy.array([x]), numpy.array([y]), areas)[0])


def ribbon_section(lines, tolerance=RIBBON_TOLERANCE_M):
    """Strips along lines, for the overview, in compact.py's form: parts (u32); per part its points (u16), class
    (u8) and half width (u8, quarter-metres), its points (x, y: i32 metres from the world origin), and the
    direction of each of its segments (u16, the turn from the map's x axis in 65536ths of a circle).

    The direction lets the app widen a strip on the screen to at least one pixel however far out it is viewed from;
    the strip's height it takes off the overview's grid, as the bake did.
    """
    parts = []
    for line, cls, half in lines:
        for part in shapely.get_parts(shapely.simplify(line, tolerance)):
            pts = numpy.asarray(part.coords)
            if len(pts) < 2:
                continue
            a, b = pts[:-1], pts[1:]
            dx, dy = b[:, 0] - a[:, 0], b[:, 1] - a[:, 1]
            length = numpy.hypot(dx, dy)
            ok = length > 0.5
            if not ok.any():
                continue
            a, b, dx, dy = a[ok], b[ok], dx[ok] / length[ok], dy[ok] / length[ok]
            # the points of the part: where each segment starts, and where the last one ends
            points = numpy.vstack([a, b[-1]])
            points = numpy.column_stack([compact.i32(points[:, 0], compact.RIBBON_UNIT, "a ribbon point's x"), compact.i32(points[:, 1], compact.RIBBON_UNIT, "a ribbon point's y")])
            parts.append(struct.pack("<HBB", len(points), int(cls), int(compact.u8(half, compact.RIBBON_HALF_PER_M, "a ribbon's half width")[0]))
                         + points.astype("<i4").tobytes() + compact.ribbon_turns(dx, dy).tobytes())
    if not parts:
        return struct.pack("<I", 0)
    return struct.pack("<I", len(parts)) + b"".join(parts)


def overview_lines(osm, ground_data):
    """The lines worth drawing as such from far away: main roads, railways, canals and rivers."""
    lines = [(line, cls, width / 2) for line, cls, width in ground_data.roads if cls in RIBBON_ROAD_CLASSES and line.length >= 150]
    lines += [(geom, RAIL, 3.5) for geom, tags in osm.rail if tags.get("railway") == "rail" and not tags.get("tunnel") and geom.length >= 150]
    lines += [(geom, WATER_CANAL, WATERWAY_WIDTH.get(t.get("waterway"), 6) / 2)
              for geom, t in osm.water_lines if t.get("waterway") in ("canal", "river") and not t.get("tunnel") and geom.length >= 80]
    return lines


def group_by_tile(x, y, tx0, ty0, nx, ny):
    """-> (order, starts): indices of the items sorted by tile, and where each tile's run begins."""
    ix = numpy.clip(numpy.floor(x / TILE_M).astype(int), tx0, tx0 + nx - 1) - tx0
    iy = numpy.clip(numpy.floor(y / TILE_M).astype(int), ty0, ty0 + ny - 1) - ty0
    key = ix * ny + iy
    order = numpy.argsort(key, kind="stable")
    return order, numpy.searchsorted(key[order], numpy.arange(nx * ny + 1))


def flag_cleared(props, clears):
    """Flag, in the properties the app reads, every building whose centre lies where a landmark is built by
    hand: the height data set sees a pagoda as a few very tall "buildings", OSM as one great hall, and they
    would bury the landmark; a bridge's own mapped deck is drawn by the model instead. The app leaves
    flagged buildings out of the tile, of the overview and
    of the sun's picture, and nothing is put on their roofs.

    props: rows of nine property floats, then the centre x and y. clears: as landmarks.cleared_around().
    -> a mask of the rows that were flagged.
    """
    flags = props[:, 8].astype(numpy.int64)                 # they are bits, held in floats
    cleared = cleared_mask(props[:, 9], props[:, 10], clears)
    flags[cleared] |= FLAG_CLEARED
    props[:, 8] = flags
    return cleared


def tile_anchor(west, south, east, north, ix, iy, tx0, tx1, ty0, ty1):
    """The tile of the grid whose corner sits best among these bounds: -> (tx, ty), or None when no tile's
    corner window (±1365 m, the 16-bit corner of compact.XY_PER_M) holds them.

    A building is kept whole in one tile, its corners held relative to that tile's corner. A plant hall a
    kilometre and a half long reaches past the window of the tile that holds its centre; a building of the
    margin outside the tiles is held by the edge tile the grouping clamps it to, and the pile against that
    edge can reach past it too. Both are kept from the neighbouring tile of the grid that holds them best.
    A shape no tile of the grid holds cannot be baked at this precision -- it stands in the dissolving
    margin, where nothing is drawn -- and is left out.
    """
    best = None
    for tx in range(max(tx0, ix - 1), min(tx1, ix + 1) + 1):
        for ty in range(max(ty0, iy - 1), min(ty1, iy + 1) + 1):
            ox, oy = tx * TILE_M, ty * TILE_M
            worst = max(abs(west - ox), abs(east - ox), abs(south - oy), abs(north - oy))
            if best is None or worst < best[0]:
                best = (worst, tx, ty)
    return None if best[0] > 32767 / compact.XY_PER_M else (best[1], best[2])


def unholdable(geoms, cx, cy, tx0, tx1, ty0, ty1):
    """Which of these records no tile of the grid can keep: they stand in the dissolving margin, past what a
    16-bit corner window can hold from any tile corner of the grid (tile_anchor finds a keeper for the rest),
    and the bake leaves them out. `cx`, `cy`: the records' own centres."""
    boxes = shapely.bounds(numpy.asarray(geoms, dtype=object))
    ix = numpy.clip(numpy.floor(cx / TILE_M).astype(numpy.int64), tx0, tx1)
    iy = numpy.clip(numpy.floor(cy / TILE_M).astype(numpy.int64), ty0, ty1)
    at_x, at_y = ix * TILE_M, iy * TILE_M
    worst = numpy.maximum.reduce([numpy.abs(boxes[:, 0] - at_x), numpy.abs(boxes[:, 2] - at_x),
                                  numpy.abs(boxes[:, 1] - at_y), numpy.abs(boxes[:, 3] - at_y)])
    out = numpy.zeros(len(boxes), dtype=bool)
    for k in numpy.flatnonzero(worst > 32767 / compact.XY_PER_M):
        if tile_anchor(*boxes[k], ix[k], iy[k], tx0, tx1, ty0, ty1) is None:
            out[k] = True
    return out


def compute_frontage(geoms, ground_data, reach=3.0):
    """A byte of bits per building: which of its four sides -- north, east, south, west, as its bounding
    box has them -- a carriageway of the street's own classes runs within `reach` metres of. The street
    tier hangs its balconies and its shopfronts only where a street is."""
    car = [ground_data.layers[c] for c in (ground.ROAD_MAJOR, ground.ROAD_SECONDARY, ground.ROAD_MINOR, ground.ROAD_SERVICE)
           if c in ground_data.layers]
    if not car:
        return numpy.zeros(len(geoms), dtype=numpy.int64)
    road = shapely.union_all(car)
    west, south, east, north = shapely.bounds(numpy.asarray(geoms, dtype=object)).T
    out = numpy.zeros(len(geoms), dtype=numpy.int64)
    # each side's own edge line, as its own batch of two-point linestrings: north, east, south, west
    for bit, (x0s, y0s, x1s, y1s) in enumerate(((west, north, east, north), (east, south, east, north),
                                                (west, south, east, south), (west, south, west, north))):
        coords = numpy.empty((len(geoms), 2, 2), dtype=numpy.float64)
        coords[:, 0, 0], coords[:, 0, 1] = x0s, y0s
        coords[:, 1, 0], coords[:, 1, 1] = x1s, y1s
        lines = shapely.linestrings(coords.reshape(-1, 2))
        near = shapely.distance(road, lines) <= reach
        out[near] |= 1 << bit
    return out


def bake(city, limit=None, log=print):
    t0 = time.time()
    work = city.work
    clears = cleared_around(city)            # discs around landmarks built by hand: nothing mapped is drawn inside them
    with open(work / "buildings.pkl", "rb") as f:
        buildings = pickle.load(f)
    grid, info = load_terrain(work / "terrain.bin")
    osm = Layers.load(work / "osm.pkl")             # the blocks (land use) say what a building is when its own tags do not
    classify(city, buildings, grid, info, land=osm.land, log=log)
    height = surface(grid, info, TILE_M / TERRAIN_CELLS)       # the ground as the app draws it: everything laid on it follows the mesh, not the DEM
    ground_data = Ground.load(work / "ground.pkl")
    # the construction sites, indexed once for the tile loop: hoardings and cranes stand where OSM says
    # landuse=construction, not where a rule guesses
    site_tree = None
    if ground_data.sites:
        from shapely.strtree import STRtree
        site_tree = STRtree(numpy.asarray(ground_data.sites, dtype=object))
    cover = load_cover(work / "landcover.npz")
    trees = numpy.load(work / "trees.npy")
    # the map ends at the region's outline; trees farther out than the island's fringe would never be seen
    region_polygon = shapely.Polygon(city.corners()).buffer(60.0)
    inside = shapely.contains_xy(region_polygon, trees["x"], trees["y"])
    trees = trees[inside]
    palette = json.loads(PALETTE.read_text(encoding="utf-8"))["colours"]
    colour_index = {name: i for i, name in enumerate(palette)}

    # 手工地标自己立的楼顶大牌（landmarks.json 里 kit 的 poster）：借品牌招牌那一套画，点抬高让整块牌
    # 立在屋顶上（brands_section 的牌子从挂点往下 7 米、往上 1.2 米）。kit 的 u、v 是地标锚点系里的米，
    # angle 是地标自己的方位角；lift 从地面算到挂点。按在 osm.brands 的末尾——下面的清场与分瓦都
    # 认这个次序，大牌的挂点也是从这段的末尾覆盖的。
    posters = []
    land = json.loads((work / "landmarks.json").read_text(encoding="utf-8"))
    for row in land["landmarks"]:
        for item in [row, *row.get("parts", [])]:
            poster = (item.get("kit") or {}).get("poster")
            if not poster:
                continue
            turn = float((item["kit"] or {}).get("angle") or 0.0)
            x, y = city.project(item["lon"], item["lat"])
            px = x + float(poster["u"]) * math.cos(turn) - float(poster["v"]) * math.sin(turn)
            py = y + float(poster["u"]) * math.sin(turn) + float(poster["v"]) * math.cos(turn)
            osm.brands.append((shapely.Point(px, py), {"brand_id": poster.get("brand", "ultraman")}))
            posters.append(float(height(numpy.array([px]), numpy.array([py]))[0]) + float(poster.get("lift", 31.2)))

    west, south, east, north = city.bounds()
    bounds = (west - MARGIN_M, south - MARGIN_M, east + MARGIN_M, north + MARGIN_M)
    # what stands mostly in open water is a boat or an echo on the water, not a building
    geoms = numpy.asarray([b["geom"] for b in buildings], dtype=object)
    afloat = in_water(geoms, ground_data.water)
    if afloat.any():
        log(f"left out {int(afloat.sum())} buildings standing in water")
        buildings = [b for b, a in zip(buildings, afloat, strict=True) if not a]
        geoms = geoms[~afloat]
    # the height data set holds about a third of its footprints twice: one record of each is kept, decided
    # among the buildings that stay (one left out as standing in water must not take its twin with it). The
    # list stays whole until the roofs have been filled in: their boxes come from one stream of random
    # numbers over the buildings in order, so one left out would move what stands on every roof after it
    repeated_pairs = []
    twice = doubles(buildings, pairs=repeated_pairs, log=log)
    tx0, tx1 = int(numpy.floor(west / TILE_M)), int(numpy.floor(east / TILE_M))
    ty0, ty1 = int(numpy.floor(south / TILE_M)), int(numpy.floor(north / TILE_M))
    nx_tiles, ny_tiles = tx1 - tx0 + 1, ty1 - ty0 + 1
    areas = shapely.area(geoms)
    centres = shapely.centroid(geoms)
    cx, cy = shapely.get_x(centres), shapely.get_y(centres)
    # what no tile of the grid can keep stands in the dissolving margin, past what a corner window can hold
    # from any tile corner of the grid (see tile_anchor): the bake leaves it out with the repeated records
    past = unholdable(geoms, cx, cy, tx0, tx1, ty0, ty1)
    if past.any():
        log(f"{int(past.sum())} left out that no tile of the grid could hold")
    gone = twice | past
    # per building: the nine property floats, then the centre, for grouping
    # flags (the ninth): what is known about the building and what was inferred; the app can show them
    flags = numpy.array([FLAG_INFERRED_HEIGHT * (b["height_source"] == "inferred") + FLAG_VILLAGE_CAP * bool(b.get("village_cap"))
                         + FLAG_DATASET_OUTLINE * (b["origin"] == "globfp") + FLAG_REPLACED_BLOCK * (b["origin"] == "osm-block") for b in buildings])
    props = numpy.array([[b["base"], b["height"], b["levels"], b["archetype"], b["roof"], colour_index[b["wall"]], colour_index[b["roof_colour"]], b["seed"], f, x, y]
                         for b, f, x, y in zip(buildings, flags, cx, cy, strict=True)], dtype=numpy.float64)
    # 街道档的三列：哪几条边临街（车行道三米内）、一层是不是铺面（按标签）、楼自己的一个花样字节
    frontage = compute_frontage(geoms, ground_data)
    ground_use = numpy.asarray([1 if (b["tags"].get("shop") or b["tags"].get("amenity") in ("restaurant", "cafe", "fast_food", "bar", "pub", "bank", "pharmacy", "fuel")
                                      or b.get("block") == "commerce")     # a mapped shopping district opens its street walls
                                else (2 if b["tags"].get("building") in ("commercial", "retail", "office") or b["tags"].get("office") else 0) for b in buildings])
    variant = numpy.asarray([(int(b["seed"]) * 37 + int(b["levels"]) * 11) % 256 for b in buildings], dtype=numpy.int64)
    cleared = flag_cleared(props, clears)
    log(f"{int(cleared.sum())} mapped buildings give way to landmarks built by hand")
    # what was left out and what was kept in its place, for the data report and for tools/tests/bake-compare.cjs

    def look(k):
        """levels, archetype, roof, wall colour, roof colour, seed and flags: what tells a record apart"""
        return [int(props[k, c]) for c in range(2, 9)]

    (work / "repeated-outlines.json").write_text(json.dumps({"leftOut": [look(a) for a, b in repeated_pairs], "kept": [look(b) for a, b in repeated_pairs]}))

    # what stands on the flat roofs: not buildings, drawn like them, in a section of their own so that the
    # app can leave them out until they are more than a pixel. Made over every record, kept or not (see above)
    roof_geoms, roof_rows = rooftop_props(geoms, props, colour_index)
    repeated = int(twice.sum())
    if repeated or past.any():
        on_kept = ~gone[roof_rows[:, 11].astype(numpy.int64)]
        roof_geoms, roof_rows = roof_geoms[on_kept], roof_rows[on_kept]
        buildings = [b for b, t in zip(buildings, gone, strict=True) if not t]
        geoms, areas, cx, cy, flags, props, cleared = geoms[~gone], areas[~gone], cx[~gone], cy[~gone], flags[~gone], props[~gone], cleared[~gone]
        frontage, ground_use, variant = frontage[~gone], ground_use[~gone], variant[~gone]
    live = props[~cleared]             # what is drawn, for the overview tier
    live_areas = areas[~cleared]

    # which tile keeps each building: the tile its centre falls in, clamped to the grid (buildings of the
    # margin, outside the tiles, are kept by the edge tile the clamp picks). A corner is held relative to
    # that tile's corner in a 16-bit integer, so the giants and the margin buildings piled against the grid's
    # edge can reach past it (see tile_anchor); those few are kept from a neighbouring tile of the grid whose
    # corner holds them. A centre moved onto its keeper tile's middle is only to place it there -- the props'
    # centre is still the building's own
    gx, gy = cx, cy
    boxes = shapely.bounds(geoms)
    ix = numpy.clip(numpy.floor(cx / TILE_M).astype(numpy.int64), tx0, tx1)
    iy = numpy.clip(numpy.floor(cy / TILE_M).astype(numpy.int64), ty0, ty1)
    at_x, at_y = ix * TILE_M, iy * TILE_M
    over = numpy.flatnonzero(numpy.maximum.reduce([
        numpy.abs(boxes[:, 0] - at_x), numpy.abs(boxes[:, 2] - at_x),
        numpy.abs(boxes[:, 1] - at_y), numpy.abs(boxes[:, 3] - at_y)]) > 32767 / compact.XY_PER_M)
    for k in over:
        anchor = tile_anchor(*boxes[k], ix[k], iy[k], tx0, tx1, ty0, ty1)
        if anchor is None:                                # cannot happen: the unholdable ones went out above
            continue
        if gx is cx:
            gx, gy = cx.copy(), cy.copy()
        gx[k], gy[k] = anchor[0] * TILE_M + TILE_M / 2, anchor[1] * TILE_M + TILE_M / 2
    if over.size:
        log(f"{over.size} building{'s' if over.size != 1 else ''} kept from a tile whose corner holds them")
    by_tile, tile_starts = group_by_tile(gx, gy, tx0, ty0, nx_tiles, ny_tiles)
    tree_tile, tree_starts = group_by_tile(trees["x"].astype(float), trees["y"].astype(float), tx0, ty0, nx_tiles, ny_tiles)

    # the lines things move along, each belonging to the tile that holds its middle
    routes = city.curated("routes.json")                 # a city with a lake may have routes across it for its own boats
    lake_routes = json.loads(routes.read_text(encoding="utf-8"))["routes"] if routes else []
    moving = collect_paths(ground_data, osm, city, height, lake_routes, log=log)
    # a bridge built by hand carries its own deck: the mapped one, and the lines along it, give way
    ground_data.set_decks([deck for deck in ground_data.decks if not within(deck[2].interpolate(0.5, normalized=True).x, deck[2].interpolate(0.5, normalized=True).y, clears)])
    moving = [line for line in moving if not within(line[0].interpolate(0.5, normalized=True).x, line[0].interpolate(0.5, normalized=True).y, clears)]
    path_tile, path_starts = group_lines_by_tile(moving, tx0, ty0, nx_tiles, ny_tiles)

    # named places, by tile
    places = {}
    for geom, tags in osm.places:
        name = tags.get("name")
        if not name:
            continue
        at = geom if geom.geom_type == "Point" else geom.representative_point()
        tx, ty = tile_index(at.x, at.y)
        places.setdefault((tx, ty), []).append([name, tags.get("kind_key"), tags.get("kind"), round(at.x, 1), round(at.y, 1)])

    # the chain-brand shops, by tile (brands.py): a signboard of the brand's own colour stands at each. A
    # shop of the margin that the clamped edge tile's 16-bit corner cannot hold is left out: it stands in
    # the dissolving edge, where nothing is drawn
    brand_x = numpy.asarray([geom.x for geom, tags in osm.brands])
    brand_y = numpy.asarray([geom.y for geom, tags in osm.brands])
    btx = numpy.clip(numpy.floor(brand_x / TILE_M).astype(numpy.int64), tx0, tx0 + nx_tiles - 1)
    bty = numpy.clip(numpy.floor(brand_y / TILE_M).astype(numpy.int64), ty0, ty0 + ny_tiles - 1)
    holdable = (numpy.abs(brand_x - btx * TILE_M) <= 32767 / compact.XY_PER_M) & (numpy.abs(brand_y - bty * TILE_M) <= 32767 / compact.XY_PER_M)
    if not holdable.all():
        osm.brands = [shop for shop, keep in zip(osm.brands, holdable, strict=True) if keep]
        brand_x, brand_y = brand_x[holdable], brand_y[holdable]
        log(f"{int((~holdable).sum())} brand shops left out that no tile could hold")
    # each sign hangs on its own building: the nearest one's roofline, or ten metres up where the map has
    # no building for it (a stand by the road)
    brand_tree = shapely.STRtree(geoms)
    idx, dist = brand_tree.query_nearest(shapely.points(brand_x, brand_y), max_distance=30.0)
    hit = idx < len(geoms)                       # 30 米内没有楼的点，shapely 以越界哨兵应答
    brand_top = numpy.full(len(brand_x), numpy.nan)
    brand_top[idx[hit]] = props[idx[hit], 0] + props[idx[hit], 1]
    brand_z = numpy.where(numpy.isnan(brand_top), height(brand_x, brand_y) + 10.0, brand_top)
    if posters:                                  # 大牌立在屋顶上：挂点自己带来，不认最近楼的檐口线
        brand_z[len(brand_z) - len(posters):] = numpy.asarray(posters, float)
    brand_tile, brand_starts = group_by_tile(brand_x, brand_y, tx0, ty0, nx_tiles, ny_tiles)
    log(f"brand shops: {len(osm.brands)}")

    # ---- the overview package ----
    city.baked.mkdir(parents=True, exist_ok=True)
    lcv, urb = overview_rasters(city, live, live_areas, ground_data, cover, bounds, height)

    roof_tile, roof_starts = group_by_tile(roof_rows[:, 9], roof_rows[:, 10], tx0, ty0, nx_tiles, ny_tiles)
    # 瓦片带的楼属性：九个旧的，加上临街面、一层用途、花样字节
    section_props = numpy.column_stack([props[:, :9], frontage, ground_use, variant])
    facade_rows = facade_boxes(geoms, section_props, ground_data, colour_index)
    log(f"facade boxes: {len(facade_rows)}")
    if len(facade_rows):
        fx = numpy.clip(numpy.floor(facade_rows[:, 0] / TILE_M).astype(numpy.int64), tx0, tx0 + nx_tiles - 1) - tx0
        fy = numpy.clip(numpy.floor(facade_rows[:, 1] / TILE_M).astype(numpy.int64), ty0, ty0 + ny_tiles - 1) - ty0
        fkey = fx * ny_tiles + fy
        forder = numpy.argsort(fkey, kind="stable")
        facade_rows = facade_rows[forder]
        facade_key = fkey[forder]
        facade_starts = numpy.searchsorted(facade_key, numpy.arange(nx_tiles * ny_tiles + 1))
    else:
        facade_starts = numpy.zeros(nx_tiles * ny_tiles + 1, dtype=numpy.int64)
    # the street furniture the map has real points for, by tile; a node of the margin that no tile's 16-bit
    # corner can hold is left out (it stands past what a tile can name, as the brands' shops do)
    node_x = numpy.asarray([point.x for point, *_ in osm.furniture], dtype=numpy.float64) if osm.furniture else numpy.zeros(0)
    node_y = numpy.asarray([point.y for point, *_ in osm.furniture], dtype=numpy.float64) if osm.furniture else numpy.zeros(0)
    ntx = numpy.clip(numpy.floor(node_x / TILE_M).astype(numpy.int64), tx0, tx0 + nx_tiles - 1)
    nty = numpy.clip(numpy.floor(node_y / TILE_M).astype(numpy.int64), ty0, ty0 + ny_tiles - 1)
    holdable = (numpy.abs(node_x - ntx * TILE_M) <= 32767 / compact.XY_PER_M) & (numpy.abs(node_y - nty * TILE_M) <= 32767 / compact.XY_PER_M)
    if not holdable.all():
        osm.furniture = [item for item, keep in zip(osm.furniture, holdable, strict=True) if keep]
        node_x, node_y = node_x[holdable], node_y[holdable]
        log(f"{int((~holdable).sum())} furniture nodes left out that no tile could hold")
    node_tile, node_starts = group_by_tile(node_x, node_y, tx0, ty0, nx_tiles, ny_tiles)
    log(f"furniture nodes: {len(osm.furniture)}")
    real = len(props)
    log(f"rooftop props: {len(roof_rows)}")
    (city.baked / "overview.bin").write_bytes(container([
        (b"GRID", coarse_grid_section(city, grid, info)),
        (b"MASS", massing_section(live, 0.0, 0.0)),
        (b"LCV", lcv),
        (b"URB", urb),
        (b"RIBA", ribbon_section(overview_lines(osm, ground_data))),
    ]))
    log(f"overview.bin {(city.baked / 'overview.bin').stat().st_size / 1048576:.1f} MB")

    # ---- the tiles ----
    out_dir = city.baked / "tiles" / "b"
    out_dir.mkdir(parents=True, exist_ok=True)
    for f in out_dir.glob("*.bin"):
        f.unlink()
    totals = {"vertices": 0, "ground_triangles": 0}
    made = 0
    for tx in range(nx_tiles):
        for ty in range(ny_tiles):
            if limit is not None and made >= limit:
                break
            k = tx * ny_tiles + ty
            sl = by_tile[tile_starts[k]:tile_starts[k + 1]]
            x0, y0 = tile_origin(tx + tx0, ty + ty0)
            sections = [(b"TERR", terrain_section(x0, y0, grid, info)), (b"BASE", base_section(city, x0, y0, cover))]
            if len(sl):
                section = buildings_section(geoms[sl], section_props[sl], x0, y0)
                totals["vertices"] += struct.unpack_from("<I", section, 4)[0]
                sections.append((b"BLDB", section))
            ground_parts = [mesh(ground_data, classes, x0, y0, height, reclassify=lambda x, y, cls: reclassify_ground(city, x, y, cls))
                            for classes in (WATER_CLASSES, ROAD_CLASSES + (RAIL,), LAND_CLASSES)]
            deck = deck_mesh(ground_data, x0, y0, height)
            # the kerb: a vertical face along the carriageway where a pavement stands beside it
            kerb_v, kerb_i = kerb_mesh(ground_data, x0, y0, height)
            if len(kerb_v):
                road_v, road_i = ground_parts[1]
                ground_parts[1] = (numpy.concatenate([road_v, kerb_v]), numpy.concatenate([road_i, kerb_i + len(road_v)]))
            for sid, (vertices, indices) in zip((b"WATR", b"ROAD", b"LAND", b"DECK"), (*ground_parts, deck), strict=True):
                if len(indices):
                    sections.append((sid, mesh_section(vertices, indices, sid == b"DECK")))
                    totals["ground_triangles"] += len(indices) // 3
            trees_here = trees[tree_tile[tree_starts[k]:tree_starts[k + 1]]]
            if len(trees_here):
                sections.append((b"TREE", tree_data.section(trees_here, x0, y0)))
            here_b = brand_tile[brand_starts[k]:brand_starts[k + 1]]
            if len(here_b):
                sections.append((b"BRND", brands_section([osm.brands[j] for j in here_b], brand_z[here_b], x0, y0, colour_index)))
            if (tx + tx0, ty + ty0) in places:
                sections.append((b"PLCE", json.dumps(places[(tx + tx0, ty + ty0)], ensure_ascii=False).encode("utf-8")))
            here = path_tile[path_starts[k]:path_starts[k + 1]]
            if len(here):
                sections.append((b"PATH", paths_section([moving[j] for j in here], x0, y0, height)))
            roof_here = roof_tile[roof_starts[k]:roof_starts[k + 1]]
            if len(roof_here):
                sections.append((b"ROOF", roof_boxes_section(roof_geoms[roof_here], roof_rows[roof_here], x0, y0)))
            facade_here = facade_rows[facade_starts[k]:facade_starts[k + 1]]
            if len(facade_here):
                sections.append((b"FCLD", facade_section(facade_here, x0, y0)))
            node_here = node_tile[node_starts[k]:node_starts[k + 1]]
            if len(node_here):
                sections.append((b"NODE", nodes_section([osm.furniture[j] for j in node_here], x0, y0)))
            if site_tree is not None:
                # 工地：烘焙记下的 landuse=construction 地块，页面在它们四周围挡、当中立塔吊
                query = shapely.box(x0 - 20, y0 - 20, x0 + TILE_M + 20, y0 + TILE_M + 20)
                sites_here = [ground_data.sites[m] for m in site_tree.query(query, predicate="intersects")]
                if sites_here:
                    sections.append((b"SITE", sites_section(sites_here, x0, y0)))
            sections.append((b"META", json.dumps({"x0": x0, "y0": y0, "buildings": len(sl), "rooftop": len(roof_here),
                                                  "trees": len(trees_here), "facades": len(facade_here), "nodes": len(node_here)}).encode("utf-8")))
            (out_dir / f"{tx}_{ty}.bin").write_bytes(container(sections))
            made += 1
        if limit is not None and made >= limit:
            break

    index = {
        "tileSize": TILE_M, "ix0": tx0, "iy0": ty0, "format": FORMAT, "nx": nx_tiles, "ny": ny_tiles, "tilesBaked": made,
        "palette": list(palette), "brandMarks": list(brands.TABLE), "origin": [city.origin_e, city.origin_n], "epsg": city.epsg, "bounds": [west, south, east, north],
        "coarseTolerance": 1.5,
        "buildings": real, "leftOutOfWater": int(afloat.sum()), "repeatedOutlines": repeated, "rooftopProps": len(roof_rows),
        "facadeBoxes": len(facade_rows), "furnitureNodes": len(osm.furniture),
        "poiCategories": [{"label": label, "colour": colour} for _name, (num, label, colour) in sorted(POI_CATEGORIES.items(), key=lambda item: item[1][0])],
        "frontageBuildings": int((frontage != 0).sum()), "groundFloorShops": int((ground_use == 1).sum()),
        "streetKinds": {"commercial": sum(1 for _, _, _, _, k in moving if k == 1), "oldStreet": sum(1 for _, _, _, _, k in moving if k == 2),
                        "tourist": sum(1 for _, _, _, _, k in moving if k == 3)},
        "inferredHeights": int((flags & FLAG_INFERRED_HEIGHT != 0).sum()), "villageCaps": int((flags & FLAG_VILLAGE_CAP != 0).sum()),
        "datasetOutlines": int((flags & FLAG_DATASET_OUTLINE != 0).sum()), "replacedBlocks": int((flags & FLAG_REPLACED_BLOCK != 0).sum()),
        "flags": {"rooftop": 1, "inferredHeight": 2, "villageCap": 4, "datasetOutline": 8, "replacedBlock": 16, "cleared": 32},
        "clearedForLandmarks": int(cleared.sum()),
        "island": city.shape(),
        "groundClasses": {str(cls): {"colour": GROUND_COLOURS[cls], "lift": LIFT[cls]} for cls in GROUND_COLOURS},
        "treeCell": tree_data.CELL_M,
        "treeSpecies": {str(s): {"name": n, "crown": list(tree_data.CROWN_RADIUS_M[s])} for s, n in tree_data.SPECIES_NAMES.items()},
        "treeKinds": {str(k): n for k, n in tree_data.KIND_NAMES.items()},
    }
    (city.baked / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    size = sum(f.stat().st_size for f in out_dir.glob("*.bin"))
    log(f"baked {made} tiles: {real} buildings (+{len(roof_rows)} rooftop props), {totals['vertices']} building vertices, {totals['ground_triangles']} ground triangles, "
        f"{len(trees)} trees, {size / 1048576:.0f} MB, {time.time() - t0:.0f} s")


if __name__ == "__main__":
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None
    bake(of(["pixelcity.scene", *sys.argv[1:2]]), limit)
