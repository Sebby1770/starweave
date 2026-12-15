"""Validate an Orbit world and compile it into a portable interactive planet."""

from __future__ import annotations

import argparse
import json
import math
import re
from html import escape
from importlib.resources import files
from pathlib import Path
from typing import Any

from .recipe import check_text
from .validate import parse_json

BIOMES = ("ocean", "forest", "desert", "ice", "volcanic")
MAX_BYTES = 16 * 1024
DEFAULT_VIEW = {"lon": 20, "lat": 18, "zoom": 1}
DEFAULT_ROUTE = (
    {**DEFAULT_VIEW, "name": "First light"},
    {"lon": 123, "lat": -12, "zoom": 1.65, "name": "Low orbit"},
    {"lon": -105, "lat": 32, "zoom": 1.15, "name": "Polar pass"},
)
DEFAULTS = {
    "version": 1,
    "seed": "Aurelia",
    "biome": "ocean",
    "sea": 55,
    "clouds": 48,
    "atmosphere": 65,
    "light": -48,
    "tilt": -18,
    "rings": True,
    "seconds": 4,
    "score": "ambient",
    "view": DEFAULT_VIEW,
    "waypoints": DEFAULT_ROUTE,
}


def _text(value: str, key: str, maximum: int) -> str:
    check_text(key, value)
    if not value.strip() or len(value) > maximum or not value.isprintable():
        raise ValueError(f"{key} needs 1 to {maximum} printable characters")
    return value


def _number(value: Any, key: str, low: float, high: float, *, integer: bool = False):
    types = (int,) if integer else (int, float)
    if type(value) not in types or not low <= value <= high or not math.isfinite(value):
        kind = "an integer" if integer else "a number"
        raise ValueError(f"{key} must be {kind} from {low} to {high}")
    return value


def _view(raw: Any, waypoint: bool = False) -> dict[str, Any]:
    allowed = set(DEFAULT_VIEW)
    if waypoint:
        allowed.add("name")
    if not isinstance(raw, dict) or set(raw) - allowed:
        raise ValueError("unknown camera fields")
    view = {
        "lon": _number(raw.get("lon"), "longitude", -180, 180),
        "lat": _number(raw.get("lat"), "latitude", -90, 90),
        "zoom": _number(raw.get("zoom", 1), "zoom", 0.5, 4),
    }
    if waypoint:
        view["name"] = _text(raw.get("name"), "waypoint name", 32)
    return view


def normalize_orbit(data: dict[str, Any]) -> dict[str, Any]:
    """Canonical camera and appearance settings for the editor, API and CLI."""
    if not isinstance(data, dict) or data.keys() - DEFAULTS.keys():
        raise ValueError("expected an Orbit project with known fields")
    project = {**DEFAULTS, **data}
    if type(project["version"]) is not int or project["version"] != 1:
        raise ValueError("unsupported Orbit version")
    _text(project["seed"], "seed", 64)
    if project["biome"] not in BIOMES:
        raise ValueError("unknown planet biome")
    if project["score"] not in ("ambient", "pulse", "silent"):
        raise ValueError("unknown score")
    if type(project["rings"]) is not bool:
        raise ValueError("rings must be a boolean")
    for key in ("sea", "clouds", "atmosphere"):
        _number(project[key], key, 0, 100, integer=True)
    _number(project["light"], "light", -180, 180, integer=True)
    _number(project["tilt"], "tilt", -45, 45, integer=True)
    _number(project["seconds"], "seconds", 2, 6, integer=True)
    project["view"] = _view(project["view"])
    route = data.get("waypoints", list(DEFAULT_ROUTE))
    if not isinstance(route, list) or not 2 <= len(route) <= 8:
        raise ValueError("a flight needs 2 to 8 waypoints")
    project["waypoints"] = [_view(point, True) for point in route]
    return project


# The same leaf modules serve the web app and offline document. Scope each
# module independently and export only the small interface the viewer uses.
_MODULES = {
    "planet-fields.js": "generateFields",
    "planet-gl.js": "createGlobe",
    "planet-cpu.js": "createSoftwareGlobe",
    "planet-flight.js": "createFlight",
    "timeline.js": "score",
}


def render_orbit(data: dict[str, Any]) -> str:
    """Return one HTML document. All code comes from the installed package."""
    project = normalize_orbit(data)
    assets = files("starweave").joinpath("static")
    template = assets.joinpath("orbit-viewer.txt").read_text(encoding="utf-8")
    modules = []
    for filename, name in _MODULES.items():
        source = assets.joinpath(filename).read_text(encoding="utf-8")
        if "</script" in source.lower():
            raise ValueError(f"Unexpected script terminator in {filename}")
        # These modules are self-contained. Never concatenate user JS or HTML.
        source = re.sub(r"(?m)^export ", "", source)
        modules.append(f"const {name} = (() => {{\n{source}\nreturn {name}\n}})();")
    payload = json.dumps(
        project, sort_keys=True, separators=(",", ":"), ensure_ascii=True
    ).replace("<", r"\u003c")
    head, rest = template.split("<!--TITLE-->")
    middle, end = rest.split("/*MODULES*/")
    before, after = end.split("/*PROJECT*/")
    return (
        head
        + escape(project["seed"])
        + middle
        + "\n".join(modules)
        + before
        + payload
        + after
    )


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave orbit", description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("seed", nargs="?", help="Seed phrase, default Aurelia")
    source.add_argument("--project", type=Path, help="Orbit project JSON")
    parser.add_argument("--biome", choices=BIOMES)
    parser.add_argument("--sea", type=int, help="Water coverage, 0 to 100")
    parser.add_argument("--out", type=Path, default=Path("planet.html"))
    parser.add_argument(
        "--check", action="store_true", help="Check settings without writing"
    )
    args = parser.parse_args(argv)
    try:
        data = {}
        if args.project:
            with args.project.open("rb") as stream:
                raw = stream.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise ValueError("Orbit projects cannot exceed 16 KiB")
            data = parse_json(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("expected an Orbit project")
        for key in ("seed", "biome", "sea"):
            if getattr(args, key) is not None:
                data[key] = getattr(args, key)
        project = normalize_orbit(data)
        if not args.check:
            if args.out.suffix.lower() != ".html" or (
                args.project and args.out.exists() and args.out.samefile(args.project)
            ):
                raise ValueError("choose a separate .html output")
            html = render_orbit(project)
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_bytes(html.encode("utf-8"))
        duration = project["seconds"] * len(project["waypoints"])
        print(
            ("Valid project" if args.check else f"Wrote {args.out}")
            + f" · {project['seed']} · {duration}s"
        )
    except (ValueError, OSError) as error:
        parser.error(str(error))
    return 0
