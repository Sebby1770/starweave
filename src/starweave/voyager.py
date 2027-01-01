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
_VIEWS = ("map", "system", "gravity", "doppler", "prism", "plot", "list")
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
    "prism-engine.js": "prismEngine",
    "prism-trials.js": "prismTrials",
    "prism-art.js": "drawLimb",
    "prism-plot.js": "prismPlot",
    "prism-export.js": "prismExport",
    "prism-panel.js": "prismPanel",
    "prism-dialogs.js": "prismDialogs",
    "prism-view.js": "createPrism",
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


def _configure_prism(
    initial: dict,
    spectra: list[dict],
    spectrum: str | None,
    spectrum_csv: str | None,
    bands: list[float] | None,
    continuum: str | None,
) -> None:
    from .prism import analyze_spectrum, load_spectrum

    planet = initial["planet"]
    if sum(x is not None for x in (planet, spectrum, spectrum_csv)) > 1:
        raise ValueError("Choose one Prism planet, spectrum ID or spectrum CSV")
    if spectrum_csv is not None:
        selected = load_spectrum(spectrum_csv)
        spectra.append(selected)
    else:
        field, value = ("planet", planet) if planet is not None else ("id", spectrum)
        selected = next(
            (s for s in spectra if value is None or s[field] == value), None
        )
        if selected is None:
            choices = dict.fromkeys(s[field] for s in spectra)
            raise ValueError(f"Choose a Prism {field} from " + ", ".join(choices))
    initial["spectrum"] = selected["id"]
    if continuum is not None:
        if continuum not in ("linear", "flat"):
            raise ValueError("Choose a linear or flat Prism baseline")
        initial["continuum"] = continuum
    if bands is not None:
        # Reject empty or ambiguous windows here instead of allowing the
        # browser to silently open its default experiment on a bad link.
        analyze_spectrum(selected, bands, continuum or "linear")
        initial["bands"] = ",".join(map(str, bands))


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
    spectrum: str | None = None,
    spectrum_csv: str | None = None,
    bands: list[float] | None = None,
    continuum: str | None = None,
) -> str:
    """Return a standalone HTML explorer with optional initial filters."""
    data = json.loads(_asset("voyager-data.json"))
    initial, matches = _select(data, planet, within, method, year, size)
    if view not in _VIEWS:
        raise ValueError("Choose " + ", ".join(_VIEWS[:-1]) + " or " + _VIEWS[-1])
    spectra = json.loads(_asset("prism-data.json"))["spectra"]
    if view == "prism":
        if any(x is not None for x in (within, method, year, size)):
            raise ValueError("Catalog filters do not apply to Prism spectra")
        _configure_prism(initial, spectra, spectrum, spectrum_csv, bands, continuum)
    elif any(x is not None for x in (spectrum, spectrum_csv, bands, continuum)):
        raise ValueError("Use the Prism view for spectra")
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
        {
            "data": data,
            "initial": initial,
            "velocities": velocities,
            "local": local,
            "spectra": spectra,
        },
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
        "const payload=JSON.parse(document.getElementById('voyagerData').textContent);\n"
        "const view=createVoyager(document.getElementById('voyagerPage'),"
        "document.getElementById('voyagerTools'),"
        f"{{...payload,{symbols}}});\n"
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
        + _asset("prism.css")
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


def _read_csv(source: Path, output: Path, limit: int) -> str:
    if output.exists() and output.samefile(source):
        raise ValueError(
            "Choose a separate output file to keep your observations intact"
        )
    with source.open("rb") as stream:
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("Choose a CSV up to 2 MiB")
    return raw.decode("utf-8")


def _prism_output(args: argparse.Namespace, path: Path) -> str:
    from .prism import MAX_BYTES, analyze_spectrum, get_spectrum, load_spectrum

    if args.view not in (None, "prism") or args.rv_csv or args.star_mass is not None:
        raise ValueError("Use spectrum options only with Prism")
    if any(x is not None for x in (args.within, args.method, args.year, args.size)):
        raise ValueError("Catalog filters do not apply to Prism spectra")
    text = _read_csv(args.spectrum_csv, path, MAX_BYTES) if args.spectrum_csv else None
    if path.suffix.lower() == ".html":
        return render_voyager(
            view="prism",
            planet=args.planet,
            spectrum=args.spectrum,
            spectrum_csv=text,
            bands=args.bands,
            continuum=args.continuum,
        )
    if path.suffix.lower() != ".json":
        raise ValueError("Choose an .html viewer or a .json Prism report")
    if args.view is not None or args.planet is not None:
        raise ValueError("Use --view or --planet only with a Prism HTML viewer")
    if args.bands is None or (args.spectrum is None and text is None):
        raise ValueError(
            "Prism reports require --bands with --spectrum or --spectrum-csv"
        )
    data = load_spectrum(text) if text is not None else get_spectrum(args.spectrum)
    report = analyze_spectrum(data, args.bands, args.continuum or "linear")
    return json.dumps(report, indent=2, allow_nan=False) + "\n"


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave voyager", description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument(
        "--spectrum",
        metavar="ID",
        help="Select a bundled Prism spectrum, e.g. wasp-39-prism",
    )
    source.add_argument(
        "--spectrum-csv",
        type=Path,
        metavar="DATA.csv",
        help="Embed a local wavelength_um,depth_ppm,error_ppm table in Prism",
    )
    parser.add_argument(
        "--bands",
        type=float,
        nargs=6,
        metavar=("A", "B", "C", "D", "E", "F"),
        help="Prism windows in µm for left continuum, feature and right continuum",
    )
    parser.add_argument(
        "--continuum",
        choices=("linear", "flat"),
        help="Prism continuum model (default linear)",
    )
    parser.add_argument(
        "--verify-prism",
        type=Path,
        metavar="REPORT.json",
        help="Refit and check the contrast in a Prism spectrum report",
    )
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
        choices=_VIEWS,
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
        help="Portable .html (default voyager.html), .csv or .json table, or .json Prism report with --bands",
    )
    args = parser.parse_args(argv)
    if args.verify_prism or args.verify_gravity or args.verify_doppler:
        if args.verify_prism:
            from .prism import MAX_BYTES, check_prism as verify

            flag = "verify_prism"
        elif args.verify_gravity:
            from .gravity_check import MAX_BYTES, check_gravity as verify

            flag = "verify_gravity"
        else:
            from .doppler_check import MAX_BYTES, check_doppler as verify

            flag = "verify_doppler"

        if any(value is not None for name, value in vars(args).items() if name != flag):
            kind = "snapshot" if flag == "verify_gravity" else "report"
            parser.error(f"--{flag.replace('_', '-')} takes only a {kind} file")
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
        if args.view == "prism" or any(
            x is not None
            for x in (args.spectrum, args.spectrum_csv, args.bands, args.continuum)
        ):
            output = _prism_output(args, path)
        elif args.rv_csv is not None:
            from .doppler_csv import MAX_CSV_BYTES

            if (
                suffix != ".html"
                or args.view not in (None, "doppler")
                or args.star_mass is None
            ):
                parser.error("Use --rv-csv with --star-mass and an HTML Doppler viewer")
            output = render_voyager(
                **filters,
                view="doppler",
                rv_csv=_read_csv(args.rv_csv, path, MAX_CSV_BYTES),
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
