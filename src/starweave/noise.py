"""Deterministic value noise for layers that want a coherent field.

``value_noise`` is a pure function of the RNG's current state and the sample
coordinates. It does not draw from ``rng``, so repeated samples on one stream
stay one field and the caller's other rolls are undisturbed.
"""

from __future__ import annotations

import hashlib
import math
import random


def _field_seed(rng: random.Random) -> int:
    """Stable integer derived from ``rng`` state without advancing it."""

    state = rng.getstate()
    payload = state[1]
    if isinstance(payload, tuple):
        raw = ",".join(str(int(part)) for part in payload).encode()
    else:
        raw = repr(payload).encode()
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], "big")


def _fade(t: float) -> float:
    # Smoothstep. ``t`` is the fractional lattice coordinate, in 0..1.
    return t * t * (3.0 - 2.0 * t)


def _lattice(seed: int, ix: int, iy: int) -> float:
    digest = hashlib.sha256(f"{seed}|{ix}|{iy}".encode()).digest()
    return int.from_bytes(digest[:8], "big") / float(1 << 64)


def _value_at(seed: int, x: float, y: float) -> float:
    x0 = math.floor(x)
    y0 = math.floor(y)
    tx = _fade(x - x0)
    ty = _fade(y - y0)
    v00 = _lattice(seed, x0, y0)
    v10 = _lattice(seed, x0 + 1, y0)
    v01 = _lattice(seed, x0, y0 + 1)
    v11 = _lattice(seed, x0 + 1, y0 + 1)
    a = v00 + (v10 - v00) * tx
    b = v01 + (v11 - v01) * tx
    return a + (b - a) * ty


def value_noise(rng: random.Random, x: float, y: float, octaves: int = 4) -> float:
    """Fractal value noise in ``0..1``.

    Same RNG seed and coordinates always return the same sample. ``octaves``
    stacks frequencies; one octave is not the same mix as two.
    """

    if octaves < 1:
        raise ValueError("octaves must be >= 1")
    seed = _field_seed(rng)
    total = 0.0
    weight = 0.0
    amplitude = 1.0
    frequency = 1.0
    for octave in range(octaves):
        # Salt each octave so a higher band is not a copy of the base lattice.
        total += amplitude * _value_at(seed + octave * 1_000_003, x * frequency, y * frequency)
        weight += amplitude
        amplitude *= 0.5
        frequency *= 2.0
    value = total / weight if weight else 0.0
    if value < 0.0:
        return 0.0
    if value > 1.0:
        return 1.0
    return value
