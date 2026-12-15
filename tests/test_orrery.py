"""Independent physical and numerical checks for the two-body model."""

import hashlib
import json
import math
import random
import unittest
from copy import deepcopy

from starweave.orrery import event, normalize_system, period, state, transit

YEAR = 365.25
AU = 149597870.7
SUN = 695700
EARTH = 6371
STAR = {"mass": 1, "radius": 1}
BODY = {
    "name": "Tide",
    "biome": "ocean",
    "rings": False,
    "radius": 1,
    "axis": 1,
    "eccentricity": 0,
    "periapsis": 0,
    "phase": 0,
    "inclination": 0,
}


class SystemTests(unittest.TestCase):
    def test_defaults_are_complete_and_never_shared(self):
        default = normalize_system({})
        self.assertEqual(
            (default["version"], default["seed"], default["day"]), (1, "Solara", 0)
        )
        self.assertEqual(
            (default["mass"], default["radius"], default["star"]), (1, 1, "gold")
        )
        self.assertEqual(default["selected"], 2)
        self.assertEqual(default["planets"][2]["name"], "Aurelia")
        self.assertEqual(default, normalize_system({"seed": "Solara"}))
        default["planets"][2]["name"] = "Edited"
        self.assertEqual(normalize_system({})["planets"][2]["name"], "Aurelia")

    def test_generated_systems_are_repeatable_and_have_observable_transits(self):
        before = random.getstate()
        for seed in ("Φ Centauri 🌌", "Terra", "terra", "ice", "新" * 40):
            system = normalize_system({"seed": seed})
            self.assertEqual(normalize_system({"seed": seed}), system)
            self.assertEqual(normalize_system(json.loads(json.dumps(system))), system)
            worlds = system["planets"]
            self.assertEqual(len(worlds), 6)
            self.assertEqual(len({p["name"] for p in worlds}), 6)
            for inner, outer in zip(worlds, worlds[1:]):
                self.assertLess(
                    inner["axis"] * (1 + inner["eccentricity"]),
                    outer["axis"] * (1 - outer["eccentricity"]),
                )
            self.assertGreaterEqual(
                sum(event(system, p, 0)["transits"] for p in worlds), 2
            )
        self.assertEqual(random.getstate(), before)
        self.assertNotEqual(
            normalize_system({"seed": "Terra"})["planets"],
            normalize_system({"seed": "terra"})["planets"],
        )

    def test_version_one_seed_fixture(self):
        # A seed-only link cannot carry pre-generated orbital elements.
        world = normalize_system({"seed": "Φ Centauri 🌌"})
        payload = json.dumps(world, sort_keys=True, separators=(",", ":")).encode()
        self.assertEqual(
            hashlib.sha256(payload).hexdigest(),
            "793e10f01722da9ea5ea5f1fa827eb46d51199c0bbf36480390322b44f8fab2b",
        )

    def test_explicit_edits_keep_order_including_crossing_orbits(self):
        worlds = [dict(BODY, axis=1.2, eccentricity=0.5), dict(BODY, name="Dawn")]
        raw = {
            "planets": worlds,
            "mass": 0.5,
            "radius": 2,
            "day": -10.3,
            "star": "blue",
        }
        original = deepcopy(raw)
        project = normalize_system(raw)
        self.assertEqual(project["selected"], 1)
        self.assertEqual(project["planets"], worlds)
        self.assertEqual(project["day"], -10.3)
        project["planets"][0]["name"] = "Night"
        self.assertEqual(raw, original)

    def test_accepted_boundaries(self):
        worlds = [dict(BODY, name=str(i)) for i in range(8)]
        worlds[0].update(
            name="λ" * 22, axis=0.05, inclination=-10, radius=0.2, phase=360
        )
        worlds[-1].update(
            axis=10, inclination=10, radius=16, eccentricity=0.5, periapsis=360
        )
        for star in ("gold", "red", "white", "blue"):
            for day in (-1e6, 1e6):
                result = normalize_system(
                    dict(
                        planets=worlds,
                        star=star,
                        selected=7,
                        day=day,
                        mass=2,
                        radius=0.5,
                    )
                )
                self.assertEqual(result["planets"], worlds)

    def test_invalid_systems_rejected_without_coercion(self):
        invalid = {
            "version": [True, 1.0, 2],
            "seed": [None, "", " ", "x" * 41, "\tbad", "\ud800"],
            "mass": [True, 0.499, 2.01, math.inf, "1"],
            "radius": [False, 0.4, 2.1, math.nan],
            "day": [-1e6 - 0.01, 1e6 + 0.01, True, math.inf],
            "selected": [True, 2.0, -1, 6],
            "star": [None, [], "yellow"],
            "planets": [
                None,
                "Tide",
                [],
                [BODY],
                [BODY] * 9,
                [BODY, {}],
                [BODY, BODY],
                [BODY, dict(BODY, name=" tide ")],
            ],
        }
        for case in (None, 42, [], {"extra": True}):
            with self.subTest(case=case), self.assertRaises(ValueError):
                normalize_system(case)
        for key, values in invalid.items():
            for value in values:
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    normalize_system({key: value})

    def test_invalid_planet_elements_rejected(self):
        invalid = {
            "biome": ["bog", []],
            "rings": [1, "yes"],
            "name": [None, "", " ", "y" * 23, "x\n", "\u200b"],
            "radius": [0.19, 16.01, False],
            "axis": [0, 10.1, "1"],
            "eccentricity": [-0.1, 0.501, math.nan],
            "phase": [-1, 361, True],
            "periapsis": [-1, 361, math.inf],
            "inclination": [-10.01, 10.01, "3"],
        }
        cases = [dict(BODY, unknown=1)]
        for field, values in invalid.items():
            cases.append({k: v for k, v in BODY.items() if k != field})
            cases.extend({**BODY, field: value} for value in values)
        for other in cases:
            with self.subTest(body=other), self.assertRaises(ValueError):
                normalize_system({"planets": [dict(BODY, name="Moon"), other]})


class OrbitalMotionTests(unittest.TestCase):
    def test_circular_orbit_orientation_units_and_scaling(self):
        self.assertEqual(period(STAR, BODY), YEAR)
        self.assertAlmostEqual(period(dict(STAR, mass=2), dict(BODY, axis=2)), 2 * YEAR)
        speed = math.tau * AU / (YEAR * 86400)
        for quarter, (x, y) in enumerate([(1, 0), (0, 1), (-1, 0), (0, -1)]):
            frame = state(STAR, BODY, YEAR * quarter / 4)
            for key, expected in dict(
                x=x,
                y=y,
                z=0,
                vx=-y * speed,
                vy=x * speed,
                vz=0,
                distance=1,
                speed=speed,
            ).items():
                self.assertAlmostEqual(frame[key], expected, places=11)

    def test_mean_anomaly_and_three_dimensional_rotation(self):
        # E = π/2 gives M = π/2 − e. A true-anomaly input would disagree.
        body = dict(
            BODY,
            eccentricity=0.5,
            phase=math.degrees(math.pi / 2 - 0.5),
            periapsis=90,
            inclination=-10,
        )
        position = state(STAR, body, 0)
        self.assertAlmostEqual(position["x"], -math.sqrt(0.75))
        self.assertAlmostEqual(position["y"], -0.5 * math.cos(math.radians(10)))
        self.assertAlmostEqual(position["z"], 0.5 * math.sin(math.radians(10)))
        self.assertAlmostEqual(position["vx"], 0)
        self.assertAlmostEqual(position["distance"], 1)

    def test_energy_angular_momentum_and_velocity(self):
        # In AU and seconds, Kepler's third law fixes the gravitational parameter.
        mu = (math.tau / (YEAR * 86400)) ** 2
        for axis in (0.05, 1, 10):
            body = dict(
                BODY,
                axis=axis,
                eccentricity=0.5,
                periapsis=127,
                phase=11,
                inclination=9,
            )
            days = period(STAR, body)
            for fraction in (-0.25, 0, 0.03, 0.52, 1.17):
                t = days * fraction
                p = state(STAR, body, t)
                r = math.hypot(p["x"], p["y"], p["z"])
                self.assertAlmostEqual(r, p["distance"], places=12)
                v = p["speed"] / AU
                self.assertAlmostEqual(
                    (v * v - 2 * mu / r) / (-mu / axis), 1, places=11
                )
                radial = sum(p[c] * p["v" + c] for c in "xyz") / AU
                self.assertAlmostEqual(
                    ((r * v) ** 2 - radial**2) / (mu * axis * 0.75), 1, places=11
                )
                step = days * 1e-6
                left, right = state(STAR, body, t - step), state(STAR, body, t + step)
                for c in "xyz":
                    velocity = (right[c] - left[c]) * AU / (2 * step * 86400)
                    self.assertAlmostEqual(velocity, p["v" + c], delta=1e-6)


class TransitTests(unittest.TestCase):
    def test_central_passage_and_far_side(self):
        ratio = EARTH / SUN
        half = YEAR / math.tau * math.asin((SUN + EARTH) / AU)
        crossing = event(STAR, BODY, 0)
        self.assertTrue(crossing["transits"])
        self.assertEqual(crossing["mid"], YEAR / 4)
        self.assertAlmostEqual(crossing["start"], YEAR / 4 - half)
        self.assertAlmostEqual(crossing["end"], YEAR / 4 + half)
        self.assertAlmostEqual(crossing["impact"], 0)
        self.assertAlmostEqual(crossing["depth"], ratio**2)
        foreground = transit(STAR, BODY, YEAR / 4)
        self.assertTrue(foreground["front"])
        self.assertEqual(foreground["flux"], 1 - ratio**2)
        self.assertEqual(foreground["ratio"], ratio)
        background = transit(STAR, BODY, 3 * YEAR / 4)
        self.assertFalse(background["front"])
        self.assertEqual(background["flux"], 1)
        self.assertEqual(event(STAR, dict(BODY, rings=True), 0), crossing)

    def test_grazing_disks_and_exact_tangency(self):
        # Place the planetary centre on the stellar limb. The circle lens
        # formula from the law of cosines is independent of the segment code.
        body = dict(BODY, radius=15, inclination=math.degrees(math.asin(SUN / AU)))
        ratio = 15 * EARTH / SUN
        area = (
            math.acos(1 - ratio**2 / 2)
            + ratio**2 * math.acos(ratio / 2)
            - ratio * math.sqrt(1 - ratio**2 / 4)
        )
        passage = event(STAR, body, 0)
        self.assertAlmostEqual(passage["impact"], 1)
        self.assertAlmostEqual(passage["depth"], area / math.pi, places=13)
        self.assertAlmostEqual(
            transit(STAR, body, YEAR / 4)["flux"], 1 - area / math.pi
        )
        for impact in (1 + ratio, 1.5):
            miss = dict(body, inclination=math.degrees(math.asin(impact * SUN / AU)))
            passage = event(STAR, miss, 0)
            self.assertFalse(passage["transits"])
            self.assertEqual(passage["depth"], 0)
            self.assertEqual(passage["mid"], YEAR / 4)
            self.assertIsNone(passage["start"])
            self.assertIsNone(passage["end"])

    def test_eccentric_contacts_and_minimum_projected_distance(self):
        body = dict(
            BODY,
            axis=0.05,
            eccentricity=0.5,
            periapsis=250,
            phase=140,
            inclination=-0.5,
        )
        passage = event(STAR, body, 0)
        mid = passage["mid"]
        p = state(STAR, body, mid)
        self.assertAlmostEqual(p["x"] * p["vx"] + p["z"] * p["vz"], 0, places=12)
        self.assertGreater(abs(p["x"]), 1e-8)
        self.assertLess(passage["start"], mid)
        self.assertLess(mid, passage["end"])
        self.assertGreater(abs(2 * mid - passage["start"] - passage["end"]), 1e-6)
        for contact in ("start", "end"):
            frame = transit(STAR, body, passage[contact])
            self.assertTrue(frame["front"])
            self.assertAlmostEqual(
                math.hypot(frame["x"], frame["z"]), 1 + frame["ratio"], places=11
            )

    def test_midpoint_inclusive_and_periodic_at_long_epochs(self):
        for omega in (0, 90, 180, 270, 360):
            body = dict(BODY, axis=0.05, periapsis=omega, phase=(90 - omega) % 360)
            days = period(STAR, body)
            self.assertEqual(event(STAR, body, 0)["mid"], 0)
            for epoch in (-1e6, -days, 0, days, 1e6):
                passage = event(STAR, body, epoch)
                mid = passage["mid"]
                self.assertGreaterEqual(mid, epoch)
                self.assertLess(mid - epoch, days)
                self.assertEqual(passage, event(STAR, body, mid))
                self.assertAlmostEqual(
                    event(STAR, body, mid + 1e-6)["mid"], mid + days, places=8
                )
                self.assertAlmostEqual(transit(STAR, body, mid)["x"], 0, places=8)
