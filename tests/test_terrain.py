"""Properties of Frontier's horizon, exercised independently of the sky."""

from __future__ import annotations

import re
import unittest
import xml.etree.ElementTree as ET

from starweave.options import RenderOptions
from starweave.svg import SvgDoc
from starweave.terrain import draw_terrain
from starweave.world import World

COLORS = ("#080d20", "#172247", "#554773", "#df8085", "#ffe5b5")


def landscape(width=1600, height=1000, variant=0, **options) -> str:
    world = World.from_seed("Vesper Ridge", variant=variant)
    doc = SvgDoc(width, height, "terrain", "preview")
    opts = RenderOptions(width=width, height=height, **options)
    draw_terrain(world, doc, opts, COLORS)
    return doc.render()


class TerrainTests(unittest.TestCase):
    def test_seed_stream_is_independent_of_other_layers(self):
        base = landscape()
        self.assertEqual(base, landscape(stars=900, planets=3, animate=True))
        self.assertNotEqual(base, landscape(variant=1))

    def test_uniform_resize_preserves_the_paths(self):
        def paths(text):
            return [path.get("d") for path in ET.fromstring(text).iterfind(".//{*}path")]

        small = paths(landscape(540, 960))
        self.assertTrue(small)
        self.assertEqual(small, paths(landscape(1080, 1920)))
        self.assertNotEqual(small, paths(landscape(1920, 1080)))

    def test_geometry_is_bounded_and_self_contained(self):
        for w, h in [(1600, 1000), (7680, 2160), (4, 4096), (1, 1)]:
            with self.subTest(size=(w, h)):
                svg = landscape(w, h)
                root = ET.fromstring(svg)
                ids = [node.attrib["id"] for node in root.iter() if "id" in node.attrib]
                self.assertEqual(len(ids), len(set(ids)))
                refs = set(re.findall(r'(?:url\(#|href="#)([^")]+)', svg))
                self.assertTrue(refs)
                self.assertLessEqual(refs, set(ids))
                self.assertLess(len(svg.encode()), 150_000)
