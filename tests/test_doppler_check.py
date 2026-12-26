"""Check the independent Doppler replay with generated and archived data."""

import json
import math
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path

from starweave.cli import main
from starweave.doppler_check import MAX_BYTES, check_doppler

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "doppler.json"


def check(data):
    return check_doppler(json.dumps(data).encode())


def synthetic(e=0.85):
    # Choose the eccentric anomaly, then directly calculate the time of
    # observation. The reference signal requires no root finding.
    period, omega, offset = 6.5, 0.75 if e else 0, -1500
    mass = 1.12
    gm = 1.3271244e20 + mass * 1.2668653e17
    seconds = period * 86400
    axis = (gm * (seconds / math.tau) ** 2) ** (1 / 3)
    speed = math.tau * axis / seconds * (mass * 1.2668653e17 / gm)
    beta = math.sqrt(1 - e**2)
    time, rv = [], []
    for i in range(48):
        angle = math.tau * i / 24
        x, y = math.cos(angle), math.sin(angle)
        time.append(period * (angle - e * y) / math.tau)
        rv.append(
            offset
            + speed * (beta * x * math.cos(omega) - y * math.sin(omega)) / (1 - e * x)
        )
    return dict(
        version=1,
        source="local",
        trainCount=len(time),
        observations=dict(time=time, rv=rv, error=[1, 2, 3] * 16, starMass=1),
        models=[
            dict(
                period=period,
                amplitude=speed / beta,
                offset=offset,
                eccentricity=e,
                omega=omega,
                phase=0,
                rms=0,
                mass=mass,
                axis=axis / 149597870700,
                testRms=None,
                nullRms=None,
            )
        ],
    )


# Fixed browser export. Each component must be checked against the correct
# data, and only the first 116 of 155 observations may inform either fit.
GJ876 = dict(
    version=1,
    source="gj-876",
    observations=None,
    trainCount=116,
    models=[
        dict(
            period=60.89395471553759,
            amplitude=221.8277741857539,
            offset=4.446088443103999,
            eccentricity=0.18481012336518302,
            omega=-1.6004957835594817,
            phase=1.5788963417755753,
            rms=51.713109182389765,
            mass=1.9820893402095703,
            axis=0.2075967757335611,
            testRms=72.59136028426914,
            nullRms=145.0551930349454,
        ),
        dict(
            period=30.089263515275345,
            amplitude=79.13493676474381,
            offset=16.02851057586331,
            eccentricity=0.4399291111035394,
            omega=-1.607953401159635,
            phase=0.23129777412330554,
            rms=27.410040052889347,
            mass=0.5093218719732072,
            axis=0.12956226445136468,
            testRms=68.6042950039712,
            nullRms=72.59136028426914,
        ),
    ],
)


class DopplerCheckTests(unittest.TestCase):
    def test_analytic_circular_and_eccentric(self):
        for e in [0, 0.15, 0.85]:
            with self.subTest(e=e):
                self.assertIn("48/48 training rows · 6.5 d", check(synthetic(e)))

    def test_sequential_fit_with_held_out_rows(self):
        self.assertIn("116/155 training rows · 60.893955 d, 30.089264 d", check(GJ876))
        with self.assertRaises(ValueError):
            check({**GJ876, "models": GJ876["models"][::-1]})
        with self.assertRaises(ValueError):
            check({**GJ876, "trainCount": 155})

    def test_rejects_modified_parameters_and_metrics_on_either_fit(self):
        for i, model in enumerate(GJ876["models"]):
            for key in model:
                changed = deepcopy(GJ876)
                changed["models"][i][key] += 0.001
                with self.subTest(i=i, key=key), self.assertRaises(ValueError):
                    check(changed)

    def test_malformed_reports(self):
        for raw in [
            b"\xff",
            b" " * (MAX_BYTES + 1),
            b"[" * 1200 + b"]" * 1200,
            b'{"version":1,"version":1}',
            b'{"other":' + b"9" * 5000 + b"}",
        ]:
            with self.subTest(length=len(raw)), self.assertRaises(ValueError):
                check_doppler(raw)
        for key, value in [
            ("trainCount", 116.0),
            ("trainCount", 115),
            ("source", "missing"),
            ("source", []),
            ("observations", {}),
            ("version", True),
            ("models", []),
            ("models", GJ876["models"] * 2),
            ("models", [{}]),
            ("extra", 42),
        ]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                check({**GJ876, key: value})
        for key, value in [
            ("amplitude", False),
            ("testRms", 1),
            ("omega", 1),
            ("nullRms", 0),
            ("phase", math.nan),
            ("period", math.inf),
            ("axis", "1"),
            ("mass", -1),
            ("eccentricity", 1),
            ("rms", None),
            ("offset", {}),
            ("other", 0),
        ]:
            case = synthetic(0)
            case["models"][0][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                check(case)

    def test_bad_or_altered_local_inputs(self):
        for key, value in [
            ("time", [0] * 48),
            ("time", list(range(1, 49))),
            ("time", [6.5 * i for i in range(48)]),
            ("time", list(range(48))),
            ("rv", [0] * 48),
            ("rv", [math.nan] * 48),
            ("error", [0] * 48),
            ("error", [1] * 47),
            ("starMass", 2),
            ("starMass", True),
        ]:
            case = synthetic()
            case["observations"][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                check(case)

    def test_cli_replays_example_and_rejects_conflicting_options(self):
        with redirect_stdout(StringIO()) as out:
            self.assertEqual(main(["voyager", "--verify-doppler", str(EXAMPLE)]), 0)
        self.assertIn(
            "Consistent Doppler report · 51 Peg · 30/41 training rows", out.getvalue()
        )
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "report.json"
            report = synthetic()
            report["models"][0]["offset"] += 1
            original = json.dumps(report).encode()
            path.write_bytes(original)
            for args in [[], ["--out", str(path)], ["--verify-gravity", str(path)]]:
                with self.subTest(args=args), redirect_stderr(StringIO()):
                    with self.assertRaises(SystemExit) as error:
                        main(["voyager", "--verify-doppler", str(path), *args])
                    self.assertEqual(error.exception.code, 2)
                    self.assertEqual(path.read_bytes(), original)
