"""Tests for 0.7.0: print sizes, constellation, epigraph, compare HTML."""

from __future__ import annotations

import contextlib
import io
import random
import tempfile
import unittest
import xml.dom.minidom as minidom
from pathlib import Path

from starweave import __version__, parse_print
from starweave.cli import main
from starweave.compare import render_compare_html
from starweave.epigraph import compose, word_count
from starweave.layers import DEFAULT_LAYERS, Constellation
from starweave.options import (
    DEFAULT_PRINT_DPI,
    PRINT_PRESETS,
    WALLPAPER_PRESETS,
    RenderOptions,
    inch_to_px,
    mm_to_px,
)
from starweave.render import render_poster
from starweave.scene import render_scene
from starweave.webexport import explorer_html
from starweave.world import World


def parse(svg: str) -> minidom.Document:
    return minidom.parseString(svg)


def run_cli(args: list[str]) -> tuple[int, str, str]:
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(args)
    return code, out.getvalue(), err.getvalue()


class VersionTests(unittest.TestCase):
    def test_version_is_070(self) -> None:
        # Package version advances with each release; 0.7 features remain.
        self.assertGreaterEqual(tuple(int(p) for p in __version__.split(".")[:2]), (0, 7))


class PrintSizeTests(unittest.TestCase):
    def test_preset_dimensions_96dpi(self) -> None:
        self.assertEqual(parse_print("a4"), (794, 1123))
        self.assertEqual(parse_print("a3"), (1123, 1587))
        self.assertEqual(parse_print("letter"), (816, 1056))
        self.assertEqual(parse_print("tabloid"), (1056, 1632))
        self.assertEqual(parse_print("poster-18x24"), (1728, 2304))

    def test_preset_dimensions_300dpi(self) -> None:
        self.assertEqual(parse_print("a4", 300), (2480, 3508))
        self.assertEqual(parse_print("a3", 300), (3508, 4961))
        self.assertEqual(parse_print("letter", 300), (2550, 3300))
        self.assertEqual(parse_print("tabloid", 300), (3300, 5100))
        self.assertEqual(parse_print("poster-18x24", 300), (5400, 7200))

    def test_mm_and_inch_helpers(self) -> None:
        self.assertEqual(mm_to_px(210, 96), 794)
        self.assertEqual(inch_to_px(8.5, 96), 816)
        self.assertEqual(DEFAULT_PRINT_DPI, 96)

    def test_presets_do_not_disturb_wallpaper(self) -> None:
        self.assertEqual(set(WALLPAPER_PRESETS), {"desktop", "1080p", "1440p", "4k"})
        self.assertEqual(
            set(PRINT_PRESETS),
            {"a4", "a3", "letter", "tabloid", "poster-18x24"},
        )
        self.assertFalse(set(PRINT_PRESETS) & set(WALLPAPER_PRESETS))

    def test_unknown_and_bad_dpi(self) -> None:
        with self.assertRaises(ValueError):
            parse_print("not-a-page")
        with self.assertRaises(ValueError):
            parse_print("a4", 0)
        with self.assertRaises(ValueError):
            parse_print("desktop")  # wallpaper names stay out of print

    def test_cli_print_a4(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "a4.svg"
            code, _, _ = run_cli([
                "print sky", "--print", "a4", "--out", str(out),
                "--stars", "20", "--quiet",
            ])
            self.assertEqual(code, 0)
            svg = out.read_text(encoding="utf-8")
            self.assertIn('width="794"', svg)
            self.assertIn('height="1123"', svg)

    def test_cli_print_letter_300dpi(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "letter.svg"
            code, _, _ = run_cli([
                "letter sky", "--print", "letter", "--dpi", "300",
                "--out", str(out), "--stars", "15", "--quiet",
            ])
            self.assertEqual(code, 0)
            svg = out.read_text(encoding="utf-8")
            self.assertIn('width="2550"', svg)
            self.assertIn('height="3300"', svg)

    def test_cli_print_and_wallpaper_conflict(self) -> None:
        with self.assertRaises(SystemExit):
            run_cli(["seed", "--print", "a4", "--wallpaper", "1080p", "--describe"])


class ConstellationTests(unittest.TestCase):
    def test_layer_registered(self) -> None:
        names = {layer.name for layer in DEFAULT_LAYERS}
        self.assertIn("constellation", names)
        self.assertIn("constellations", names)
        self.assertIsInstance(Constellation(), Constellation)

    def test_feature_flag_present(self) -> None:
        world = World.from_seed("flag check", "aurora")
        self.assertIn("constellation", world.features)
        self.assertIsInstance(world.features["constellation"], bool)

    def test_stars_stream_unchanged_with_or_without_layer(self) -> None:
        seed = "composability constellation"
        probes = ("stars", "nebula", "planets", "background", "galaxy", "name")
        w_off = World.from_seed(seed, "aurora")
        w_off.features["constellation"] = False
        draws_off = {name: [w_off.stream(name).random() for _ in range(6)] for name in probes}

        w_on = World.from_seed(seed, "aurora")
        w_on.features["constellation"] = True
        draws_on = {name: [w_on.stream(name).random() for _ in range(6)] for name in probes}
        self.assertEqual(draws_off, draws_on)

        opts = RenderOptions(width=400, height=300, stars=40, planets=2)
        star_layers = tuple(L for L in DEFAULT_LAYERS if L.name in ("background", "stars"))
        svg_off = render_scene(w_off, opts, star_layers)
        svg_on = render_scene(w_on, opts, star_layers)
        # Paint of the stars layer is identical; metadata may list the flag.
        def strip_meta(svg: str) -> str:
            start = svg.find("<metadata")
            end = svg.find("</metadata>", start)
            if start < 0 or end < 0:
                return svg
            return svg[:start] + svg[end + len("</metadata>") :]

        self.assertEqual(strip_meta(svg_off), strip_meta(svg_on))

    def test_disabled_layer_draws_nothing(self) -> None:
        world = World.from_seed("no asterism", "aurora")
        world.features["constellation"] = False
        svg = render_scene(world, RenderOptions(width=200, height=200), (Constellation(),))
        self.assertNotIn("-constellation", svg)

    def test_enabled_layer_is_deterministic(self) -> None:
        world = World.from_seed("named sky figure", "synthwave")
        world.features["constellation"] = True
        opts = RenderOptions(width=700, height=500, stars=60)
        svg = render_scene(world, opts)
        parse(svg)
        self.assertIn("-constellation", svg)
        again = World.from_seed("named sky figure", "synthwave")
        again.features["constellation"] = True
        self.assertEqual(svg, render_scene(again, opts))

    def test_cli_list_layers_includes_constellation(self) -> None:
        code, out, _ = run_cli(["--list-layers"])
        self.assertEqual(code, 0)
        self.assertIn("constellation", out)


class EpigraphTests(unittest.TestCase):
    def test_epigraph_stable_for_a_seed(self) -> None:
        a = World.from_seed("quiet harbor", "aurora").epigraph
        b = World.from_seed("quiet harbor", "aurora").epigraph
        self.assertEqual(a, b)
        n = word_count(a)
        self.assertGreaterEqual(n, 6)
        self.assertLessEqual(n, 10)
        self.assertNotEqual(a, World.from_seed("other harbor", "aurora").epigraph)

    def test_compose_word_counts(self) -> None:
        rng = random.Random(0)
        lengths: set[int] = set()
        for _ in range(250):
            line = compose(rng)
            n = word_count(line)
            self.assertGreaterEqual(n, 6, line)
            self.assertLessEqual(n, 10, line)
            lengths.add(n)
        self.assertTrue({6, 7, 8, 9, 10} <= lengths)

    def test_epigraph_uses_own_stream(self) -> None:
        w = World.from_seed("stream island epigraph", "ember")
        a = w.stream("epigraph").random()
        b = w.stream("stars").random()
        self.assertNotEqual(a, b)
        self.assertEqual(a, w.stream("epigraph").random())

    def test_epigraph_appears_on_poster(self) -> None:
        world = World.from_seed("faint line seed", "aurora")
        svg = render_poster("faint line seed", width=400, height=300, stars=20)
        self.assertIn(world.epigraph, svg)

    def test_caption_override(self) -> None:
        svg = render_poster(
            "override me",
            width=400,
            height=300,
            stars=20,
            caption="a custom caption under the title",
        )
        self.assertIn("a custom caption under the title", svg)

    def test_cli_caption(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "c.svg"
            code, _, _ = run_cli([
                "caption seed", "--caption", "we keep a lantern for night",
                "--out", str(out), "--width", "320", "--height", "200",
                "--stars", "12", "--quiet",
            ])
            self.assertEqual(code, 0)
            self.assertIn("we keep a lantern for night", out.read_text(encoding="utf-8"))


class CompareHtmlTests(unittest.TestCase):
    def test_compare_html_contains_seeds_and_diff(self) -> None:
        html = render_compare_html(
            "seed alpha",
            "seed beta",
            width=320,
            height=200,
            stars=20,
            planets=1,
        )
        self.assertIn("seed alpha", html)
        self.assertIn("seed beta", html)
        self.assertTrue("differ" in html.lower())
        self.assertIn("turbulence", html)
        self.assertIn("brightness", html)
        self.assertIn("density", html)
        self.assertIn("<svg", html)
        self.assertNotIn("<?xml", html)

    def test_cli_compare_html(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "cmp.html"
            code, stdout, _ = run_cli([
                "compare", "orbit coffee", "midnight compiler",
                "--html", str(out),
                "--width", "280", "--height", "180", "--stars", "15", "--quiet",
            ])
            self.assertEqual(code, 0)
            html = out.read_text(encoding="utf-8")
            self.assertIn("orbit coffee", html)
            self.assertIn("midnight compiler", html)
            self.assertTrue("differ" in html.lower() or "turbulence" in html)

    def test_compare_identical_seeds(self) -> None:
        html = render_compare_html("same", "same", width=240, height=160, stars=12)
        self.assertIn("same", html)
        self.assertIn("do not differ", html)
        self.assertIn("turbulence", html)


class ExplorerV070Tests(unittest.TestCase):
    def test_explorer_has_print_epigraph_and_download(self) -> None:
        html = explorer_html()
        self.assertIn("printsz", html)
        self.assertIn("poster-18x24", html)
        self.assertIn("epigraph", html)
        self.assertIn("download SVG", html)
        self.assertIn("copy-seed", html)
        self.assertIn("?print=", html)


if __name__ == "__main__":
    unittest.main()
