"""Parse local radial velocities using the browser's three numeric columns."""

from __future__ import annotations

import re

MAX_CSV_BYTES = 2 * 1024 * 1024
_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
# Match JavaScript trim(), including a UTF-8 byte order mark in the first cell.
_SPACE = "\t\n\v\f\r \xa0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff" + "".join(
    chr(i) for i in range(0x2000, 0x200B)
)


def observations(text: str, star_mass: float, name: str) -> dict:
    """Read a simple comma-delimited table and return elapsed days and m/s."""
    if not isinstance(text, str) or not isinstance(name, str):
        raise ValueError("Provide CSV text and a file name.")
    if len(text) > MAX_CSV_BYTES or len(text.encode("utf-8")) > MAX_CSV_BYTES:
        raise ValueError("Choose a CSV up to 2 MiB.")
    if type(star_mass) not in (int, float) or not 1e-4 <= star_mass <= 1e4:
        raise ValueError("Enter a stellar mass from 0.0001 to 10,000 Suns.")
    lines = text.strip(_SPACE).split("\n", 5002)
    if not 13 <= len(lines) <= 5001:
        raise ValueError("Choose 12 to 5,000 rows.")
    keys = [s.strip(_SPACE).lower() for s in lines[0].split(",")]
    required = ("time", "rv", "error")
    if len(set(keys)) != len(keys) or not set(required).issubset(keys):
        raise ValueError("Use unique headers including time,rv,error.")
    indices = [keys.index(key) for key in required]
    times, velocities, errors = [], [], []
    epoch = 0.0
    for i, line in enumerate(lines[1:], 2):
        fields = line.split(",", len(keys))
        if len(fields) != len(keys):
            raise ValueError(f"Wrong number of columns on row {i}.")
        values = [fields[k].strip(_SPACE) for k in indices]
        if not all(_NUMBER.fullmatch(v) for v in values):
            raise ValueError(f"Expected numeric time, rv and error on row {i}.")
        t, v, s = map(float, values)
        if not (abs(t) <= 1e8 and abs(v) <= 1e7 and 1e-6 <= s <= 1e7):
            raise ValueError(
                f"Check time, velocity and positive uncertainty on row {i}."
            )
        if not times:
            epoch = t
        day = t - epoch
        if times and day <= times[-1]:
            raise ValueError(f"Time must increase on row {i}.")
        times.append(day)
        velocities.append(v)
        errors.append(s)
    if not 1 <= times[-1] <= 1e8:
        raise ValueError("Use a span of 1 to 100 million days.")
    # The browser caps names at 56 UTF-16 units. Never split a surrogate pair.
    label = re.sub(r"\.csv\Z", "", name, flags=re.I | re.ASCII)[:56]
    label = label.encode("utf-16-le")[:112].decode("utf-16-le", errors="ignore")
    return dict(
        id="local",
        name=label or "My data",
        instrument="Local CSV",
        starMass=star_mass,
        epoch=epoch,
        time=times,
        rv=velocities,
        error=errors,
    )
