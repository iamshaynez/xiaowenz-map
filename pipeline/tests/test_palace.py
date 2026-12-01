"""Checks on the palace plan: the frame the walls stand in, and the courts cut into slabs.

Run from the repository root:  .venv/bin/python -I -m unittest discover -s pipeline/tests -t .
"""
import math
import sys
import unittest
from pathlib import Path

import numpy
import shapely

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))

from pixelcity import city
from pixelcity.palace import decompose, frame, local_bounds, to_lonlat

CITY = city.load("hz")


def a_palace(centre=(0.0, 0.0)):
    """A compound 961 m along its long axis standing 1.79 degrees off the map's north, like the walls."""
    angle = math.radians(1.79)
    ca, sa = math.cos(angle), math.sin(angle)
    corners = [(-376.5, -480.5), (376.5, -480.5), (376.5, 480.5), (-376.5, 480.5)]
    return shapely.Polygon([(centre[0] + u * ca - v * sa, centre[1] + u * sa + v * ca) for u, v in corners]), angle


class FrameTest(unittest.TestCase):
    """The measured frame runs +u north along the long axis, +v across (to the west)."""

    def test_the_long_side_is_aimed_north(self):
        poly, angle = a_palace()
        centre, got, corners = frame(poly)
        self.assertGreater(math.sin(got), 0.0)                       # aimed north, never south
        self.assertAlmostEqual(math.degrees(got), 91.79, delta=0.05)
        self.assertAlmostEqual(float(corners[:, 0].max()) - float(corners[:, 0].min()), 961.0, delta=1.0)
        self.assertAlmostEqual(float(corners[:, 1].max()) - float(corners[:, 1].min()), 753.0, delta=1.0)

    def test_a_point_north_of_the_middle_has_bigger_u(self):
        poly, angle = a_palace()
        centre, got, _ = frame(poly)
        ca, sa = math.cos(-got), math.sin(-got)
        px, py = centre.x, centre.y + 100.0                          # a point 100 m north on the map
        u = (px - centre.x) * ca - (py - centre.y) * sa
        self.assertGreater(u, 90.0)

    def test_bounds_round_trip_through_the_model_turn(self):
        poly, angle = a_palace((-2000.0, 5000.0))
        centre, got, _ = frame(poly)
        u0, u1, v0, v1 = local_bounds(poly, centre, got)
        back = shapely.Polygon([(centre.x + u * math.cos(got) - v * math.sin(got),
                                 centre.y + u * math.sin(got) + v * math.cos(got)) for u, v in
                                [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]])
        self.assertLess(shapely.symmetric_difference(back, poly).area, 1.0)


class CourtsTest(unittest.TestCase):
    """The courts are cut into slabs of the palace's own frame, and cover the ground they were given."""

    def test_a_rect_becomes_slabs_that_tile_it(self):
        poly, angle = a_palace()
        centre, got, _ = frame(poly)
        slabs = decompose(poly, centre, got, cell=100.0)
        self.assertGreaterEqual(len(slabs), 10)
        area = sum(w * d for _, _, w, d in slabs)
        self.assertGreater(area, 0.95 * shapely.area(poly))
        for u, v, w, d in slabs:
            self.assertTrue(all(isinstance(x, float) for x in (u, v, w, d)))   # JSON has to take them
            self.assertLessEqual(w, 100.0 + 0.01)

    def test_the_river_and_gardens_are_left_out(self):
        poly, angle = a_palace()
        centre, got, _ = frame(poly)
        # a garden of 200 x 200 m about the local point (0, 0)
        patch = shapely.Polygon([(centre.x + u * math.cos(got) - v * math.sin(got),
                                  centre.y + u * math.sin(got) + v * math.cos(got)) for u, v in
                                [(-100, -100), (100, -100), (100, 100), (-100, 100)]])
        slabs = decompose(poly.difference(patch), centre, got, cell=100.0)
        for u, v, w, d in slabs:
            self.assertFalse(patch.covers(shapely.box(u - w / 2, v - d / 2, u + w / 2, v + d / 2)))


class LonLatTest(unittest.TestCase):
    """The clear corners round-trip through the map's projection."""

    def test_corners_come_back_as_they_went(self):
        poly, angle = a_palace((-430000.0, -97000.0))
        centre, got, _ = frame(poly)
        edge = [(-568.0, -120.0), (485.0, 120.0)]
        corners = to_lonlat(CITY, edge, centre, got)
        ca, sa = math.cos(-got), math.sin(-got)
        for (u, v), (lon, lat) in zip(edge, corners, strict=True):
            wx, wy = CITY.project(lon, lat)
            self.assertAlmostEqual((wx - centre.x) * ca - (wy - centre.y) * sa, u, delta=0.5)
            self.assertAlmostEqual((wx - centre.x) * sa + (wy - centre.y) * ca, v, delta=0.5)


if __name__ == "__main__":
    unittest.main()
