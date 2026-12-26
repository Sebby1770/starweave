"""Explore the local exoplanet snapshot in a portable viewer or export a table."""

from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import io
import json
import math
import re
from importlib.resources import files
from pathlib import Path
from typing import Any

LY_PER_PC = 3.261563777
_SIZES = {"small": (0, 1.25), "medium": (1.25, 4), "large": (4, math.inf)}
_MODULES = {
    "icons.js": "icon",
    "voyager-map.js": "createVoyagerMap",
    "voyager-catalog.js": "voyagerCatalog",
    "voyager-plot.js": "createVoyagerPlot",
    "voyager-art.js": "drawVoyagerPlanet",
    "voyager-panel.js": "voyagerPanel",
    "resonance-model.js": "resonanceModel",
    "resonance-audio.js": "createResonanceAudio",
    "resonance-stage.js": "createResonanceStage",
    "resonance-lab.js": "createResonanceLab",
    "video.js": "encodeFilm",
    "resonance-film.js": "renderResonanceFilm",
    "resonance.js": "createResonance",
    "orrery-math.js": "dynamics",
    "survey-samples.js": "surveySamples",
    "survey-runner.js": "runSurveySearch",
    "survey-search.js": "createSurveySearch",
    "doppler-compare.js": "dopplerCompare",
    "doppler-audio.js": "dopplerAudio",
    "doppler-engine.js": "dopplerEngine",
    "doppler-stage.js": "createDopplerStage",
    "doppler-tools.js": "dopplerTools",
    "doppler-charts.js": "dopplerCharts",
    "doppler-panel.js": "dopplerPanel",
    "doppler-export.js": "dopplerExport",
    "doppler-view.js": "createDoppler",
    "gravity-engine.js": "simulateGravity",
    "gravity-stage.js": "createGravityStage",
    "gravity-plot.js": "gravityPlot",
    "gravity-panel.js": "gravityPanel",
    "gravity-sweep.js": "gravitySweep",
    "gravity-data.js": "gravityData",
    "gravity-runner.js": "runGravity",
    "gravity-export.js": "gravityExport",
    "gravity-view.js": "createGravity",
    "voyager-view.js": "createVoyager",
}


def _asset(name: str) -> str:
    return (
        files("starweave").joinpath("static").joinpath(name).read_text(encoding="utf-8")
    )


def _select(
    data: dict[str, Any],
    planet: str | None,
    within: float | None,
    method: str | None,
    year: int | None,
    size: str | None,
) -> tuple[dict[str, Any], list[list[Any]]]:
    # Look up columns by name so a change in archive order can't silently
    # change the meaning of a filter.
    index = data["columns"].index
    name, ra, dec, pc, discovered, technique = map(
        index, ("pl_name", "ra", "dec", "sy_dist", "disc_year", "discoverymethod")
    )
    rows = [
        row
        for row in data["rows"]
        if row[pc] is not None
        and row[pc] > 0
        and row[ra] is not None
        and 0 <= row[ra] < 360
        and row[dec] is not None
        and -90 <= row[dec] <= 90
    ]
    if within is not None and (
        type(within) not in (float, int) or not 0 < within < math.inf
    ):
        raise ValueError("Distance must be a positive finite number of light-years")
    if year is not None:
        years = {r[discovered] for r in rows if r[discovered] is not None}
        if type(year) is not int or not min(years) <= year <= max(years):
            raise ValueError(f"Choose a year from {min(years)} to {max(years)}")
    if method is not None:
        methods = {r[technique].casefold(): r[technique] for r in rows}
        if not isinstance(method, str) or method.strip().casefold() not in methods:
            raise ValueError(
                "Choose a method from " + ", ".join(sorted(methods.values()))
            )
        method = methods[method.strip().casefold()]

    if size is not None:
        if not isinstance(size, str) or size not in _SIZES:
            raise ValueError("Choose a size from small, medium or large")
        low, high = _SIZES[size]
        radius = index("pl_rade")
        rows_for_size = [
            r for r in rows if r[radius] is not None and low < r[radius] <= high
        ]
    else:
        rows_for_size = rows
    matches = [
        row
        for row in rows_for_size
        if (planet is None or row[name] == planet)
        and (within is None or row[pc] * LY_PER_PC <= within)
        and (method is None or row[technique] == method)
        and (year is None or (row[discovered] is not None and row[discovered] <= year))
    ]
    if planet is not None and not matches:
        if any(row[name] == planet for row in rows):
            raise ValueError("The selected planet falls outside the filters")
        if any(row[name] == planet for row in data["rows"]):
            raise ValueError("The selected planet has no complete position")
        raise ValueError("Use an exact archive planet name, such as TRAPPIST-1 e")

    # The default neighbourhood only applies when the viewer is opened
    # without a query. For other queries show the full extent by default.
    if any(value is not None for value in (planet, method, year, within, size)):
        extent = math.ceil(max(row[pc] for row in rows) * LY_PER_PC)
        within = extent if within is None else min(within, extent)
    initial = dict(planet=planet, within=within, method=method, year=year)
    if size is not None:
        initial["size"] = size
    return initial, matches


def query_voyager(
    *,
    planet: str | None = None,
    within: float | None = None,
    method: str | None = None,
    year: int | None = None,
    size: str | None = None,
) -> dict[str, Any]:
    """Return mappable planets with distance in light-years and archive metadata."""
    data = json.loads(_asset("voyager-data.json"))
    _, rows = _select(data, planet, within, method, year, size)
    pc = data["columns"].index("sy_dist")
    name = data["columns"].index("pl_name")
    rows.sort(key=lambda row: (row[pc], row[name].casefold()))
    data["columns"].append("distance_ly")
    data["rows"] = [[*row, row[pc] * LY_PER_PC] for row in rows]
    return data


def render_voyager(
    *,
    planet: str | None = None,
    within: float | None = None,
    method: str | None = None,
    year: int | None = None,
    size: str | None = None,
    view: str = "map",
    rv_csv: str | None = None,
    star_mass: float | None = None,
    rv_name: str = "Local CSV",
) -> str:
    """Return a standalone HTML explorer with optional initial filters."""
    data = json.loads(_asset("voyager-data.json"))
    initial, matches = _select(data, planet, within, method, year, size)
    if view not in ("map", "system", "gravity", "doppler", "plot", "list"):
        raise ValueError("Choose map, system, gravity, doppler, plot or list")
    velocities = json.loads(_asset("doppler-data.json"))
    local = None
    if rv_csv is not None:
        from .doppler_csv import observations

        if view != "doppler" or planet is not None or star_mass is None:
            raise ValueError(
                "Use a Doppler CSV with a stellar mass and no catalog planet"
            )
        local = observations(rv_csv, star_mass, rv_name)
        initial["target"] = "local"
    elif star_mass is not None:
        raise ValueError("A stellar mass requires a Doppler CSV")
    elif view == "doppler" and planet is not None:
        choices = [s["planet"] for s in velocities]
        if planet not in choices:
            raise ValueError("Choose a Doppler target from " + ", ".join(choices))
    if view != "map":
        initial["view"] = view
    if not matches:
        raise ValueError("No mappable planets match these filters")

    # Keep all observations in an inert JSON block, independent of the
    # executable script and its digest. Users can clear filters offline.
    payload = json.dumps(
        {"data": data, "initial": initial, "velocities": velocities, "local": local},
        allow_nan=False,
        separators=(",", ":"),
    ).replace("<", r"\u003c")
    blocks = []
    for filename, symbol in _MODULES.items():
        code = _asset(filename)
        if "</script" in code.lower() or re.search(r"(?m)^import\s", code):
            raise ValueError(f"Expected a self-contained module in {filename}")
        code = re.sub(r"(?m)^export ", "", code)
        blocks.append(f"const {symbol}=(()=>{{\n{code}\nreturn {symbol}\n}})();")
    symbols = ",".join(_MODULES.values())
    blocks.append(
        "const {data,initial,velocities,local}=JSON.parse(document.getElementById('voyagerData').textContent);\n"
        "const view=createVoyager(document.getElementById('voyagerPage'),"
        "document.getElementById('voyagerTools'),"
        f"{{data,initial,velocities,local,{symbols}}});\n"
        "const restore=()=>view.show(location.hash.startsWith('#voyager?')"
        "?location.hash.slice('#voyager?'.length):'');\n"
        "window.addEventListener('hashchange',restore);\nrestore();"
    )
    script = "\n".join(blocks)
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    font = files("starweave").joinpath("static").joinpath("inter.woff2").read_bytes()
    url = "data:font/woff2;base64," + base64.b64encode(font).decode()
    css = "/*!\n" + _asset("Inter-LICENSE.txt") + "\n*/\n"
    css += _asset("studio.css").replace("./inter.woff2", url)
    css += (
        _asset("voyager.css")
        + _asset("resonance.css")
        + _asset("gravity.css")
        + _asset("doppler.css")
    )
    return (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        f"script-src 'sha256-{digest}'; font-src data:; worker-src blob:; "
        "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"
        f"<title>Starweave Voyager</title><style>{css}</style></head>"
        '<body class="voyager-mode voyager-portable"><header><div class="brand">'
        + _asset("mark.svg")
        + 'Starweave <span>Voyager</span></div><div class="tools" id="voyagerTools"></div>'
        '</header><div id="voyagerPage"></div>'
        f'<script type="application/json" id="voyagerData">{payload}</script>'
        f'<script type="module">{script}</script></body></html>\n'
    )


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave voyager", description=__doc__)
    parser.add_argument(
        "--rv-csv",
        type=Path,
        metavar="DATA.csv",
        help="Embed a local time,rv,error table in a portable Doppler viewer",
    )
    parser.add_argument(
        "--star-mass",
        type=float,
        metavar="SOLAR",
        help="Host mass in solar masses for --rv-csv",
    )
    parser.add_argument(
        "--verify-doppler",
        type=Path,
        metavar="REPORT.json",
        help="Check a radial-velocity fit against its measurements",
    )
    parser.add_argument(
        "--verify-gravity",
        type=Path,
        metavar="REPORT.json",
        help="Independently integrate and check a Gravity snapshot",
    )
    parser.add_argument(
        "--view",
        choices=("map", "system", "gravity", "doppler", "plot", "list"),
        help="Initial HTML view (default map)",
    )
    parser.add_argument(
        "--planet", help="Select or export one exact archive planet name"
    )
    parser.add_argument(
        "--within", type=float, metavar="LY", help="Maximum distance in light-years"
    )
    parser.add_argument(
        "--method", help='Discovery method, e.g. Transit or "Radial Velocity"'
    )
    parser.add_argument(
        "--year", type=int, help="Include discoveries through this year"
    )
    parser.add_argument(
        "--size",
        choices=_SIZES,
        help="Planet radius band with boundaries at 1.25 and 4 Earth radii",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Portable .html (default voyager.html), .csv or .json table",
    )
    args = parser.parse_args(argv)
    if args.verify_gravity is not None or args.verify_doppler is not None:
        if args.verify_gravity is not None:
            from .gravity_check import MAX_BYTES, check_gravity as verify

            flag = "verify_gravity"
        else:
            from .doppler_check import MAX_BYTES, check_doppler as verify

            flag = "verify_doppler"

        if any(value is not None for name, value in vars(args).items() if name != flag):
            parser.error(
                "--verify-gravity takes only a snapshot file"
                if flag == "verify_gravity"
                else "--verify-doppler takes only a report file"
            )
        try:
            with getattr(args, flag).open("rb") as source:
                print(verify(source.read(MAX_BYTES + 1)))
            return 0
        except (ValueError, OSError) as exc:
            parser.error(str(exc))
    path = args.out or Path("voyager.html")
    suffix = path.suffix.lower()
    filters = dict(
        planet=args.planet,
        within=args.within,
        method=args.method,
        year=args.year,
        size=args.size,
    )
    try:
        message = ""
        if args.rv_csv is not None:
            from .doppler_csv import MAX_CSV_BYTES

            if (
                suffix != ".html"
                or args.view not in (None, "doppler")
                or args.star_mass is None
            ):
                parser.error("Use --rv-csv with --star-mass and an HTML Doppler viewer")
            if path.exists() and path.samefile(args.rv_csv):
                parser.error(
                    "Choose a separate output file to keep your observations intact"
                )
            with args.rv_csv.open("rb") as source:
                raw = source.read(MAX_CSV_BYTES + 1)
            if len(raw) > MAX_CSV_BYTES:
                parser.error("Choose a CSV up to 2 MiB")
            output = render_voyager(
                **filters,
                view="doppler",
                rv_csv=raw.decode("utf-8"),
                star_mass=args.star_mass,
                rv_name=args.rv_csv.name,
            )
        elif args.star_mass is not None:
            parser.error("--star-mass requires --rv-csv")
        elif suffix == ".html":
            output = render_voyager(**filters, view=args.view or "map")
        elif suffix in {".csv", ".json"}:
            if args.view:
                parser.error("--view is only available for HTML")
            data = query_voyager(**filters)
            message = f" ({len(data['rows'])} planets, snapshot {data['date']})"
            if suffix == ".json":
                output = json.dumps(data, allow_nan=False, ensure_ascii=False) + "\n"
            else:
                buf = io.StringIO(newline="")
                writer = csv.writer(buf, lineterminator="\n")
                writer.writerow(data["columns"])
                writer.writerows(data["rows"])
                output = buf.getvalue()
        else:
            raise ValueError("Choose an .html, .csv or .json output file")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(output.encode("utf-8"))
        print(f"Wrote {path}{message}")
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    return 0
