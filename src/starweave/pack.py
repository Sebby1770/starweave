"""Poster packs — several seeds zipped with a machine-readable manifest."""

from __future__ import annotations

import hashlib
import json
import zipfile
from dataclasses import asdict
from pathlib import Path

from .layers import Layer
from .options import DEFAULT_HEIGHT, DEFAULT_PLANETS, DEFAULT_STARS, DEFAULT_WIDTH, RenderOptions
from .render import render_poster
from .scene import content_hash
from .themes import get_theme
from .world import World


def safe_svg_name(seed: str, index: int) -> str:
    """Stable zip-member name for a seed (matches seed-list filename style)."""

    base = "".join(c if c.isalnum() or c in "-_" else "_" for c in seed)
    base = base.strip("_") or f"seed_{index}"
    if len(base) > 60:
        base = base[:60]
    return f"{index:03d}_{base}.svg"


def pack_member(
    seed: str,
    *,
    palette: str = "aurora",
    opts: RenderOptions | None = None,
    theme: str | None = None,
    minify: bool = False,
    style: str = "classic",
    layers: tuple[Layer, ...] | None = None,
    variant: int = 0,
) -> tuple[str, str, dict[str, object]]:
    """Render one pack member. Returns ``(filename, svg, manifest_row)``."""

    ro = opts or RenderOptions()
    svg = render_poster(
        seed, palette=palette, theme=theme, minify=minify,
        style=style, layers=layers, variant=variant, **asdict(ro),
    )
    if theme is not None:
        palette = get_theme(theme).palette
    world = World.from_seed(seed, palette, variant)
    digest = content_hash(world, ro)
    row: dict[str, object] = {
        "seed": seed,
        "hash": digest,
        "palette": world.palette.name,
        "sha256": hashlib.sha256(svg.encode("utf-8")).hexdigest(),
        "size": [ro.width, ro.height],
    }
    return "", svg, row


def _write_entry(archive: zipfile.ZipFile, name: str, data: str) -> None:
    # ZipInfo defaults to the ZIP epoch. Fix permissions and platform too so
    # repeated packs are identical on a given compression implementation.
    entry = zipfile.ZipInfo(name)
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)


def write_pack(
    seeds: list[str],
    dest: Path | str,
    *,
    palette: str = "aurora",
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    stars: int = DEFAULT_STARS,
    planets: int = DEFAULT_PLANETS,
    theme: str | None = None,
    stamp: bool = False,
    fingerprint: bool = False,
    caption: str | None = None,
    minify: bool = False,
    style: str = "classic",
    layers: tuple[Layer, ...] | None = None,
    variant: int = 0,
    title: str | None = None,
    show_title: bool = True,
    animate: bool = False,
    sector_stamp: bool = False,
) -> dict[str, object]:
    """Write one SVG per seed plus ``manifest.json`` into ``dest`` (a zip)."""

    if not seeds:
        raise ValueError("pack requires at least one seed")
    dest_path = Path(dest)
    if str(dest_path.parent) not in ("", "."):
        dest_path.parent.mkdir(parents=True, exist_ok=True)
    opts = RenderOptions(
        width=width,
        height=height,
        stars=stars,
        planets=planets,
        title=title,
        show_title=show_title,
        animate=animate,
        stamp=stamp,
        fingerprint=fingerprint,
        caption=caption,
        sector_stamp=sector_stamp,
    )
    members: list[dict[str, object]] = []
    with zipfile.ZipFile(dest_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for i, seed in enumerate(seeds):
            _, svg, row = pack_member(
                seed, palette=palette, opts=opts, theme=theme, minify=minify,
                style=style, layers=layers, variant=variant,
            )
            name = safe_svg_name(seed, i)
            row["path"] = name
            _write_entry(zf, name, svg)
            members.append(row)
        manifest = {
            "count": len(members),
            "style": style,
            "palette": get_theme(theme).palette if theme is not None else palette,
            "size": [width, height],
            "members": members,
        }
        _write_entry(zf, "manifest.json", json.dumps(manifest, indent=2, sort_keys=True) + "\n")
    return manifest
