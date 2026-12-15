"""Publish a self-contained orrery or sample a planet's transit from Python."""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
from html import escape
from importlib.resources import files
from pathlib import Path
from typing import Any

from .orrery import event, normalize_system, period, state, transit
from .validate import parse_json

MAX_SYSTEM_BYTES = 16 * 1024

# Leaf modules also run natively in the editor. Only trusted package resources
# are included here. Project data always stays outside the module source.
_MODULES = {
    "icons.js": "icon",
    "planet-fields.js": "generateFields",
    "planet-cpu.js": "createSoftwareGlobe",
    "orrery-art.js": "createOrreryArt",
    "orrery-math.js": "dynamics",
    "orrery-plot.js": "createPlot",
    "orrery-observe.js": "createPhotometer",
    "orrery-view.js": "createOrreryView",
}


def render_system(data: dict[str, Any]) -> str:
    """Compile an interactive diagram and transit explorer for offline use."""
    project = normalize_system(data)
    assets = files("starweave").joinpath("static")
    blocks = []
    for filename, name in _MODULES.items():
        code = assets.joinpath(filename).read_text(encoding="utf-8")
        if "</script" in code.lower() or re.search(r"(?m)^import\s", code):
            raise ValueError(f"Expected a self-contained module in {filename}")
        code = re.sub(r"(?m)^export ", "", code)
        blocks.append(f"const {name}=(()=>{{\n{code}\nreturn {name}\n}})();")
    # System fonts keep the download portable without an external font URL.
    css = assets.joinpath("studio.css").read_text(encoding="utf-8")
    css = re.sub(r"@font-face\s*\{[^}]*\}", "", css)
    css += assets.joinpath("orrery.css").read_text(encoding="utf-8")
    title = escape(project["seed"]) + " · Starweave Orrery"
    payload = json.dumps(
        project, ensure_ascii=True, sort_keys=True, separators=(",", ":")
    )
    payload = payload.replace("<", r"\u003c")
    return (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        "script-src 'unsafe-inline'; style-src 'unsafe-inline'\">"
        f"<title>{title}</title><style>{css}</style></head>"
        '<body class="orrery-mode portable"><div id="systemPage"></div>'
        f'<script type="application/json" id="data">{payload}</script>'
        '<script type="module">\n'
        + "\n".join(blocks)
        + '\nconst view = createOrreryView(document.getElementById("systemPage"),'
        "{icon,generateFields,createSoftwareGlobe,createOrreryArt,dynamics,createPlot,createPhotometer});"
        'view.load(JSON.parse(document.getElementById("data").textContent));'
        "</script></body></html>\n"
    )


def light_curve(data: dict[str, Any]) -> str:
    """Return 501 samples around the next foreground passage of one planet."""
    system = normalize_system(data)
    planet = system["planets"][system["selected"]]
    crossing = event(system, planet, system["day"])
    mid = crossing["mid"]
    motion = state(system, planet, mid)
    # 1.6 stellar radii per side. Projected speed in km/s, time in days.
    half_span = (
        1.6 * 695700 * system["radius"] / math.hypot(motion["vx"], motion["vz"]) / 86400
    )
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(
        [
            "day",
            "hours_from_mid",
            "x_star_radii",
            "z_star_radii",
            "relative_flux",
            "drop_ppm",
        ]
    )
    for i in range(-250, 251):
        offset = half_span * i / 250
        day = mid + offset
        frame = transit(system, planet, day)
        writer.writerow(
            [
                f"{day:.12f}",
                f"{offset * 24:.9f}",
                f"{frame['x']:.10f}",
                f"{frame['z']:.10f}",
                f"{frame['flux']:.12f}",
                f"{1e6 * (1 - frame['flux']):.6f}",
            ]
        )
    return buf.getvalue()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave orrery", description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("seed", nargs="?", help="Generate a star system from a phrase")
    source.add_argument("--project", type=Path, help="Open a system JSON file")
    parser.add_argument(
        "--planet", type=int, help="Select a planet by number, starting at 1"
    )
    parser.add_argument("--day", type=float, help="Epoch in simulation days")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("system.html"),
        help="Output .html, .json or .csv",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Inspect the selected planet without writing",
    )
    args = parser.parse_args(argv)
    try:
        data = {}
        if args.project:
            with args.project.open("rb") as stream:
                raw = stream.read(MAX_SYSTEM_BYTES + 1)
            if len(raw) > MAX_SYSTEM_BYTES:
                raise ValueError("System projects cannot exceed 16 KiB")
            data = parse_json(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Expected a system project")
        if args.seed is not None:
            data["seed"] = args.seed
        if args.planet is not None:
            data["selected"] = args.planet - 1
        if args.day is not None:
            data["day"] = args.day
        project = normalize_system(data)
        planet = project["planets"][project["selected"]]
        crossing = event(project, planet, project["day"])
        if not args.check:
            if args.project and args.out.exists() and args.out.samefile(args.project):
                raise ValueError("Choose a separate output file")
            suffix = args.out.suffix.lower()
            if suffix == ".html":
                output = render_system(project)
            elif suffix == ".json":
                output = (
                    json.dumps(project, ensure_ascii=False, sort_keys=True, indent=2)
                    + "\n"
                )
            elif suffix == ".csv":
                output = light_curve(project)
            else:
                raise ValueError("Choose an .html, .json or .csv output")
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_bytes(output.encode("utf-8"))
            print(f"Wrote {args.out}")
        signal = (
            f"Day {crossing['mid']:.5f} · {crossing['depth'] * 1e6:.2f} ppm"
            if crossing["transits"]
            else "No transit"
        )
        print(
            f"{project['seed']} · {planet['name']} · Period {period(project, planet):.3f} days · {signal}"
        )
    except (ValueError, OSError) as error:
        parser.error(str(error))
    return 0
