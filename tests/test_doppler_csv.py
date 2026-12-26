"""Exercise local velocity imports in Python and against the browser parser."""

import json
import shutil
import subprocess
import unittest
from importlib.resources import files
from pathlib import Path

from starweave.doppler_csv import MAX_CSV_BYTES, observations


def table(n=12):
    return "time,rv,error\n" + "".join(f"{i},{i - 6},.25\n" for i in range(n))


REORDERED = "\ufeff RV , ignored, ERROR , Time\r\n" + "\r\n".join(
    f"{i - 6}.0e1,unused,+.25E+1, {i - 3}. " for i in range(12)
)
INVALID = [
    table(11),
    table().replace("rv", "amplitude"),
    table().replace("rv", "rv, RV"),
    table().replace("0,-6", "1,-6"),
    table().replace("1,-5", "-1,-5"),
    table().replace(".25", "0"),
    table().replace(".25", "-0.2"),
    table().replace(".25", "1e-7"),
    table().replace(".25", "1e8"),
    table().replace("0,-6", "-100000000,-6"),
    table().replace("0,-6", "-100000001,-6"),
    table().replace("-6", "1.0001e7"),
    table().replace("-6", "1,2"),
    table().replace("-6,", ""),
    table().replace("-6", ""),
    table().replace("-6", "NaN"),
    table().replace("-6", "1e999"),
    table().replace("-6", "0xFF"),
    table().replace("-6", "1_0"),
    table().replace("-6", "½"),
    table().replace("-6", "３"),
    table().replace("-6", "1.e-"),
    table().replace("-6", '"5"'),
    table().replace("-6", "=1+1"),
    table().replace("\n", "\n\n"),
    table().replace("\n", "\r"),
    "time,rv,error\n" + "".join(f"{i / 100},0,1\n" for i in range(12)),
]


class DopplerCSVTests(unittest.TestCase):
    def test_metadata_units_epoch_and_columns(self):
        result = observations(REORDERED, 0.25, "α Centauri.CsV")
        self.assertEqual(
            result,
            {
                "id": "local",
                "instrument": "Local CSV",
                "starMass": 0.25,
                "name": "α Centauri",
                "epoch": -3,
                "time": list(range(12)),
                "rv": list(range(-60, 60, 10)),
                "error": [2.5] * 12,
            },
        )
        self.assertEqual(observations(table(), 1, ".csv")["name"], "My data")
        self.assertEqual(observations(table(), 1, "🪐" * 50)["name"], "🪐" * 28)

    def test_archive_csv(self):
        path = Path(__file__).resolve().parents[1] / "scripts/data/51-peg.csv"
        data = observations(path.read_text(encoding="ascii"), 1.07, path.name)
        self.assertEqual(data["epoch"], 2453927.05166)
        self.assertEqual(len(data["time"]), 41)
        self.assertAlmostEqual(data["time"][-1], 2920.87371, places=8)
        self.assertEqual((data["rv"][0], data["error"][0]), (55.0921153129, 0.52202))

    def test_bad_input(self):
        for i, text in enumerate(INVALID):
            with self.subTest(i=i), self.assertRaises(ValueError):
                observations(text, 1, "data")
        for mass in [True, 0, 0.00009, 10001, float("inf"), float("nan"), "1", None]:
            with self.subTest(mass=mass), self.assertRaises(ValueError):
                observations(table(), mass, "data")

    def test_limits(self):
        raw = table().ljust(MAX_CSV_BYTES)
        self.assertEqual(len(observations(raw, 1e-4, "a")["time"]), 12)
        self.assertEqual(len(observations(table(5000), 1e4, "a")["time"]), 5000)
        with self.assertRaisesRegex(ValueError, "2 MiB"):
            observations(raw[:-1] + "é", 1, "a")
        with self.assertRaisesRegex(ValueError, "5,000"):
            observations(table(5001), 1, "a")
        with self.assertRaisesRegex(ValueError, "row 2"):
            observations(table().replace("-6", "1" * 100000 + "x"), 1, "a")

    @unittest.skipUnless(
        shutil.which("node"), "Node required for browser parser parity"
    )
    def test_matches_shipped_browser_parser(self):
        cases = [
            (table(), 1, "X.csv"),
            (REORDERED, 0.25, "D.CSV"),
            (table(32), 1e-4, ".csv"),
            (table(), 0, "D"),
        ]
        cases += [(text, 1, "D") for text in INVALID]
        script = files("starweave") / "static" / "doppler-tools.js"
        # Use a module URL so Node does not need a package.json or a build step.
        program = """
          import {readFileSync} from 'node:fs'
          const {code, cases} = JSON.parse(readFileSync(0, 'utf8'))
          const {dopplerTools} = await import('data:text/javascript;base64,' +
            Buffer.from(code).toString('base64'))
          const {parse} = dopplerTools(() => ({}))
          const results = cases.map(args => {
            try {return parse(...args)} catch {return null}
          })
          process.stdout.write(JSON.stringify(results))
        """
        output = subprocess.run(
            ["node", "--input-type=module", "-e", program],
            input=json.dumps(
                {"code": script.read_text(encoding="utf-8"), "cases": cases}
            ).encode(),
            capture_output=True,
            check=True,
            timeout=15,
        )
        for i, (args, expected) in enumerate(
            zip(cases, json.loads(output.stdout), strict=True)
        ):
            with self.subTest(i=i):
                if expected is None:
                    with self.assertRaises(ValueError):
                        observations(*args)
                else:
                    self.assertEqual(observations(*args), expected)
