"""Seeded planetary systems and a two-body transit model shared with Orrery.

Each planet orbits the fixed star independently. Positions are AU, times are
days, and velocities are km/s. The observer looks from +Y at the XZ plane.
Rings are decorative. Photometry uses opaque disks and a uniform stellar disk.
"""

from __future__ import annotations

import hashlib
import math
import random
from typing import Any

from .orbit import BIOMES

YEAR = 365.25
AU = 149_597_870.7
SUN = 695_700.0
EARTH = 6_371.0
STARS = ("gold", "blue", "white", "red")

_WORLD = (
    "name",
    "biome",
    "rings",
    "radius",
    "axis",
    "eccentricity",
    "periapsis",
    "phase",
    "inclination",
)
_SYSTEM = {"version", "seed", "mass", "radius", "star", "day", "selected", "planets"}
_SOLARA = (
    ("Cinder", "volcanic", False, 0.85, 0.18, 0.07, 0, 222, 0.9),
    ("Viridia", "forest", False, 1.65, 0.36, 0.04, 0, 28, -0.34),
    ("Aurelia", "ocean", True, 2.4, 0.72, 0.08, 0, 136, 0.12),
    ("Saffron", "desert", False, 2.8, 1.24, 0.12, 0, 311, 0.58),
    ("Vesper", "desert", True, 9.2, 2.65, 0.05, 0, 14, -0.06),
    ("Nivalis", "ice", False, 5.6, 4.75, 0.025, 0, 194, 0.02),
)
_NAMES = (
    "Adara",
    "Alba",
    "Aster",
    "Boreas",
    "Caldera",
    "Cirrus",
    "Cobalt",
    "Cyrene",
    "Damaris",
    "Eira",
    "Ember",
    "Fauna",
    "Fen",
    "Galene",
    "Halo",
    "Ione",
    "Iskra",
    "Juno",
    "Kestrel",
    "Lyra",
    "Meridian",
    "Nacre",
    "Nova",
    "Nyx",
    "Onyx",
    "Orchid",
    "Pavo",
    "Peregrine",
    "Quartz",
    "Rhea",
    "Rune",
    "Selene",
    "Solis",
    "Talus",
    "Terra",
    "Umbra",
    "Vale",
    "Vega",
    "Wren",
    "Zephyr",
)


def _stream(seed: str, channel: str) -> random.Random:
    # Named streams keep terrain choices stable when the name pool changes.
    digest = hashlib.sha256(f"starweave|orrery|v1|{seed}|{channel}".encode()).digest()
    return random.Random(int.from_bytes(digest[:16], "big"))


def _generate(seed: str) -> dict[str, Any]:
    if seed == "Solara":
        return {
            "mass": 1,
            "radius": 1,
            "star": "gold",
            "planets": [dict(zip(_WORLD, values, strict=True)) for values in _SOLARA],
        }

    rng = _stream(seed, "star")
    mass = round(rng.uniform(0.55, 1.95), 3)
    radius = round(mass**0.8 * rng.uniform(0.93, 1.07), 3)
    if mass < 0.81:
        star = "red"
    elif mass < 1.14:
        star = "gold"
    elif mass < 1.54:
        star = "white"
    else:
        star = "blue"

    # Stable inner and outer orbital bands leave space between even the
    # most eccentric generated neighbours. The editor permits crossings.
    bands = (
        (0.16, ("volcanic", "desert"), 0.4, 1.4),
        (0.32, ("desert", "forest", "volcanic"), 0.55, 2.3),
        (0.66, ("ocean", "forest"), 0.8, 2.6),
        (1.18, ("ocean", "desert", "forest", "ice"), 1.3, 4.7),
        (2.34, ("desert", "ice"), 5.5, 14.5),
        (4.88, ("ice", "ocean"), 3.7, 10.9),
    )
    names = _stream(seed, "names").sample(_NAMES, len(bands))
    planets = []
    for index, (orbit, biomes, small, large) in enumerate(bands):
        rng = _stream(seed, f"world-{index}")
        axis = round(orbit * (0.5 + 0.5 * mass) * rng.uniform(0.95, 1.05), 4)
        # Include two sightlines through the star's disk, so a new system
        # always offers observable events as well as inclined orbits.
        limit = 0.7 * math.degrees(radius * SUN / (axis * AU)) if index in (0, 2) else 2
        planets.append(
            {
                "name": names[index],
                "biome": rng.choice(biomes),
                "rings": index == 4 or rng.random() < (0.45 if index >= 2 else 0.08),
                "radius": round(rng.uniform(small, large), 2),
                "axis": axis,
                "eccentricity": round(rng.uniform(0.01, 0.16), 3),
                "periapsis": round(rng.uniform(0, 360), 2),
                "phase": round(rng.uniform(0, 360), 2),
                "inclination": round(rng.uniform(-limit, limit), 4),
            }
        )
    return {"mass": mass, "radius": radius, "star": star, "planets": planets}


def _number(value: Any, key: str, low: float, high: float) -> None:
    # The bounded comparison excludes NaN, infinity and arbitrarily large
    # integers before any conversion to a floating-point value.
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError(f"{key} must be a number from {low} to {high}")


def _label(value: Any, key: str, maximum: int) -> None:
    if (
        not isinstance(value, str)
        or not value.strip()
        or len(value) > maximum
        or not value.isprintable()
    ):
        raise ValueError(f"{key} needs 1 to {maximum} printable characters")


def _planet(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict) or data.keys() != set(_WORLD):
        raise ValueError("each planet needs all and only the known planet fields")
    _label(data["name"], "planet name", 22)
    if data["biome"] not in BIOMES:
        raise ValueError("unknown planet biome")
    if type(data["rings"]) is not bool:
        raise ValueError("rings must be a boolean")
    _number(data["radius"], "planet radius", 0.2, 16)
    _number(data["axis"], "semi-major axis", 0.05, 10)
    _number(data["eccentricity"], "eccentricity", 0, 0.5)
    _number(data["periapsis"], "periapsis", 0, 360)
    _number(data["phase"], "phase", 0, 360)
    _number(data["inclination"], "inclination", -10, 10)
    return {key: data[key] for key in _WORLD}


def normalize_system(data: dict[str, Any]) -> dict[str, Any]:
    """Return a complete versioned system, preserving user-edited orbital order."""
    if not isinstance(data, dict) or data.keys() - _SYSTEM:
        raise ValueError("expected an Orrery project with known fields")
    version = data.get("version", 1)
    if type(version) is not int or version != 1:
        raise ValueError("unsupported Orrery version")
    seed = data.get("seed", "Solara")
    _label(seed, "seed", 40)
    # Fully specified projects are self-contained. Replaying one requires no
    # generator state, including when its planets come from an older version.
    defaults = (
        {} if {"mass", "radius", "star", "planets"} <= data.keys() else _generate(seed)
    )
    project = {"version": 1, "seed": seed, "day": 0, **defaults, **data}
    _number(project["mass"], "stellar mass", 0.5, 2)
    _number(project["radius"], "stellar radius", 0.5, 2)
    _number(project["day"], "day", -1_000_000, 1_000_000)
    if project["star"] not in STARS:
        raise ValueError("unknown star color")
    planets = project["planets"]
    if not isinstance(planets, list) or not 2 <= len(planets) <= 8:
        raise ValueError("a system needs 2 to 8 planets")
    project["planets"] = [_planet(body) for body in planets]
    if len({body["name"].strip().casefold() for body in planets}) != len(planets):
        raise ValueError("planet names must be unique")
    selected = project.setdefault("selected", min(2, len(planets) - 1))
    if type(selected) is not int or not 0 <= selected < len(planets):
        raise ValueError("selected must be a zero-based planet index")
    return project


def period(project: dict[str, Any], planet: dict[str, Any]) -> float:
    """Keplerian orbital period in days, neglecting planet mass."""
    # A fixed multiplication order avoids libm-dependent pow rounding.
    axis = planet["axis"]
    return YEAR * math.sqrt(axis * axis * axis / project["mass"])


def _signed(angle: float) -> float:
    """Wrap to [-π, π), choosing the same boundary as the browser."""
    return angle - math.tau * math.floor(angle / math.tau + 0.5)


def state(
    project: dict[str, Any], planet: dict[str, Any], day: float
) -> dict[str, float]:
    """Evaluate the position (AU) and its time derivative (km/s) at any epoch."""
    axis = planet["axis"]
    e = planet["eccentricity"]
    days = period(project, planet)
    n = math.tau / days
    # Reduce time before forming the angle. fmod matches JS remainder even
    # before day zero and keeps short-period planets accurate on long flights.
    mean = _signed(math.radians(planet["phase"]) + n * math.fmod(day, days))
    anomaly = mean
    if e:
        for _ in range(10):
            step = (anomaly - e * math.sin(anomaly) - mean) / (
                1 - e * math.cos(anomaly)
            )
            anomaly -= step
            if abs(step) < 1e-14:
                break

    # Differentiate Kepler's equation, then apply the same orientation to
    # position and velocity. The origin is a focus, not the ellipse centre.
    c, s = math.cos(anomaly), math.sin(anomaly)
    minor = axis * math.sqrt(1 - e * e)
    rate = n * AU / (86400 * (1 - e * c))
    u, v = axis * (c - e), minor * s
    du, dv = -axis * s * rate, minor * c * rate
    omega = math.radians(planet["periapsis"])
    inc = math.radians(planet["inclination"])
    cw, sw = math.cos(omega), math.sin(omega)
    ci, si = math.cos(inc), math.sin(inc)
    along, velocity = u * sw + v * cw, du * sw + dv * cw
    return {
        "x": u * cw - v * sw,
        "y": along * ci,
        "z": along * si,
        "vx": du * cw - dv * sw,
        "vy": velocity * ci,
        "vz": velocity * si,
        "distance": axis * (1 - e * c),
        "speed": math.hypot(du, dv),
    }


def _segment(theta: float) -> float:
    """Unit circle segment area. Use the series at near-tangent contacts."""
    if theta >= 0.01:
        return theta - 0.5 * math.sin(2 * theta)
    square = theta * theta
    return theta * square * (2 / 3 - square * (2 / 15 - 4 * square / 315))


def _overlap(d: float, r: float) -> float:
    """Blocked fraction of the stellar disk at separation d and radius ratio r."""
    if d >= 1 + r:
        return 0.0
    if d <= 1 - r:
        return r * r
    # Add the two segments cut by the common chord. Heron's expression
    # provides well-conditioned atan2 arguments throughout partial ingress.
    area4 = math.sqrt((1 + r - d) * (1 + r + d) * (d - 1 + r) * (d + 1 - r))
    star = math.atan2(area4, d * d + 1 - r * r)
    body = math.atan2(area4, d * d + r * r - 1)
    return min(r * r, (_segment(star) + r * r * _segment(body)) / math.pi)


def transit(
    project: dict[str, Any], planet: dict[str, Any], day: float
) -> dict[str, Any]:
    """Project into stellar radii and return the fraction of light received."""
    position = state(project, planet, day)
    stellar = project["radius"] * SUN
    x, z = position["x"] * AU / stellar, position["z"] * AU / stellar
    front = position["y"] > 0
    ratio = planet["radius"] * EARTH / stellar
    flux = 1 - _overlap(math.hypot(x, z), ratio) if front else 1.0
    return {"x": x, "z": z, "front": front, "flux": flux, "ratio": ratio}


def event(
    project: dict[str, Any], planet: dict[str, Any], day: float
) -> dict[str, Any]:
    """Next inferior conjunction at or after day, including misses.

    The midpoint minimizes projected separation, in stellar radii. Contacts
    enclose the whole transit from first to last silhouette overlap. They can
    straddle the requested day and are absent for a non-transiting orbit.
    """
    e = planet["eccentricity"]
    omega = math.radians(planet["periapsis"])
    cw, sw = math.cos(omega), math.sin(omega)
    alpha, beta = e * cw, e * sw
    k2 = math.sin(math.radians(planet["inclination"])) ** 2
    stellar = project["radius"] * SUN
    scale = planet["axis"] * (1 - e * e) * AU / stellar
    ratio = planet["radius"] * EARTH / stellar

    # c = cos(true anomaly + omega) decreases from 1 to -1 across the
    # entire near side. Use the positive sine to exclude the far side.
    def separation(c: float) -> float:
        s = math.sqrt(1 - c * c)
        return scale * math.sqrt(k2 + (1 - k2) * c * c) / (1 + alpha * c + beta * s)

    def mean_at(c: float) -> float:
        s = math.sqrt(1 - c * c)
        anomaly = math.atan2(
            math.sqrt(1 - e * e) * (s * cw - c * sw), e + c * cw + s * sw
        )
        return anomaly - e * math.sin(anomaly)

    # Differentiating separation² gives c(1-k²+β/s) = αk² at closest
    # approach. For our e and inclination bounds the solution is within
    # .04 of zero, where the derivative of the left side exceeds .46.
    center = 0.0
    for _ in range(6):
        s = math.sqrt(1 - center * center)
        step = (center * (1 - k2 + beta / s) - alpha * k2) / (
            1 - k2 + beta / (s * s * s)
        )
        center -= step
        if abs(step) < 1e-15:
            break

    days = period(project, planet)
    mean = mean_at(center)
    delta = _signed(mean - math.radians(planet["phase"]))
    epoch = 0.0 if abs(delta) < 1e-14 else days * (delta / math.tau)
    cycle = math.floor((day - epoch) / days + 0.5)
    mid = epoch + cycle * days
    # Re-querying a reported midpoint includes that event, even after
    # a round trip through a different floating-point implementation.
    tolerance = 8 * math.ulp(1.0) * max(days, abs(day))
    if mid < day - tolerance:
        mid = epoch + (cycle + 1) * days
    mid = max(mid, day)

    impact = separation(center)
    limb = 1 + ratio
    if impact >= limb - 1e-14:
        return {
            "mid": mid,
            "start": None,
            "end": None,
            "depth": 0.0,
            "impact": impact,
            "transits": False,
        }

    # Even at minimum allowed periapsis both nodes are clear of the
    # stellar disk. Separate brackets allow asymmetric transit durations.
    def contact(outside: float) -> float:
        inside = center
        for _ in range(56):
            c = (inside + outside) / 2
            if separation(c) < limb:
                inside = c
            else:
                outside = c
        offset = _signed(mean_at((inside + outside) / 2) - mean)
        return mid + days * (offset / math.tau)

    return {
        "mid": mid,
        "start": contact(1.0),
        "end": contact(-1.0),
        "depth": _overlap(impact, ratio),
        "impact": impact,
        "transits": True,
    }
