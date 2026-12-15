"""Orrery project interchange, offline publishing and transit photometry."""

import csv
import io
import json
import math
import re
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from html import escape
from pathlib import Path
from unittest.mock import patch

from starweave import light_curve, normalize_system, render_system
from starweave.cli import main
from starweave.studio_api import StudioAPI

BUDGET = 16 * 1024
PLANET = {
    "name": "Après minuit",
    "biome": "ocean",
    "rings": False,
    "radius": 1,
    "axis": 1,
    "eccentricity": 0,
    "periapsis": 0,
    "phase": 0,
    "inclination": 0,
}
PROJECT = {
    "seed": "Transit λ",
    "mass": 1,
    "radius": 1,
    "day": 0,
    "selected": 0,
    "planets": [PLANET, dict(PLANET, name="Beyond", inclination=10)],
}
HEADER = [
    "day",
    "hours_from_mid",
    "x_star_radii",
    "z_star_radii",
    "relative_flux",
    "drop_ppm",
]


class LightCurveTests(unittest.TestCase):
    def samples(self, project):
        rows = csv.reader(io.StringIO(light_curve(project)))
        self.assertEqual(next(rows), HEADER)
        samples = [list(map(float, row)) for row in rows]
        self.assertEqual(len(samples), 501)
        for row in samples:
            self.assertEqual(len(row), len(HEADER))
            self.assertTrue(all(map(math.isfinite, row)))
        return samples

    def test_time_position_flux_and_parts_per_million(self):
        samples = self.samples(PROJECT)
        mid = 365.25 / 4
        depth = (6371 / 695700) ** 2
        self.assertEqual(samples[250][0:2], [mid, 0])
        self.assertAlmostEqual(samples[250][4], 1 - depth, places=11)
        self.assertAlmostEqual(samples[250][5], depth * 1e6, places=5)
        self.assertEqual(samples[0][4:], [1, 0])
        self.assertEqual(samples[-1][4:], [1, 0])
        previous = -math.inf
        for day, hours, x, z, flux, drop in samples:
            self.assertGreater(day, previous)
            previous = day
            self.assertAlmostEqual((day - mid) * 24, hours, places=8)
            # Circular, edge-on projection is sinusoidal in time.
            projected = math.cos(math.tau * day / 365.25) * 149597870.7 / 695700
            self.assertAlmostEqual(x, projected, places=9)
            self.assertEqual(z, 0)
            self.assertLessEqual(flux, 1)
            self.assertGreaterEqual(flux, 1 - depth - 1e-12)
            self.assertAlmostEqual(drop, (1 - flux) * 1e6, delta=1.1e-6)

    def test_epoch_selects_next_event_and_misses_remain_flat(self):
        after = self.samples(dict(PROJECT, day=100))
        self.assertEqual(after[250][0], 365.25 * 1.25)
        miss = self.samples(dict(PROJECT, selected=1))
        self.assertTrue(all(row[4:] == [1, 0] for row in miss))
        self.assertGreater(miss[250][3], 1)

    def test_project_labels_never_become_csv_fields(self):
        labeled = dict(
            PROJECT,
            seed="=demo, λ",
            planets=[dict(PLANET, name="+5,5"), PROJECT["planets"][1]],
        )
        self.assertEqual(light_curve(labeled), light_curve(PROJECT))


class PortableSystemTests(unittest.TestCase):
    def test_portable_document_round_trip_without_asset_requests(self):
        html = render_system(PROJECT)
        self.assertEqual(html, render_system(normalize_system(PROJECT)))
        self.assertEqual(html, render_system(dict(reversed(list(PROJECT.items())))))
        self.assertIn("default-src 'none'", html)
        self.assertIn("createSoftwareGlobe", html)
        self.assertIn("createOrreryView", html)
        self.assertIn("createPlot", html)
        self.assertNotIn("inter.woff2", html)
        self.assertNotRegex(html, r"<(?:script|link)\b[^>]*(?:src|href)=")
        self.assertNotRegex(html, r"(?m)^\s*(?:import|export)\s+")

    def test_raw_text_cannot_escape_title_or_script_data(self):
        seed = "</TiTle></ScRiPt> & '星' <!--"
        name = "</script><script>λ"
        project = dict(
            PROJECT, seed=seed, planets=[dict(PLANET, name=name), PROJECT["planets"][1]]
        )
        html = render_system(project)
        self.assertIn("<title>" + escape(seed), html)
        self.assertEqual(html.lower().count("<script"), 2)
        self.assertEqual(html.lower().count("</script>"), 2)
        payload = re.search(
            r'<script type="application/json" id="data">(.*?)</script>', html, re.S
        )
        self.assertIsNotNone(payload)
        self.assertNotIn("<", payload.group(1))
        self.assertEqual(json.loads(payload.group(1)), normalize_system(project))

    def test_invalid_project_fails_before_loading_assets(self):
        with patch("starweave.observatory.files") as resources:
            with self.assertRaises(ValueError):
                render_system({"day": math.nan})
            resources.assert_not_called()


class ObservatoryCommandTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / "system.json"
        self.source.write_bytes(json.dumps(PROJECT, ensure_ascii=False).encode())
        self.out = self.source.parent / "downloads" / "model.json"

    def invoke(self, *args):
        log = io.StringIO()
        with redirect_stdout(log):
            self.assertEqual(main(["orrery", *map(str, args)]), 0)
        return log.getvalue()

    def invalid(self, *args):
        error = io.StringIO()
        with redirect_stderr(error), self.assertRaises(SystemExit) as failure:
            main(["orrery", *map(str, args)])
        self.assertEqual(failure.exception.code, 2)
        self.assertIn("error:", error.getvalue())

    def test_check_uses_one_based_planet_numbers_and_writes_nothing(self):
        args = ["--project", self.source, "--out", self.out, "--check"]
        with patch("starweave.observatory.render_system") as compile_html:
            report = self.invoke(*args, "--planet", 1)
            self.assertIn(PLANET["name"], report)
            self.assertIn("365.250", report)
            self.assertIn("ppm", report)
            miss = self.invoke(*args, "--planet", 2)
            self.assertIn("Beyond", miss)
            self.assertIn("No transit", miss)
            compile_html.assert_not_called()
        self.assertFalse(self.out.parent.exists())
        self.assertIn("Solara", self.invoke("--check"))

    def test_json_seed_and_project_overrides_replay_across_exports(self):
        seed = "Cassiopeia 星"
        self.invoke(seed, "--out", self.out)
        self.assertEqual(
            json.loads(self.out.read_bytes()), normalize_system({"seed": seed})
        )
        raw = self.source.read_bytes().ljust(BUDGET)
        self.source.write_bytes(raw)
        self.invoke(
            "--project", self.source, "--planet", 2, "--day", -12.5, "--out", self.out
        )
        expected = normalize_system(dict(PROJECT, selected=1, day=-12.5))
        self.assertEqual(json.loads(self.out.read_bytes()), expected)
        self.assertEqual(self.source.read_bytes(), raw)
        curve = self.out.with_suffix(".csv")
        self.invoke("--project", self.out, "--out", curve)
        self.assertEqual(curve.read_bytes(), light_curve(expected).encode())

    def test_html_file_matches_in_memory_publisher(self):
        html = self.out.with_suffix(".html")
        self.invoke("--project", self.source, "--out", html)
        self.assertEqual(html.read_bytes(), render_system(PROJECT).encode())

    def test_reject_invalid_flags_and_input_output_alias(self):
        args = ["--project", self.source]
        self.invalid(*args, "--out", self.source)
        self.assertEqual(json.loads(self.source.read_bytes()), PROJECT)
        self.invalid(*args, "--out", self.out.with_suffix(".txt"))
        for extra in (
            ["duplicate seed"],
            ["--day", "nan"],
            ["--planet", 0],
            ["--planet", 3],
        ):
            self.invalid(*args, *extra, "--check")

    def test_bad_project_cannot_replace_existing_output(self):
        self.out.parent.mkdir()
        self.out.write_bytes(b"keep")
        for raw in (
            b"\xff",
            b"[",
            b"[]",
            b'{"star":"red","star":"blue"}',
            b'{"rings":true}',
            b'{"mass":1e900}',
            b"{}".ljust(BUDGET + 1),
        ):
            with self.subTest(body=raw[:40]):
                self.source.write_bytes(raw)
                self.invalid("--project", self.source, "--out", self.out)
                self.assertEqual(self.out.read_bytes(), b"keep")


class ObservatoryApiTests(unittest.TestCase):
    def setUp(self):
        self.api = StudioAPI()

    def test_catalog_and_normalization(self):
        status, _, data, _ = self.api.request("/api/catalog")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data)["system"], normalize_system({}))
        for source in ({}, {"seed": "Luna 🌙"}, PROJECT):
            status, mime, data, _ = self.api.request("/api/system", json.dumps(source))
            self.assertEqual(status, 200)
            self.assertTrue(mime.startswith("application/json"))
            self.assertEqual(json.loads(data), normalize_system(source))

    def test_published_html_and_curve_match_python_at_byte_limit(self):
        raw = json.dumps(PROJECT, ensure_ascii=False)
        exact = raw + " " * (BUDGET - len(raw.encode()))
        for path, mime, publish in (
            ("/api/curve", "text/csv", light_curve),
            ("/api/orrery", "text/html", render_system),
        ):
            status, content_type, data, _ = self.api.request(path, exact)
            self.assertEqual(status, 200)
            self.assertTrue(content_type.startswith(mime))
            self.assertEqual(data, publish(PROJECT).encode())

    def test_all_endpoints_reject_invalid_or_oversized_json(self):
        oversized = '{"seed":"λ"}'.ljust(BUDGET)
        for path in ("/api/system", "/api/curve", "/api/orrery"):
            for body, expected in (
                (None, 405),
                (oversized, 413),
                ("[]", 400),
                ("{", 400),
                ('{"planets":[]}', 400),
                ('{"seed":"a","seed":"b"}', 400),
                ('{"selected":true}', 400),
                ('{"day":1e999}', 400),
            ):
                with self.subTest(path=path, body=body and body[:40]):
                    status, mime, data, _ = self.api.request(path, body)
                    self.assertEqual(status, expected)
                    self.assertTrue(mime.startswith("application/json"))
                    self.assertTrue(json.loads(data)["error"])
