"""Ensure local data stays inert and the shareable example runs the same code."""

import base64
import hashlib
import json
import re
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path

from starweave import render_survey
from starweave.cli import main
from starweave.survey import MAX_CSV_BYTES


ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples" / "kepler.csv"


class SurveyViewerTests(unittest.TestCase):
    def test_demo_matches_installed_sources(self):
        with zipfile.ZipFile(ROOT / "examples" / "survey.zip") as archive:
            self.assertCountEqual(
                archive.namelist(),
                ["Survey.html", "kepler.csv", "LICENSE.txt", "Observations.md"],
            )
            self.assertTrue(
                archive.read("Survey.html") == render_survey().encode(),
                "Run PYTHONPATH=src python3 scripts/build_survey_demo.py",
            )
            self.assertEqual(archive.read("kepler.csv"), EXAMPLE.read_bytes())
            self.assertEqual(
                archive.read("LICENSE.txt"), (ROOT / "LICENSE").read_bytes()
            )
            self.assertIn(b"STScI", archive.read("Observations.md"))

    def test_csv_is_data_only(self):
        csv = EXAMPLE.read_text()
        label = "π </script><script>throw 42</script>"
        html = render_survey(csv, name=label)
        self.assertNotIn(label, html)
        self.assertEqual(html.count("<script"), 2)
        self.assertNotIn("<script src=", html)
        payload = json.loads(html.split('id="observations">')[1].split("<")[0])
        self.assertEqual(payload["name"], label)
        self.assertEqual(len(payload["time"]), 1410)
        self.assertNotIn("referencePeriod", payload)
        script = html.split('<script type="module">')[1].split("</script>")[0]
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        self.assertIn(f"script-src 'sha256-{digest}'", html)
        self.assertNotRegex(script, re.compile(r"^import\s", re.M))

    def test_header_mapping_scientific_notation_and_bom(self):
        csv = "\ufeffday,other,relative_flux\r\n" + "\r\n".join(
            f"{n},1,1.5e-2" for n in range(60)
        )
        html = render_survey(csv)
        payload = json.loads(html.split('id="observations">')[1].split("<")[0])
        self.assertEqual(payload["time"], list(range(60)))
        self.assertEqual(payload["flux"], [0.015] * 60)

    def test_reject_bad_csv_before_build(self):
        header = "time,flux\n"
        valid = "".join(f"{i},1\n" for i in range(50))
        for source in (
            "",
            "label,flux\n" + valid,
            "time,time,flux\n" + valid,
            header + "0,1\n",
            header + valid + "49,1\n",
            header + valid + "48,1\n",
            header + valid + "99,0\n",
            header + valid + "51,nan\n",
            header + valid + "52,1e500\n",
            header + valid + "53,\n",
            header + valid + "54,1,2\n",
            header + valid + "55,1_1\n",
            header + "".join(f"{i / 100},1\n" for i in range(50)),
            header + "0,1\n" * 20001,
            "x" * (MAX_CSV_BYTES + 1),
        ):
            with self.subTest(length=len(source)), self.assertRaises(ValueError):
                render_survey(source)

    def test_cli_writes_and_protects_the_input(self):
        with (
            tempfile.TemporaryDirectory() as d,
            redirect_stdout(StringIO()),
            redirect_stderr(StringIO()),
        ):
            path = Path(d) / "test.html"
            self.assertEqual(main(["survey", "--out", str(path)]), 0)
            self.assertTrue(path.read_bytes() == render_survey().encode())
            path.write_bytes(EXAMPLE.read_bytes())
            with self.assertRaises(SystemExit):
                main(["survey", "--csv", str(path), "--out", str(path)])
            self.assertEqual(path.read_bytes(), EXAMPLE.read_bytes())
            with self.assertRaises(SystemExit):
                main(["survey", "--verify", str(path)])
            with self.assertRaises(SystemExit):
                main(["survey", "--out", str(path.with_suffix(".json"))])
