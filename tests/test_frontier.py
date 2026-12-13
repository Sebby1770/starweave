"""Rendering invariants of the Frontier style, without screenshot dependencies."""

from __future__ import annotations

import re
import unittest
import xml.etree.ElementTree as ET

from starweave import RenderOptions, World, render_poster, render_scene
from starweave.frontier import COLORS, FRONTIER_LAYERS, Lettering, Meteors, Planets, Stars
from starweave.palette import PALETTES
from starweave.recipe import recipe_from_svg, render_recipe
from starweave.validate import validate_svg_text


def layer(svg: str, name: str) -> ET.Element:
    node = ET.fromstring(svg).find(f".//*[@data-layer='{name}']")
    if node is None:
        raise AssertionError(f"Missing {name!r} layer")
    return node


class FrontierTests(unittest.TestCase):
    def test_seed_and_variant_control_the_artwork(self):
        def draw(variant):
            return render_poster(
                "Vesper Ridge", style="frontier", variant=variant, show_title=False
            )

        svg = draw(0)
        self.assertEqual(svg, draw(0))
        self.assertNotEqual(
            ET.tostring(layer(svg, "planets")),
            ET.tostring(layer(draw(1), "planets")),
        )
        self.assertIsNone(ET.fromstring(svg).find(".//{*}text"))
        recipe = recipe_from_svg(svg)
        self.assertEqual(recipe["style"], "frontier")
        self.assertEqual(recipe["layers"], [item.name for item in FRONTIER_LAYERS])
        self.assertEqual(svg, render_recipe(recipe))

    def test_every_palette_yields_standalone_svg(self):
        self.assertEqual(COLORS.keys(), PALETTES.keys())
        for palette in PALETTES:
            with self.subTest(palette=palette):
                svg = render_poster(
                    "Solstice",
                    style="frontier",
                    width=540,
                    height=960,
                    stars=14,
                    planets=3,
                    palette=palette,
                )
                root = ET.fromstring(svg)
                self.assertEqual(len(layer(svg, "stars")), 14)
                self.assertEqual(len(layer(svg, "planets")), 3)
                ids = [node.attrib["id"] for node in root.iter() if "id" in node.attrib]
                self.assertEqual(len(ids), len(set(ids)))
                refs = set(re.findall(r'(?:url\(#|href="#)([^")]+)', svg))
                self.assertTrue(refs)
                self.assertLessEqual(refs, set(ids))

    def test_removing_layers_does_not_move_the_stars(self):
        settings = dict(seed="Eventide", style="frontier", stars=90)
        full = render_poster(**settings)
        isolated = render_poster(**settings, layers=(Stars(),))
        self.assertEqual(ET.tostring(layer(full, "stars")), ET.tostring(layer(isolated, "stars")))
        self.assertIsNone(ET.fromstring(isolated).find(".//*[@data-layer='horizon']"))

    def test_blends_preserve_planet_layout_while_shifting_the_sky(self):
        first = World.from_seed("Eventide", "aurora")
        last = World.from_seed("Silent Orbit", "ember")
        layouts, skies = [], []
        for t in (0, 0.5, 1):
            svg = render_scene(World.blended(first, last, t), RenderOptions(), FRONTIER_LAYERS)
            layouts.append([item.get("transform") for item in layer(svg, "planets")])
            skies.append(ET.fromstring(svg).find(".//{*}linearGradient/{*}stop").get("stop-color"))
        self.assertEqual(layouts[0], layouts[1])
        self.assertEqual(layouts[0], layouts[2])
        self.assertEqual(skies[0], COLORS["aurora"][0])
        self.assertEqual(skies[2], COLORS["ember"][0])
        self.assertNotIn(skies[1], (skies[0], skies[2]))

    def test_rings_occlude_the_eclipse_and_straddle_the_planet(self):
        world = World.from_seed("Vesper Ridge")
        world.features.update(rings=True, occultation=True)
        opts = RenderOptions(planets=1)
        ringed = render_scene(world, opts, (Planets(),))
        self.assertNotIn("-corona", ringed)
        disk = list(layer(ringed, "planets")[0])
        halves = [
            i
            for i, item in enumerate(disk)
            if item.find("{*}path") is not None and "clip-path" not in item.attrib
        ]
        self.assertEqual(len(halves), 2)
        back, front = halves
        self.assertEqual(len(disk[back]), len(disk[front]))
        self.assertTrue(any(item.tag.endswith("circle") for item in disk[back + 1 : front]))
        world.features["rings"] = False
        eclipse = render_scene(world, opts, (Planets(),))
        self.assertIn("-corona", eclipse)

    def test_numeric_uid_does_not_break_the_star_animation(self):
        # The UID for this canvas starts with "870", which CSS would parse as a number.
        svg = render_poster(
            "Vesper Ridge",
            style="frontier",
            width=1600,
            height=1000,
            stars=900,
            animate=True,
            layers=(Stars(),),
        )
        css = ET.fromstring(svg).findtext(".//{*}style")
        self.assertIn("prefers-reduced-motion", css)
        names = re.findall(r"@keyframes\s+([^\s{]+)", css)
        self.assertTrue(names)
        for name in names:
            self.assertRegex(name, r"^[a-zA-Z_][\w-]*$")
            self.assertIn(f"animation:{name} ", css)
        classes = {node.get("class") for node in layer(svg, "stars").iter() if node.get("class")}
        self.assertTrue(classes)
        for name in classes:
            self.assertRegex(name, r"^[a-zA-Z_][\w-]*$")
            self.assertIn(f".{name}{{", css)

    def test_meteor_motion_preserves_trajectories_and_sets_metadata_without_stars(self):
        settings = dict(seed="Eventide", style="frontier", layers=(Meteors(),))
        static = render_poster(**settings)
        animated = render_poster(**settings, animate=True)
        self.assertNotIn("<animateTransform", static)
        self.assertIn("<animateTransform", animated)
        self.assertFalse(validate_svg_text(static).params["animated"])
        self.assertTrue(validate_svg_text(animated).params["animated"])

        def trajectories(svg):
            comets = layer(svg, "comets")
            return [item.get("transform") for item in comets], [
                path.get("d") for path in comets.iterfind(".//{*}path")
            ]

        self.assertEqual(trajectories(static), trajectories(animated))

    def test_title_and_caption_stay_plain_text(self):
        svg = render_poster(
            "test",
            style="frontier",
            title='<g id="injected">&',
            caption="Ursa < Étoile",
            layers=(Lettering(),),
        )
        root = ET.fromstring(svg)
        self.assertEqual(
            [item.text for item in root.iterfind(".//{*}text")],
            ['<G ID="INJECTED">&', "URSA < ÉTOILE"],
        )
        self.assertIsNone(root.find(".//*[@id='injected']"))
