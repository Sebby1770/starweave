"""Replay one Voyager Gravity snapshot with an independent planar RK4 solver."""

from __future__ import annotations

import json
import math

from .voyager import query_voyager

MAX_BYTES = 64 * 1024
_PHASES = (0.86, 0.28, 0.62, 0.37, 0.95, 0.73, 0.13, 0.48)
_G = math.tau**2 / 365.25**2
_SAMPLES = 32


def _unique(pairs: list) -> dict:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate key in Gravity report.")
    return obj


def _fields(obj, fields: str, label: str) -> None:
    if not isinstance(obj, dict) or obj.keys() != set(fields.split()):
        raise ValueError(f"Invalid {label} fields in Gravity report.")


def _number(value, label: str) -> float:
    if type(value) not in (int, float) or not -1e100 < value < 1e100:
        raise ValueError(f"Invalid or non-finite {label} in Gravity report.")
    return float(value)


def _index(value, label: str, low: int, high: int) -> int:
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"Expected integer {label} between {low} and {high}.")
    return value


def _catalog(params: dict) -> None:
    """Check all simulation inputs that are fixed by the local Voyager release."""
    data = query_voyager()
    index = data["columns"].index
    host, name, mass, period, star = map(
        index, ("hostname", "pl_name", "pl_bmasse", "pl_orbper", "st_mass")
    )
    rows = [row for row in data["rows"] if row[host] == params["host"]]
    rows.sort(key=lambda r: r[period] if (r[period] or 0) > 0 else math.inf)
    stellar = next((r[star] for r in rows if r[star] and r[star] > 0), None)
    if not stellar or _number(params["starMass"], "starMass") != stellar:
        raise ValueError("Host or stellar mass does not match the Voyager catalog.")
    # The phase index belongs to the full family, including skipped planets.
    expected = [
        (r[name], r[mass], r[period], _PHASES[i])
        for i, r in enumerate(rows)
        if (r[period] or 0) > 0 and (r[mass] or 0) > 0
    ]
    bodies = params["bodies"]
    if len(bodies) != len(expected):
        raise ValueError("Planet count does not match the Voyager catalog.")
    for body, reference in zip(bodies, expected):
        _fields(body, "name mass period phase", "planet")
        actual = (
            body["name"],
            *(_number(body[k], k) for k in ("mass", "period", "phase")),
        )
        if actual != reference:
            raise ValueError(f"Invalid name, mass, period or phase for {reference[0]}.")


def _read(raw: bytes) -> dict:
    if len(raw) > MAX_BYTES:
        raise ValueError("Gravity reports must be at most 64 KiB.")
    try:
        report = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Expected a UTF-8 Gravity JSON report.") from exc
    _fields(report, "version input sample day baseline experiment", "report")
    if type(report["version"]) is not int or report["version"] != 1:
        raise ValueError("Expected a version 1 Gravity report.")
    params = report["input"]
    _fields(params, "host starMass bodies target massFactor kick laps", "input")
    if not isinstance(params["host"], str) or not isinstance(params["bodies"], list):
        raise ValueError("Expected a host name and list of planets.")
    count = len(params["bodies"])
    if not 1 <= count <= len(_PHASES):
        raise ValueError("Expected a system with one to eight planets.")
    _index(params["target"], "target", 0, count - 1)
    if not 0.1 <= _number(params["massFactor"], "massFactor") <= 100:
        raise ValueError("Expected massFactor between 0.1 and 100.")
    if not -30 <= _number(params["kick"], "kick") <= 50:
        raise ValueError("Expected kick between -30 and 50 percent.")
    laps = _index(params["laps"], "laps", 1, 160)
    sample = _index(report["sample"], "sample", 0, laps * _SAMPLES)
    for run in ("baseline", "experiment"):
        _fields(report[run], "state", run)
        state = report[run]["state"]
        if not isinstance(state, list) or len(state) != 4 * (count + 1):
            raise ValueError(f"Invalid {run} state length.")
        for x in state:
            _number(x, f"{run} state")
    _catalog(params)
    day = sample * params["bodies"][0]["period"] / _SAMPLES
    if not math.isclose(_number(report["day"], "day"), day, rel_tol=1e-14):
        raise ValueError("Day disagrees with the selected sample.")
    return report


def _resolution(params: dict) -> int:
    """Resolve the target's predicted periapsis, retaining a fixed time step."""
    planets = params["bodies"]
    planet = planets[params["target"]]
    star, m = params["starMass"], planet["mass"] / 332946
    speed = 1 + params["kick"] / 100
    ratio = speed**2 * (star + m) / (star + params["massFactor"] * m)
    if ratio >= 1:
        return 512
    periapsis = ratio / (2 - ratio)  # fraction of the initial orbital radius
    rate = (speed / periapsis**2) * planets[0]["period"] / planet["period"]
    steps = 512
    while steps < 4096 and rate > 1.2 * steps / 512:
        steps *= 2
    return steps


def _integrate(masses, position, velocity, steps, h):
    """Classical Runge–Kutta with each complex value representing (x, y)."""
    mu = [_G * m for m in masses]
    pairs = [
        (i, j, (mu[i] + mu[j]) * (10 * h) ** 2)
        for i in range(len(mu))
        for j in range(i)
    ]

    def acceleration(x, v):
        a = [0j] * len(mu)
        for i, j, limit in pairs:
            offset = x[j] - x[i]
            distance = abs(offset)
            cube = distance**3
            if cube < limit or 10 * h * abs(v[i] - v[j]) > distance:
                raise ValueError(
                    "Close encounter exceeds RK4 resolution. Try an earlier sample."
                )
            force = offset / cube
            a[i] += mu[j] * force
            a[j] -= mu[i] * force
        return a

    def advance(values, slopes, dt):
        return [x + dt * k for x, k in zip(values, slopes)]

    x, v = position, velocity
    half = h / 2
    for _ in range(steps):
        a1 = acceleration(x, v)
        v2 = advance(v, a1, half)
        a2 = acceleration(advance(x, v, half), v2)
        v3 = advance(v, a2, half)
        a3 = acceleration(advance(x, v2, half), v3)
        v4 = advance(v, a3, h)
        a4 = acceleration(advance(x, v3, h), v4)
        for i in range(len(mu)):
            x[i] += (h / 6) * (v[i] + 2 * (v2[i] + v3[i]) + v4[i])
            v[i] += (h / 6) * (a1[i] + 2 * (a2[i] + a3[i]) + a4[i])


def _replay(report: dict, run: str) -> tuple[float, float]:
    params = report["input"]
    planets = params["bodies"]
    masses = [params["starMass"]]
    position, velocity = [0j], [0j]
    radii, speeds = [], []
    for i, body in enumerate(planets):
        m = body["mass"] / 332946
        omega = math.tau / body["period"]
        radius = (_G * (masses[0] + m) / omega**2) ** (1 / 3)
        theta = math.tau * body["phase"]
        r = radius * complex(math.cos(theta), math.sin(theta))
        v = 1j * omega * r
        radii.append(radius)
        speeds.append(radius * omega)
        if run == "experiment" and i == params["target"]:
            m *= params["massFactor"]
            v *= 1 + params["kick"] / 100
        masses.append(m)
        position.append(r)
        velocity.append(v)

    total = sum(masses)
    for values in (position, velocity):
        center = sum(m * value for m, value in zip(masses, values)) / total
        for i in range(len(masses)):
            values[i] -= center
    resolution = _resolution(params)
    steps = report["sample"] * (resolution // _SAMPLES)
    _integrate(masses, position, velocity, steps, planets[0]["period"] / resolution)

    state = report[run]["state"]

    def residual(offset, expected, scales):
        # Compare stellar reflex motion separately from star-relative planets.
        actual = [
            complex(x, y) for x, y in zip(state[offset::4], state[offset + 1 :: 4])
        ]
        reflex = sum(m * s for m, s in zip(masses[1:], scales)) / total
        star_error = actual[0] - expected[0]
        errors = [abs(star_error) / reflex]
        for i, scale in enumerate(scales, 1):
            errors.append(abs(actual[i] - expected[i] - star_error) / scale)
        return max(errors)

    return residual(0, position, radii), residual(2, velocity, speeds)


def check_gravity(raw: bytes) -> str:
    """Check both reported states against the catalog and an independent solver."""
    report = _read(raw)
    tolerance = 1e-10 + report["sample"] / _SAMPLES * 1e-6
    worst = 0.0
    for run in ("baseline", "experiment"):
        for kind, error in zip(("position", "velocity"), _replay(report, run)):
            if not math.isfinite(error) or error > tolerance:
                raise ValueError(
                    f"Gravity {run} {kind} disagrees with RK4 "
                    f"(scaled error {error:.3g}, limit {tolerance:.3g}). "
                    "Check the report or choose an earlier sample. "
                    "Long runs or close encounters can amplify numerical differences."
                )
            worst = max(worst, error)
    return (
        f"Consistent Gravity snapshot · {report['input']['host']} · "
        f"day {report['day']:.8g} · both states checked with RK4 · "
        f"maximum scaled error {worst:.3g} (limit {tolerance:.3g})"
    )
