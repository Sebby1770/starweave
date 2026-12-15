"""The public download must contain exactly the files produced by this revision."""

import json
import unittest
import zipfile
from pathlib import Path

from starweave import normalize_system, render_system


class OrreryDownloadTests(unittest.TestCase):
    def test_demo_matches_sources(self):
        root = Path(__file__).resolve().parents[1]
        examples = root / "examples"
        recipe = (examples / "solara.json").read_bytes()
        self.assertEqual(json.loads(recipe), normalize_system({}))
        with zipfile.ZipFile(examples / "solara.zip") as archive:
            self.assertCountEqual(
                archive.namelist(), ["Solara.html", "solara.json", "LICENSE.txt"]
            )
            self.assertEqual(archive.read("solara.json"), recipe)
            self.assertEqual(
                archive.read("LICENSE.txt"), (root / "LICENSE").read_bytes()
            )
            self.assertTrue(
                archive.read("Solara.html")
                == render_system(json.loads(recipe)).encode(),
                "Run PYTHONPATH=src python3 scripts/build_orbit_demo.py",
            )
