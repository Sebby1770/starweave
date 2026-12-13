"""Versioned, portable instructions for rendering one poster.

Deserializing a recipe never loads code, reads paths or accepts layer objects.
Only known built-in layers can be requested, once each, in the supplied order.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import asdict
from pathlib import Path
from typing import Any

from . import __version__
from .layers import DEFAULT_LAYERS, Layer
from .options import RenderOptions
from .palette import get_palette
from .themes import THEMES, Theme, get_theme
from .validate import MAX_METADATA_BYTES, parse_json, validate_svg_text
from .world import World

RECIPE_VERSION = 1
STYLES = ("classic", "frontier", "tidal", "metropolis")
_DEFAULTS = {
    "version": RECIPE_VERSION,
    "style": "classic",
    "palette": "aurora",
    "variant": 0,
    "theme": None,
    "minify": False,
    **asdict(RenderOptions()),
}
_FIELDS = set(_DEFAULTS) | {"seed", "layers"}
_INVALID_XML = re.compile(r"[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]")


def style_layers(style: str) -> tuple[Layer, ...]:
    """Return the default paint order for a named style."""
    if style == "classic":
        return DEFAULT_LAYERS
    if style == "frontier":
        from .frontier import FRONTIER_LAYERS

        return FRONTIER_LAYERS
    if style == "tidal":
        from .tidal import TIDAL_LAYERS

        return TIDAL_LAYERS
    if style == "metropolis":
        from .metropolis import METROPOLIS_LAYERS

        return METROPOLIS_LAYERS
    raise ValueError(f"style must be one of {', '.join(STYLES)}")


def recipe_digest(recipe: dict[str, Any]) -> str:
    """Hash all render inputs, independent of JSON formatting and key order."""
    canonical = json.dumps(recipe, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def recipe_for(
    world: World,
    opts: RenderOptions,
    layers: tuple[Layer, ...],
    style: str,
    theme: Theme | None,
    minify: bool,
) -> dict[str, Any] | None:
    """Describe built-in renders without pretending to serialize arbitrary Python."""
    if theme is not None and THEMES.get(theme.name) != theme:
        return None
    registered = {layer.name: layer for layer in style_layers(style)}
    names = [layer.name for layer in layers]
    if len(set(names)) != len(names) or any(
        type(layer) is not type(registered.get(layer.name)) for layer in layers
    ):
        return None
    return {
        "version": RECIPE_VERSION,
        "style": style,
        "seed": world.seed,
        "palette": world.palette.name,
        "variant": world.variant,
        "theme": theme.name if theme else None,
        "layers": names,
        "minify": minify,
        **asdict(opts),
    }


def check_text(key: str, value: str) -> None:
    if not isinstance(value, str) or _INVALID_XML.search(value):
        raise ValueError(f"{key} must be valid XML text")


def normalize_recipe(data: dict[str, Any], *, studio: bool = False) -> dict[str, Any]:
    """Validate untrusted inputs, fill defaults and resolve the effective palette.

    Studio has a tighter interactive budget. Saved recipes use the larger
    offline budget, including support for 300 DPI print sizes.
    """
    if not isinstance(data, dict):
        raise ValueError("recipe must be a JSON object")
    for key in data:
        if key not in _FIELDS:
            raise ValueError(f"unknown recipe field {key!r}")
    result = {**_DEFAULTS, **data}
    if type(result["version"]) is not int or result["version"] != RECIPE_VERSION:
        raise ValueError(f"unsupported recipe version (expected {RECIPE_VERSION})")

    for key in ("seed", "title", "caption"):
        value = result.get(key)
        if value is None and key != "seed":
            continue
        check_text(key, value)
        limit = 256 if studio else 4096
        if len(value) > limit:
            raise ValueError(f"{key} must contain at most {limit} characters")
    if studio and not result["seed"].strip():
        raise ValueError("seed must contain at least one non-whitespace character")

    dimension_range = (128, 8192) if studio else (1, 32768)
    max_variant = 2**31 - 1 if studio else 2**63 - 1
    ranges = {
        "width": dimension_range,
        "height": dimension_range,
        "stars": (1, 5000 if studio else 50_000),
        "planets": (1, 24 if studio else 256),
        "variant": (-max_variant, max_variant),
    }
    for key, (low, high) in ranges.items():
        if type(result[key]) is not int or not low <= result[key] <= high:
            raise ValueError(f"{key} must be an integer in [{low}, {high}]")
    for key in ("animate", "stamp", "fingerprint", "sector_stamp", "show_title", "minify"):
        if type(result[key]) is not bool:
            raise ValueError(f"{key} must be a boolean")

    if not isinstance(result["palette"], str):
        raise ValueError("palette must be a string")
    palette = get_palette(result["palette"], result["seed"]).name
    if result["theme"] is not None:
        if not isinstance(result["theme"], str):
            raise ValueError("theme must be a string or null")
        theme = get_theme(result["theme"])
        result["theme"] = theme.name
        palette = theme.palette
    result["palette"] = palette

    available = [layer.name for layer in style_layers(result["style"])]
    names = result.get("layers", available)
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        raise ValueError("layers must be an array of layer names")
    if len(names) > len(available) or len(set(names)) != len(names):
        raise ValueError("too many or duplicate layers")
    if set(names) - set(available):
        raise ValueError(f"unknown layer for {result['style']}. Choose from {', '.join(available)}")
    result["layers"] = list(names)
    return result


def read_recipe(path: str | Path) -> dict[str, Any]:
    """Read a standalone JSON recipe, optionally containing only overrides."""
    with Path(path).open("rb") as source:
        data = source.read(MAX_METADATA_BYTES + 1)
    if len(data) > MAX_METADATA_BYTES:
        raise ValueError("recipe exceeds 128 KiB")
    return normalize_recipe(parse_json(data.decode("utf-8")))


def render_recipe(recipe: dict[str, Any], *, studio: bool = False) -> str:
    """Render JSON-compatible options with the same checks as SVG replay."""
    from .render import render_poster

    kwargs = normalize_recipe(recipe, studio=studio)
    del kwargs["version"]
    available = {layer.name: layer for layer in style_layers(kwargs["style"])}
    kwargs["layers"] = tuple(available[name] for name in kwargs["layers"])
    return render_poster(**kwargs)


def _metadata(text: str) -> dict[str, Any]:
    result = validate_svg_text(text)
    if not result.ok or result.params is None:
        raise ValueError("no reproducibility metadata or invalid SVG: " + ", ".join(result.errors))
    return result.params


def _extract(params: dict[str, Any]) -> dict[str, Any]:
    if "recipe" in params:
        recipe = params["recipe"]
        if not isinstance(recipe, dict) or _FIELDS - recipe.keys():
            raise ValueError("incomplete render recipe")
        normalized = normalize_recipe(recipe)
        if recipe_digest(recipe) != params.get("recipe_sha256"):
            raise ValueError(
                "recipe checksum mismatch. Recover the original metadata before replay"
            )
        return normalized
    if "recipe_sha256" in params or not re.match(r"^starweave [01]\.", params["generator"]):
        raise ValueError("this SVG has no portable recipe. Use the original rendering code")

    # Older files stored only a subset of render options. Reconstruct what we
    # know, without inferring stamp visibility from the always-present hash.
    world = params["world"]
    width, height = params["size"]
    return normalize_recipe(
        {
            "seed": world["seed"],
            "palette": world["palette"],
            "variant": world["variant"],
            "width": width,
            "height": height,
            "stars": params["stars"],
            "planets": params["planets"],
            "animate": params.get("animated", False),
            "caption": params.get("caption"),
            "sector_stamp": "sector" in params,
            "fingerprint": "fingerprint" in params,
        }
    )


def recipe_from_svg(text: str) -> dict[str, Any]:
    """Recover a checked recipe. Older SVGs get best-effort classic defaults."""
    return _extract(_metadata(text))


def verify_svg(text: str) -> None:
    """Raise ValueError unless the installed engine reconstructs every byte."""
    params = _metadata(text)
    if "recipe" not in params:
        raise ValueError("no versioned recipe. Only best-effort legacy reproduction is available")
    recipe = _extract(params)
    if params["generator"] != f"starweave {__version__}":
        raise ValueError(
            f"generator mismatch. This file requires {params['generator']!r}, "
            f"installed starweave {__version__}"
        )
    expected = render_recipe(recipe)
    if expected != text:
        original = hashlib.sha256(text.encode("utf-8")).hexdigest()
        replay = hashlib.sha256(expected.encode("utf-8")).hexdigest()
        raise ValueError(
            "SVG differs from replay. Check edits, line endings and renderer environment. "
            f"File SHA-256 {original}, replay SHA-256 {replay}"
        )
