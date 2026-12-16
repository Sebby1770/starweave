"""Check the packaged observations offline, independently of the search."""

import csv
import hashlib
import json
import runpy
import statistics
import unittest
from importlib.resources import files
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class SurveyDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        script = files("starweave") / "static" / "survey-data.js"
        source = script.read_text(encoding="utf-8").strip()
        cls.samples = json.loads(
            source.removeprefix("globalThis.SurveyData = ").removesuffix(";")
        )

    def test_rejects_modified_fits_before_decoding(self):
        generator = runpy.run_path(str(ROOT / "scripts/build_survey_data.py"))
        for *_, checksum in generator["TARGETS"]:
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                generator["extract"](b"corrupt", checksum)

    def test_observations_match_archived_samples(self):
        # Fingerprints cover just the two numerical columns, independent of
        # JSON formatting. Regenerate from the FITS products to verify changes.
        expected = [
            (
                "11446443",
                1410,
                "eccec04a96fd2fb5a29491bd22b3f567d85e72bb04dee7ef3b946f7ca064a13c",
            ),
            (
                "10874614",
                1405,
                "eb8e234a2b5ecd399c5ac8cca60fe2fad02479af7ca33a114eb22efdce4ba5df",
            ),
        ]
        for sample, (kic, count, digest) in zip(self.samples, expected, strict=True):
            with self.subTest(kic=kic):
                self.assertEqual(sample["kic"], kic)
                self.assertIn(f"kplr0{kic}-2009166043257_llc.fits", sample["source"])
                time, flux = sample["time"], sample["flux"]
                self.assertEqual(len(time), count)
                self.assertTrue(all(a < b for a, b in zip(time, time[1:])))
                self.assertEqual(statistics.median(flux), 1)
                pairs = zip(time, flux, strict=True)
                rows = "".join(f"{t:.8f},{f:.8f}\n" for t, f in pairs)
                self.assertEqual(
                    hashlib.sha256(rows.encode("ascii")).hexdigest(), digest
                )

    def test_catalog_ephemerides_land_on_dips(self):
        # Independent Q1–Q17 DR25 reference epochs in BKJD. Each star should
        # show repeated drops at predicted times despite the missing cadences.
        for sample, epoch in zip(self.samples, (122.763305, 121.4865708), strict=True):
            period = sample["referencePeriod"]
            cycles = set()
            for t, f in zip(sample["time"], sample["flux"], strict=True):
                cycle = round((t - epoch) / period)
                if abs(t - (epoch + cycle * period)) < 0.035 and f < 0.995:
                    cycles.add(cycle)
            self.assertGreaterEqual(len(cycles), 9, sample["name"])

    def test_example_matches_first_sample_without_reference_metadata(self):
        with (ROOT / "examples/kepler.csv").open(encoding="ascii", newline="") as file:
            reader = csv.reader(file)
            self.assertEqual(next(reader), ["time", "flux"])
            pairs = [(float(t), float(f)) for t, f in reader]
        first = self.samples[0]
        self.assertEqual(pairs, list(zip(first["time"], first["flux"], strict=True)))
