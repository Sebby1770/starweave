"""Measure a transition in transit depth and replay Voyager Prism reports.

The two outer windows describe the local continuum. We fit only those
bins, then compare the middle window to the prediction. The error assumes
independent, known measurement uncertainties and a fixed choice of windows.
It excludes continuum model error and the effect of selecting windows after
looking at the data. The contrast alone cannot identify a molecule.
"""

from __future__ import annotations

import io
import json
import math
import re
from importlib.resources import files
from itertools import pairwise

MAX_BYTES = 2 * 1024 * 1024
_SCHEMA = "starweave.prism.v1"
_HEADER = ["wavelength_um", "depth_ppm", "error_ppm"]
_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
# Match JavaScript trim(), including a UTF-8 byte order mark in the first cell.
_SPACE = "\t\n\v\f\r \xa0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff" + "".join(
    chr(i) for i in range(0x2000, 0x200B)
)


def _between(x, low: float, high: float) -> bool:
    return type(x) in (int, float) and low <= x <= high


def _validate_rows(rows: list) -> None:
    if not isinstance(rows, list) or not 6 <= len(rows) <= 5000:
        raise ValueError("Choose 6 to 5,000 spectral bins.")
    previous = 0.0
    for i, row in enumerate(rows, 1):
        if not isinstance(row, list) or len(row) != 3:
            raise ValueError(f"Expected three numbers in bin {i}.")
        x, y, error = row
        if not _between(x, 0.1, 100) or x <= previous:
            raise ValueError(
                f"Use increasing wavelengths from 0.1 to 100 µm in bin {i}."
            )
        if not _between(y, -100000, 1000000):
            raise ValueError(f"Use a depth from −100,000 to 1,000,000 ppm in bin {i}.")
        if not _between(error, 0.01, 1000000):
            raise ValueError(f"Use an error from 0.01 to 1,000,000 ppm in bin {i}.")
        previous = x


def load_spectrum(text: str) -> dict:
    """Read numeric wavelength_um,depth_ppm,error_ppm columns in that order."""
    if not isinstance(text, str):
        raise ValueError("Provide a UTF-8 spectrum CSV.")
    if len(text) > MAX_BYTES or len(text.encode("utf-8")) > MAX_BYTES:
        raise ValueError("Choose a CSV up to 2 MiB.")
    rows = []
    header = False
    for i, line in enumerate(io.StringIO(text, newline=None), 1):
        if not line.strip(_SPACE):
            continue
        fields = [s.strip(_SPACE) for s in line.split(",", 3)]
        if not header:
            if fields != _HEADER:
                raise ValueError("Use the header " + ",".join(_HEADER) + ".")
            header = True
            continue
        if len(rows) == 5000:
            raise ValueError("Choose 6 to 5,000 spectral bins.")
        if len(fields) != 3 or not all(_NUMBER.fullmatch(s) for s in fields):
            raise ValueError(f"Expected three numeric fields on line {i}.")
        rows.append(list(map(float, fields)))
    _validate_rows(rows)
    return dict(id="local", planet="Local CSV", instrument="Imported", rows=rows)


def get_spectrum(source: str) -> dict:
    """Load a fresh copy of one bundled spectrum by id."""
    path = files("starweave") / "static" / "prism-data.json"
    spectra = json.loads(path.read_bytes())["spectra"]
    for spectrum in spectra:
        if spectrum["id"] == source:
            return spectrum
    raise ValueError(
        "Choose a Prism source from " + ", ".join(s["id"] for s in spectra)
    )


def _fit(rows: list, windows: list[float], baseline: str) -> dict:
    _validate_rows(rows)
    if baseline not in ("linear", "flat"):
        raise ValueError("Choose a linear or flat Prism baseline.")
    if (
        not isinstance(windows, list)
        or len(windows) != 6
        or not all(_between(x, 0.1, 100) for x in windows)
        or any(a >= b for a, b in pairwise(windows))
    ):
        raise ValueError("Use six increasing window endpoints from 0.1 to 100 µm.")
    groups = [
        [row for row in rows if lo <= row[0] <= hi]
        for lo, hi in zip(windows[::2], windows[1::2])
    ]
    counts = list(map(len, groups))
    if min(counts) < 2:
        raise ValueError("Include at least two bins in each Prism window.")
    left, band, right = groups
    continuum = left + right

    # Work in offsets from a high-weight bin. This preserves small separations
    # even for closely spaced wavelengths or nearly constant transit depths.
    x0, y0, _ = min(continuum, key=lambda row: row[2])

    def moments(group):
        points = [(x - x0, y - y0, 1 / s**2) for x, y, s in group]
        total = math.fsum(w for _, _, w in points)
        mx = math.fsum(w * x for x, _, w in points) / total
        my = math.fsum(w * y for _, y, w in points) / total
        return total, mx, my, points

    wc, xc, yc, points = moments(continuum)
    wb, xb, yb, _ = moments(band)
    slope = 0.0
    variance = 1 / wb + 1 / wc
    if baseline == "linear":
        # Centering makes intercept and slope orthogonal. Their variances
        # are 1/wc and 1/sxx, respectively, without residual rescaling.
        sxx = math.fsum(w * (x - xc) ** 2 for x, _, w in points)
        sxy = math.fsum(w * (x - xc) * (y - yc) for x, y, w in points)
        slope = sxy / sxx
        variance += (xb - xc) ** 2 / sxx
    middle = (windows[2] + windows[3]) / 2
    return dict(
        counts=counts,
        level=y0 + yc + slope * (middle - x0 - xc),
        slope=slope,
        excess=yb - yc - slope * (xb - xc),
        error=math.sqrt(variance),
    )


def analyze_spectrum(
    spectrum: dict, windows: list[float], baseline: str = "linear"
) -> dict:
    """Return a reproducible report for three inclusive µm windows.

    The level is measured at the midpoint of the middle window. The excess
    uses the weighted mean wavelength of its *observed* bins. Reports from
    local data embed every numerical row, including bins outside the fit.
    """
    if not isinstance(spectrum, dict) or not isinstance(spectrum.get("id"), str):
        raise ValueError("Expected a Prism spectrum.")
    source = spectrum["id"]
    rows = spectrum.get("rows")
    result = _fit(rows, windows, baseline)
    report = dict(
        schema=_SCHEMA,
        source=source,
        windows=windows.copy(),
        baseline=baseline,
        result=result,
    )
    if source == "local":
        report["rows"] = [row.copy() for row in rows]
    elif rows != get_spectrum(source)["rows"]:
        raise ValueError("Use source 'local' for modified spectral bins.")
    return report


def _unique(pairs: list) -> dict:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate key in Prism report.")
    return obj


def _integer(token: str) -> int:
    # JavaScript writes magnitudes >= 1e21 in exponential notation.
    if len(token) > 22:
        raise ValueError("Oversized integer in Prism report.")
    return int(token)


def check_prism(raw: bytes) -> str:
    """Check a report against the bundled or embedded bins.

    Recomputing an estimate checks consistency. The local data and window
    choices are supplied by the report and cannot be authenticated here.
    """
    if not isinstance(raw, bytes) or len(raw) > MAX_BYTES:
        raise ValueError("Prism reports must be UTF-8 bytes up to 2 MiB.")
    try:
        report = json.loads(
            raw.decode("utf-8"), object_pairs_hook=_unique, parse_int=_integer
        )
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Expected a UTF-8 Prism JSON report.") from exc
    if not isinstance(report, dict) or report.get("schema") != _SCHEMA:
        raise ValueError(f"Expected a {_SCHEMA} report.")
    source = report.get("source")
    fields = {"schema", "source", "windows", "baseline", "result"}
    if source == "local":
        fields.add("rows")
    if not isinstance(source, str) or report.keys() != fields:
        raise ValueError("Invalid Prism report fields.")
    if source == "local":
        rows = report["rows"]
        name = "Local CSV · Imported"
    else:
        spectrum = get_spectrum(source)
        rows = spectrum["rows"]
        name = f"{spectrum['planet']} · {spectrum['instrument']}"

    expected = _fit(rows, report["windows"], report["baseline"])
    result = report["result"]
    if not isinstance(result, dict) or result.keys() != expected.keys():
        raise ValueError("Invalid Prism result fields.")
    counts = result["counts"]
    if counts != expected["counts"] or any(type(n) is not int for n in counts):
        raise ValueError("Inconsistent Prism bin counts.")
    for key in ("level", "slope", "excess", "error"):
        value = result[key]
        if type(value) not in (float, int) or not math.isclose(
            value, expected[key], rel_tol=1e-8, abs_tol=1e-6
        ):
            raise ValueError(f"Inconsistent Prism {key}.")
    bins = "/".join(map(str, counts))
    return (
        f"Consistent Prism report · {name} · {bins} bins · "
        f"{expected['excess']:+.6g} ± {expected['error']:.6g} ppm"
    )
