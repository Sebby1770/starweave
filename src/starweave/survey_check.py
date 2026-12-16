"""Check a Survey v1 report against its embedded samples, without a period search.

Refit only the declared periods. A consistent result says nothing about omitted
peaks, the identity of the target, or the astrophysical cause of a dip.
"""

from __future__ import annotations

import json
import math
from itertools import accumulate, pairwise
from statistics import median

MAX_BYTES = 8 * 1024 * 1024
_BINS = 1024
_WIDTHS = (
    4,
    6,
    8,
    10,
    13,
    16,
    20,
    24,
    28,
    32,
    36,
    40,
    44,
    48,
    54,
    60,
    64,
    72,
    84,
    96,
    112,
    128,
    152,
    176,
)
_METHOD = "Starweave Survey / binned box least squares"


def _unique(pairs: list) -> dict:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate key in Survey report.")
    return result


def _finite(token: str) -> float:
    value = float(token)
    if not math.isfinite(value):
        raise ValueError("Survey numbers must be finite.")
    return value


def _integer(token: str) -> int:
    if len(token) > 22:  # JSON.stringify switches to exponential notation at 1e21.
        raise ValueError("Oversized integer in Survey report.")
    return int(token)


def _number(value, label: str, low: float, high: float) -> float:
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError(f"Invalid {label} in Survey report.")
    return float(value)


def _fields(obj, keys: str, label: str) -> None:
    if not isinstance(obj, dict) or obj.keys() != set(keys.split()):
        raise ValueError(f"Invalid {label} fields in Survey report.")


def _compare(actual, expected, label: str) -> None:
    """Compare numbers to a few ulps, checking counts and booleans exactly."""
    if isinstance(expected, dict):
        if not isinstance(actual, dict) or actual.keys() != expected.keys():
            raise ValueError(f"Inconsistent {label} fields.")
        for key, value in expected.items():
            _compare(actual[key], value, f"{label}.{key}")
        return
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            raise ValueError(f"Inconsistent {label} length.")
        for i, value in enumerate(expected):
            _compare(actual[i], value, f"{label}[{i}]")
        return
    if isinstance(expected, float):
        if type(actual) in (int, float) and abs(
            float(actual) - expected
        ) <= 8 * math.ulp(expected):
            return
    elif type(actual) is type(expected) and actual == expected:
        return
    raise ValueError(f"Inconsistent {label} in Survey report.")


def _trend(time: list[float], flux: list[float]) -> list[float]:
    """Sliding median in O(n log n), including densely clustered timestamps."""
    cadence = median(b - a for a, b in pairwise(time))
    gap = 5 * cadence
    radius = max(0.5, gap)
    # A segment tree stores counts over flux values. The k-th smallest value
    # lies on the left exactly when the left subtree has more than k entries.
    levels = sorted(set(flux))
    base = 1 << (len(levels) - 1).bit_length()
    leaves = {f: base + i for i, f in enumerate(levels)}
    tree = [0] * (2 * base)

    def update(i, delta):
        node = leaves[flux[i]]
        while node:
            tree[node] += delta
            node //= 2

    def kth(k):
        node = 1
        while node < base:
            node *= 2
            if k >= tree[node]:
                k -= tree[node]
                node += 1
        return levels[node - base]

    result = []
    left = right = 0
    for i, t in enumerate(time):
        if i and t - time[i - 1] > gap:
            while left < right:
                update(left, -1)
                left += 1
        while right < len(time) and time[right] - t <= radius:
            if right > i and time[right] - time[right - 1] > gap:
                break
            update(right, 1)
            right += 1
        while t - time[left] > radius:
            update(left, -1)
            left += 1
        length = right - left
        result.append((kth((length - 1) // 2) + kth(length // 2)) / 2)
    return result


def _normalize(time, raw, detrend):
    if type(detrend) is not bool:
        raise ValueError("Invalid detrend flag.")
    trend = _trend(time, raw) if detrend else [median(raw)] * len(raw)
    flux = [_number(f / m, "normalized flux", 1e-50, 1e50) for f, m in zip(raw, trend)]
    center = median(flux)
    return flux, max(1e-9, 1.4826 * median(abs(f - center) for f in flux))


def _box(phases, flux, noise):
    """Fit one period on the browser's fine grid. Preserve its tie order."""
    n = len(flux)
    # Explicit addition preserves browser rounding across Python versions.
    mean = 0.0
    for f in flux:
        mean += f
    mean /= n
    totals, counts = [0.0] * _BINS, [0] * _BINS
    for phase, f in zip(phases, flux):
        b = int((phase - math.floor(phase)) * _BINS)
        totals[b] += mean - f
        counts[b] += 1
    sums = list(accumulate(totals * 2, initial=0.0))
    sizes = list(accumulate(counts * 2, initial=0))
    power, start, width = 0.0, 0, 32
    for w in _WIDTHS:
        for b in range(_BINS):
            residual = sums[b + w] - sums[b]
            inside = sizes[b + w] - sizes[b]
            if residual > 0 and 3 <= inside <= n // 2:
                value = residual * residual / (inside * (n - inside))
                if value > power:
                    power, start, width = value, b, w
    return start / _BINS, width / _BINS, math.sqrt(n * power) / noise


def _fit(time, flux, noise, period):
    phases = [(t - time[0]) / period for t in time]
    start, width, score = _box(phases, flux, noise)
    center = start + width / 2 - int(start + width > 1)
    epoch = time[0] + period * center
    inside = outside = odd = secondary = 0.0
    n_in = n_odd = n_secondary = 0
    events = []
    for phase, f in zip(phases, flux):
        # Compare in phase space, before adding an absolute epoch. The left
        # boundary belongs to the box and the right boundary does not.
        offset = phase - math.floor(phase) - start
        if (offset + 1 if offset < 0 else offset) < width:
            cycle = math.floor(phase - center + 0.5) + 1
            if not events or events[-1]["cycle"] != cycle:
                events.append(
                    dict(
                        cycle=cycle,
                        time=epoch + (cycle - 1) * period,
                        count=0,
                        depth=0.0,
                    )
                )
            events[-1]["count"] += 1
            events[-1]["depth"] += f
            inside += f
            n_in += 1
            if cycle % 2:
                odd += f
                n_odd += 1
        else:
            outside += f
            if abs((phase - center) % 1 - 0.5) < width / 2:
                secondary += f
                n_secondary += 1
    n_out = len(time) - n_in
    baseline = outside / n_out if n_out else inside / n_in
    depth = max(0.0, baseline - inside / n_in) if n_in and score else 0.0
    supporting = 0
    for event in events:
        event["depth"] = baseline - event["depth"] / event["count"]
        if depth > 0 and event["count"] >= 2 and event["depth"] >= depth / 4:
            supporting += 1
    return dict(
        period=period,
        epoch=epoch,
        duration=period * width,
        depth=depth,
        baseline=baseline,
        score=score,
        nIn=n_in,
        events=events,
        nEvents=len(events),
        nSupporting=supporting,
        detected=score >= 8 and supporting >= 3,
        oddDepth=baseline - odd / n_odd if n_odd else None,
        evenDepth=baseline - (inside - odd) / (n_in - n_odd) if n_in > n_odd else None,
        secondaryDepth=(outside - secondary) / (n_out - n_secondary)
        - secondary / n_secondary
        if 0 < n_secondary < n_out
        else None,
    )


def _period(record, time):
    if not isinstance(record, dict):
        raise ValueError("Expected a Survey fit.")
    return _number(
        record.get("period"), "period", 0.2, min(100, (time[-1] - time[0]) / 2)
    )


def _apply_mask(time, raw, mask):
    period = _period(mask, time)
    detrend = mask.get("detrend")
    flux, noise = _normalize(time, raw, detrend)
    expected = _fit(time, flux, noise, period)
    expected.pop("events")
    _compare(mask, dict(expected, detrend=detrend), "mask")
    if not expected["detected"]:
        raise ValueError("Only a detected dip can be masked.")
    times, values = [], []
    for t, f in zip(time, raw):
        cycles = (t - expected["epoch"]) / period
        if abs(cycles - round(cycles)) * period > expected["duration"] * 0.8:
            times.append(t)
            values.append(f)
    return times, values


def _check_trials(count, time, low, high):
    # Count grid locations only. Refinement can add up to ten distinct
    # periods. A very narrow range can collapse adjacent float values.
    span = time[-1] - time[0]
    spread = 1 / low - 1 / high
    steps = min(16000, 60_000_000 // len(time), max(64, math.ceil(spread * span * 128)))
    stride = spread / steps
    grid = {low, high}
    grid.update(1 / (1 / low - i * stride) for i in range(1, steps))
    if type(count) is not int or not len(grid) <= count <= len(grid) + 10:
        raise ValueError("Inconsistent trialCount for the search limits.")


def check_analysis(raw: bytes) -> str:
    """Return a fit consistency summary or raise ValueError for invalid reports."""
    if not isinstance(raw, bytes) or len(raw) > MAX_BYTES:
        raise ValueError("Provide a Survey JSON report of at most 8 MiB.")
    try:
        data = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=_unique,
            parse_int=_integer,
            parse_float=_finite,
            parse_constant=_finite,
        )
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Invalid Survey JSON report.") from exc
    _fields(
        data,
        "version method target timeSystem settings mask observations pointsUsed selected peaks trialCount noise limits",
        "report",
    )
    _compare(data["version"], 1, "version")
    _compare(data["method"], _METHOD, "method")
    target = data["target"]
    if (
        not isinstance(target, dict)
        or not all(isinstance(target.get(k), str) for k in ("id", "name", "mission"))
        or not isinstance(data["limits"], str)
    ):
        raise ValueError("Invalid Survey metadata.")
    _compare(
        data["timeSystem"], "BKJD" if target.get("kic") else "input days", "timeSystem"
    )
    obs = data["observations"]
    _fields(obs, "time flux", "observations")
    if (
        not all(isinstance(v, list) for v in obs.values())
        or not 40 <= len(obs["time"]) == len(obs["flux"]) <= 20000
    ):
        raise ValueError("Expected 40 to 20,000 paired observations.")
    time = [_number(t, "time", -1e8, 1e8) for t in obs["time"]]
    values = [_number(f, "flux", 1e-50, 1e50) for f in obs["flux"]]
    if any(a >= b for a, b in pairwise(time)):
        raise ValueError("Observation times must increase.")
    if data["mask"] is not None:
        time, values = _apply_mask(time, values, data["mask"])
    _compare(data["pointsUsed"], len(time), "pointsUsed")
    settings = data["settings"]
    _fields(settings, "minPeriod maxPeriod detrend", "settings")
    low = _number(settings["minPeriod"], "minPeriod", 0.2, 100)
    if len(time) < 40:
        raise ValueError("Insufficient samples after masking.")
    high = min(
        _number(settings["maxPeriod"], "maxPeriod", 0.2, 100), (time[-1] - time[0]) / 2
    )
    if low >= high:
        raise ValueError("Insufficient samples or invalid period range.")
    peaks = data["peaks"]
    if not isinstance(peaks, list) or not 1 <= len(peaks) <= 5:
        raise ValueError("Expected one to five reported peaks.")
    _check_trials(data["trialCount"], time, low, high)
    flux, noise = _normalize(time, values, settings["detrend"])
    _compare(data["noise"], noise, "noise")
    period = _period(data["selected"], time)
    selected = _fit(time, flux, noise, period)
    _compare(data["selected"], selected, "selected")
    previous = math.inf
    for i, peak in enumerate(peaks):
        p = _period(peak, time)
        if not low <= p <= high:
            raise ValueError("Peak outside the search range.")
        expected = _fit(time, flux, noise, p) if p != period else selected.copy()
        expected.pop("events")
        _compare(peak, expected, f"peaks[{i}]")
        if expected["score"] > previous:
            raise ValueError("Peaks are out of order.")
        previous = expected["score"]
    verdict = "periodic dip" if selected["detected"] else "no clear detection"
    return (
        f"Consistent Survey fit · {len(time)} observations · {period:.5f} days · "
        f"score {selected['score']:.2f} · {verdict}. "
        "Consistency only. The period search was not repeated."
    )
