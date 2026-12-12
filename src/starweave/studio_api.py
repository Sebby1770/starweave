"""Studio endpoints shared by localhost HTTP and the in-browser Python worker."""

from __future__ import annotations

import hashlib
import io
import json
from dataclasses import asdict
from typing import Any
from xml.etree import ElementTree

from . import __version__
from .frontier import COLORS
from .palette import PALETTES
from .recipe import normalize_recipe, render_recipe, style_layers
from .render_cache import CacheBusy, RenderCache
from .sonify import sonify
from .themes import apply_theme, get_theme
from .validate import parse_json
from .world import World

MAX_BODY = 16 * 1024
JSON = "application/json; charset=utf-8"


def json_bytes(data: object) -> bytes:
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode("ascii")


def _catalog() -> bytes:
    return json_bytes(
        {
            "version": __version__,
            "palettes": [
                {**asdict(palette), "frontier": COLORS[palette.name]}
                for palette in PALETTES.values()
            ],
            "layers": {
                style: [layer.name for layer in style_layers(style)]
                for style in ("frontier", "classic")
            },
        }
    )


def _render(recipe: dict[str, Any]) -> bytes:
    svg = render_recipe(recipe)
    raw = svg.encode("utf-8")
    # The metadata appears before the drawing. Read just the header of our own
    # generated output instead of building a second complete document tree.
    for _, node in ElementTree.iterparse(io.BytesIO(raw), events=("start",)):
        if "data-params" in node.attrib:
            return json_bytes(
                {
                    "svg": svg,
                    "metadata": json.loads(node.attrib["data-params"]),
                    "sha256": hashlib.sha256(raw).hexdigest(),
                }
            )
    raise RuntimeError("The renderer emitted a poster without metadata")


def _audio(recipe: dict[str, Any], seconds: int) -> bytes:
    world = World.from_seed(recipe["seed"], recipe["palette"], recipe["variant"])
    if recipe["theme"]:
        apply_theme(world, get_theme(recipe["theme"]))
    return sonify(world, seconds)


class RequestError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class StudioAPI:
    def __init__(self, max_bytes: int = 32 * 1024 * 1024):
        self.cache = RenderCache(max_bytes)
        self.catalog = _catalog()

    def request(
        self, path: str, body: str | None = None
    ) -> tuple[int, str, bytes, str | None]:
        """Return status, content type, body and optional cache disposition."""
        try:
            if body is None:
                if path == "/api/catalog":
                    return 200, JSON, self.catalog, None
                if path == "/api/stats":
                    return 200, JSON, json_bytes(self.cache.stats()), None
                if path in ("/api/audio", "/api/render"):
                    raise RequestError(405, "Use POST with a JSON recipe.")
            elif path in ("/api/audio", "/api/render"):
                return self._post(path, body)
            raise RequestError(404, "Unknown Studio endpoint.")
        except RequestError as exc:
            return exc.status, JSON, json_bytes({"error": str(exc)}), None
        except CacheBusy as exc:
            return 503, JSON, json_bytes({"error": str(exc)}), None

    def _post(self, path: str, body: str) -> tuple[int, str, bytes, str]:
        if len(body.encode("utf-8")) > MAX_BODY:
            raise RequestError(413, "Request too large. Maximum 16 KiB.")
        try:
            data = parse_json(body)
        except ValueError as exc:
            raise RequestError(
                400, "Expected valid UTF-8 JSON with unique fields."
            ) from exc
        if not isinstance(data, dict):
            raise RequestError(400, "Expected a JSON object.")
        audio = path == "/api/audio"
        seconds = data.pop("seconds", 12) if audio else None
        if audio and (type(seconds) is not int or not 1 <= seconds <= 30):
            raise RequestError(400, "seconds must be an integer from 1 to 30.")
        try:
            recipe = normalize_recipe({"style": "frontier", **data}, studio=True)
        except ValueError as exc:
            raise RequestError(400, str(exc)) from exc

        # Layout edits should not cause another full waveform synthesis.
        inputs = recipe
        if audio:
            inputs = {k: recipe[k] for k in ("seed", "palette", "variant", "theme")}
        key = hashlib.sha256(json_bytes([path, inputs, seconds])).digest()
        result, status = self.cache.get_or_compute(
            key, lambda: _audio(recipe, seconds) if audio else _render(recipe)
        )
        return 200, "audio/wav" if audio else JSON, result, status
