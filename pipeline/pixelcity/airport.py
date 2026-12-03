"""The airports' plans, measured from the map.

The map has the whole airfield — every runway with its designator, the web of taxiways, the aprons,
the terminals by name, even the gate nodes with their numbers — and the city's landmarks.json says
`gen: airport` on it and nothing more. Everything below is measured: each runway's centreline and
width (a strip mapped as a line is widened by its own width tag), its designators matched to its
heading ends, the taxiway web noded at its crossings, a holding point and a taxi route per runway
end (the shortest way through the web from the main apron), the stands the parked aircraft nose
into, the tower; and each terminal part's own frame — footprint, bearing, height, the outline the
model extrudes and the clearance polygon that hugs it.

Nothing here is drawn: drawing is the app's (app/src/landmarks/airports.js for the ground and its
paint, app/src/landmarks/models.js for the terminals). The plan rides the landmark row as `plan`,
in world metres, and the page reads it the way it reads the palace's.

Usage: imported by pixelcity.landmarks (a landmark with `gen` gets its plan when the table is stood
on the map).
"""
import heapq
import math

import numpy
import shapely

from .ground import _metres, RUNWAY_WIDTH_M, TAXIWAY_WIDTH_M

STAND_PITCH_M = 68.0     # parked aircraft stand this far apart along a pier (code C gates)
STAND_OFFSET_M = 46.0    # a parked aircraft's nose stands this far off the pier wall
STAND_MARGIN_M = 30.0    # the first stand stands this far in from a pier's end
HOLD_OFFSET_M = 52.0     # the holding point stands this far off the runway's edge
TOUCHDOWN_M = 360.0      # where a landing plane settles, past the threshold
MIN_RUNWAY_M = 400.0     # a shorter "runway" is a light strip or a slipway; the plan leaves it out
MIN_TAXIWAY_M = 60.0     # a shorter service link is clutter; the web is the better without it
MAX_PLAN_LINES = 900     # the most taxiway centrelines one plan carries (the great fields' webs are wide)
MAX_PLAN_STANDS = 48     # the most stands one plan carries
TERMINAL_EDGE_M = 8.0    # how far a terminal's clearance polygon stands off its own outline


# --- the pieces, each measured off its own shape ---------------------------------------------------

def _designators(ref, bearing_a, bearing_b):
    """-> (a, b): each end's designator. The map's own ref ("36L/18R", "06/24") is matched to the ends by
    number, a heading a digit off accepted as itself (the strip's measured bearing is that exact); a ref
    the bearings explain nothing of keeps its halves in their own order."""
    def number(bearing):
        got = int(round(((90.0 - math.degrees(bearing)) % 360.0) / 10.0)) % 36
        return 36 if got == 0 else got
    parts = [part.strip() for part in str(ref or "").split("/") if part.strip()]
    halves = []
    for part in parts:
        digits = "".join(ch for ch in part if ch.isdigit())
        if digits:
            halves.append((int(digits) % 36, f"{digits.zfill(2)}{''.join(ch for ch in part if ch.isalpha())}"))
    def match(bearing, want, other):
        for k, (num, label) in enumerate(halves):
            if min(abs(num - want % 36), 36 - abs(num - want % 36)) <= 1:
                if other is not None and other[0] == k:
                    continue                        # the other end already claimed this half
                return label, k
        return f"{want:02d}", None
    a, ka = match(bearing_a, number(bearing_a), None)
    b, kb = match(bearing_b, number(bearing_b), (ka, a) if ka is not None else None)
    if ka is None and kb is None and len(halves) == 2:
        return halves[0][1], halves[1][1]           # both ends named, neither bearing sure: keep the map's order
    return a, b


def _strip(geom, tags):
    """-> (centreline, width, length) of a runway or taxiway, from a polygon (through its smallest
    turned box) or a line (width by its own tag). None when the shape says nothing sensible."""
    if geom.geom_type in ("LineString", "MultiLineString"):
        longest = max(getattr(geom, "geoms", [geom]), key=lambda line: line.length)
        if longest.length < 10:
            return None
        width = _metres(tags.get("width")) or (RUNWAY_WIDTH_M if tags.get("aeroway") == "runway" else TAXIWAY_WIDTH_M)
        return longest, min(width, 90.0), longest.length
    if not hasattr(geom, "exterior") or geom.is_empty:
        return None
    box = shapely.Polygon(geom.exterior).minimum_rotated_rectangle
    cs = numpy.asarray(box.exterior.coords)
    edges = cs[1:] - cs[:-1]
    lengths = numpy.hypot(edges[:, 0], edges[:, 1])
    long_k, short_k = int(numpy.argmax(lengths)), int(numpy.argmin(lengths))
    if lengths[short_k] < 6 or lengths[long_k] < 40:
        return None
    sides = len(cs) - 1                                   # a quadrilateral's ring: 4 corners, closed
    # the centreline joins the two short sides' midpoints (the strip's ends), not the long sides'
    a, b = (cs[short_k] + cs[short_k + 1]) / 2, (cs[(short_k + 2) % sides] + cs[(short_k + 3) % sides]) / 2
    return shapely.LineString([a, b]), float(lengths[short_k]), float(lengths[long_k])


def _runway(geom, tags):
    """One runway, measured: -> its plan row, or None. The designators come from the map's ref, matched
    to the ends the headings name."""
    got = _strip(geom, tags)
    if got is None or got[2] < MIN_RUNWAY_M:
        return None
    line, width, length = got
    xs, ys = line.coords.xy
    ax, ay, bx, by = float(xs[0]), float(ys[0]), float(xs[-1]), float(ys[-1])
    bearing = math.atan2(by - ay, bx - ax)
    if math.sin(bearing) < 0 or (math.sin(bearing) == 0 and math.cos(bearing) < 0):
        ax, ay, bx, by = bx, by, ax, ay                     # aimed northward: end a is the south end
        bearing += math.pi
    a_ref, b_ref = _designators(tags.get("ref"), bearing, bearing + math.pi)
    return {"a": [round(ax, 1), round(ay, 1)], "b": [round(bx, 1), round(by, 1)],
            "width": round(float(width), 1), "length": round(float(length), 1), "angle": round(float(bearing), 5),
            "refA": a_ref, "refB": b_ref}


def _frame(geom):
    """-> (centre, angle) of a polygon: its smallest turned box's long-side bearing, aimed along +u.
    The centre is the whole shape's centroid (what the landmark row stands on), the box the largest
    part's."""
    whole = geom
    if geom.geom_type == "MultiPolygon":
        geom = max(geom.geoms, key=lambda part: part.area)
    box = shapely.Polygon(geom.exterior).minimum_rotated_rectangle if hasattr(geom, "exterior") else geom.minimum_rotated_rectangle
    cs = numpy.asarray(box.exterior.coords)
    edges = cs[1:] - cs[:-1]
    lengths = numpy.hypot(edges[:, 0], edges[:, 1])
    angle = math.atan2(edges[int(numpy.argmax(lengths))][1], edges[int(numpy.argmax(lengths))][0])
    if math.sin(angle) < 0:
        angle += math.pi                     # aimed along +u, never -u
    return whole.centroid, float(angle)


def _outline(geom, centre, angle, about=8.0, most=30):
    """-> the outline in the frame about `centre` turned by `angle`: local [u, v] corners, simplified
    and capped, for the model to extrude and the clearance polygon to hug."""
    if geom.geom_type == "MultiPolygon":
        geom = max(geom.geoms, key=lambda part: part.area)
    if not hasattr(geom, "exterior"):
        return None
    ring = shapely.LineString(geom.exterior.coords).simplify(about)
    if len(ring.coords) > most + 1:
        ring = ring.simplify(about * math.sqrt(len(ring.coords) / most))
    coords = numpy.asarray(ring.coords)[:-1]
    if len(coords) < 3:
        return None
    ca, sa = math.cos(-angle), math.sin(-angle)
    return [[round((x - centre.x) * ca - (y - centre.y) * sa, 1), round((x - centre.x) * sa + (y - centre.y) * ca, 1)]
            for x, y in coords]


def _to_world(centre, angle, uv):
    """Local [u, v] corners back to world metres (airport plans carry world metres throughout)."""
    ca, sa = math.cos(angle), math.sin(angle)
    return [[round(centre.x + u * ca - v * sa, 1), round(centre.y + u * sa + v * ca, 1)] for u, v in uv]


def _point(p):
    return [round(float(p[0]), 1), round(float(p[1]), 1)]


def _find_with_tags(osm, layer, name, wanted=None, near=None):
    """The mapped feature and its tags: what landmarks.find looks up, with the tags carried too (a
    terminal's height rides its own tags). `near` keeps the answer inside one airfield: two of a
    city's fields both name a terminal "1号航站楼", and each plan wants its own. A field whose mapped
    polygon stops short of its own terminals finds none inside the ring — those fall to the nearest
    of the name, never the largest."""
    features = [(g, t) for g, t in getattr(osm, layer) if t.get("name") == name]
    if near is not None:
        here = [gt for gt in features if near.intersects(gt[0])]
        if here:
            features = here
        else:
            features = sorted(features, key=lambda gt: gt[0].distance(near))[:3]
    hits = [(g, t) for g, t in features if wanted is None or t.get(wanted[0]) == wanted[1]] or features
    if not hits:
        raise SystemExit(f"landmark not found in the map: {layer} {name}")
    size = lambda g: g.length if g.geom_type in ("LineString", "MultiLineString") else g.area if g.geom_type != "Point" else 0.0
    return max(hits, key=lambda gt: size(gt[0]))


class _Web:
    """The taxiway web as a graph: its centrelines noded at the crossings, shortest paths through it."""

    def __init__(self, lines):
        self.coords = []         # index -> (x, y), whole metres
        self._by_key = {}        # (x, y) rounded -> index
        self.edges = []          # (i, j, length)
        if not lines:
            return
        noded = shapely.union_all([line for line in lines])
        if noded.is_empty:
            return
        for part in shapely.get_parts(noded):
            cs = numpy.asarray(part.coords)
            for a, b in zip(cs[:-1], cs[1:]):
                ka, kb = (round(a[0]), round(a[1])), (round(b[0]), round(b[1]))
                if ka == kb:
                    continue
                ia = self._node(ka)
                ib = self._node(kb)
                self.edges.append((ia, ib, float(math.hypot(b[0] - a[0], b[1] - a[1]))))

    def _node(self, key):
        found = self._by_key.get(key)
        if found is None:
            found = len(self.coords)
            self._by_key[key] = found
            self.coords.append(key)
        return found

    def near(self, x, y, radius):
        """The node nearest this point, within the radius, as an index (or None)."""
        best = radius * radius
        found = None
        for k, (nx, ny) in enumerate(self.coords):
            d = (nx - x) ** 2 + (ny - y) ** 2
            if d < best:
                best, found = d, k
        return found

    def path(self, src, dst):
        """The shortest way from node `src` to node `dst` as world points (or None when they are apart)."""
        if src is None or dst is None or src == dst:
            return None
        by_node = {}
        for i, j, length in self.edges:
            by_node.setdefault(i, []).append((j, length))
            by_node.setdefault(j, []).append((i, length))
        seen = {src: 0.0}
        came, heap = {}, [(0.0, src)]
        while heap:
            far, here = heapq.heappop(heap)
            if here == dst:
                break
            if far > seen.get(here, math.inf):
                continue
            for there, length in by_node.get(here, ()):
                score = far + length
                if score < seen.get(there, math.inf) - 1e-6:
                    seen[there], came[there] = score, here
                    heapq.heappush(heap, (score, there))
        if dst not in seen:
            return None
        walk, at = [], dst
        while at != src:
            walk.append(at)
            at = came[at]
        walk.append(src)
        line = shapely.LineString([self.coords[node] for node in reversed(walk)]).simplify(5.0)
        out = [_point(pt) for pt in line.coords]
        return out if len(out) >= 2 else None


# --- the plan ---------------------------------------------------------------------------------------

def plan_airport(c, osm, row, said, log=print):
    """Measure the airfield off the map into the row's plan: runways with their designators, the taxi
    web with a route per runway end, the aprons, the stands, the tower; and patch each terminal part
    with its own frame, outline and clearance polygon."""
    field = None
    if said.get("at") is None:
        from .landmarks import find
        try:
            field = find(osm, said["layer"], said["name"], said.get("tag"))
        except SystemExit as e:
            log(f"airport field not found, left without a plan: {e}")
            return
    runways = []
    for source in (osm.land, getattr(osm, "aeroway_lines", ())):
        for g, t in source:
            if t.get("aeroway") == "runway":
                made = _runway(g, t)
                if made:
                    runways.append(made)
    # a city can hold two airfields (a great one and an old military strip): each plan is its own
    # field's, so the strips of another are left out — near this field, or everything when there is
    # no field polygon to measure against
    if field is not None:
        reach = shapely.buffer(field, 300.0)
        runways = [made for made in runways if reach.intersects(shapely.LineString([made["a"], made["b"]]))]
    # the same strip mapped once as a polygon and once as a line: keep one, by their shared designators
    # and a centre line within a stone's throw (crossing strips stand close where they cross, but their
    # designators differ, and both stay)
    unique = []
    for made in runways:
        line = shapely.LineString([made["a"], made["b"]])
        pair = {made["refA"], made["refB"]}
        if any(pair == {kept["refA"], kept["refB"]} and
               line.distance(shapely.LineString([kept["a"], kept["b"]])) < 120.0 for kept in unique):
            continue
        unique.append(made)
    runways = sorted(unique, key=lambda made: -made["length"])

    taxi_lines = []
    if field is not None:
        near_field = shapely.buffer(field, 150.0)
    for source in (getattr(osm, "aeroway_lines", ()), osm.land):
        for g, t in source:
            if t.get("aeroway") != "taxiway":
                continue
            got = _strip(g, t)
            if got is None or got[2] < MIN_TAXIWAY_M:
                continue
            if field is not None and not near_field.intersects(got[0]):
                continue
            taxi_lines.append(got[0].simplify(3.0))
    taxi_lines = taxi_lines[:MAX_PLAN_LINES]
    web = _Web(taxi_lines)

    aprons = []
    for g, t in osm.land:
        if t.get("aeroway") != "apron" or g.area < 4000:
            continue
        if field is not None and not near_field.intersects(g):
            continue
        centre, angle = _frame(g)
        ring = _outline(g, centre, angle)
        if ring:
            aprons.append({"outline": _to_world(centre, angle, ring), "area": round(float(g.area), 0)})
    aprons.sort(key=lambda item: -item["area"])
    aprons = aprons[:6]

    if field is None or field.is_empty or field.geom_type == "GeometryCollection":
        parts = [shapely.LineString([made["a"], made["b"]]).buffer(made["width"] / 2 + 120.0) for made in runways]
        parts += [shapely.Polygon(item["outline"]) for item in aprons]
        field = shapely.union_all(parts) if parts else None
        if field is None or field.is_empty:
            log("airport plan: no aerodrome and no strips found, left without a plan")
            return
    field = field.simplify(15.0)
    if field.geom_type == "MultiPolygon":
        field = max(shapely.get_parts(field), key=lambda part: part.area)
    field_centre = shapely.centroid(field)
    field_ring = _outline(field, field_centre, 0.0, about=15.0, most=48)

    # the terminals first, for the stands to face: each part patched with its own frame, outline,
    # height and clearance polygon (the way the square's buildings are patched)
    terminals = _patch_terminals(c, osm, said, field, log)

    # the stands: the map's own gate nodes when it names enough of them, else the piers' sides
    gate_points = [(p.x, p.y, str(t.get("ref") or "")) for p, t in getattr(osm, "aeroway_points", ())
                   if t.get("aeroway") == "gate" and shapely.contains_xy(shapely.buffer(field, 60.0), p.x, p.y)]
    stands = []
    if len(gate_points) >= 8:
        # the map names more gates than the plan carries stands for: keep every `stride`th, so the
        # ones left spread over the whole apron instead of piling on whichever pier came first
        stride = max(1, math.ceil(len(gate_points) / MAX_PLAN_STANDS))
        for x, y, ref in gate_points[::stride][:MAX_PLAN_STANDS]:
            near = min(terminals, key=lambda item: (item["x"] - x) ** 2 + (item["y"] - y) ** 2) if terminals else None
            heading = math.atan2(y - near["y"], x - near["x"]) if near else 0.0      # nose toward its pier
            stands.append({"at": _point((x, y)), "angle": round(float(heading), 5), "ref": ref})
    else:
        for item in terminals:
            ca, sa = math.cos(item["angle"]), math.sin(item["angle"])
            span = max(0.0, item["width"] - 2 * STAND_MARGIN_M)
            count = min(20, int(span // STAND_PITCH_M))
            for side in (1, -1):                     # both long sides, nose in toward the wall
                for k in range(count):
                    u = -span / 2 + STAND_MARGIN_M + STAND_PITCH_M * (k + 0.5)
                    v = side * (item["depth"] / 2 + STAND_OFFSET_M)
                    x = item["x"] + u * ca - v * sa
                    y = item["y"] + u * sa + v * ca
                    if not shapely.contains_xy(shapely.buffer(field, 40.0), x, y):
                        continue
                    clear = False
                    for made in runways:             # a stand on a runway is a mapping slip; leave it out
                        line = shapely.LineString([made["a"], made["b"]])
                        if line.distance(shapely.Point(x, y)) < made["width"] / 2 + 30.0:
                            clear = True
                            break
                    if clear:
                        continue
                    heading = item["angle"] + math.pi / 2 + (math.pi if side > 0 else 0.0)
                    stands.append({"at": [round(float(x), 1), round(float(y), 1)], "angle": round(float(heading), 5)})
                if len(stands) >= MAX_PLAN_STANDS:
                    break
            if len(stands) >= MAX_PLAN_STANDS:
                break

    tower = None
    for p, t in getattr(osm, "aeroway_points", ()):
        if t.get("aeroway") == "control_tower" and shapely.contains_xy(shapely.buffer(field, 40.0), p.x, p.y):
            tower = {"at": _point((p.x, p.y)), "height": _metres(t.get("height")) or 42.0}
            break
    if tower is None:
        for g, t in osm.buildings:
            if t.get("aeroway") == "control_tower" and g.within(shapely.buffer(field, 80.0)):
                centre, angle = _frame(g)
                box = g.minimum_rotated_rectangle
                cs = numpy.asarray(box.exterior.coords)
                lengths = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(cs[:-1], cs[1:])]
                tower = {"at": _point((centre.x, centre.y)), "height": _metres(t.get("height")) or 42.0,
                         "width": round(max(lengths), 1), "angle": round(float(angle), 5)}
                break

    helipads = []
    for g, t in getattr(osm, "facilities", ()):
        if t.get("aeroway") != "helipad":
            continue
        p = g if g.geom_type == "Point" else g.representative_point()
        if shapely.contains_xy(shapely.buffer(field, 40.0), p.x, p.y):
            helipads.append({"at": _point((p.x, p.y)), "r": 8.0 if g.geom_type == "Point" else round(float(g.area) ** 0.5 / 2, 1)})
        if len(helipads) >= 4:
            break

    # per runway end: the holding point and the way the aircraft taxis to it from the main apron; and
    # one way back for a landing that rolls the other direction (segregated flow, the way the great
    # fields run). The hold stands HOLD_OFFSET_M off the runway edge at the threshold.
    origin = None
    if len(web.coords):
        if aprons:
            ring = aprons[0]["outline"]
            origin = web.near(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring), 260.0)
        if origin is None:
            origin = web.near(field_centre.x, field_centre.y, 1200.0)
    routes = []
    for made in runways:
        ax, ay = made["a"]
        bx, by = made["b"]
        inward = math.atan2(field_centre.y - (ay + by) / 2, field_centre.x - (ax + bx) / 2)
        for end, (ex, ey) in (("a", (ax, ay)), ("b", (bx, by))):
            hx = ex + math.cos(inward) * (made["width"] / 2 + HOLD_OFFSET_M)
            hy = ey + math.sin(inward) * (made["width"] / 2 + HOLD_OFFSET_M)
            hold = web.near(hx, hy, 220.0)
            routes.append({"runway": made["refA"] if end == "a" else made["refB"], "end": end,
                           "hold": _point((hx, hy)),
                           "path": web.path(origin, hold)})
        # a landing comes in over the b end and turns off by the nearest link past the middle
        made["arrival"] = None
        if origin is not None:
            line = shapely.LineString([(ax, ay), (bx, by)])
            off = shapely.line_interpolate_point(line, made["length"] * 0.55)
            exit_node = web.near(off.x, off.y, 200.0)
            back = web.path(exit_node, origin)
            touch = shapely.line_interpolate_point(line, max(0.0, made["length"] - TOUCHDOWN_M))
            if back is not None:
                made["arrival"] = {"threshold": made["b"], "touchdown": _point((touch.x, touch.y)),
                                   "exit": [round(float(off.x), 1), round(float(off.y), 1)], "path": back}

    plan = {
        "centre": _point((field_centre.x, field_centre.y)),
        "field": _to_world(field_centre, 0.0, field_ring) if field_ring else None,
        "runways": runways,
        "taxiways": [[_point(pt) for pt in line.coords] for line in taxi_lines],
        "aprons": aprons,
        "stands": stands[:MAX_PLAN_STANDS],
        "tower": tower,
        "helipads": helipads,
        "routes": routes,
        "bounds": [round(float(v), 1) for v in field.bounds],
        "webNodes": len(web.coords),
    }
    row["plan"] = plan
    # the tower the map points at (a node, or a building tagged as one) stands as a part of its own,
    # drawn by the page's tower kit where the map has it
    if tower:
        lon, lat = (float(v) for v in c.unproject(tower["at"][0], tower["at"][1]))
        said.setdefault("parts", []).append({"title": "管制塔", "at": [round(lon, 7), round(lat, 7)],
                                             "kit": {"model": "airportTower", "height": round(float(tower["height"]), 1),
                                                     "width": tower.get("width", 12.0)},
                                             "clear": 12})
    log(f"airport plan: {len(runways)} runways ({', '.join(f'{made['refA']}/{made['refB']}' for made in runways)}), "
        f"{len(taxi_lines)} taxiways, {len(aprons)} aprons, {len(stands)} stands, {len(routes)} routes, "
        f"{len(web.coords)} web nodes, tower {'yes' if tower else 'no'}")


def _patch_terminals(c, osm, said, field, log):
    """Each terminal part stands in its own frame: footprint, bearing, height and the outline the model
    extrudes; the clearance polygon hugs the outline. -> the frames measured, as the stands want them.
    The kit's dims come from the map, never from memory (the way the square's buildings are patched)."""
    from .landmarks import find
    frames = []
    patched = 0
    for said_sub in said.get("parts", []):
        kit = said_sub.get("kit")
        if not kit:
            continue
        try:
            geom, tags = _find_with_tags(osm, said_sub["layer"], said_sub["name"], said_sub.get("tag"),
                                         shapely.buffer(field, 1200.0))
        except SystemExit as e:
            log(f"airport part {said_sub.get('title')} not found, left as it was: {e}")
            continue
        if geom.geom_type == "Point":
            kit.setdefault("width", 30.0)
            frames.append({"x": float(geom.x), "y": float(geom.y), "angle": 0.0, "width": 30.0, "depth": 30.0})
            patched += 1
            continue
        centre, angle = _frame(geom)
        box = shapely.Polygon(geom.exterior).minimum_rotated_rectangle if hasattr(geom, "exterior") else geom.minimum_rotated_rectangle
        cs = numpy.asarray(box.exterior.coords)
        lengths = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(cs[:-1], cs[1:])]
        width, depth = float(max(lengths)), float(min(lengths))
        height = _metres(tags.get("height"))
        if height is None:
            height = min(45.0, max(12.0, 10.0 + geom.area / 6000.0))
        outline = _outline(geom, centre, angle)
        said_sub["angle"] = round(float(angle), 5)          # the part's own bearing: assembly turns it by this
        # the part stands HERE, not where the table's plain name lookup would drop it: two of a city's
        # fields both name a terminal "2号航站楼", and the plain lookup keeps the larger one's
        lon, lat = (float(v) for v in c.unproject(centre.x, centre.y))
        said_sub["at"] = [round(lon, 7), round(lat, 7)]
        kit.update(width=round(width, 1), depth=round(depth, 1), height=round(float(height), 1))
        if outline:
            kit["outline"] = outline                        # local [u, v] about the centre: the model extrudes this
            hull = shapely.Polygon(outline).buffer(TERMINAL_EDGE_M, join_style=2)
            ring = hull.simplify(6.0).exterior
            # the clearance polygon hugs the outline, in the world: the outline is local, and unprojecting
            # its metres as the world's metres drops the polygon by the city's whole origin
            said_sub["clearPoly"] = [[round(float(lon), 7), round(float(lat), 7)]
                                     for lon, lat in (c.unproject(px, py) for px, py in
                                                      _to_world(centre, angle, ring.coords))]
            said_sub.pop("clear", None)          # the hugging polygon replaces the disc
        frames.append({"x": float(centre.x), "y": float(centre.y), "angle": float(angle),
                       "width": width, "depth": depth})
        patched += 1
    log(f"airport parts measured: {patched}")
    return frames
