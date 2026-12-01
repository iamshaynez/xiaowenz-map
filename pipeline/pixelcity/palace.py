"""The plan of the Forbidden City and the Tiananmen Square, measured from the map.

The map has the whole palace — every hall, the walls, the gardens, even the 金水河 — and the square's
buildings besides; what it does not have is their manner: red walls under gold tiles, a wall that is a
city wall, a gate whose towers sit in a U. So the palace and the square are rebuilt by hand, but nothing
about them is typed from memory: this module measures the mapped walls' rectangle (the Ming surveyors
stood them a degree and a half off the map's north), reads the footprint of every hall inside, and hands
the model a plan — the walls with their gates, the great halls on their real spots, every lesser hall as
the map drew it, the paved courts between them. The city's landmarks.json only says `gen: palace` (or
`gen: square`) on the landmark; everything below is looked up in the map.

Nothing here is drawn: drawing is the app's model (app/src/landmarks/models.js), which reads the plan
out of the kit.

Usage: imported by pixelcity.landmarks (a landmark with `gen` gets its plan when the table is stood on the map).
"""
import math

import numpy
import shapely

MINOR_HALL_MIN_M2 = 55.0        # a footprint smaller than this is a hut; the plan leaves it out
COURT_CELL_M = 32.0             # the paved courts are decomposed on squares of this side
COURT_MIN_M2 = 90.0             # a paving slab smaller than this is a sliver; dropped
WALL_THICKNESS_M = 9.0          # the walls are ten metres at the top of them (the record's); the map's say nine
MODERN_HUTS = ("安检", "警务", "派出所", "消防", "售票", "厕所", "卫生间", "便利店", "库房", "机房")
GATE_PLATFORM_M = {"午门": 128.0, "神武门": 46.0, "东华门": 42.0, "西华门": 42.0}   # the platforms' width across the wall (the record's)
# the bronze vessels the map itself marks (tourism=artwork nodes inside the walls): the pair at the 太和门
# front are its lions, the rest are vats and creatures standing where the map says. Their kind follows the
# nearest structure: in front of a gate a lion, elsewhere a vat
DECOR_NODE_NAMES = ()           # matched by tag (tourism=artwork), not by name


# the great structures the model draws by hand, at the measures the map gives them (and heights the
# record gives: 太和殿 26.92 m on a terrace 8.13 m high; the court gates lower by manner)
MAJORS = ("午门", "神武门", "东华门", "西华门", "太和门", "太和殿", "中和殿", "保和殿",
          "乾清门", "乾清宫", "交泰殿", "坤宁宫", "钦安殿", "万春亭", "千秋亭", "澄瑞亭", "浮碧亭")
# the round pavilions of the 御花园: drawn as circles, not halls
ROUND_PAVILIONS = ("万春亭", "千秋亭", "澄瑞亭", "浮碧亭")


def feature(osm, layer, name, wanted=None):
    """The largest mapped thing called `name` (the landmarks module's own lookup, reused here)."""
    from .landmarks import find
    return find(osm, layer, name, wanted)


def frame(geom):
    """The oriented rectangle of a mapped polygon: -> (centre, angle, local corners). `angle` is the bearing
    of the rectangle's long side, aimed north, radians CCW from the map's x axis; the corners are (u, v)
    in the frame about the centre: u along the long side (north), v across (positive v to the west)."""
    if geom.geom_type == "MultiPolygon":
        geom = max(geom.geoms, key=lambda p: p.area)
    shell = shapely.Polygon(geom.exterior) if hasattr(geom, "exterior") else geom
    centre = geom.centroid
    rect = shell.minimum_rotated_rectangle
    cs = numpy.asarray(rect.exterior.coords)
    edges = cs[1:] - cs[:-1]
    lengths = numpy.hypot(edges[:, 0], edges[:, 1])
    angle = math.atan2(edges[int(numpy.argmax(lengths))][1], edges[int(numpy.argmax(lengths))][0])
    if math.sin(angle) < 0:
        angle += math.pi                     # aim +u northward
    ca, sa = math.cos(-angle), math.sin(-angle)
    corners = numpy.asarray([[(x - centre.x) * ca - (y - centre.y) * sa, (x - centre.x) * sa + (y - centre.y) * ca] for x, y in cs[:-1]])
    return centre, angle, corners


def local_bounds(geom, centre, angle):
    """The footprint in palace-local coordinates: (u0, u1, v0, v1), u north along the walls."""
    ca, sa = math.cos(-angle), math.sin(-angle)
    if geom.geom_type == "MultiPolygon":
        geom = max(geom.geoms, key=lambda p: p.area)
    pts = numpy.asarray(geom.exterior.coords) if geom.geom_type == "Polygon" else numpy.asarray(geom.coords)
    u = (pts[:, 0] - centre.x) * ca - (pts[:, 1] - centre.y) * sa
    v = (pts[:, 0] - centre.x) * sa + (pts[:, 1] - centre.y) * ca
    return float(u.min()), float(u.max()), float(v.min()), float(v.max())


def local_point(p, centre, angle):
    """A world point in palace-local coordinates: (u, v)."""
    ca, sa = math.cos(-angle), math.sin(-angle)
    return ((p.x - centre.x) * ca - (p.y - centre.y) * sa, (p.x - centre.x) * sa + (p.y - centre.y) * ca)


def to_lonlat(c, corners_uv, centre, angle):
    """Local (u, v) corners back to longitude and latitude, for the clearPoly the bake reads."""
    ca, sa = math.cos(angle), math.sin(angle)
    out = []
    for u, v in corners_uv:
        x = centre.x + u * ca - v * sa
        y = centre.y + u * sa + v * ca
        lon, lat = c.unproject(x, y)
        out.append([round(float(lon), 7), round(float(lat), 7)])
    return out


def plan_palace(c, osm, row, said, log=print):
    """Measure the Forbidden City off the map into the kit's plan, and fix the parts that stand outside the
    walls (天安门, 端门) to the walls' own bearing."""
    geom = feature(osm, said["layer"], said["name"], said.get("tag"))
    centre, angle, corners = frame(geom)
    u0, u1 = float(corners[:, 0].min()), float(corners[:, 0].max())
    v0, v1 = float(corners[:, 1].min()), float(corners[:, 1].max())

    # the walls' own lines, from the pieces the map names 城墙: a piece long across stands on the north or
    # south wall (u grows north), one long along on the east or west wall (v grows west)
    ns_lines, ew_lines = [], []
    for g, t in osm.buildings:
        if not str(t.get("name", "")).startswith("城墙") or g.geom_type != "Polygon":
            continue
        bu0, bu1, bv0, bv1 = local_bounds(g, centre, angle)
        if (bv1 - bv0) > (bu1 - bu0):
            ns_lines.append(((bu0 + bu1) / 2, (bv0 + bv1) / 2))
        elif (bu1 - bu0) > 60:
            ew_lines.append(((bu0 + bu1) / 2, (bv0 + bv1) / 2))
    def median(values, fallback):
        got = sorted(values)
        return got[len(got) // 2] if got else fallback
    north = median([u for u, v in ns_lines if u > 0], u1 - WALL_THICKNESS_M / 2)
    south = median([u for u, v in ns_lines if u < 0], u0 + 82.0)
    west = median([v for u, v in ew_lines if v > 0], v1 - WALL_THICKNESS_M / 2)
    east = median([v for u, v in ew_lines if v < 0], v0 + WALL_THICKNESS_M / 2)

    rect = shapely.Polygon([(centre.x + u * math.cos(angle) - v * math.sin(angle),
                             centre.y + u * math.sin(angle) + v * math.cos(angle))
                            for u, v in corners])

    # the axis: the middle line of the great halls (a metre or two off the rectangle's own middle, the map
    # being what it is)
    axis_vs = []
    for name in ("午门", "太和殿", "乾清宫", "坤宁宫"):
        hits = [(g, t) for g, t in osm.buildings if t.get("name") == name]
        if hits:
            gv0, gv1 = local_bounds(max(hits, key=lambda p: p[0].area)[0], centre, angle)[2:]
            axis_vs.append((gv0 + gv1) / 2)
    axis_v = sum(axis_vs) / len(axis_vs) if axis_vs else (v0 + v1) / 2

    # every hall inside the walls, exactly where the map has it
    halls, pavilions = [], []
    major_bounds = {}
    for name in MAJORS:
        hits = [(g, t) for g, t in osm.buildings if t.get("name") == name]
        if not hits:
            continue
        g = max((g for g, t in hits), key=lambda p: p.area)
        bu0, bu1, bv0, bv1 = local_bounds(g, centre, angle)
        major_bounds[name] = [round(bu0, 1), round(bu1, 1), round(bv0, 1), round(bv1, 1)]
        if name in ROUND_PAVILIONS:
            pavilions.append({"title": name, "u": round((bu0 + bu1) / 2, 1), "v": round((bv0 + bv1) / 2, 1),
                              "r": round(max(bu1 - bu0, bv1 - bv0) / 2, 1)})
    majors = shapely.union_all([shapely.box(b[0], b[2], b[1], b[3]) for b in major_bounds.values()]) \
        if major_bounds else shapely.Polygon()

    # the four gates stand on the walls: 午门 on the south wall's own line, 神武门 on the north, and the
    # side gates on the east and west walls where their footprints say (u along the walls)
    gates = [{"title": "午门", "kind": "wumen", "u": round(float(south), 1), "v": round(float(axis_v), 1),
              "across": GATE_PLATFORM_M["午门"]},
             {"title": "神武门", "kind": "gate", "double": True, "u": round(float(north), 1),
              "v": round(float(axis_v), 1), "across": GATE_PLATFORM_M["神武门"]}]
    for title, line in (("东华门", east), ("西华门", west)):
        b = major_bounds.get(title)
        gates.append({"title": title, "kind": "gate",
                      "u": round((b[0] + b[1]) / 2, 1) if b else round(u0 + 350, 1),
                      "v": round(float(line), 1), "across": GATE_PLATFORM_M[title]})

    # the decorations. The map itself marks some (tourism=artwork nodes inside the walls: the bronze lions
    # at the 太和门 front, vats and creatures standing in the courts) — those stand at the map's own points.
    # The ones the map leaves out stand by measured bounds and the manner of the palace: vats in rows along
    # the flanks of the great courts, the creatures and the sundial and the grain measure at 太和殿's
    # terrace front. Nothing is hand-typed.
    decor = []
    for g, t in osm.places:
        if t.get("tourism") != "artwork" or not rect.intersects(g):
            continue
        p = g if g.geom_type == "Point" else g.centroid
        u, v = local_point(p, centre, angle)
        decor.append(["lion" if u < -250 else "vat", round(u, 1), round(v, 1)])
    tj, tm, qqm, qqg, kn, bh = (major_bounds.get(n) for n in ("太和殿", "太和门", "乾清门", "乾清宫", "坤宁宫", "保和殿"))
    if tj:
        for side in (-1, 1):                               # the bronze creature pair at the terrace front
            decor.append(["creature", round(tj[0] + 8.0, 1), round(tj[3] / 2 * 0.59 * side, 1)])
            decor.append(["dial", round(tj[0] + 4.0, 1), round((tj[3] / 2 + 4.0) * side, 1)])
        if tm:
            v = round(tj[3] / 2 + 12.0, 1)                 # vats in rows along the 太和殿广场's flanks
            u = tm[1] + 14.0
            while u < tj[0] - 14.0:
                for side in (-1, 1):
                    decor.append(["vat", round(u, 1), round(v * side, 1)])
                u += 14.0
    if qqm and bh:
        u = bh[1] + 14.0                                   # rows along the 乾清门 courtyard
        while u < qqm[0] - 12.0:
            for side in (-1, 1):
                decor.append(["vat", round(u, 1), round((qqm[3] / 2 + 8.0) * side, 1)])
            u += 12.0
    if qqg and kn:
        u = qqg[1] + 12.0                                  # rows in the 后三宫's own court
        while u < kn[0] - 12.0:
            for side in (-1, 1):
                decor.append(["vat", round(u, 1), round((qqg[3] / 2 - 4.0) * side, 1)])
            u += 14.0
    screen = None
    for g, t in osm.places:
        if t.get("name") == "九龙壁" and rect.buffer(2).intersects(g):
            u, v = local_point(g if g.geom_type == "Point" else g.centroid, centre, angle)
            screen = {"u": round(u, 1), "v": round(v, 1), "length": 29.4, "height": 3.5}   # the record's own
            break
    # the five bridges of the 内金水桥, each its own mapped polygon in the places layer
    bridges = []
    for g, t in osm.places:
        if t.get("name") == "内金水桥" and rect.intersects(g) and g.geom_type != "Point":
            bu0, bu1, bv0, bv1 = local_bounds(g, centre, angle)
            bridges.append([round(bu0, 1), round(bu1, 1), round(bv0, 1), round(bv1, 1)])


    for g, t in osm.buildings:
        name = str(t.get("name", ""))
        if not rect.buffer(-1.0).intersects(g) or g.area < MINOR_HALL_MIN_M2:
            continue
        bu0, bu1, bv0, bv1 = local_bounds(g, centre, angle)
        gu, gv = (bu0 + bu1) / 2, (bv0 + bv1) / 2
        w, d = bu1 - bu0, bv1 - bv0
        if name.startswith("城墙") or name in MAJORS or any(k in name for k in MODERN_HUTS):
            continue
        if majors.buffer(3.0).contains(shapely.points(gu, gv)):
            continue                                    # a porch of one of the great ones
        thin = min(w, d) < 5.5 and max(w, d) > 25
        if "墙" in name or thin:
            halls.append([round(gu, 1), round(gv, 1), round(w, 1), round(d, 1), 4.4, "gallery"])
        else:
            # the height: the map's own where it has one, else by the footprint's size and its name
            try:
                h = min(16.0, max(5.0, float(t.get("height") or 0)))
            except ValueError:
                h = 0
            if not h:
                h = 12.5 if name.endswith(("阁", "楼")) else (11.0 if g.area >= 900 else (9.5 if g.area >= 380 else 8.0))
            halls.append([round(gu, 1), round(gv, 1), round(w, 1), round(d, 1), round(h, 1), "hall"])

    # the courts between them: the walls' rectangle less the 金水河 and the gardens, cut into slabs the
    # model can draw (the gardens and the river stay what the map draws them as)
    water = shapely.union_all([g for g, t in osm.water if rect.intersects(g)])
    gardens = shapely.union_all([g for g, t in osm.land
                                 if t.get("leisure") in ("garden", "park") and rect.buffer(-5).intersects(g)])
    courts = decompose(rect.buffer(-1.0).difference(water.buffer(4.0)).difference(gardens.buffer(1.0)),
                       centre, angle)

    # the ground the kit replaces: the walls' rectangle plus a margin, reaching south far enough to cover
    # the map's own 午门 outline (which the model redraws to the record's measures)
    sFace, nFace = south - WALL_THICKNESS_M / 2, north + WALL_THICKNESS_M / 2
    wFace, eFace = west + WALL_THICKNESS_M / 2, east - WALL_THICKNESS_M / 2
    band = u0 - 8.0                                      # how far south the map's own 午门 reaches
    edge = [(band, -120.0), (band, 120.0), (sFace, 120.0), (sFace, wFace + 12.0), (nFace, wFace + 12.0),
            (nFace, eFace - 12.0), (sFace, eFace - 12.0), (sFace, -120.0)]
    clear_poly = to_lonlat(c, edge, centre, angle)

    row["kit"]["plan"] = {
        "angle": round(float(angle), 5),
        "size": [round(u1 - u0, 1), round(v1 - v0, 1)],
        "walls": {"north": round(float(north), 1), "south": round(float(south), 1), "west": round(float(west), 1),
                  "east": round(float(east), 1), "thickness": WALL_THICKNESS_M},
        "axis": round(float(axis_v), 1),
        "gates": gates,
        "majors": major_bounds,
        "pavilions": pavilions,
        "halls": halls,
        "courts": courts,
        "decor": decor,
        "screen": screen,
        "bridges": bridges,
        "clearPoly": clear_poly,
    }
    row["clearPoly"] = clear_poly                    # nothing mapped is drawn inside: the kit redraws it all
    if "clear" in row:
        del row["clear"]                             # the old clear disc would reach past the walls
    log(f"palace plan: walls {u1 - u0:.0f} x {v1 - v0:.0f} m at {math.degrees(angle):.2f} deg, {len(halls)} lesser halls, "
        f"{len(courts)} court slabs, {len(pavilions)} pavilions")

    # the gates of the axis that stand outside the walls: 端门 and 天安门 stand to the walls' own bearing,
    # and 天安门 is drawn to the record (34.7 m in all, the platform 14.6 m with five arches) at the map's
    # own width, with the 华表 where the map has them
    for said_sub in said.get("parts", []):
        if said_sub.get("genAxis"):
            said_sub["angle"] = round(float(angle), 5)
        if said_sub.get("title") in ("天安门", "端门") and said_sub.get("kit", {}).get("model") == "gateTower":
            g = feature(osm, said_sub["layer"], said_sub["name"], said_sub.get("tag"))
            gc = g.centroid
            bu0, bu1, bv0, bv1 = local_bounds(g, gc, angle)     # in the walls' own frame, like the part stands
            small = said_sub["title"] == "端门"
            said_sub["kit"].update(width=round(bv1 - bv0, 1), depth=round(bu1 - bu0, 1),
                                   wallH=12.0 if small else 14.6, towerH=28.0 if small else 34.7)
            if not small:                                  # the stone lion pairs, flanking the central arches
                w2, d2 = (bv1 - bv0) / 2, (bu1 - bu0) / 2
                said_sub["kit"]["lions"] = [[round(x, 1), round(y, 1)] for x in (d2 + 8.0, -(d2 + 8.0))
                                            for y in (w2 * 0.38, -w2 * 0.38)]
            huabiao = []
            for hg, ht in osm.places:
                if ht.get("name") == "华表" and hg.centroid.distance(gc) < 150:
                    hu0, hu1, hv0, hv1 = local_bounds(hg, gc, angle)
                    huabiao.append([round((hu0 + hu1) / 2, 1), round((hv0 + hv1) / 2, 1)])
            if huabiao and not small:
                said_sub["kit"]["huabiao"] = huabiao[:4]
            edge = [(bu0 - 10.0, bv0 - 12.0), (bu1 + 10.0, bv0 - 12.0), (bu1 + 10.0, bv1 + 12.0), (bu0 - 10.0, bv1 + 12.0)]
            said_sub["clearPoly"] = to_lonlat(c, edge, gc, angle)
            said_sub.pop("clear", None)


def plan_square(c, osm, row, said, log=print):
    """The square's buildings: each part stands at the map's own spot and bearing, its platform measured
    from the footprint and its height from the record."""
    geom = feature(osm, said["layer"], said["name"], said.get("tag"))
    centre, angle, corners = frame(geom)
    axis = round(float(angle), 5)
    # the record's heights and the shape each kit is to show; a part the map has none of (the flagpole of
    # an older extract) stays a place to fly to
    SPECS = {
        "人民英雄纪念碑": {"kit": {"model": "heroMonument", "height": 37.94}, "margin": 8.0},
        "毛主席纪念堂": {"kit": {"model": "colonnadeHall", "height": 33.6, "body": 105.5, "porch": "all",
                            "roofBand": "gold", "groups": "flanks"}, "margin": 10.0},
        "人民大会堂": {"kit": {"model": "congressHall", "height": 46.5}, "margin": 10.0},
        "中国国家博物馆": {"kit": {"model": "colonnadeHall", "height": 42.5, "porch": "west", "roofBand": "cream"},
                      "margin": 10.0},
        "正阳门": {"kit": {"model": "cityGate", "platformH": 13.2, "height": 42.0}, "margin": 8.0},
        "正阳门箭楼": {"kit": {"model": "arrowTower", "platformH": 12.0, "height": 38.0}, "margin": 8.0},
        "天安门广场旗杆": {"kit": {"model": "flagpole", "height": 22.5}, "margin": 4.0},
        "孙中山像": {"kit": {"model": "statueFigure", "height": 6.5}, "margin": 5.0},
    }
    patched = 0
    for said_sub in said.get("parts", []):
        spec = SPECS.get(said_sub.get("title"))
        if not spec:
            continue
        try:
            g = feature(osm, said_sub["layer"], said_sub["name"], said_sub.get("tag"))
        except SystemExit as e:
            log(f"square part {said_sub.get('title')} not found, left as it was: {e}")
            continue
        said_sub["angle"] = axis
        said_sub["kit"] = dict(spec["kit"])
        gc = g.centroid if g.geom_type != "MultiPolygon" else g.representative_point()
        if g.geom_type == "Point":
            said_sub["kit"]["width"] = 0.8
            span = spec["margin"]
            corners_ll = [[round(v, 7) for v in c.unproject(gc.x + dx, gc.y + dy)]
                          for dx, dy in [(-span, -span), (span, -span), (span, span), (-span, span)]]
        else:
            gu0, gu1, gv0, gv1 = local_bounds(g, gc, angle)
            said_sub["kit"]["width"] = round(gv1 - gv0, 1)
            said_sub["kit"]["depth"] = round(gu1 - gu0, 1)
            if said_sub.get("title") == "正阳门":
                across = min(gv1 - gv0, 62.0)              # what the model clamps the platform to
                said_sub["kit"]["lions"] = [[round(-(gu1 - gu0) / 2 - 10.0, 1), round((across / 2 + 8.0) * s, 1)]
                                            for s in (-1, 1)]          # the stone pair at its south front
            if said_sub.get("title") == "毛主席纪念堂":
                du = spec["kit"]["body"]
                said_sub["kit"]["groups"] = [[round((du / 2 + 16.0) * s, 1), round(26.0 * t, 1)]
                                             for s in (-1, 1) for t in (-1, 1)]    # the four sculpture groups
            m = spec["margin"]
            edge = [(gu0 - m, gv0 - m), (gu1 + m, gv0 - m), (gu1 + m, gv1 + m), (gu0 - m, gv1 + m)]
            corners_ll = to_lonlat(c, edge, gc, angle)
        said_sub["clearPoly"] = corners_ll
        patched += 1
    log(f"square plan: axis {math.degrees(angle):.2f} deg, {patched} parts measured")


def decompose(poly, centre, angle, cell=COURT_CELL_M):
    """A polygon in world metres into axis-aligned slabs of the palace's own frame: the cells of a grid the
    polygon covers at least half of, merged into runs. -> [[u centre, v centre, w, d], ...]"""
    if poly.is_empty:
        return []
    ca, sa = math.cos(-angle), math.sin(-angle)
    pts = numpy.asarray(poly.exterior.coords) if poly.geom_type == "Polygon" else numpy.concatenate(
        [numpy.asarray(g.exterior.coords) for g in poly.geoms])
    u = (pts[:, 0] - centre.x) * ca - (pts[:, 1] - centre.y) * sa
    v = (pts[:, 0] - centre.x) * sa + (pts[:, 1] - centre.y) * ca
    u0, u1, v0, v1 = u.min(), u.max(), v.min(), v.max()
    rows = int((u1 - u0) // cell) + 1
    cols = int((v1 - v0) // cell) + 1
    us = u0 + numpy.arange(rows + 1) * cell
    vs = v0 + numpy.arange(cols + 1) * cell
    # coverage of each cell, sampled on a small grid inside it
    sample = 5
    f = (numpy.arange(sample) + 0.5) / sample
    gu = numpy.broadcast_to(us[:-1, None, None] + f[None, None, :] * cell, (rows, cols, sample))
    gv = numpy.broadcast_to(vs[None, :-1, None] + f[None, None, :] * cell, (rows, cols, sample))
    world_x = centre.x + gu * math.cos(angle) - gv * math.sin(angle)
    world_y = centre.y + gu * math.sin(angle) + gv * math.cos(angle)
    covered = shapely.contains_xy(poly, world_x, world_y).mean(axis=2) >= 0.5
    out = []
    for r in range(rows):
        c0 = None
        for cix in range(cols + 1):
            on = cix < cols and bool(covered[r, cix])
            if on and c0 is None:
                c0 = cix
            elif not on and c0 is not None:
                w_u, w_v = cell, (cix - c0) * cell
                if w_u * w_v >= COURT_MIN_M2:
                    out.append([float(round(us[r] + w_u / 2, 1)), float(round(vs[c0] + w_v / 2, 1)),
                                float(round(w_u, 1)), float(round(w_v, 1))])
                c0 = None
    return out
