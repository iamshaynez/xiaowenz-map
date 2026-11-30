"""The structures the page builds little models for, as a sidecar the page reads beside landmarks.json.

A stadium's bowl, a ferris wheel, a chimney, a cooling tower, a silo or tank, and a church's spire or a
mosque's dome over the building the map marked religious — the things that make one district look like
itself and another like something else, all said by OSM tags, all built by the page's own kit code from
a handful of numbers. Nothing here touches the tiles: the file is baked in its own step (build_all's
`facilities`) and published with the manifest, so a city gains them without a re-bake.

Where a hand-built landmark stands (landmarks.json's clearances), nothing is put: the model that is
there owns its ground.

Usage: python -m pixelcity.facilities <city>
"""
import json
import math
import sys

import numpy

from .city import MARGIN_M, of
from .landmarks import cleared_around, cleared_mask
from .osm_extract import Layers

MIN_STADIUM_M2 = 2000.0        # a leisure=stadium polygon smaller than this is a pitch, not a bowl
TANK_MIN_M2 = 40.0             # a storage tank smaller than this is a rain barrel


def _angle_and_sides(geom):
    """-> (x, y, angle, half length, half width) of a polygon, from its smallest turned box: the angle is
    the long side's (radians, from the map's x axis), as the landmark kits take it."""
    rect = geom.minimum_rotated_rectangle
    xs, ys = rect.exterior.coords.xy
    corners = list(zip(xs[:-1], ys[:-1]))
    sides = []
    for k, (a, b) in enumerate(zip(corners, corners[1:] + corners[:1])):
        sides.append((math.hypot(b[0] - a[0], b[1] - a[1]), math.atan2(b[1] - a[1], b[0] - a[0])))
    long_side = max(sides, key=lambda side: side[0])
    short_side = min(sides, key=lambda side: side[0])
    middle = rect.centroid
    return float(middle.x), float(middle.y), float(long_side[1]), float(long_side[0] / 2), float(short_side[0] / 2)


def build(city, log=print):
    osm = Layers.load(city.work / "osm.pkl")
    west, south, east, north = city.bounds()
    clears = cleared_around(city, path=city.work / "landmarks.json")

    def kept(x, y):
        """Inside the region's margin, and not where a hand-built landmark owns the ground."""
        return west - MARGIN_M <= x <= east + MARGIN_M and south - MARGIN_M <= y <= north + MARGIN_M \
            and not cleared_mask(numpy.array([x]), numpy.array([y]), clears)[0]

    items = []
    # the facilities layer's own captures: a ferris wheel, a chimney, a cooling tower, a silo or tank
    # (an extract made before the layer existed has none of it; the landmarks, churches and stadiums stay)
    for geom, tags in getattr(osm, "facilities", ()):
        kind = tags.get("man_made") or tags.get("leisure") or tags.get("attraction") or tags.get("aeroway")
        at = geom if geom.geom_type == "Point" else geom.representative_point()
        if not kept(at.x, at.y):
            continue
        if kind in ("silo", "storage_tank", "gasometer") and geom.geom_type != "Point" and geom.area < TANK_MIN_M2:
            continue
        item = {"kind": kind, "x": round(float(at.x), 1), "y": round(float(at.y), 1)}
        if geom.geom_type != "Point":
            x, y, angle, half, wide = _angle_and_sides(geom)
            item.update(angle=round(angle, 4), rx=round(wide, 1), ry=round(half, 1))
        items.append(item)
    # stadiums: the map draws the pitch already; the page puts the bowl and its floodlights around it.
    # A "stadium" longer than 260 m is a sports park (its polygon holds whole blocks of real buildings)
    # and gets no bowl
    for geom, tags in osm.land:
        if tags.get("leisure") != "stadium" or geom.area < MIN_STADIUM_M2:
            continue
        x, y, angle, half, wide = _angle_and_sides(geom)
        if not kept(x, y) or half > 130:
            continue
        items.append({"kind": "stadium", "x": round(x, 1), "y": round(y, 1), "angle": round(angle, 4),
                      "rx": round(wide, 1), "ry": round(half, 1)})
    # a place of worship of a named religion: the page crowns the building with a spire or a dome.
    # The point is a representative point of the building itself (a rectangle's centre can fall outside
    # an L-shaped hall, and the page stands the crown on the mapped roofline at just this point)
    for geom, tags in osm.buildings:
        religion = "church" if tags.get("religion") == "christian" else ("mosque" if tags.get("religion") == "muslim" else None)
        if not religion:
            continue
        _, _, angle, half, wide = _angle_and_sides(geom)
        at = geom.representative_point()
        if not kept(at.x, at.y):
            continue
        items.append({"kind": religion, "x": round(float(at.x), 1), "y": round(float(at.y), 1), "angle": round(angle, 4),
                      "rx": round(wide, 1), "ry": round(half, 1)})
    log(f"facilities: {len(items)} ({', '.join(sorted({item['kind'] for item in items})) or 'none'})")
    city.baked.mkdir(parents=True, exist_ok=True)
    out = city.baked / "facilities.json"
    out.write_text(json.dumps({"_comment": "Written by pixelcity.facilities: structures the page builds models for (kinds, world metres).",
                               "items": items}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"-> {out} ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    build(of(sys.argv))
