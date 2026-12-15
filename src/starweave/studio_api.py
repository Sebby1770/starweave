"""Studio endpoints shared by localhost HTTP and the in-browser Python worker."""

from __future__ import annotations

import hashlib
import io
import json
from dataclasses import asdict
from typing import Any
from xml.etree import ElementTree

from . import __version__
from .film import FORMATS, normalize_project, render_film, render_planes, shot_recipe
from .frontier import COLORS
from .metropolis import COLORS as CITY_COLORS
from .tidal import COLORS as TIDAL_COLORS
from .observatory import light_curve, render_system
from .orrery import normalize_system
from .orbit import normalize_orbit, render_orbit
from .palette import PALETTES
from .recipe import STYLES, normalize_recipe, render_recipe, style_layers
from .render_cache import CacheBusy, RenderCache
from .sonify import sonify
from .themes import apply_theme, get_theme
from .validate import MAX_METADATA_BYTES, parse_json
from .world import World

MAX_BODY = 16 * 1024
JSON = "application/json; charset=utf-8"


_POST_PATHS = {
    "/api/audio",
    "/api/render",
    "/api/planes",
    "/api/project",
    "/api/film",
    "/api/orbit",
    "/api/globe",
    "/api/system",
    "/api/orrery",
    "/api/curve",
}


def body_limit(path: str) -> int:
    return MAX_METADATA_BYTES if path in ("/api/project", "/api/film") else MAX_BODY


def json_bytes(data: object) -> bytes:
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode("ascii")


def _catalog() -> bytes:
    return json_bytes(
        {
            "version": __version__,
            "palettes": [
                {
                    **asdict(palette),
                    "frontier": COLORS[palette.name],
                    "tidal": TIDAL_COLORS[palette.name],
                    "metropolis": CITY_COLORS[palette.name],
                }
                for palette in PALETTES.values()
            ],
            "formats": FORMATS,
            "orbit": normalize_orbit({}),
            "system": normalize_system({}),
            "layers": {
                style: [layer.name for layer in style_layers(style)] for style in STYLES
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
                if path in _POST_PATHS:
                    raise RequestError(405, "Use POST with a JSON body.")
            elif path in _POST_PATHS:
                return self._post(path, body)
            raise RequestError(404, "Unknown Studio endpoint.")
        except RequestError as exc:
            return exc.status, JSON, json_bytes({"error": str(exc)}), None
        except CacheBusy as exc:
            return 503, JSON, json_bytes({"error": str(exc)}), None

    def _post(self, path: str, body: str) -> tuple[int, str, bytes, str | None]:
        if len(body.encode("utf-8")) > body_limit(path):
            raise RequestError(
                413, f"Request too large. Maximum {body_limit(path) // 1024} KiB."
            )
        try:
            data = parse_json(body)
        except ValueError as exc:
            raise RequestError(
                400, "Expected valid UTF-8 JSON with unique fields."
            ) from exc
        if not isinstance(data, dict):
            raise RequestError(400, "Expected a JSON object.")
        if path in ("/api/system", "/api/orrery", "/api/curve"):
            try:
                system = normalize_system(data)
            except ValueError as exc:
                raise RequestError(400, str(exc)) from exc
            if path == "/api/system":
                return 200, JSON, json_bytes(system), None
            if path == "/api/curve":
                return (
                    200,
                    "text/csv; charset=utf-8",
                    light_curve(system).encode(),
                    None,
                )
            return 200, "text/html; charset=utf-8", render_system(system).encode(), None
        if path in ("/api/orbit", "/api/globe"):
            try:
                project = normalize_orbit(data)
            except ValueError as exc:
                raise RequestError(400, str(exc)) from exc
            if path == "/api/orbit":
                return 200, JSON, json_bytes(project), None
            return (
                200,
                "text/html; charset=utf-8",
                render_orbit(project).encode("utf-8"),
                None,
            )
        if path in ("/api/film", "/api/project", "/api/planes"):
            return self._cinema(path, data)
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

    def _cinema(
        self, path: str, data: dict[str, Any]
    ) -> tuple[int, str, bytes, str | None]:
        try:
            if path == "/api/planes":
                if data.keys() != {"format", "recipe"}:
                    raise ValueError("expected format and recipe")
                inputs = shot_recipe(data["recipe"], data["format"])
            else:
                inputs = normalize_project(data)
                if path == "/api/project":
                    return 200, JSON, json_bytes(inputs), None
        except ValueError as exc:
            raise RequestError(400, str(exc)) from exc

        def produce() -> bytes:
            if path == "/api/film":
                return render_film(inputs).encode("utf-8")
            return json_bytes(render_planes(inputs))

        key = hashlib.sha256(json_bytes([path, inputs])).digest()
        result, status = self.cache.get_or_compute(key, produce)
        mime = "text/html; charset=utf-8" if path == "/api/film" else JSON
        return 200, mime, result, status
