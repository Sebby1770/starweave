"""Contract tests for reproducible single, family and Studio renders."""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from html import escape
from pathlib import Path
from unittest.mock import patch

from starweave import RenderOptions, World, __version__, render_poster, render_scene
from starweave.cli import main
from starweave.layers import Background, Layer, Starfield
from starweave.recipe import (
    normalize_recipe,
    recipe_digest,
    recipe_from_svg,
    render_recipe,
    style_layers,
    verify_svg,
)
from starweave.themes import Theme
from starweave.validate import MAX_METADATA_BYTES, MAX_SVG_BYTES, validate_svg_text


def cli(*args: str | Path) -> tuple[int, str, str]:
    stdout, stderr = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        code = main([str(arg) for arg in args])
    return code, stdout.getvalue(), stderr.getvalue()


def envelope(params: dict) -> str:
    data = escape(json.dumps(params))
    return f'<svg><metadata><starweave data-params="{data}"/></metadata></svg>'


class RecipeTests(unittest.TestCase):
    def test_replay_every_option_in_all_styles(self) -> None:
        for style in ("classic", "frontier", "tidal", "metropolis"):
            for visible in (True, False):
                with self.subTest(style=style, visible=visible):
                    svg = render_poster(
                        'Eclipse <夜> "🌑"\n+',
                        style=style,
                        palette="auto",
                        width=440,
                        height=710,
                        variant=-12,
                        stars=22,
                        planets=3,
                        theme="ice",
                        title="Near & far",
                        caption="A | B",
                        show_title=visible,
                        stamp=True,
                        fingerprint=visible,
                        animate=True,
                        sector_stamp=True,
                        minify=visible,
                        layers=tuple(x for x in style_layers(style) if x.name != "comets"),
                    )
                    recipe = recipe_from_svg(svg)
                    self.assertEqual(recipe["version"], 1)
                    self.assertEqual(recipe["style"], style)
                    self.assertEqual(recipe["palette"], "glacier")
                    self.assertEqual(recipe["theme"], "ice")
                    self.assertEqual(recipe["show_title"], visible)
                    self.assertNotIn("comets", recipe["layers"])
                    self.assertEqual(render_recipe(recipe), svg)
                    verify_svg(svg)

    def test_layer_order_and_empty_stack_round_trip(self) -> None:
        for stack in ((Starfield(), Background()), ()):
            svg = render_poster("reordered", layers=stack, animate=True, stars=6)
            recipe = recipe_from_svg(svg)
            self.assertEqual(recipe["layers"], [layer.name for layer in stack])
            self.assertTrue(recipe["animate"])
            self.assertEqual(render_recipe(recipe), svg)

    def test_arbitrary_python_extensions_do_not_claim_portability(self) -> None:
        class CustomLayer(Layer):
            name = "background"

            def build(self, world, doc, opts):
                doc.add("<g/>")

        posters = [
            render_poster("custom", layers=(CustomLayer(),)),
            render_poster("custom", theme=Theme("ice", "rose")),
            render_scene(World.from_seed("custom"), RenderOptions()),
        ]
        for svg in posters:
            self.assertTrue(validate_svg_text(svg).ok)
            with self.assertRaisesRegex(ValueError, "no portable recipe"):
                recipe_from_svg(svg)

    def test_normalization_and_recipe_digest(self) -> None:
        raw = {"seed": "halo", "palette": "okabe-ito", "layers": ["stars", "title"]}
        recipe = normalize_recipe(raw)
        self.assertEqual(recipe["palette"], "colorblind")
        self.assertEqual(normalize_recipe(recipe), recipe)
        self.assertEqual(recipe_digest(recipe), recipe_digest(dict(reversed(recipe.items()))))
        svg = render_recipe(recipe)
        self.assertEqual(recipe, recipe_from_svg(svg))
        for change in (
            {"theme": "biolume"},
            {"style": "frontier"},
            {"minify": True},
            {"title": "different"},
            {"layers": ["title", "stars"]},
        ):
            self.assertNotEqual(recipe_digest(recipe), recipe_digest({**recipe, **change}))
        recipe["layers"].clear()
        self.assertEqual(raw["layers"], ["stars", "title"])

    def test_reject_invalid_recipes_before_rendering(self) -> None:
        with patch("starweave.render.render_poster") as render:
            for overrides in (
                {"stars": True},
                {"stars": 50_001},
                {"height": 2.0},
                {"width": 0},
                {"planets": 257},
                {"variant": 2**63},
                {"animate": 1},
                {"stamp": None},
                {"seed": "\x0b"},
                {"caption": "\ud800"},
                {"title": 7},
                {"seed": "a" * 4097},
                {"layers": ["stars", "stars"]},
                {"layers": [{}]},
                {"layers": "stars"},
                {"layers": ["import"]},
                {"style": []},
                {"palette": []},
                {"theme": {}},
                {"out": "file"},
                {"version": True},
                {"version": 2},
            ):
                with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                    render_recipe({"seed": "safe", **overrides})
            render.assert_not_called()
        for invalid in ({}, [], None):
            with self.assertRaises(ValueError):
                normalize_recipe(invalid)

    def test_studio_budget_is_tighter_than_local_replay(self) -> None:
        for key, value in (
            ("width", 8193),
            ("height", 127),
            ("seed", "   "),
            ("caption", "a" * 257),
            ("stars", 5001),
            ("planets", 25),
            ("variant", 2**31),
        ):
            data = {"seed": "test", key: value}
            self.assertEqual(normalize_recipe(data)[key], value)
            with self.assertRaises(ValueError):
                normalize_recipe(data, studio=True)

    def test_drift_diagnostics_distinguish_causes(self) -> None:
        svg = render_poster("drift", stars=12)
        with self.assertRaisesRegex(ValueError, "generator mismatch"):
            verify_svg(svg.replace(f"starweave {__version__}", "starweave 1.0.0"))
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            verify_svg(svg.replace("</svg>", "<g/></svg>"))
        params = validate_svg_text(svg).params
        self.assertIsNotNone(params)
        params["recipe"]["title"] = "edited"
        with self.assertRaisesRegex(ValueError, "checksum mismatch"):
            verify_svg(envelope(params))
        del params["recipe"]["version"]
        with self.assertRaisesRegex(ValueError, "incomplete"):
            verify_svg(envelope(params))

    def test_legacy_is_best_effort_and_cannot_verify(self) -> None:
        legacy = envelope(
            {
                "generator": "starweave 1.1.0",
                "size": [640, 320],
                "world": {"seed": "legacy", "palette": "aurora", "variant": 1},
                "stars": 12,
                "planets": 1,
                "sector": {},
                "caption": "a caption",
            }
        )
        recipe = recipe_from_svg(legacy)
        self.assertEqual(recipe["caption"], "a caption")
        self.assertTrue(recipe["sector_stamp"])
        self.assertEqual(recipe["style"], "classic")
        with self.assertRaisesRegex(ValueError, "no versioned recipe"):
            verify_svg(legacy)

    def test_xml_and_json_input_boundaries(self) -> None:
        for invalid in (
            "<!DOCTYPE svg><svg/>",
            "<svg/>",
            "<svg>oops",
            "<html/>",
            "<svg><metadata><starweave/><starweave/></metadata></svg>",
            "<svg>" * 129 + "</svg>" * 129,
            '<svg><metadata><starweave data-params=\'{"x":1,"x":2}\'/></metadata></svg>',
            envelope({"x": "x" * MAX_METADATA_BYTES}),
            envelope({"x": 10**30}),
        ):
            self.assertFalse(validate_svg_text(invalid).ok)
            with self.assertRaises(ValueError):
                recipe_from_svg(invalid)


class RecipeCliTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_style_selection_recipe_and_reproduction(self) -> None:
        src, copy = self.root / "art.svg", self.root / "copy.svg"
        self.assertEqual(
            cli(
                "Aster",
                "--style",
                "frontier",
                "--only",
                "stars,title,background",
                "--without",
                "title",
                "--theme",
                "ice",
                "--minify",
                "--no-title",
                "--out",
                src,
            )[0],
            0,
        )
        recipe = recipe_from_svg(src.read_text())
        self.assertEqual(recipe["layers"], ["background", "stars"])
        self.assertEqual(recipe["style"], "frontier")
        self.assertEqual(cli("--reproduce", src, "--out", copy)[0], 0)
        self.assertEqual(src.read_bytes(), copy.read_bytes())
        config = self.root / "render.json"
        config.write_text(json.dumps(recipe))
        self.assertEqual(cli("--recipe", config, "--out", copy)[0], 0)
        self.assertEqual(src.read_bytes(), copy.read_bytes())
        config.write_text('{"seed":"defaults"}')
        self.assertEqual(cli("--recipe", config, "--minify", "--out", copy)[0], 0)
        self.assertEqual(copy.read_text(), render_poster("defaults", minify=True))
        with self.assertRaises(SystemExit):
            cli("--recipe", config, "--reproduce", src)

    def test_failure_preserves_existing_output(self) -> None:
        src, copy = self.root / "input", self.root / "copy.svg"
        copy.write_text("do not replace")
        for data in (b'{"seed":"a","seed":"b"}', b"[]", b"\xff", b"x" * (MAX_METADATA_BYTES + 1)):
            src.write_bytes(data)
            self.assertEqual(cli("--recipe", src, "--out", copy)[0], 2)
        with src.open("wb") as f:
            f.truncate(MAX_SVG_BYTES + 1)
        code, _, err = cli("--reproduce", src, "--out", copy)
        self.assertEqual(code, 2)
        self.assertIn("16 MiB", err)
        self.assertEqual(copy.read_text(), "do not replace")

    def test_verify_checks_raw_bytes_and_processes_all_files(self) -> None:
        good, drift = self.root / "good.svg", self.root / "drift.svg"
        data = render_poster("drift", stars=20).encode("utf-8")
        good.write_bytes(data)
        drift.write_bytes(data.replace(b"\n", b"\r\n"))
        code, report, _ = cli("verify", good, drift, self.root / "missing", "--json")
        self.assertEqual(code, 1)
        self.assertEqual([row["ok"] for row in json.loads(report)], [True, False, False])
        self.assertEqual(cli("verify", good, "--quiet"), (0, "", ""))
        self.assertIn("FAIL", cli("verify", drift)[1])

    def test_reproducible_pack_and_artifact_digests(self) -> None:
        paths = [self.root / "a.zip", self.root / "b.zip"]
        for path in paths:
            self.assertEqual(
                cli(
                    "pack",
                    "Alpha",
                    "β",
                    "--style",
                    "frontier",
                    "--theme",
                    "noir",
                    "--out",
                    path,
                )[0],
                0,
            )
        self.assertEqual(paths[0].read_bytes(), paths[1].read_bytes())
        with zipfile.ZipFile(paths[0]) as archive:
            manifest = json.loads(archive.read("manifest.json"))
            self.assertEqual(manifest["style"], "frontier")
            for member in manifest["members"]:
                data = archive.read(member["path"])
                self.assertEqual(member["sha256"], hashlib.sha256(data).hexdigest())
                self.assertEqual(member["palette"], "noir")
                self.assertEqual(archive.getinfo(member["path"]).date_time[0], 1980)
                verify_svg(data.decode("utf-8"))

    def test_batch_and_seed_list_pack(self) -> None:
        self.assertEqual(
            cli(
                "batch",
                "family",
                "--style",
                "frontier",
                "--count",
                "2",
                "--theme",
                "ice",
                "--minify",
                "--out",
                self.root,
                "--quiet",
            )[0],
            0,
        )
        manifest = json.loads((self.root / "manifest.json").read_text())
        for member in manifest["members"]:
            data = (self.root / member["path"]).read_bytes()
            self.assertEqual(member["sha256"], hashlib.sha256(data).hexdigest())
            verify_svg(data.decode())
        seeds = self.root / "seeds"
        seeds.write_text("A\nB")
        pack = self.root / "seeds.zip"
        self.assertEqual(
            cli(
                "--seed-list",
                seeds,
                "--pack",
                pack,
                "--style",
                "frontier",
                "--only",
                "stars",
                "--variant",
                "-5",
                "--sector-stamp",
            )[0],
            0,
        )
        with zipfile.ZipFile(pack) as archive:
            recipe = recipe_from_svg(archive.read("000_A.svg").decode())
            self.assertEqual(recipe["layers"], ["stars"])
            self.assertTrue(recipe["sector_stamp"])
            self.assertEqual(recipe["variant"], -5)

    def test_gallery_morph_and_compare_use_frontier(self) -> None:
        code, layers, _ = cli("--style", "frontier", "--list-layers")
        self.assertEqual(code, 0)
        self.assertEqual(layers.splitlines(), [layer.name for layer in style_layers("frontier")])
        with self.assertRaises(SystemExit):
            cli("A", "--style", "frontier", "--only", "blackhole")
        output = self.root / "preview.html"
        for args in (
            ("A", "--gallery", "2", "--out"),
            ("A", "--morph", "B", "--frames", "2", "--out"),
            ("compare", "A", "B", "--html"),
        ):
            self.assertEqual(cli(*args, output, "--style", "frontier")[0], 0)
            self.assertIn('data-layer="background"', output.read_text())


if __name__ == "__main__":
    unittest.main()
