"""Create a self-contained transit search or check a browser analysis."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
import re
from importlib.resources import files
from pathlib import Path
from typing import Any

MAX_CSV_BYTES = 2 * 1024 * 1024
_NUMBER = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
# Only these package assets enter executable code. Each module has one
# public entry point. Keep helpers and module-level state private.
_MODULES = {
    "icons.js": "icon",
    "orrery-math.js": "dynamics",
    "survey-star.js": "createSurveyStar",
    "survey-runner.js": "runSurveySearch",
    "survey-search.js": "createSurveySearch",
    "survey-samples.js": "surveySamples",
    "survey-panel.js": "surveyPanel",
    "survey-plots.js": "createSurveyPlots",
    "survey-export.js": "surveyExport",
    "survey-forecast.js": "surveyForecast",
    "survey-view.js": "createSurvey",
}


def _observations(text: str, name: str) -> dict[str, Any]:
    if len(text.encode("utf-8")) > MAX_CSV_BYTES:
        raise ValueError("Choose a CSV file no larger than 2 MiB")
    rows = text.removeprefix("\ufeff").strip().split("\n")
    header = [s.strip().lower() for s in rows.pop(0).split(",")]
    if len(header) != len(set(header)) or "" in header:
        raise ValueError("Expected a unique header for each CSV column")
    for a, b in (("time", "flux"), ("day", "relative_flux")):
        if a in header and b in header:
            ti, fi = header.index(a), header.index(b)
            break
    else:
        raise ValueError("Use a header with time,flux or day,relative_flux")
    if not 40 <= len(rows) <= 20_000:
        raise ValueError("Choose a light curve with 40 to 20,000 observations")
    time: list[float] = []
    flux: list[float] = []
    for i, row in enumerate(rows, start=2):
        fields = [s.strip() for s in row.split(",")]
        if len(fields) != len(header) or not all(
            _NUMBER.fullmatch(fields[k]) for k in (ti, fi)
        ):
            raise ValueError(f"Expected numeric time and flux on row {i}")
        t, y = float(fields[ti]), float(fields[fi])
        if not math.isfinite(t) or abs(t) > 1e8 or (time and t <= time[-1]):
            raise ValueError(
                f"Expected increasing times within ±100 million days on row {i}"
            )
        if not 1e-50 <= y <= 1e50:
            raise ValueError(f"Expected positive finite flux in range on row {i}")
        time.append(t)
        flux.append(y)
    if time[-1] - time[0] <= 1:
        raise ValueError("The default search requires over one day of observations")
    return dict(
        id="local",
        name=name[:60] or "Local CSV",
        mission="Local CSV",
        time=time,
        flux=flux,
    )


def render_survey(csv_text: str | None = None, *, name: str = "Local CSV") -> str:
    """Bundle the search and two Kepler targets, optionally embedding a local CSV."""
    initial = None if csv_text is None else _observations(csv_text, name)
    data = json.dumps(initial, allow_nan=False, separators=(",", ":")).replace(
        "<", r"\u003c"
    )
    assets = files("starweave").joinpath("static")

    def asset(filename: str) -> str:
        return assets.joinpath(filename).read_text(encoding="utf-8")

    blocks = [asset("survey-data.js")]
    for filename, symbol in _MODULES.items():
        code = asset(filename)
        if re.search(r"(?m)^import\s", code):
            raise ValueError(f"Unexpected import in {filename}")
        code = re.sub(r"(?m)^export ", "", code)
        blocks.append(f"const {symbol}=(()=>{{\n{code}\nreturn {symbol}\n}})();")
    symbols = ",".join(_MODULES.values())
    blocks.append(
        "const initial=JSON.parse(document.getElementById('observations').textContent);\n"
        "createSurvey(document.getElementById('surveyPage'),"
        "document.getElementById('surveyTools'),"
        f"{{initial,sources:globalThis.SurveyData,{symbols}}}).show();"
    )
    script = "\n".join(blocks)
    if "</script" in script.lower():
        raise ValueError("Invalid survey module")
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    css = re.sub(r"@font-face\s*\{[^}]*\}", "", asset("studio.css"))
    css += asset("survey.css")
    return (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        f"script-src 'sha256-{digest}'; worker-src blob:; "
        "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">"
        f"<title>Starweave Survey</title><style>{css}</style></head>"
        '<body class="survey-mode survey-portable"><header><div class="brand">'
        + asset("mark.svg")
        + 'Starweave <span>Survey</span></div><div class="tools" id="surveyTools"></div>'
        '</header><div id="surveyPage"></div>'
        f'<script type="application/json" id="observations">{data}</script>'
        f'<script type="module">{script}</script></body></html>\n'
    )


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave survey", description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument(
        "--csv", type=Path, help="Include your time,flux observations in the HTML"
    )
    source.add_argument(
        "--verify", type=Path, help="Check a Survey analysis JSON without writing"
    )
    parser.add_argument(
        "--out", type=Path, help="Save the portable viewer (default survey.html)"
    )
    args = parser.parse_args(argv)
    try:
        if args.verify:
            from .survey_check import MAX_BYTES, check_analysis

            if args.out:
                parser.error("--verify does not write an output file")
            with args.verify.open("rb") as stream:
                print(check_analysis(stream.read(MAX_BYTES + 1)))
            return 0
        path = args.out or Path("survey.html")
        if path.suffix.lower() != ".html":
            raise ValueError("Choose an .html output file")
        if args.csv:
            if path.exists() and path.samefile(args.csv):
                raise ValueError("Choose a separate output file")
            with args.csv.open("rb") as stream:
                raw = stream.read(MAX_CSV_BYTES + 1)
            if len(raw) > MAX_CSV_BYTES:
                raise ValueError("CSV exceeds 2 MiB")
            html = render_survey(raw.decode("utf-8-sig"), name=args.csv.stem)
        else:
            html = render_survey()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(html.encode())
        print(f"Wrote {path}" + (" with embedded CSV observations" if args.csv else ""))
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    return 0
