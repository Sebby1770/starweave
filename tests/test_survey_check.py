"""Analytic reference fits for reports from the offline Survey viewer."""

import json
import math
import unittest
from statistics import median

from starweave.survey_check import MAX_BYTES, _trend, check_analysis


def report(masked=False):
    # Four days at 32 samples/day. Each day begins with two points at 7/8.
    # A 32-bin box excludes the second point on its right edge. The next
    # permitted width, 36/1024, captures both. The flat baseline hits the MAD floor.
    summary = dict(
        period=1,
        epoch=18 / 1024,
        duration=36 / 1024,
        baseline=1,
        depth=0.125,
        score=0.125 * math.sqrt(8 * 120 / 128) / 1e-9,
        nIn=8,
        nEvents=4,
        nSupporting=4,
        detected=True,
        oddDepth=0.125,
        evenDepth=0.125,
        secondaryDepth=0,
    )
    mask = None
    if masked:
        mask = dict(summary, detrend=False)
        # The first remaining time is 2/32. With no residuals the default
        # 32-bin box contains one point per day, too few for detection.
        summary.update(
            epoch=2.5 / 32,
            duration=1 / 32,
            depth=0,
            score=0,
            nIn=4,
            nSupporting=0,
            detected=False,
            oddDepth=0,
            evenDepth=0,
            secondaryDepth=None,
        )
    events = [
        dict(
            cycle=day + 1,
            time=day + summary["epoch"],
            count=summary["nIn"] // 4,
            depth=summary["depth"],
        )
        for day in range(4)
    ]
    return dict(
        version=1,
        method="Starweave Survey / binned box least squares",
        target=dict(id="local", name="Fixture", mission="Local CSV"),
        timeSystem="input days",
        settings=dict(detrend=True, minPeriod=0.5, maxPeriod=10),
        mask=mask,
        observations=dict(
            time=[i / 32 for i in range(128)],
            flux=[0.875 if i % 32 < 2 else 1 for i in range(128)],
        ),
        pointsUsed=120 if masked else 128,
        selected=dict(summary, events=events),
        peaks=[summary],
        trialCount=745 if masked else 761,
        noise=1e-9,
        limits="Exploratory fit only.",
    )


def check(data):
    return check_analysis(json.dumps(data).encode())


class SurveyCheckTests(unittest.TestCase):
    def test_fixed_period_and_masked_flat_curve(self):
        self.assertIn("periodic dip", check(report()))
        result = check(report(True))
        self.assertIn("120 observations", result)
        self.assertIn("no clear detection", result)
        data = report(True)
        data["mask"]["epoch"] += 0.1
        with self.assertRaisesRegex(ValueError, "mask.epoch"):
            check(data)

    def test_fit_fields_are_recomputed(self):
        for key in (
            "epoch",
            "duration",
            "depth",
            "baseline",
            "score",
            "oddDepth",
            "evenDepth",
            "secondaryDepth",
            "nIn",
            "nEvents",
            "nSupporting",
            "detected",
        ):
            with self.subTest(key=key):
                data = report()
                data["selected"][key] += 1
                with self.assertRaisesRegex(ValueError, "selected." + key):
                    check(data)
        for key in ("time", "depth", "count", "cycle"):
            with self.subTest(key=key):
                data = report()
                data["selected"]["events"][1][key] += 1
                with self.assertRaisesRegex(ValueError, "events"):
                    check(data)

    def test_bad_samples_and_summaries(self):
        for mutate in (
            lambda d: d.update(pointsUsed=127),
            lambda d: d.update(trialCount=2),
            lambda d: d.update(version=True),
            lambda d: d.update(noise=1e-5),
            lambda d: d.update(peaks=[]),
            lambda d: d["peaks"][0].update(score=0),
            lambda d: d["settings"].update(detrend=1),
            lambda d: d["observations"]["flux"].pop(),
            lambda d: d["observations"].update(time=[1] * 20001, flux=[1] * 20001),
        ):
            data = report()
            mutate(data)
            with self.assertRaises(ValueError):
                check(data)
        for vector, value in (("flux", False), ("flux", 0.8), ("time", 0)):
            data = report()
            data["observations"][vector][3] = value
            with self.assertRaises(ValueError):
                check(data)

    def test_invalid_json_is_a_value_error(self):
        for raw in (
            b"\xff",
            b"[" * 4096,
            b"[]",
            b"{}",
            b'{"flux":1,"flux":2}',
            b"NaN",
            b"1e9999",
            b"0" * 10000,
            b" " * (MAX_BYTES + 1),
        ):
            with self.assertRaises(ValueError):
                check_analysis(raw)

    def test_sliding_median_respects_gaps_and_duplicates(self):
        times = [j / 128 + segment for segment in (0, 0.5) for j in range(32)]
        values = [1 + int(t >= 0.5) + (i % 4) / 10 for i, t in enumerate(times)]
        expected = [median(values[:32])] * 32 + [median(values[32:])] * 32
        self.assertEqual(_trend(times, values), expected)

    def test_dense_window_at_limit(self):
        times = [i / 50000 for i in range(20000)]
        flux = [float(i) for i in range(1, 20001)]
        self.assertEqual(_trend(times, flux), [10000.5] * 20000)
