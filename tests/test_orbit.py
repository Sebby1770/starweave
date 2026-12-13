"""Orbit projects must mean the same thing in the CLI, Studio and portable viewer."""

from __future__ import annotations

import io
import json
import math
import re
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from html import escape
from pathlib import Path
from unittest.mock import patch

from starweave.cli import main
from starweave.orbit import normalize_orbit, render_orbit
from starweave.studio_api import StudioAPI

BUDGET = 16 * 1024
PROJECT = {
    "seed": "Círculo de hielo ☀",
    "biome": "ice",
    "seconds": 3,
    "score": "pulse",
    "rings": False,
    "view": {"lon": 45.25, "lat": -10.75},
    "waypoints": [
        {"name": "West", "lon": -180, "lat": -90, "zoom": 0.5},
        {"name": "East", "lon": 180, "lat": 90, "zoom": 4},
    ],
}


class OrbitDemoTests(unittest.TestCase):
    def test_readme_demo_matches_portable_renderer(self):
        root = Path(__file__).resolve().parents[1]
        demo = root / "examples"
        recipe = (demo / "aurelia.json").read_bytes()
        with zipfile.ZipFile(demo / "aurelia.zip") as archive:
            self.assertCountEqual(
                archive.namelist(), ["Aurelia.html", "aurelia.json", "LICENSE.txt"]
            )
            self.assertEqual(archive.read("aurelia.json"), recipe)
            self.assertEqual(
                archive.read("LICENSE.txt"), (root / "LICENSE").read_bytes()
            )
            self.assertTrue(
                archive.read("Aurelia.html")
                == render_orbit(json.loads(recipe)).encode(),
                "Rebuild the demo with PYTHONPATH=src python3 scripts/build_orbit_demo.py",
            )


class OrbitSchemaTests(unittest.TestCase):
    def test_defaults_and_independent_round_trips(self):
        default = normalize_orbit({})
        self.assertEqual(default["version"], 1)
        self.assertEqual(default["seed"], "Aurelia")
        self.assertEqual(default["view"], {"lon": 20, "lat": 18, "zoom": 1})
        self.assertEqual(default["seconds"] * len(default["waypoints"]), 12)
        self.assertEqual(normalize_orbit(default), default)
        default["view"]["lon"] = 0
        default["waypoints"].clear()
        self.assertEqual(normalize_orbit({})["view"]["lon"], 20)
        self.assertEqual(len(normalize_orbit({})["waypoints"]), 3)

        source = deepcopy(PROJECT)
        project = normalize_orbit(source)
        self.assertEqual(project["view"]["zoom"], 1)
        self.assertEqual(project["waypoints"], PROJECT["waypoints"])
        self.assertEqual(normalize_orbit(json.loads(json.dumps(project))), project)
        project["waypoints"][1]["name"] = "New name"
        self.assertEqual(source, PROJECT)

    def test_boundaries_and_longest_flight(self):
        stops = [{**p, "name": "星" * 32} for p in PROJECT["waypoints"] * 4]
        for biome in ("ocean", "desert", "forest", "ice", "volcanic"):
            with self.subTest(biome=biome):
                world = {
                    "seed": "λ" * 64,
                    "biome": biome,
                    "waypoints": stops,
                    "sea": 0,
                    "atmosphere": 100,
                    "clouds": 0,
                    "tilt": -45,
                    "light": 180,
                    "score": "silent",
                    "seconds": 6,
                }
                result = normalize_orbit(world)
                self.assertEqual(result["seconds"] * len(result["waypoints"]), 48)
                self.assertEqual(result["biome"], biome)
                self.assertEqual(result["waypoints"], stops)
        normalize_orbit(
            dict(sea=100, atmosphere=0, clouds=100, tilt=45, light=-180, seconds=2)
        )

    def test_no_implicit_coercions_or_out_of_range_settings(self):
        cases = {
            "version": (0, 2, 1.0, "1", True),
            "seed": (None, " ", "a\tb", "a\nb", "x" * 65, "\u200b", "\ud800"),
            "rings": (1, 0, "false", None),
            "biome": ([], "earth"),
            "score": (True, "unknown"),
            "seconds": (1, 7, 3.0, "3", True),
            "light": (-181, 181, 0.5),
            "tilt": (-46, 46, 1.5),
        }
        for field in ("sea", "clouds", "atmosphere"):
            cases[field] = (-1, 101, True, 0.5, "10", None)
        for field, values in cases.items():
            for value in values:
                with (
                    self.subTest(field=field, value=value),
                    self.assertRaises(ValueError),
                ):
                    normalize_orbit({field: value})

    def test_strict_camera_and_waypoint_validation(self):
        stop = PROJECT["waypoints"][0]
        cases = [None, [], {"unexpected": "field"}, {"view": stop}, {"view": []}]
        for invalid in (None, {}, [], [stop], [stop] * 9, [stop, {}]):
            cases.append({"waypoints": invalid})
        for key, value in (
            ("lon", -180.01),
            ("lat", 90.01),
            ("zoom", 0.49),
            ("zoom", 4.01),
            ("lon", math.nan),
            ("lat", math.inf),
            ("zoom", -math.inf),
            ("lat", False),
            ("lon", "3"),
            ("pitch", 45),
        ):
            cases.append({"view": {**PROJECT["view"], key: value}})
            cases.append({"waypoints": [stop, {**stop, key: value}]})
        for name in (None, "  ", "a" * 33, "a\nb", "\u200b", "\0", 5):
            cases.append({"waypoints": [stop, {**stop, "name": name}]})
        for case in cases:
            with self.subTest(case=case), self.assertRaises(ValueError):
                normalize_orbit(case)


class PortableOrbitTests(unittest.TestCase):
    def test_deterministic_self_contained_viewer_with_both_renderers(self):
        html = render_orbit(PROJECT)
        self.assertEqual(html, render_orbit(normalize_orbit(PROJECT)))
        self.assertEqual(html, render_orbit(dict(reversed(list(PROJECT.items())))))
        for name in (
            "createGlobe",
            "createSoftwareGlobe",
            "createFlight",
            "generateFields",
        ):
            self.assertIn(f"function {name}(", html)
        self.assertIn("default-src 'none'", html)
        self.assertNotRegex(html, r"<(?:script|link)\b[^>]*(?:src|href)=")
        self.assertNotRegex(html, r"(?m)^\s*(import|export)\s+")

    def test_labels_and_template_tokens_are_literal_data(self):
        seed = "</title></ScRiPt> λ & ' /*PROJECT*/ /*MODULES*/ <!--TITLE-->"
        project = deepcopy(PROJECT)
        project["seed"] = seed
        project["waypoints"][0]["name"] = "</script><script>α"
        html = render_orbit(project)
        self.assertIn("<title>" + escape(seed), html)
        self.assertEqual(html.lower().count("</script>"), 1)
        self.assertEqual(html.lower().count("<script"), 1)
        start = re.search(r"(?m)^const project\s*=\s*(?=\{)", html)
        self.assertIsNotNone(start)
        recovered, _ = json.JSONDecoder().raw_decode(html, start.end())
        self.assertEqual(recovered, normalize_orbit(project))


class OrbitCommandTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / "project.json"
        self.source.write_bytes(json.dumps(PROJECT).encode())
        self.out = self.source.parent / "worlds" / "ice.html"

    def invoke(self, *args):
        log = io.StringIO()
        with redirect_stdout(log):
            self.assertEqual(main(["orbit", *map(str, args)]), 0)
        return log.getvalue()

    def invalid(self, *args):
        error = io.StringIO()
        with redirect_stderr(error), self.assertRaises(SystemExit) as failed:
            main(["orbit", *map(str, args)])
        self.assertEqual(failed.exception.code, 2)
        self.assertIn("error:", error.getvalue())

    def test_checks_without_writing_and_honors_project_overrides(self):
        self.source.write_bytes(self.source.read_bytes().ljust(BUDGET))
        args = [
            "--project",
            self.source,
            "--biome",
            "forest",
            "--sea",
            "0",
            "--out",
            self.out,
        ]
        with patch("starweave.orbit.render_orbit") as compile_html:
            log = self.invoke(*args, "--check")
            compile_html.assert_not_called()
        self.assertIn("6s", log)
        self.assertFalse(self.out.parent.exists())
        self.invoke(*args)
        expected = {**PROJECT, "biome": "forest", "sea": 0}
        self.assertEqual(self.out.read_bytes(), render_orbit(expected).encode())
        self.assertEqual(json.loads(self.source.read_bytes()), PROJECT)

    def test_seed_and_default_paths(self):
        self.invoke("Blue hour", "--out", self.out)
        self.assertEqual(
            self.out.read_bytes(), render_orbit({"seed": "Blue hour"}).encode()
        )
        self.assertIn("Aurelia", self.invoke("--check"))
        self.invalid("Two seeds", "--project", self.source, "--check")
        self.invalid("--out", self.out.with_suffix(".svg"))

    def test_invalid_files_leave_an_existing_output_intact(self):
        self.out.parent.mkdir()
        self.out.write_bytes(b"original")
        for raw in (
            b"[]",
            b"{",
            b"\xff",
            b'{"seed":"X","seed":"Y"}',
            b'{"view":{"lon":1,"lat":1,"lon":2}}',
            b'{"sea":-1}',
            b"{}".ljust(BUDGET + 1),
        ):
            self.source.write_bytes(raw)
            with self.subTest(prefix=raw[:40]):
                self.invalid("--project", self.source, "--out", self.out)
                self.assertEqual(self.out.read_bytes(), b"original")
        self.source.unlink()
        self.invalid("--project", self.source, "--check")

    def test_protect_project_from_same_file_output(self):
        self.out.parent.mkdir()
        self.source.rename(self.out)
        self.invalid("--project", self.out, "--out", self.out)
        self.assertEqual(json.loads(self.out.read_bytes()), PROJECT)


class OrbitApiTests(unittest.TestCase):
    def setUp(self):
        self.api = StudioAPI()

    def test_catalog_and_both_endpoints_share_canonical_settings(self):
        status, _, catalog, _ = self.api.request("/api/catalog")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(catalog)["orbit"], normalize_orbit({}))
        raw = json.dumps(PROJECT, ensure_ascii=False)
        exact = raw + " " * (BUDGET - len(raw.encode()))
        status, mime, data, _ = self.api.request("/api/orbit", exact)
        self.assertEqual(status, 200)
        self.assertTrue(mime.startswith("application/json"))
        self.assertEqual(json.loads(data), normalize_orbit(PROJECT))
        for source in (exact, data.decode()):
            status, mime, html, _ = self.api.request("/api/globe", source)
            self.assertEqual(status, 200)
            self.assertTrue(mime.startswith("text/html"))
            self.assertEqual(html, render_orbit(PROJECT).encode())

    def test_reject_ambiguous_inputs_and_enforce_utf8_byte_budget(self):
        oversized = '{"seed":"λ"}'.ljust(BUDGET)
        for path in ("/api/globe", "/api/orbit"):
            for body, expected in (
                (None, 405),
                (oversized, 413),
                ("[]", 400),
                ("{}", 200),
                ('{"sea":1,"sea":2}', 400),
                ('{"seed":" "}', 400),
                ('{"waypoints":[]}', 400),
                ('{"tilt":true}', 400),
                ('{"view":{"lon":1,"lat":2,"zoom":1e999}}', 400),
            ):
                with self.subTest(path=path, body=body and body[:50]):
                    status, mime, data, _ = self.api.request(path, body)
                    self.assertEqual(status, expected)
                    if status >= 400:
                        self.assertTrue(mime.startswith("application/json"))
                        self.assertTrue(json.loads(data)["error"])
