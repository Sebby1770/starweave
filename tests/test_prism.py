"""Exercise the Prism estimator, input limits and independent replay."""

import json
import math
import shutil
import subprocess
import unittest
from copy import deepcopy
from importlib.resources import files

from starweave.prism import (
    MAX_BYTES,
    analyze_spectrum,
    check_prism,
    get_spectrum,
    load_spectrum,
)

WINDOWS = [1, 2, 4, 5, 7, 8]
CSV = """wavelength_um,depth_ppm,error_ppm
1,89.5,2
2,92.5,2
4,110.5,1
5,113.5,2
7,107.5,2
8,110.5,2
"""
SPECIAL = (
    "\ufeff wavelength_um, depth_ppm , error_ppm\r\n"
    "\n .1, -1.e5, +.01 \r"
    "1, 0,1E+6\n\n 2, .0, .1 \n3, 2, 2\n4,3,1\n100,1000000.,3"
)
INVALID = [
    "",
    CSV.replace("wavelength_um", "Wavelength_um"),
    CSV.replace("depth_ppm,error_ppm", "error_ppm,depth_ppm"),
    CSV.replace("depth_ppm,error_ppm", "depth_ppm,depth_ppm"),
    CSV.replace("error_ppm", "error_ppm,extra"),
    CSV.replace("1,89.5,2", ""),
    CSV.replace("1,89.5,2", ".0999,89.5,2"),
    CSV.replace("8,110.5,2", "100.001,110.5,2"),
    CSV.replace("2,92.5", "1,92.5"),
    CSV.replace("2,92.5", ".9,92.5"),
    CSV.replace("1,89.5,2", "1,89.5,0.00999"),
    CSV.replace("1,89.5,2", "1,89.5,1000001"),
    CSV.replace("1,89.5,2", "1,89.5,-1"),
    CSV.replace("1,89.5,2", "1,89.5,0"),
    CSV.replace("1,89.5,2", "1,89.5"),
    CSV.replace("1,89.5,2", "1,89.5,2,"),
] + [
    CSV.replace("89.5", value)
    for value in (
        "",
        "∞",
        "1_0",
        "３",
        '"9"',
        "NaN",
        "1e9999",
        "1E-",
        "0x5",
        "=1+1",
        "-100001",
        "1000001",
    )
]


def check(report):
    return check_prism(json.dumps(report).encode())


class PrismCSVTests(unittest.TestCase):
    def test_units_and_numeric_boundaries(self):
        spectrum = load_spectrum(SPECIAL)
        self.assertEqual(spectrum["id"], "local")
        self.assertEqual(spectrum["rows"][0], [0.1, -100000, 0.01])
        self.assertEqual(spectrum["rows"][1], [1, 0, 1000000])
        self.assertEqual(spectrum["rows"][-1], [100, 1000000, 3])

    def test_limits_and_bad_input(self):
        for i, text in enumerate([*INVALID, None, 0, CSV.encode()]):
            with self.subTest(case=i), self.assertRaises(ValueError):
                load_spectrum(text)
        text = CSV.ljust(MAX_BYTES)
        self.assertEqual(load_spectrum(text), load_spectrum(CSV))
        with self.assertRaisesRegex(ValueError, "2 MiB"):
            load_spectrum(text[:-1] + "é")
        with self.assertRaisesRegex(ValueError, "line 2"):
            load_spectrum(CSV.replace("89.5", "1" * 100000 + "x"))
        many = CSV + "".join(f"{9 + i / 100},1,2\n" for i in range(4994))
        self.assertEqual(len(load_spectrum(many)["rows"]), 5000)
        with self.assertRaisesRegex(ValueError, "5,000"):
            load_spectrum(many + "99,1,1\n")

    @unittest.skipUnless(shutil.which("node"), "Node required for browser CSV parity")
    def test_matches_browser_parser(self):
        cases = [CSV, SPECIAL, "\n\t" + CSV, *INVALID]
        script = files("starweave") / "static" / "prism-engine.js"
        program = """
          import {readFileSync} from 'node:fs'
          const {code, cases} = JSON.parse(readFileSync(0, 'utf8'))
          const {prismEngine} = await import('data:text/javascript;base64,' +
            Buffer.from(code).toString('base64'))
          process.stdout.write(JSON.stringify(cases.map(text => {
            try {return prismEngine.parse(text)} catch {return null}
          })))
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
        for i, (text, expected) in enumerate(
            zip(cases, json.loads(output.stdout), strict=True)
        ):
            with self.subTest(case=i):
                if expected is None:
                    with self.assertRaises(ValueError):
                        load_spectrum(text)
                else:
                    self.assertEqual(load_spectrum(text), expected)


class PrismAnalysisTests(unittest.TestCase):
    def setUp(self):
        self.spectrum = load_spectrum(CSV)

    def test_known_contrast_with_asymmetric_band_weights(self):
        # y = 100 + 3(x - 4.5) plus 12 ppm in the middle window. The band
        # mean x is 4.2, so a flat prediction misses 0.9 ppm of the step.
        for baseline, slope, excess, variance in [
            ("linear", 3, 12, 0.8 + 1 + 0.3**2 / 9.25),
            ("flat", 0, 11.1, 0.8 + 1),
        ]:
            with self.subTest(baseline=baseline):
                report = analyze_spectrum(self.spectrum, WINDOWS, baseline)
                result = report["result"]
                self.assertEqual(result["counts"], [2, 2, 2])
                self.assertAlmostEqual(result["level"], 100)
                self.assertAlmostEqual(result["slope"], slope)
                self.assertAlmostEqual(result["excess"], excess)
                self.assertAlmostEqual(result["error"], math.sqrt(variance))
                self.assertIn("Local CSV · Imported · 2/2/2 bins", check(report))

    def test_propagation_by_perturbing_every_bin(self):
        # For this linear estimator, each +1 sigma displacement gives that
        # input's exact contribution to the uncertainty of the contrast.
        rows = self.spectrum["rows"]
        rows[0][2] = 0.32
        rows[-1][2] = 17
        rows.insert(2, [3, 99999, 0.01])  # Gap between windows.
        for mode in ("linear", "flat"):
            ref = analyze_spectrum(self.spectrum, WINDOWS, mode)["result"]
            self.assertAlmostEqual(
                ref["level"],
                100
                if mode == "linear"
                else sum(y / s**2 for x, y, s in rows if x < 3 or x > 5)
                / sum(1 / s**2 for x, y, s in rows if x < 3 or x > 5),
            )
            changes = []
            for i, (_, _, sigma) in enumerate(rows):
                changed = deepcopy(self.spectrum)
                changed["rows"][i][1] += sigma
                result = analyze_spectrum(changed, WINDOWS, mode)["result"]
                changes.append(result["excess"] - ref["excess"])
            self.assertEqual(changes[2], 0)
            self.assertAlmostEqual(math.hypot(*changes), ref["error"])

    def test_nearly_coincident_wavelengths_and_large_depth_offset(self):
        # Near 64 µm, raw second moments would lose the wavelength variance.
        scale = math.ulp(64.0) * 2
        windows = [64 + x * scale for x in WINDOWS]
        for row, x in zip(self.spectrum["rows"], windows):
            row[0] = x
            row[1] += 900000
        result = analyze_spectrum(self.spectrum, windows)["result"]
        self.assertAlmostEqual(result["slope"] * scale, 3)
        self.assertAlmostEqual(result["level"], 900100)
        self.assertAlmostEqual(result["excess"], 12)

    def test_bad_windows_and_baselines(self):
        for windows in [
            None,
            "124578",
            WINDOWS[:-1],
            WINDOWS + [9],
            [True, *WINDOWS[1:]],
            [0.09, *WINDOWS[1:]],
            [1, 2, 2, 5, 7, 8],
            [1, 2, 5, 4, 7, 8],
            [1, 2, 4.1, 5, 7, 8],
            [1, 2, 4, 5, 7, 101],
            [1, 2, 4, 5, 7, math.nan],
        ]:
            with self.subTest(windows=windows), self.assertRaises(ValueError):
                analyze_spectrum(self.spectrum, windows)
        for mode in ["cubic", [], False, None]:
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                analyze_spectrum(self.spectrum, WINDOWS, mode)


class PrismReplayTests(unittest.TestCase):
    def setUp(self):
        self.report = analyze_spectrum(load_spectrum(CSV), WINDOWS)

    def test_rejects_malformed_or_inconsistent_report(self):
        for raw in [
            b"\xff",
            b"[" * 1200 + b"]" * 1200,
            b" " * (MAX_BYTES + 1),
            b'{"a":1,"a":2}',
            b'{"a":' + b"9" * 5000 + b"}",
            b"[]",
        ]:
            with self.subTest(length=len(raw)), self.assertRaises(ValueError):
                check_prism(raw)
        for field in self.report:
            with self.subTest(missing=field), self.assertRaises(ValueError):
                check({k: v for k, v in self.report.items() if k != field})
        for field, value in [
            ("schema", "starweave.prism.v2"),
            ("source", []),
            ("unexpected", True),
            ("rows", None),
            ("rows", [[1, 1]] * 6),
            ("rows", [[1, 1, 1]] * 6),
            ("windows", [1, 2, 3.5, 5, 7, 8]),
            ("baseline", "flat"),
            ("result", {}),
            ("result", []),
        ]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                check({**self.report, field: value})

    def test_rejects_altered_metrics_and_measurements(self):
        result = self.report["result"]
        for key in ("level", "slope", "excess", "error"):
            for value in [result[key] + 0.01, math.nan, math.inf, True, None, "1"]:
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    check({**self.report, "result": {**result, key: value}})
        for counts in ([2, 3, 2], [2.0, 2, 2], None, {}):
            with self.subTest(counts=counts), self.assertRaises(ValueError):
                check({**self.report, "result": {**result, "counts": counts}})
        for column, value in [(0, True), (1, 3), (1, math.inf), (2, None), (2, -1)]:
            report = deepcopy(self.report)
            report["rows"][0][column] = value
            with (
                self.subTest(column=column, value=value),
                self.assertRaises(ValueError),
            ):
                check(report)

    def test_bundled_reports_replay_only_against_packaged_rows(self):
        path = files("starweave") / "static" / "prism-data.json"
        for source in json.loads(path.read_bytes())["spectra"]:
            with self.subTest(source=source["id"]):
                spectrum = get_spectrum(source["id"])
                rows = spectrum["rows"]
                n = len(rows) // 3
                windows = [rows[i][0] for i in [0, n - 1, n, -n - 1, -n, -1]]
                report = analyze_spectrum(spectrum, windows)
                self.assertNotIn("rows", report)
                self.assertIn(source["planet"], check(report))
                with self.assertRaises(ValueError):
                    check({**report, "rows": rows})
                with self.assertRaises(ValueError):
                    check({**report, "source": "unknown"})
                rows[0][1] += 1
                with self.assertRaises(ValueError):
                    analyze_spectrum(spectrum, windows)
