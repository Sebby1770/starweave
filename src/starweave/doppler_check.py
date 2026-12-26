"""Independently refit the linear terms of a saved Doppler experiment.

Period, eccentricity and phase are given. Consistency at this geometry
does not establish a global optimum or identify a planet.
"""

from __future__ import annotations

import json
import math
from importlib.resources import files
from itertools import pairwise

MAX_BYTES = 2 * 1024 * 1024


def _unique(pairs: list) -> dict:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate key in Doppler report.")
    return obj


def _integer(token: str) -> int:
    # JSON.stringify uses scientific notation for |x| >= 1e21.
    if len(token) > 22:
        raise ValueError("Oversized integer in Doppler report.")
    return int(token)


def _fields(obj, keys: str, label: str) -> None:
    if not isinstance(obj, dict) or obj.keys() != set(keys.split()):
        raise ValueError(f"Invalid {label} fields in Doppler report.")


def _number(x, field: str, low: float, high: float) -> float:
    if type(x) not in (int, float) or not low <= x <= high:
        raise ValueError(f"Invalid {field} in Doppler report.")
    return float(x)


def _observations(source, obs) -> dict:
    if source != "local":
        if obs is not None:
            raise ValueError("Archive reports must use the bundled observations.")
        path = files("starweave") / "static" / "doppler-data.json"
        for series in json.loads(path.read_bytes()):
            if series["id"] == source:
                return series
        raise ValueError("Unknown Doppler source.")
    _fields(obs, "time rv error starMass", "observation")
    time = obs["time"]
    if not isinstance(time, list) or not 12 <= len(time) <= 5000:
        raise ValueError("Choose 12 to 5,000 observations.")
    _number(obs["starMass"], "starMass", 1e-4, 1e4)
    for field, low, high in [("time", 0, 1e8), ("rv", -1e7, 1e7), ("error", 1e-6, 1e7)]:
        column = obs[field]
        if not isinstance(column, list) or len(column) != len(time):
            raise ValueError("Inconsistent Doppler column lengths.")
        for x in column:
            _number(x, field, low, high)
    if time[0] != 0 or time[-1] < 1 or any(a >= b for a, b in pairwise(time)):
        raise ValueError(
            "Expected increasing times starting at zero spanning at least a day."
        )
    return obs


def _basis(mean: float, e: float) -> tuple[float, float]:
    """Invert Kepler's equation by bisection and compute the true anomaly."""
    mean = math.remainder(mean, math.tau)
    nu = mean
    if e:
        lo, hi = mean - e, mean + e
        for _ in range(54):
            mid = (lo + hi) / 2
            if mid - e * math.sin(mid) < mean:
                lo = mid
            else:
                hi = mid
        half = (lo + hi) / 4
        nu = 2 * math.atan2(
            math.sqrt(1 + e) * math.sin(half),
            math.sqrt(1 - e) * math.cos(half),
        )
    return math.cos(nu) + e, math.sin(nu)


def _refit(rv: list, weights: list, basis: list) -> tuple[float, ...]:
    """Weighted QR on the training rows. Remove intercept, then orthogonalize."""
    n = len(weights)
    total = math.fsum(weights)

    def dot(a, b):
        return math.fsum(w * x * y for w, x, y in zip(weights, a, b)) / total

    def center(values):
        values = values[:n]
        shift = math.fsum(w * (v - values[0]) for w, v in zip(weights, values)) / total
        return values[0] + shift, [v - values[0] - shift for v in values]

    mean, z = center(rv)
    u, x = center([row[0] for row in basis[:n]])
    v, y = center([row[1] for row in basis[:n]])
    xx = dot(x, x)
    trace = xx + dot(y, y)
    if not xx or not dot(z, z):
        raise ValueError("Constant velocities or phases in Doppler fit.")
    projection = dot(x, y) / xx
    orthogonal = [b - projection * a for a, b in zip(x, y)]
    yy = dot(orthogonal, orthogonal)
    if trace <= 1e-12 or xx * yy <= 1e-12 * trace**2:
        raise ValueError("Too few distinct phases for a Doppler fit.")
    b = dot(orthogonal, z) / yy
    a = dot(x, z) / xx - projection * b
    return mean - a * u - b * v, a, b, mean


def _rms(errors: list, weights: list) -> float:
    squared = math.fsum(w * r * r for w, r in zip(weights, errors, strict=True))
    return math.sqrt(squared / math.fsum(weights))


def _check_model(model, data, rv, weights, n) -> tuple[list, float]:
    _fields(
        model,
        "period amplitude offset eccentricity omega phase rms mass axis testRms nullRms",
        "model",
    )
    period = _number(model["period"], "period", 0.5, 5000)
    e = _number(model["eccentricity"], "eccentricity", 0, 0.85)
    omega = _number(model["omega"], "omega", -math.pi, math.pi)
    phase = _number(model["phase"], "phase", -math.pi, math.pi)
    if not e and omega:
        raise ValueError("Circular models encode orientation in phase only.")
    amplitude = _number(model["amplitude"], "amplitude", 0, 1e22)
    offset = _number(model["offset"], "offset", -1e22, 1e22)
    basis = [_basis(math.tau * (t / period) + phase, e) for t in data["time"]]
    fitted, a, b, mean = _refit(rv, weights[:n], basis)
    cosine = amplitude * math.cos(omega)
    sine = -amplitude * math.sin(omega)
    checks = [
        ("offset", offset, fitted),
        ("amplitude or omega", cosine, a),
        ("amplitude or omega", sine, b),
    ]

    # Reconstruct the velocity from the reported orbit. This is also the
    # signal subtracted before checking a possible second report component.
    residuals = [
        y - (offset + cosine * x1 + sine * x2)
        for y, (x1, x2) in zip(rv, basis, strict=True)
    ]
    scores = {"rms": _rms(residuals[:n], weights[:n])}
    if n < len(rv):
        scores["testRms"] = _rms(residuals[n:], weights[n:])
        scores["nullRms"] = _rms([y - mean for y in rv[n:]], weights[n:])
    elif model["testRms"] is not None or model["nullRms"] is not None:
        raise ValueError("Expected null test scores without a holdout.")
    for key, value in scores.items():
        checks.append((key, _number(model[key], key, 0, 1e23), value))

    # Reverse the browser's mass calculation. Use the reported companion
    # mass to predict the relative axis and the star's edge-on velocity.
    gm_star = data["starMass"] * 1.3271244e20
    gm_planet = _number(model["mass"], "mass", 0, 1e70) * 1.2668653e17
    rate = math.tau / (period * 86400)
    axis = ((gm_star + gm_planet) / rate**2) ** (1 / 3)
    reported_axis = _number(model["axis"], "axis", 0, 1e30)
    if not math.isclose(reported_axis, axis / 149597870700, rel_tol=1e-9):
        raise ValueError("Inconsistent Doppler axis or mass.")
    speed = rate * axis * gm_planet / (gm_star + gm_planet) / math.sqrt(1 - e**2)
    checks.append(("mass", speed, amplitude))
    for label, reported, computed in checks:
        if not math.isclose(reported, computed, rel_tol=1e-8, abs_tol=1e-6):
            raise ValueError(f"Inconsistent Doppler {label}.")
    return residuals, max(abs(x - y) for _, x, y in checks)


def check_doppler(raw: bytes) -> str:
    """Return a consistency summary or raise ValueError for a malformed or mismatched fit."""
    if len(raw) > MAX_BYTES:
        raise ValueError("Doppler reports must be at most 2 MiB.")
    try:
        report = json.loads(
            raw.decode("utf-8"), object_pairs_hook=_unique, parse_int=_integer
        )
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Expected a UTF-8 Doppler JSON report.") from exc
    _fields(report, "version source observations trainCount models", "report")
    if type(report["version"]) is not int or report["version"] != 1:
        raise ValueError("Expected a version 1 Doppler report.")
    data = _observations(report["source"], report["observations"])
    rv = data["rv"]
    n = report["trainCount"]
    if type(n) is not int or n not in (len(rv), 3 * len(rv) // 4):
        raise ValueError("Invalid Doppler training count.")
    models = report["models"]
    if not isinstance(models, list) or not 1 <= len(models) <= 2:
        raise ValueError("Expected one or two Doppler models.")
    weights = [1 / sigma**2 for sigma in data["error"]]
    worst = 0.0
    for model in models:
        rv, error = _check_model(model, data, rv, weights, n)
        worst = max(worst, error)
    periods = ", ".join(f"{m['period']:.8g} d" for m in models)
    return (
        f"Consistent Doppler report · {data.get('name', 'Local CSV')} · "
        f"{n}/{len(rv)} training rows · {periods} · maximum velocity difference "
        f"{worst:.3g} m/s"
    )
