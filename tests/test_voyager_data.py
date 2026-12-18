"""Verify the packaged archive snapshot and exercise TAP conversion offline."""

import csv
import gzip
import hashlib
import io
import json
import runpy
import unittest
from importlib.resources import files
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = runpy.run_path(str(ROOT / "scripts/build_voyager_data.py"))


def tap_csv(*records):
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=BUILD["HEADER"])
    writer.writeheader()
    for record in records:
        writer.writerow(
            {
                "pl_name": "Example b",
                "hostname": "Example",
                "ra": "120.45",
                "dec": "-29.13",
                "disc_year": "2021",
                "discoverymethod": "Transit",
                "pl_bmassprov": "Mass",
                **record,
            }
        )
    return stream.getvalue().encode()


class VoyagerDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = (files("starweave") / "static" / "voyager-data.json").read_bytes()
        cls.data = json.loads(cls.raw)
        cls.rows = cls.data["rows"]

    def test_rebuild_from_raw_archive(self):
        raw = gzip.decompress(BUILD["ARCHIVE"].read_bytes())
        self.assertEqual(hashlib.sha256(raw).hexdigest(), BUILD["SHA256"])
        result = BUILD["snapshot"](raw, BUILD["DATE"], BUILD["COUNT"])
        self.assertTrue(result == self.raw, "Voyager JSON differs from the pinned CSV")

    def test_pinned_snapshot(self):
        self.assertEqual(
            hashlib.sha256(self.raw).hexdigest(),
            "88e902858d4f46cfef9f946d805baaf5b2305a4e8b88cbb6a4bd24f1cfe6d16c",
        )
        self.assertEqual(self.data["version"], 1)
        self.assertEqual(self.data["date"], BUILD["DATE"])
        self.assertEqual(self.data["columns"], list(BUILD["COLUMNS"]))
        self.assertEqual(len(self.rows), BUILD["COUNT"])
        self.assertTrue(all(len(r) == len(self.data["columns"]) for r in self.rows))
        self.assertEqual([r[0] for r in self.rows], sorted({r[0] for r in self.rows}))

    def test_host_positions_and_coverage(self):
        hosts = {}
        for _, host, ra, dec, pc, *_ in self.rows:
            self.assertTrue(0 <= ra < 360 and -90 <= dec <= 90)
            self.assertTrue(pc is None or pc > 0)
            self.assertEqual(hosts.setdefault(host, (ra, dec, pc)), (ra, dec, pc))
        self.assertEqual(len(hosts), 4877)
        self.assertEqual(sum(pc is not None for _, _, pc in hosts.values()), 4849)
        self.assertEqual(sum(r[4] is not None for r in self.rows), 6460)
        self.assertEqual(sum(r[1] == "TRAPPIST-1" for r in self.rows), 7)

    def test_limits_and_missing_values(self):
        planets = {r[0]: r for r in self.rows}
        self.assertIsNone(planets["GJ 508.2 b"][7])  # period lower bound
        self.assertIsNone(planets["51 Eri b"][9])  # mass upper bound
        self.assertEqual(planets["Proxima Cen b"][9:11], [1.055, "Msini"])
        self.assertAlmostEqual(planets["TRAPPIST-1 e"][7], 6.101013)
        self.assertEqual(
            [column.count(None) for column in zip(*self.rows, strict=True)],
            [0, 0, 0, 0, 28, 0, 0, 364, 55, 273, 0, 510, 552, 312, 336, 12, 605],
        )

    def test_canonical_order_blanks_zeros_and_limits(self):
        a = {
            "pl_orbper": 5.1,
            "pl_orbperlim": -1,
            "pl_bmasse": 2,
            "pl_bmasselim": 1,
            "pl_rade": 0.9,
            "pl_radelim": 0,
            "pl_insol": 0,
            "pl_insollim": 0,
        }
        b = {"pl_name": "Example c", "pl_orbsmaxlim": 0}
        snap = BUILD["snapshot"]
        raw = snap(tap_csv(b, a), BUILD["DATE"], 2)
        self.assertEqual(raw, snap(tap_csv(a, b), BUILD["DATE"], 2))
        first, second = json.loads(raw)["rows"]
        self.assertEqual(first[7:10], [None, 0.9, None])
        self.assertIsNone(first[4])
        self.assertEqual(first[16], 0)
        self.assertIsNone(second[11])

    def test_invalid_source_rejected(self):
        for override in [
            {"ra": 360},
            {"dec": -91},
            {"sy_dist": 0},
            {"disc_year": 2015.9},
            {"pl_insol": -1, "pl_insollim": 0},
            {"pl_eqt": "NaN"},
            {"pl_rade": "inf"},
            {"hostname": "=Formula()"},
            {"pl_name": ""},
            {"pl_bmasse": 2},
            {"pl_orbperlim": "2"},
        ]:
            with self.subTest(override=override), self.assertRaises(ValueError):
                BUILD["snapshot"](tap_csv(override), BUILD["DATE"], 1)

    def test_invalid_table_rejected(self):
        for raw, reason in [
            (b"error\n", "header"),
            (tap_csv({}), "Expected 2 planets"),
            (tap_csv({}, {}), "Duplicate"),
            (tap_csv({}, {"pl_name": "Example c", "ra": 137}), "Conflicting"),
            (tap_csv({}) + b"truncated,row", "Row 3"),
        ]:
            with (
                self.subTest(reason=reason),
                self.assertRaisesRegex(ValueError, reason),
            ):
                BUILD["snapshot"](raw, BUILD["DATE"], 2)
