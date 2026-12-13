"""Structural checks for Metropolis artwork and its portable SVG layers."""

from __future__ import annotations

import re
import unittest
import xml.etree.ElementTree as ET

from starweave import (
    RenderOptions,
    World,
    recipe_from_svg,
    render_poster,
    render_recipe,
    render_scene,
    verify_svg,
)
from starweave.metropolis import COLORS, METROPOLIS_LAYERS
from starweave.palette import PALETTES
from starweave.validate import validate_svg_text


def planes(svg: str) -> dict[str, ET.Element]:
    return {
        node.attrib["data-layer"]: node
        for node in ET.fromstring(svg)
        if "data-layer" in node.attrib
    }


def geometry(node: ET.Element) -> list[tuple[str, str]]:
    """Ignore colours, document-specific IDs and animation timing."""
    return [
        (key, value)
        for part in node.iter()
        for key, value in part.attrib.items()
        if key in {"transform", "d", "cx", "cy", "r"}
    ]


class MetropolisTests(unittest.TestCase):
    def test_every_palette_produces_portable_art(self) -> None:
        self.assertEqual(COLORS.keys(), PALETTES.keys())
        for palette in PALETTES:
            with self.subTest(palette=palette):
                svg = render_poster(
                    "Last Train",
                    style="metropolis",
                    palette=palette,
                    width=720,
                    height=1280,
                    show_title=False,
                    animate=True,
                )
                self.assertNotIn("<text", svg)
                self.assertEqual(
                    list(planes(svg)),
                    [
                        "background",
                        "stars",
                        "planets",
                        "skyline",
                        "towers",
                        "transit",
                        "foreground",
                    ],
                )
                recipe = recipe_from_svg(svg)
                self.assertEqual(
                    recipe["layers"], [layer.name for layer in METROPOLIS_LAYERS]
                )
                self.assertEqual(recipe["style"], "metropolis")
                self.assertEqual(render_recipe(recipe), svg)

    def test_planes_are_independent_and_self_contained(self) -> None:
        world = World.from_seed("Neon Tide", "synthwave")
        opts = RenderOptions(animate=True, stamp=True)
        complete = planes(render_scene(world, opts, METROPOLIS_LAYERS))
        for layer in METROPOLIS_LAYERS:
            with self.subTest(layer=layer.name):
                svg = render_scene(world, opts, (layer,))
                root = ET.fromstring(svg)
                ids = [node.attrib["id"] for node in root.iter() if "id" in node.attrib]
                refs = set(re.findall(r'(?:url\(#|href="#)([^")]+)', svg))
                self.assertEqual(len(ids), len(set(ids)))
                self.assertLessEqual(refs, set(ids))
                if layer.name in complete:
                    self.assertEqual(
                        ET.tostring(planes(svg)[layer.name]),
                        ET.tostring(complete[layer.name]),
                    )

    def test_counts_and_local_edits(self) -> None:
        settings = {"seed": "Glass Harbor", "style": "metropolis"}
        sparse = planes(render_poster(**settings, stars=1, planets=1))
        dense = planes(render_poster(**settings, stars=5000, planets=24))
        for scene, stars, planets in ((sparse, 1, 1), (dense, 5000, 24)):
            # One uppercase moveto per star, including the four-point flares.
            self.assertEqual(
                sum(path.get("d").count("M") for path in scene["stars"]), stars
            )
            self.assertEqual(len(scene["planets"]), planets)
        for name in ("skyline", "towers", "transit", "foreground"):
            self.assertEqual(ET.tostring(sparse[name]), ET.tostring(dense[name]))
        other = planes(render_poster(**settings, variant=1))
        self.assertNotEqual(geometry(sparse["towers"]), geometry(other["towers"]))

    def test_motion_keeps_layout_and_uses_the_requested_planes(self) -> None:
        world = World.from_seed("Sky rail")
        static = render_scene(world, RenderOptions(), METROPOLIS_LAYERS)
        moving = render_scene(world, RenderOptions(animate=True), METROPOLIS_LAYERS)
        self.assertNotIn("<animate", static)
        animated = planes(moving)
        self.assertIsNotNone(animated["stars"].find(".//{*}animate"))
        self.assertGreater(
            len(animated["transit"].findall(".//{*}animateTransform")), 1
        )
        self.assertTrue(validate_svg_text(moving).params["animated"])
        for name, plane in planes(static).items():
            self.assertEqual(geometry(plane), geometry(animated[name]))

    def test_blended_city_has_stable_landmarks(self) -> None:
        first = World.from_seed("Hyperion", "midnight")
        last = World.from_seed("Night shift", "ember")
        frames = [
            render_scene(
                World.blended(first, last, t), RenderOptions(), METROPOLIS_LAYERS
            )
            for t in (0, 0.5, 1)
        ]
        sky_colors = [
            ET.fromstring(svg).find(".//{*}linearGradient/{*}stop").get("stop-color")
            for svg in frames
        ]
        self.assertEqual(sky_colors[0], COLORS["midnight"][0])
        self.assertEqual(sky_colors[2], COLORS["ember"][0])
        self.assertEqual(len(set(sky_colors)), 3)
        for name in ("planets", "skyline", "towers", "transit", "foreground"):
            layouts = [geometry(planes(svg)[name]) for svg in frames]
            self.assertEqual(layouts[0], layouts[1])
            self.assertEqual(layouts[0], layouts[2])

    def test_label_text_is_escaped_and_stamp_is_reproducible(self) -> None:
        svg = render_poster(
            "Towers",
            style="metropolis",
            title="Rail <3",
            caption="Venus & Io",
            stamp=True,
            sector_stamp=True,
            minify=True,
        )
        labels = planes(svg)["title"]
        self.assertEqual(
            [t.text for t in labels.findall("{*}text")], ["RAIL <3", "Venus & Io"]
        )
        self.assertIn("data-fingerprint", svg)
        verify_svg(svg)

    def test_high_density_studio_sizes_fit_export_budget(self) -> None:
        for width, height in (
            (128, 8192),
            (720, 1280),
            (960, 960),
            (3840, 2160),
            (8192, 128),
        ):
            with self.subTest(size=(width, height)):
                svg = render_poster(
                    "Neon Tide",
                    style="metropolis",
                    width=width,
                    height=height,
                    stars=5000,
                    planets=24,
                    animate=True,
                    stamp=True,
                )
                self.assertLess(len(svg.encode("utf-8")), 380_000)
                self.assertEqual(
                    ET.fromstring(svg).get("viewBox"), f"0 0 {width} {height}"
                )
                verify_svg(svg)
