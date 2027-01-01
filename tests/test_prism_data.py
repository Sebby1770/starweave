"""Reproduce and independently check Prism's archived JWST spectra."""

import csv
import hashlib
import json
import runpy
import unittest
from decimal import Decimal
from importlib.resources import files
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PrismDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.builder = runpy.run_path(str(ROOT / "scripts/build_prism_data.py"))
        asset = files("starweave") / "static" / "prism-data.json"
        cls.data = asset.read_bytes().replace(b"\r\n", b"\n")

    def test_offline_build_matches_packaged_spectra(self):
        self.assertEqual(self.builder["build"](), self.data)

    def test_all_measurements_preserved(self):
        expected = [
            ("wasp-39-prism", "WASP-39 b", 207, 0.53146, 5.34413),
            ("wasp-39-g395h", "WASP-39 b", 344, 2.76293, 5.16907),
            ("hip-67522-g395h", "HIP 67522 b", 230, 2.75010, 5.17190),
            ("lhs-475-g395h", "LHS 475 b", 56, 2.82871, 5.14361),
        ]
        spectra = json.loads(self.data)["spectra"]
        for spec, info in zip(spectra, expected, strict=True):
            slug, planet, count, first, last = info
            with self.subTest(source=slug):
                self.assertEqual((spec["id"], spec["planet"]), (slug, planet))
                self.assertEqual(
                    spec["instrument"], "NIRSpec " + slug.split("-")[-1].upper()
                )
                self.assertTrue(spec["url"].startswith("https://doi.org/10."))
                rows = spec["rows"]
                self.assertEqual(
                    (len(rows), rows[0][0], rows[-1][0]), (count, first, last)
                )
                self.assertTrue(all(a[0] < b[0] for a, b in zip(rows, rows[1:])))
                self.assertTrue(all(error > 0 for _, _, error in rows))
                path = ROOT / f"scripts/data/prism/{slug}.csv"
                with path.open(encoding="ascii", newline="") as stream:
                    for row, obs in zip(rows, csv.DictReader(stream), strict=True):
                        self.assertEqual(
                            [Decimal(str(v)) for v in row],
                            [
                                Decimal(obs[k])
                                for k in ("wavelength_um", "depth_ppm", "error_ppm")
                            ],
                        )

    def test_reject_modified_inputs(self):
        for source in self.builder["SPECTRA"]:
            with self.subTest(source=source.slug):
                for operation in ("extract", "convert"):
                    with self.assertRaisesRegex(ValueError, "SHA-256"):
                        self.builder[operation](b"changed measurements", source)

    def test_only_symmetric_reported_depths_in_percent(self):
        # The archive also supplies calculated quantities with different flags.
        table = (
            b"\\PL_NAME = WASP-39 b\n"
            b"|CENTRALWAVELNG|BANDWIDTH|PL_TRANDEP|PL_TRANDEPERR1|PL_TRANDEPERR2|PL_TRANDEPLIM|PL_TRANDEP_AUTHORS|\n"
            b"|double|double|double|double|double|long|char|\n"
            b"|microns|microns|%|||||\n"
            b"|null|null|null|null|null|null|null|\n"
            b" 0.53146 null 2.12656 0.01996 -0.01996 0 Rustamkulov et al. 2023\n"
        )

        def extract(raw):
            sha = hashlib.sha256(raw).hexdigest()
            source = self.builder["SPECTRA"][0]._replace(table_sha=sha)
            return self.builder["extract"](raw, source)

        self.assertEqual(
            extract(table),
            b"wavelength_um,depth_ppm,error_ppm\n0.53146,21265.6,199.6\n",
        )
        for original, modified in [
            (b"|%|", b"|ppm|"),
            (b"-0.01996", b"-0.02001"),
            (b" 0 Rustamkulov", b" 2 Rustamkulov"),
        ]:
            with self.subTest(changed=modified), self.assertRaises(ValueError):
                extract(table.replace(original, modified))
