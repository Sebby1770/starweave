"""Cross-check every packaged measurement against the offline archive extracts."""

import csv
import json
import runpy
import unittest
from decimal import Decimal
from importlib.resources import files
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class DopplerDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.build = runpy.run_path(str(ROOT / "scripts/build_doppler_data.py"))
        asset = files("starweave") / "static" / "doppler-data.json"
        cls.data = asset.read_bytes().replace(b"\r\n", b"\n")

    def test_reproducible_offline(self):
        self.assertEqual(self.build["build"](), self.data)

    def test_rejects_modified_measurements(self):
        for target in self.build["TARGETS"]:
            with self.subTest(planet=target.planet):
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    self.build["extract"](b"wrong table", target)
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    self.build["convert"](b"wrong CSV", target, {})

    def test_hjd_velocities_and_errors_round_trip(self):
        expected = [
            ("51-peg", "51 Peg b", 41, 2453927.05166, 2920.87371, 4.2307966, 1.07),
            ("gj-876", "GJ 876 b", 155, 2450602.093, 2767.615, 61.1166, 0.32),
            ("hd-3651", "HD 3651 b", 54, 2453238.95794, 3401.8886, 62.25, 0.799),
        ]
        for data, row in zip(json.loads(self.data), expected, strict=True):
            slug, planet, count, epoch, span, period, star = row
            with self.subTest(slug=slug):
                self.assertEqual((data["id"], data["planet"]), (slug, planet))
                self.assertEqual((data["starMass"], data["period"]), (star, period))
                self.assertEqual(data["instrument"], "Keck HIRES")
                self.assertEqual(data["epoch"], epoch)
                self.assertEqual(len(data["time"]), count)
                self.assertEqual(data["time"][0], 0)
                self.assertEqual(data["time"][-1], span)
                self.assertEqual(data["time"], sorted(set(data["time"])))
                self.assertGreater(min(data["error"]), 0)
                path = ROOT / f"scripts/data/{slug}.csv"
                with path.open(encoding="ascii", newline="") as stream:
                    source = csv.DictReader(stream)
                    for obs, day, rv, error in zip(
                        source, data["time"], data["rv"], data["error"], strict=True
                    ):
                        hjd = Decimal(str(epoch)) + Decimal(str(day))
                        self.assertEqual(hjd, Decimal(obs["time"]))
                        self.assertEqual(
                            (rv, error), (float(obs["rv"]), float(obs["error"]))
                        )
