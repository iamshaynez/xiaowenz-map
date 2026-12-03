"""Checks on the airport plan: designators matched to ends, strips widened, the web's shortest ways.

Run from the repository root:  .venv/bin/python -I -m unittest discover -s pipeline/tests -t .
"""
import math
import sys
import unittest
from pathlib import Path

import shapely

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))

from pixelcity.airport import _designators, _find_with_tags, _frame, _outline, _runway, _strip, _Web


def a_runway(centre=(0.0, 0.0), bearing=0.0, length=3600.0, width=45.0):
    """A strip `length` long and `width` wide, its first end at the south when bearing is 0."""
    ca, sa = math.cos(bearing), math.sin(bearing)
    a = (centre[0] - length / 2 * ca, centre[1] - length / 2 * sa)
    b = (centre[0] + length / 2 * ca, centre[1] + length / 2 * sa)
    nx, ny = -sa, ca
    return shapely.Polygon([a, b, (b[0] + nx * width, b[1] + ny * width), (a[0] + nx * width, a[1] + ny * width)])


class DesignatorTest(unittest.TestCase):
    """Each end's number comes from the heading (a math bearing of +90° is due north, aviation 360):
    the letters come from the map's ref."""

    def test_a_northbound_runway_is_36_at_one_end(self):
        north, south = _designators("36L/18R", math.pi / 2, -math.pi / 2)
        self.assertEqual((north, south), ("36L", "18R"))

    def test_the_map_ref_matches_the_ends_it_names(self):
        # compass 160° is math bearing 90-160 = -70°; its reciprocal is +110°
        got = _designators("16R/34L", math.radians(-70.0), math.radians(110.0))
        self.assertEqual(got, ("16R", "34L"))

    def test_a_one_sided_ref_still_names_both_ends(self):
        # compass 010° is math bearing 80°
        north, south = _designators("01", math.radians(80.0), math.radians(-100.0))
        self.assertEqual(north, "01")
        self.assertEqual(south, "19")

    def test_due_north_comes_out_36_not_00(self):
        north, _ = _designators(None, math.radians(89.0), math.radians(-91.0))
        self.assertTrue(north.startswith("36"))


class StripTest(unittest.TestCase):
    """A strip is its centreline and width, from a polygon or from a line with its own width."""

    def test_a_polygon_gives_the_centreline_through_the_box(self):
        poly = a_runway(bearing=math.radians(89.0))     # due north, aviation 360
        line, width, length = _strip(poly, {"aeroway": "runway"})
        self.assertAlmostEqual(length, 3600.0, delta=1.0)
        self.assertAlmostEqual(width, 45.0, delta=1.0)
        got = _runway(poly, {"aeroway": "runway", "ref": "36L/18R"})
        self.assertEqual(got["refA"], "36L")
        self.assertEqual(got["refB"], "18R")
        self.assertAlmostEqual(math.hypot(got["b"][0] - got["a"][0], got["b"][1] - got["a"][1]), 3600.0, delta=2.0)

    def test_a_line_is_widened_by_its_own_width_tag(self):
        line = shapely.LineString([(0.0, 0.0), (3200.0, 0.0)])
        _line, width, length = _strip(line, {"aeroway": "taxiway", "width": "38 m"})
        self.assertAlmostEqual(width, 38.0, delta=0.1)
        self.assertAlmostEqual(length, 3200.0, delta=0.1)

    def test_a_short_runway_is_left_out(self):
        self.assertIsNone(_runway(a_runway(length=300.0), {"aeroway": "runway"}))


class WebTest(unittest.TestCase):
    """The web nodes its crossings, and the shortest way runs through them."""

    def test_crossing_lines_share_a_node(self):
        a = shapely.LineString([(0.0, 0.0), (300.0, 0.0)])
        b = shapely.LineString([(150.0, -150.0), (150.0, 150.0)])
        web = _Web([a, b])
        self.assertEqual(len(web.coords), 5)          # two ends each, one crossing shared
        near = web.near(150.0, 0.0, 2.0)
        self.assertIsNotNone(near)

    def test_the_shortest_way_goes_round_not_through_the_middle_of_nowhere(self):
        # an L of two links: the path from one end to the other bends at the corner, not elsewhere
        a = shapely.LineString([(0.0, 0.0), (300.0, 0.0)])
        b = shapely.LineString([(300.0, 0.0), (300.0, 400.0)])
        web = _Web([a, b])
        path = web.path(web.near(0.0, 0.0, 2.0), web.near(300.0, 400.0, 2.0))
        self.assertEqual(len(path), 3)
        self.assertAlmostEqual(path[1][0], 300.0, delta=1.0)
        self.assertAlmostEqual(path[1][1], 0.0, delta=1.0)

    def test_apart_nodes_give_no_path(self):
        web = _Web([shapely.LineString([(0.0, 0.0), (100.0, 0.0)])])
        self.assertIsNone(web.path(0, None))
        self.assertIsNone(web.path(web.near(0.0, 0.0, 2.0), 99))


class OutlineTest(unittest.TestCase):
    """Outlines come back in the frame asked for, capped, and hug the shape they were given."""

    def test_an_outline_round_trips_through_the_frame(self):
        poly = a_runway(bearing=math.radians(11.0))
        centre, angle = _frame(poly)
        ring = _outline(poly, centre, angle)
        world = shapely.Polygon([(centre.x + u * math.cos(angle) - v * math.sin(angle),
                                  centre.y + u * math.sin(angle) + v * math.cos(angle)) for u, v in ring])
        self.assertGreater(shapely.area(shapely.intersection(world, poly)) / shapely.area(poly), 0.85)
        self.assertLessEqual(len(ring), 30)


class FindTagsTest(unittest.TestCase):
    """The lookup by name returns the tags with the geometry, so a height rides along."""

    def test_the_named_feature_brings_its_tags(self):
        class Osm:
            buildings = [(a_runway(centre=(10.0, 10.0)), {"name": "T2", "height": "33 m"}),
                         (a_runway(centre=(900.0, 10.0), length=5000.0), {"name": "T2", "height": "21 m"})]
        geom, tags = _find_with_tags(Osm(), "buildings", "T2")
        self.assertEqual(tags["height"], "21 m")      # the larger one, as find picks it
        self.assertTrue(abs(geom.centroid.x - 900.0) < 10.0)


if __name__ == "__main__":
    unittest.main()
