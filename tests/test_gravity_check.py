"""Independent checks of the Gravity v1 browser export and Python replay."""

import cmath
import json
import math
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path

from starweave.cli import main
from starweave.gravity_check import MAX_BYTES, _integrate, check_gravity

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "gravity.json"


def report(sample=0):
    """Analytic Kepler solution for 51 Peg b and an eccentric alternative."""
    period, phase = 4.2307966, 0.86
    star, mass = 1.07, 193.87532827
    day = sample * period / 32
    m = mass / 332946
    radius = ((star + m) * (period / 365.25) ** 2) ** (1 / 3)

    def state(factor, speed):
        # Both runs start at apoapsis. Solve Kepler's equation directly,
        # independent of the two numerical integrators.
        total = star + factor * m
        e = 1 - speed**2 * (star + m) / total
        a = radius / (1 + e)
        b = a * math.sqrt(1 - e**2)
        rate = math.tau / 365.25 * math.sqrt(total / a**3)
        mean = math.pi + rate * day
        angle = mean
        for _ in range(10):
            angle -= (angle - e * math.sin(angle) - mean) / (1 - e * math.cos(angle))
        x, y = math.cos(angle), math.sin(angle)
        rotation = cmath.rect(1, math.tau * phase - math.pi)
        r = rotation * complex(a * (x - e), b * y)
        v = rotation * complex(-a * y, b * x) * rate / (1 - e * x)
        return [
            k * value / total
            for k in (-factor * m, star)
            for value in (r.real, r.imag, v.real, v.imag)
        ]

    return dict(
        version=1,
        input=dict(
            host="51 Peg",
            starMass=star,
            bodies=[dict(name="51 Peg b", mass=mass, period=period, phase=phase)],
            target=0,
            kick=-30,
            massFactor=2,
            laps=16,
        ),
        sample=sample,
        day=day,
        baseline=dict(state=state(1, 1)),
        experiment=dict(state=state(2, 0.7)),
    )


def check(data):
    return check_gravity(json.dumps(data).encode())


class GravityCheckTests(unittest.TestCase):
    def test_analytic_two_body_at_epoch_and_after_eccentric_passes(self):
        self.assertIn("Consistent Gravity snapshot", check(report()))
        self.assertIn("both states checked", check(report(16 * 32)))

    def test_browser_example_through_cli(self):
        with redirect_stdout(StringIO()) as out:
            self.assertEqual(main(["voyager", "--verify-gravity", str(EXAMPLE)]), 0)
        self.assertIn("TRAPPIST-1 · day 48.346432", out.getvalue())
        self.assertIn("RK4", out.getvalue())

    def test_cli_refuses_altered_state_and_incompatible_options(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "snapshot.json"
            data = report()
            data["experiment"]["state"][7] += 0.1
            original = json.dumps(data).encode()
            path.write_bytes(original)
            for args, message in [
                ([], "experiment velocity"),
                (["--out", str(path)], "takes only a snapshot"),
                (["--view", "map"], "takes only a snapshot"),
            ]:
                with self.subTest(args=args), redirect_stderr(StringIO()) as err:
                    with self.assertRaises(SystemExit) as raised:
                        main(["voyager", "--verify-gravity", str(path), *args])
                    self.assertEqual(raised.exception.code, 2)
                    self.assertIn(message, err.getvalue())
                    self.assertEqual(original, path.read_bytes())

    def test_every_planet_and_star_component_is_checked(self):
        for run in ("baseline", "experiment"):
            for component in range(8):
                data = report(2)
                data[run]["state"][component] += 1e-6
                with self.subTest(run=run, component=component):
                    with self.assertRaisesRegex(ValueError, "disagrees with RK4"):
                        check(data)

    def test_catalog_and_ranges(self):
        for key, value in [
            ("host", "51 Peg b"),
            ("starMass", 1.08),
            ("target", True),
            ("target", 1),
            ("massFactor", 0.09),
            ("massFactor", 101),
            ("kick", -31),
            ("kick", 51),
            ("kick", "1"),
            ("laps", 0),
            ("laps", 161),
            ("bodies", []),
            ("extra", False),
        ]:
            data = report()
            data["input"][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                check(data)
        for key in ("name", "mass", "period", "phase"):
            data = report()
            data["input"]["bodies"][0][key] = 1
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "51 Peg b"):
                check(data)
        data = json.loads(EXAMPLE.read_bytes())
        data["input"]["bodies"].reverse()
        with self.assertRaisesRegex(ValueError, "TRAPPIST-1 b"):
            check(data)

    def test_malformed_reports(self):
        for key, value in [
            ("version", True),
            ("sample", -1),
            ("sample", 0.5),
            ("sample", 513),
            ("day", 0.1),
            ("baseline", {"state": [0, 1]}),
            ("experiment", {"state": [False] * 8}),
            ("baseline", {"state": [float("inf")] * 8}),
            ("experiment", {"state": [float("nan")] * 8}),
            ("extra", 123),
        ]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                check({**report(), key: value})
        for raw in [
            b"",
            b"[",
            b"\xff",
            b'{"version":1,"version":1}',
            b"[" * 5000 + b"]" * 5000,
            b" " * (MAX_BYTES + 1),
        ]:
            with self.subTest(size=len(raw)), self.assertRaises(ValueError):
                check_gravity(raw)

    def test_replay_refuses_unresolved_encounters(self):
        for distance, speed in [(0.0, 0.0), (0.01, 0.0), (1.0, 10.0)]:
            with self.subTest(distance=distance, speed=speed):
                with self.assertRaisesRegex(ValueError, "Close encounter"):
                    _integrate([1, 1], [0j, distance], [0j, speed], 1, 0.1)
