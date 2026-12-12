"""Validate that an SVG carries Starweave reproducibility metadata."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from xml.parsers import expat


#: Fields expected on the top-level metadata payload.
_REQUIRED_TOP = ("generator", "size", "stars", "planets", "world")
#: Fields expected inside ``world``.
_REQUIRED_WORLD = ("seed", "palette", "variant")


@dataclass
class ValidationResult:
    path: str
    ok: bool
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    params: dict[str, Any] | None = None

    def summary(self) -> str:
        status = "ok" if self.ok else "FAIL"
        lines = [f"{self.path}: {status}"]
        for err in self.errors:
            lines.append(f"  error: {err}")
        for warn in self.warnings:
            lines.append(f"  warning: {warn}")
        if self.ok and self.params is not None:
            world = self.params.get("world") or {}
            seed = world.get("seed", "?") if isinstance(world, dict) else "?"
            gen = self.params.get("generator", "?")
            lines.append(f"  generator: {gen}")
            lines.append(f"  seed: {seed!r}")
        return "\n".join(lines)


MAX_SVG_BYTES = 16 * 1024 * 1024
MAX_METADATA_BYTES = 128 * 1024


def read_svg(path: str | Path) -> str:
    """Limit input before decoding and preserve line endings for byte checks."""
    with Path(path).open("rb") as source:
        data = source.read(MAX_SVG_BYTES + 1)
    if len(data) > MAX_SVG_BYTES:
        raise ValueError("SVG exceeds 16 MiB")
    return data.decode("utf-8")


def _metadata_payload(text: str) -> str:
    """Stream through the complete SVG without building a tree or loading DTDs."""
    if len(text) > MAX_SVG_BYTES or len(text.encode("utf-8")) > MAX_SVG_BYTES:
        raise ValueError("SVG exceeds 16 MiB")
    tags: list[str] = []
    payload: str | None = None

    def start(name: str, attrs: dict[str, str]) -> None:
        nonlocal payload
        if len(tags) >= 128:
            raise ValueError("SVG nesting limit exceeded")
        tags.append(name.rsplit("}", 1)[-1])
        if tags[0] != "svg":
            raise ValueError("expected an SVG document")
        if tags == ["svg", "metadata", "starweave"]:
            if payload is not None:
                raise ValueError("duplicate <starweave> metadata element")
            payload = attrs.get("data-params", "")
            if len(payload.encode("utf-8")) > MAX_METADATA_BYTES:
                raise ValueError("metadata exceeds 128 KiB")

    def no_doctype(*args: object) -> None:
        raise ValueError("DOCTYPE declarations are unsupported")

    parser = expat.ParserCreate(namespace_separator="}")
    parser.StartDoctypeDeclHandler = no_doctype
    parser.StartElementHandler = start
    parser.EndElementHandler = lambda name: tags.pop()
    try:
        parser.Parse(text, True)
    except expat.ExpatError as exc:
        raise ValueError(f"not well-formed XML: {exc}") from exc
    if payload is None:
        raise ValueError("missing <starweave> metadata element")
    if not payload:
        raise ValueError("empty data-params attribute")
    return payload


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON field")
        obj[key] = value
    return obj


def _parse_int(value: str) -> int:
    if len(value) > 20:
        raise ValueError("integer out of range")
    return int(value)


def parse_json(text: str) -> Any:
    """Load bounded SVG metadata or a standalone JSON recipe."""
    if len(text.encode("utf-8")) > MAX_METADATA_BYTES:
        raise ValueError("metadata exceeds 128 KiB")
    try:
        return json.loads(text, object_pairs_hook=_unique_object, parse_int=_parse_int)
    except RecursionError as exc:
        raise ValueError("JSON nesting limit exceeded") from exc


def validate_svg_text(text: str, *, path: str = "<svg>") -> ValidationResult:
    """Check SVG and metadata structure. Use verify_svg to compare the artwork."""
    errors: list[str] = []
    warnings: list[str] = []
    try:
        raw = _metadata_payload(text)
    except ValueError as exc:
        return ValidationResult(path=path, ok=False, errors=[str(exc)])
    try:
        params = parse_json(raw)
    except ValueError as exc:
        return ValidationResult(
            path=path,
            ok=False,
            errors=[f"data-params is not valid JSON: {exc}"],
        )

    if not isinstance(params, dict):
        return ValidationResult(
            path=path,
            ok=False,
            errors=["data-params must be a JSON object"],
        )

    for key in _REQUIRED_TOP:
        if key not in params:
            errors.append(f"missing top-level field {key!r}")

    if not isinstance(params.get("generator"), str):
        errors.append("'generator' must be a string")
    for key in ("stars", "planets"):
        if type(params.get(key)) is not int or params[key] <= 0:
            errors.append(f"'{key}' must be a positive integer")
    world = params.get("world")
    if not isinstance(world, dict):
        errors.append("'world' must be an object")
    else:
        for key in _REQUIRED_WORLD:
            if key not in world:
                errors.append(f"missing world field {key!r}")
            elif type(world[key]) is not (int if key == "variant" else str):
                errors.append(f"invalid type for world field {key!r}")

    size = params.get("size")
    if not isinstance(size, list) or len(size) != 2:
        errors.append("'size' must be a [width, height] pair")
    elif not all(type(n) is int and n > 0 for n in size):
        errors.append("'size' values must be positive integers")

    # Optional but useful for reproducibility.
    if "stamp" not in params:
        warnings.append("no content-hash 'stamp' field (pre-0.5 poster?)")
    if "animated" not in params:
        warnings.append("no 'animated' field")

    return ValidationResult(
        path=path,
        ok=not errors,
        errors=errors,
        warnings=warnings,
        params=params,
    )


def validate_svg_file(path: str | Path) -> ValidationResult:
    """Read *path* and validate its Starweave metadata."""

    p = Path(path)
    if not p.is_file():
        return ValidationResult(path=str(p), ok=False, errors=[f"file not found: {p}"])
    try:
        text = read_svg(p)
    except (OSError, ValueError) as exc:
        return ValidationResult(path=str(p), ok=False, errors=[f"could not read file: {exc}"])
    return validate_svg_text(text, path=str(p))
