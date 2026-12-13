"""Cinema project validation, paint order and portable delivery through both APIs."""

from __future__ import annotations

import contextlib
import io
import json
import re
import tempfile
import threading
import unittest
import xml.etree.ElementTree as ET
from copy import deepcopy
from html import escape
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

from starweave.cli import main
from starweave.film import (
    FORMATS,
    normalize_project,
    render_film,
    render_planes,
    shot_recipe,
)
from starweave.recipe import render_recipe
from starweave.studio import MAX_BODY, StudioHTTPServer
from starweave.validate import MAX_METADATA_BYTES

RECIPE = {
    "seed": "Long night",
    "style": "frontier",
    "stars": 21,
    "layers": ["background", "stars"],
}
SHOT = {"recipe": RECIPE}
PROJECT = {"shots": [SHOT]}


def film_payload(html: str) -> dict:
    """Read the JSON value assigned to the inline player's data variables."""
    match = re.search(r"const\s*\{\s*project,\s*paintings,\s*order\s*\}\s*=\s*", html)
    if not match:
        raise AssertionError("No embedded film data")
    return json.JSONDecoder().raw_decode(html, match.end())[0]


def artwork(svg: str) -> list[bytes]:
    """Retain the order of every painted node, independent of the outer document."""
    return [
        ET.tostring(node)
        for node in ET.fromstring(svg)
        if node.tag.rsplit("}", 1)[-1] not in {"defs", "metadata"}
    ]


class ProjectTests(unittest.TestCase):
    def test_defaults_and_ownership(self):
        raw = deepcopy(PROJECT)
        normalized = normalize_project(raw)
        self.assertEqual(normalized["version"], 1)
        self.assertEqual(normalized["format"], "wide")
        self.assertEqual(normalized["score"], "ambient")
        shot = normalized["shots"][0]
        self.assertEqual(
            (shot["motion"], shot["seconds"], shot["transition"]),
            ("push", 4, "dissolve"),
        )
        self.assertEqual(normalize_project(normalized), normalized)
        shot["recipe"]["layers"].append("planets")
        self.assertEqual(raw, PROJECT)

    def test_bounds_on_shots_and_total_duration(self):
        shots = [{**SHOT, "seconds": 6} for _ in range(8)]
        project = {
            "title": "星" * 80,
            "format": "portrait",
            "score": "pulse",
            "shots": shots,
        }
        self.assertEqual(len(normalize_project(project)["shots"]), 8)
        with self.assertRaisesRegex(ValueError, "48"):
            normalize_project(
                {**project, "shots": [*shots[:-1], {**SHOT, "seconds": 7}]}
            )
        for invalid in ([], [SHOT] * 9, {}, None):
            with self.subTest(shots=invalid), self.assertRaises(ValueError):
                normalize_project({"shots": invalid})

    def test_rejects_unknown_and_malformed_fields_before_painting(self):
        cases = [
            {"version": True},
            {"version": 2},
            {"duration": 4},
            {"title": "  "},
            {"title": "x" * 81},
            {"title": "a\x00"},
            {"score": "unknown"},
            {"format": "vertical"},
            {"shots": ["x"]},
        ]
        for extra in (
            {"seconds": True},
            {"seconds": 2.0},
            {"seconds": 1},
            {"seconds": 9},
            {"label": "x" * 65},
            {"motion": "pan"},
            {"transition": "wipe"},
            {"label": None},
            {"effect": "blur"},
            {"recipe": None},
            {"recipe": {**RECIPE, "seed": " "}},
            {"recipe": {**RECIPE, "stars": 5001}},
            {"recipe": {**RECIPE, "layers": ["background", "background"]}},
        ):
            cases.append({"shots": [SHOT, {**SHOT, **extra}]})
        with patch("starweave.film.render_planes") as paint:
            for case in cases:
                with self.subTest(case=case), self.assertRaises(ValueError):
                    render_film({**PROJECT, **case})
            paint.assert_not_called()

    def test_format_overrides_dimensions_and_timeline_controls_motion(self):
        recipe = {
            **RECIPE,
            "width": 256,
            "height": 512,
            "animate": True,
            "minify": True,
        }
        self.assertEqual(
            FORMATS,
            {"wide": (1280, 720), "portrait": (720, 1280), "square": (960, 960)},
        )
        for name, size in FORMATS.items():
            normalized = shot_recipe(recipe, name)
            self.assertEqual((normalized["width"], normalized["height"]), size)
            self.assertFalse(normalized["animate"])
            self.assertFalse(normalized["minify"])
        self.assertTrue(recipe["animate"])
        self.assertEqual(recipe["width"], 256)


class PlaneTests(unittest.TestCase):
    def assert_planes(self, recipe, planes):
        # Concatenating plate bodies must recreate the renderer's original scene.
        self.assertEqual(
            [node for plane in planes for node in artwork(plane["svg"])],
            artwork(render_recipe(recipe)),
        )
        for plane in planes:
            svg = plane["svg"]
            self.assertNotIn("<metadata>", svg)
            self.assertNotIn("<animate", svg)
            self.assertNotIn("@keyframes", svg)
            root = ET.fromstring(svg)
            self.assertEqual(
                root.get("viewBox"), f"0 0 {recipe['width']} {recipe['height']}"
            )
            ids = {node.get("id") for node in root.iter() if "id" in node.attrib}
            references = set(re.findall(r'(?:url\(#|href="#)([^")]+)', svg))
            self.assertLessEqual(references, ids)

    def test_depth_and_composition_across_renderers(self):
        for style, depths in {
            "classic": [0.45, -1],
            "frontier": [0, 0.45, 1, -1],
            "tidal": [0, 0.45, 0.95, 1, -1],
            "metropolis": [0, 0.45, 0.62, 0.84, 1, -1],
        }.items():
            with self.subTest(style=style):
                raw = dict(
                    seed="Aurora",
                    style=style,
                    theme="ice",
                    stars=14,
                    planets=2,
                    animate=True,
                )
                recipe = shot_recipe(raw, "portrait")
                planes = render_planes(recipe)
                self.assertEqual([p["depth"] for p in planes], depths)
                self.assert_planes(recipe, planes)

    def test_interleaved_depths_preserve_user_order_within_memory_limit(self):
        layers = [
            "background",
            "planets",
            "stars",
            "title",
            "horizon",
            "stamp",
            "nebula",
            "fingerprint",
        ]
        recipe = shot_recipe({**RECIPE, "layers": layers, "stamp": True}, "square")
        planes = render_planes(recipe)
        self.assertLessEqual(len(planes), 6)
        self.assert_planes(recipe, planes)


class PortableFilmTests(unittest.TestCase):
    def test_portable_film_deduplicates_art_but_preserves_shot_edits(self):
        other = {**RECIPE, "variant": 3}
        resized = {
            **RECIPE,
            "animate": True,
            "width": 1920,
            "height": 1080,
            "minify": True,
        }
        project = {
            "format": "square",
            "score": "silent",
            "shots": [
                SHOT,
                {"recipe": other, "motion": "left", "transition": "fade", "seconds": 2},
                {
                    "recipe": resized,
                    "motion": "still",
                    "transition": "cut",
                    "label": "Reprise",
                    "seconds": 8,
                },
            ],
        }
        with patch("starweave.film.render_planes", wraps=render_planes) as paint:
            html = render_film(project)
            self.assertEqual(paint.call_count, 2)
        self.assertEqual(html, render_film(normalize_project(project)))
        data = film_payload(html)
        self.assertEqual(data["project"], normalize_project(project))
        self.assertEqual(data["order"], [0, 1, 0])
        self.assertEqual(
            data["paintings"],
            [render_planes(shot_recipe(r, "square")) for r in (RECIPE, other)],
        )
        self.assertIn("<canvas", html)
        self.assertNotRegex(html, r"<(?:script|link)\b[^>]*(?:src|href)=")

    def test_titles_labels_and_metadata_are_data_inside_the_player(self):
        text = "</script></title> & 星 /*ENGINE*/ /*DATA*/ <!--TITLE-->"
        project = {
            "title": text,
            "shots": [{"recipe": {**RECIPE, "seed": text}, "label": text}],
        }
        html = render_film(project)
        self.assertIn(f"<title>{escape(text)}</title>", html)
        self.assertEqual(html.lower().count("</script>"), 1)
        self.assertEqual(film_payload(html)["project"], normalize_project(project))


class FilmCliTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.source = Path(directory.name) / "reel.json"
        self.source.write_text(json.dumps(PROJECT), encoding="utf-8")
        self.output = self.source.parent / "screening" / "film.html"

    def test_check_does_not_allocate_or_write_and_export_round_trips(self):
        args = ["film", str(self.source), "--out", str(self.output)]
        log = io.StringIO()
        with (
            contextlib.redirect_stdout(log),
            patch("starweave.film.render_film") as render,
        ):
            self.assertEqual(main(args + ["--check"]), 0)
            render.assert_not_called()
        self.assertIn("4s", log.getvalue())
        self.assertFalse(self.output.parent.exists())
        with contextlib.redirect_stdout(log):
            self.assertEqual(main(args), 0)
        self.assertEqual(self.output.read_bytes(), render_film(PROJECT).encode())

    def cli_error(self, *args):
        errors = io.StringIO()
        with (
            contextlib.redirect_stderr(errors),
            self.assertRaises(SystemExit) as failed,
        ):
            main(["film", *map(str, args)])
        self.assertEqual(failed.exception.code, 2)
        self.assertIn("error:", errors.getvalue())

    def test_malformed_inputs_preserve_existing_output(self):
        self.output.parent.mkdir()
        self.output.write_bytes(b"existing")
        for raw in (
            b'{"shots":[],"shots":[{"recipe":{"seed":"valid"}}]}',
            b"\xff",
            b"[]",
            b"{",
            json.dumps(PROJECT).encode().ljust(MAX_METADATA_BYTES + 1),
        ):
            self.source.write_bytes(raw)
            self.cli_error(self.source, "--out", self.output)
            self.assertEqual(self.output.read_bytes(), b"existing")
        self.source.unlink()
        self.cli_error(self.source, "--check")

    def test_hard_link_to_source_cannot_be_used_as_output(self):
        self.output.parent.mkdir()
        try:
            self.output.hardlink_to(self.source)
        except OSError as exc:
            self.skipTest(f"Temporary filesystem cannot create hard links: {exc}")
        self.cli_error(self.source, "--out", self.output)
        self.assertEqual(json.loads(self.source.read_bytes()), PROJECT)

    def test_refuses_wrong_extension_or_overwriting_the_project(self):
        self.cli_error(self.source, "--out", self.output.with_suffix(".svg"))
        source = self.source.rename(self.source.with_suffix(".html"))
        self.cli_error(source, "--out", source)
        self.assertEqual(json.loads(source.read_bytes()), PROJECT)


class CinemaHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = StudioHTTPServer(0)
        worker = threading.Thread(
            target=cls.server.serve_forever, args=(0.01,), daemon=True
        )
        worker.start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(worker.join, 2)
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, path, body, status=200, *, declared_size=None):
        conn = HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        try:
            headers = {"Content-Type": "application/json"}
            if declared_size is not None:
                headers["Content-Length"] = str(declared_size)
            raw = json.dumps(body).encode() if isinstance(body, dict) else body
            conn.request("GET" if raw is None else "POST", "/api/" + path, raw, headers)
            response = conn.getresponse()
            data = response.read()
            self.assertEqual(response.status, status, data[:180])
            self.assertEqual(len(data), int(response.headers["Content-Length"]))
            if response.headers.get_content_type() == "application/json":
                data = json.loads(data)
            if status >= 400:
                self.assertTrue(data["error"])
            return data, response.headers
        finally:
            conn.close()

    def test_project_validation_and_film_download_share_normalization(self):
        data, headers = self.request("project", PROJECT)
        self.assertEqual(data, normalize_project(PROJECT))
        self.assertNotIn("X-Starweave-Cache", headers)
        html, headers = self.request("film", PROJECT)
        self.assertEqual(headers.get_content_type(), "text/html")
        self.assertEqual(headers["X-Starweave-Cache"], "miss")
        self.assertEqual(html, render_film(PROJECT).encode())
        repeated, headers = self.request("film", data)
        self.assertEqual(headers["X-Starweave-Cache"], "hit")
        self.assertEqual(html, repeated)

    def test_plane_cache_keys_use_effective_render_dimensions(self):
        data = {"format": "portrait", "recipe": RECIPE}
        planes, headers = self.request("planes", data)
        self.assertEqual(planes, render_planes(shot_recipe(RECIPE, "portrait")))
        self.assertEqual(headers["X-Starweave-Cache"], "miss")
        resized = {**RECIPE, "animate": True, "width": 440, "height": 650}
        same, headers = self.request("planes", {**data, "recipe": resized})
        self.assertEqual(headers["X-Starweave-Cache"], "hit")
        self.assertEqual(planes, same)
        _, headers = self.request("planes", {**data, "format": "wide"})
        self.assertEqual(headers["X-Starweave-Cache"], "miss")

    def test_input_limits_and_schema_errors(self):
        # Whitespace padding exercises the two byte budgets with equivalent JSON.
        padded = (
            json.dumps({**PROJECT, "title": "Long body"}).encode().ljust(MAX_BODY + 1)
        )
        for name in ("project", "film", "planes"):
            self.request(name, None, 405)
            budget = MAX_BODY if name == "planes" else MAX_METADATA_BYTES
            self.request(name, b"", 413, declared_size=budget + 1)
        for name in ("project", "film"):
            self.request(name, padded)
            self.request(name, {"shots": [SHOT, {"recipe": {}}]}, 400)
            self.request(
                name, b'{"shots":[],"shots":[{"recipe":{"seed":"valid"}}]}', 400
            )
        for payload in (
            {},
            {"recipe": RECIPE, "format": []},
            {"format": "wide", "recipe": RECIPE, "extra": 1},
        ):
            self.request("planes", payload, 400)
