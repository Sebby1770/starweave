"""Tidal sky, projected phases and sea reflections in standalone SVG."""

from __future__ import annotations

import re
import unittest
import xml.etree.ElementTree as ET

from starweave import RenderOptions, World, render_poster, render_scene
from starweave.palette import PALETTES
from starweave.recipe import recipe_from_svg, render_recipe
from starweave.tidal import COLORS, TIDAL_LAYERS, Sea


def layer(root: ET.Element, name: str) -> ET.Element:
    found = root.find(f".//*[@data-layer='{name}']")
    if found is None:
        raise AssertionError(f"Missing {name!r} layer")
    return found


class TidalTests(unittest.TestCase):
    def test_built_in_style_round_trip(self):
        svg = render_poster(
            "Vesper Ridge",
            style="tidal",
            palette="aurora",
            stars=900,
            planets=3,
            animate=True,
            title="Tides & Moons",
            stamp=True,
        )
        self.assertLess(len(svg.encode()), 380_000)
        recipe = recipe_from_svg(svg)
        self.assertEqual(recipe["style"], "tidal")
        self.assertEqual(recipe["layers"], [item.name for item in TIDAL_LAYERS])
        self.assertEqual(render_recipe(recipe), svg)
        root = ET.fromstring(svg)
        self.assertEqual(root.findtext(".//{*}text"), "TIDES & MOONS")
        self.assertEqual(len(layer(root, "stars")[0]), 900)
        self.assertEqual(len(layer(root, "planets")), 3)

    def test_moon_and_reflection_alignment_across_viewports(self):
        for width, height in [(540, 960), (1600, 1000), (3840, 1600)]:
            with self.subTest(size=(width, height)):
                svg = render_poster(
                    "Halcyon",
                    style="tidal",
                    palette="glacier",
                    width=width,
                    height=height,
                    planets=1,
                    show_title=False,
                )
                root = ET.fromstring(svg)
                moon = layer(root, "planets")[0]
                center = re.match(r"translate\((\S+) ", moon.get("transform"))
                self.assertIsNotNone(center)
                ocean = layer(root, "sea")
                self.assertEqual(ocean.find(".//{*}ellipse").get("cx"), center.group(1))
                self.assertIsNone(root.find(".//{*}text"))

    def test_each_layer_is_self_contained(self):
        for item in TIDAL_LAYERS:
            with self.subTest(layer=item.name):
                svg = render_poster(
                    "Silent Tide", style="tidal", layers=(item,), stamp=True
                )
                root = ET.fromstring(svg)
                ids = [n.get("id") for n in root.iter() if "id" in n.attrib]
                self.assertEqual(len(set(ids)), len(ids))
                self.assertLessEqual(set(re.findall(r"url\(#([^)]+)\)", svg)), set(ids))

    def test_isolation_and_variant(self):
        base = render_poster("Avalanche", style="tidal")
        sea = render_poster("Avalanche", style="tidal", stars=7, layers=(Sea(),))
        other = render_poster("Avalanche", style="tidal", variant=1, layers=(Sea(),))

        def water(svg):
            return ET.tostring(layer(ET.fromstring(svg), "sea"))

        self.assertEqual(water(base), water(sea))
        self.assertNotEqual(water(sea), water(other))

    def test_motion_respects_reduced_motion_and_preserves_geometry(self):
        still = render_poster("Darkside", style="tidal", palette="synthwave")
        moving = render_poster(
            "Darkside", style="tidal", palette="synthwave", animate=True
        )
        self.assertNotIn("@keyframes", still)
        self.assertIn("prefers-reduced-motion:no-preference", moving)

        def paths(svg):
            return [path.get("d") for path in ET.fromstring(svg).iterfind(".//{*}path")]

        self.assertEqual(paths(still), paths(moving))

    def test_all_palettes_support_blending(self):
        self.assertEqual(set(COLORS), set(PALETTES))
        a = World.from_seed("Halcyon", "glacier")
        for palette in PALETTES:
            with self.subTest(palette=palette):
                b = World.from_seed("Avalanche", palette)
                blended = World.blended(a, b, 1)
                svg = render_scene(blended, RenderOptions(stars=8), TIDAL_LAYERS)
                self.assertIn(COLORS[palette][0], svg)
                self.assertIn(COLORS[palette][-1], svg)
