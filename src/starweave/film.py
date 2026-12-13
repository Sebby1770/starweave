"""Compile timed shot lists into portable, self-contained Cinema players."""

from __future__ import annotations

import argparse
import json
from copy import copy
from html import escape
from importlib.resources import files
from itertools import groupby
from pathlib import Path
from typing import Any

from .options import RenderOptions
from .recipe import check_text, normalize_recipe, style_layers
from .scene import build_document
from .themes import apply_theme, get_theme
from .validate import MAX_METADATA_BYTES, parse_json
from .world import World

FORMATS = {"wide": (1280, 720), "portrait": (720, 1280), "square": (960, 960)}
MOTIONS = ("push", "pull", "left", "right", "still")
TRANSITIONS = ("dissolve", "fade", "cut")
SCORES = ("ambient", "pulse", "silent")
MAX_SHOTS = 8
MAX_SECONDS = 48

# Negative depth marks a screen-space overlay. Each positive depth has its
# own camera projection. Contiguous layers at the same depth share a bitmap.
_DEPTH = {
    "background": 0,
    "nebula": 0,
    "stars": 0,
    "aurora": 0,
    "comets": 0,
    "planets": 0.45,
    "skyline": 0.62,
    "islands": 1,
    "towers": 0.84,
    "transit": 0.84,
    "foreground": 1,
    "sea": 0.95,
    "horizon": 1,
    "title": -1,
    "stamp": -1,
    "fingerprint": -1,
}


def _text(value: Any, field: str, limit: int) -> str:
    check_text(field, value)
    if len(value) > limit:
        raise ValueError(f"{field} must be at most {limit} characters")
    return value


def _choice(data: dict, field: str, choices: tuple[str, ...]) -> str:
    value = data.get(field, choices[0])
    if value not in choices:
        raise ValueError(f"{field} must be one of {', '.join(choices)}")
    return value


def normalize_project(data: dict[str, Any]) -> dict[str, Any]:
    """Validate the complete timeline before drawing or allocating any images."""
    if not isinstance(data, dict) or data.keys() - {
        "version",
        "title",
        "format",
        "score",
        "shots",
    }:
        raise ValueError("expected a film project with known fields")
    version = data.get("version", 1)
    if type(version) is not int or version != 1:
        raise ValueError("unknown film version")
    title = _text(data.get("title", "Untitled film"), "film title", 80)
    if not title.strip():
        raise ValueError("film title cannot be blank")
    aspect = _choice(data, "format", tuple(FORMATS))
    score = _choice(data, "score", SCORES)
    raw = data.get("shots")
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_SHOTS:
        raise ValueError(f"a film needs 1 to {MAX_SHOTS} shots")
    shots = []
    duration = 0
    for index, item in enumerate(raw, 1):
        if not isinstance(item, dict) or item.keys() - {
            "recipe",
            "motion",
            "transition",
            "seconds",
            "label",
        }:
            raise ValueError(f"invalid fields on shot {index}")
        seconds = item.get("seconds", 4)
        if type(seconds) is not int or not 2 <= seconds <= 8:
            raise ValueError(f"shot {index} needs 2 to 8 whole seconds")
        duration += seconds
        if duration > MAX_SECONDS:
            raise ValueError(f"films cannot exceed {MAX_SECONDS} seconds")
        try:
            recipe = normalize_recipe(item.get("recipe"), studio=True)
            motion = _choice(item, "motion", MOTIONS)
            transition = _choice(item, "transition", TRANSITIONS)
            label = _text(item.get("label", ""), "label", 64)
        except ValueError as exc:
            raise ValueError(f"shot {index}: {exc}") from exc
        shots.append(
            {
                "recipe": recipe,
                "motion": motion,
                "transition": transition,
                "seconds": seconds,
                "label": label,
            }
        )
    return {
        "version": 1,
        "title": title,
        "format": aspect,
        "score": score,
        "shots": shots,
    }


def shot_recipe(recipe: dict[str, Any], aspect: str) -> dict[str, Any]:
    """Recompose at film dimensions. The timeline owns the only motion clock."""
    if not isinstance(aspect, str) or aspect not in FORMATS:
        raise ValueError("unknown film format")
    width, height = FORMATS[aspect]
    return {
        **normalize_recipe(recipe, studio=True),
        "width": width,
        "height": height,
        "animate": False,
        "minify": False,
    }


def _depth(style: str, layer: str) -> float:
    if style == "classic":
        # Classic uses screen blends, and its constellation consumes star positions.
        # Keep it as a continuous sky rather than separating interdependent effects.
        return -1 if layer in ("title", "stamp", "fingerprint") else 0.45
    return _DEPTH.get(layer, 0.45)


def render_planes(recipe: dict[str, Any]) -> list[dict[str, Any]]:
    """Run each requested layer once. Preserve shared state and SVG definition IDs."""
    style = recipe["style"]
    world = World.from_seed(recipe["seed"], recipe["palette"], recipe["variant"])
    if recipe["theme"]:
        apply_theme(world, get_theme(recipe["theme"]))
    options = RenderOptions(
        **{k: recipe[k] for k in RenderOptions.__dataclass_fields__}
    )
    registry = {layer.name: layer for layer in style_layers(style)}
    layers = tuple(registry[name] for name in recipe["layers"])
    spans: list[tuple[str, int, int]] = []
    doc = build_document(world, options, layers, spans=spans)
    groups = [
        (depth, list(parts))
        for depth, parts in groupby(spans, lambda span: _depth(style, span[0]))
    ]
    # A deliberately interleaved stack can alternate depths on every layer.
    # Bound memory without sorting the user's paint order.
    while len(groups) > 6:
        i = min(
            range(len(groups) - 1), key=lambda n: abs(groups[n][0] - groups[n + 1][0])
        )
        groups[i][1].extend(groups.pop(i + 1)[1])
    planes = []
    for depth, group in groups:
        plate = copy(doc)
        plate.metadata = {}
        plate.body = doc.body[group[0][1] : group[-1][2]]
        planes.append({"depth": depth, "svg": plate.render()})
    return planes


def render_film(data: dict[str, Any]) -> str:
    """Generate a single playable HTML file with embedded artwork and synthesizer."""
    project = normalize_project(data)
    assets = files("starweave").joinpath("static")
    template = assets.joinpath("viewer.txt").read_text(encoding="utf-8")
    engine = assets.joinpath("timeline.js").read_text(encoding="utf-8")
    paintings = []
    indexes = {}
    order = []
    for shot in project["shots"]:
        recipe = shot_recipe(shot["recipe"], project["format"])
        key = json.dumps(recipe, sort_keys=True)
        if key not in indexes:
            indexes[key] = len(paintings)
            paintings.append(render_planes(recipe))
        order.append(indexes[key])
    payload = json.dumps(
        {"project": project, "paintings": paintings, "order": order},
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).replace("<", r"\u003c")
    # Substitute only trusted code and escaped data. Never re-parse placeholders
    # inside a user's title, seed or caption.
    head, middle = template.split("<!--TITLE-->")
    body, end = middle.split("/*ENGINE*/")
    before, after = end.split("/*DATA*/")
    return head + escape(project["title"]) + body + engine + before + payload + after


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="starweave film", description=__doc__)
    parser.add_argument("project", type=Path, help="Cinema project JSON")
    parser.add_argument("--out", type=Path, default=Path("film.html"))
    parser.add_argument(
        "--check", action="store_true", help="Validate without rendering"
    )
    args = parser.parse_args(argv)
    try:
        with args.project.open("rb") as file:
            source = file.read(MAX_METADATA_BYTES + 1)
        project = normalize_project(parse_json(source.decode("utf-8")))
        seconds = sum(s["seconds"] for s in project["shots"])
        if args.check:
            print(f"Valid film · {len(project['shots'])} shots · {seconds}s")
        else:
            if (
                args.out.exists() and args.out.samefile(args.project)
            ) or args.out.suffix.lower() != ".html":
                raise ValueError("choose a separate .html file for the film")
            html = render_film(project)
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_bytes(html.encode("utf-8"))
            print(f"Wrote {args.out} · {seconds}s")
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    return 0
