"""Poster packs — several seeds zipped with a machine-readable manifest."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

from .options import DEFAULT_HEIGHT, DEFAULT_PLANETS, DEFAULT_STARS, DEFAULT_WIDTH, RenderOptions
from .render import render_poster
from .scene import content_hash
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
) -> tuple[str, str, dict[str, object]]:
    """Render one pack member. Returns ``(filename, svg, manifest_row)``."""

    ro = opts or RenderOptions()
    svg = render_poster(
        seed,
        width=ro.width,
        height=ro.height,
        stars=ro.stars,
        planets=ro.planets,
        palette=palette,
        title=ro.title,
        show_title=ro.show_title,
        animate=ro.animate,
        stamp=ro.stamp,
        fingerprint=ro.fingerprint,
        theme=theme,
        minify=minify,
        caption=ro.caption,
        sector_stamp=ro.sector_stamp,
    )
    world = World.from_seed(seed, palette)
    if theme is not None:
        from .themes import apply_theme, get_theme

        theme_obj = get_theme(theme)
        apply_theme(world, theme_obj)
        palette_name = world.palette.name
    else:
        palette_name = world.palette.name
    digest = content_hash(world, ro)
    row: dict[str, object] = {
        "seed": seed,
        "hash": digest,
        "palette": palette_name,
        "size": [ro.width, ro.height],
    }
    return "", svg, row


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
    title: str | None = None,
    show_title: bool = True,
    animate: bool = False,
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
    )
    members: list[dict[str, object]] = []
    with zipfile.ZipFile(dest_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for i, seed in enumerate(seeds):
            _, svg, row = pack_member(
                seed, palette=palette, opts=opts, theme=theme, minify=minify
            )
            name = safe_svg_name(seed, i)
            row["path"] = name
            zf.writestr(name, svg)
            members.append(row)
        manifest = {
            "count": len(members),
            "palette": palette,
            "size": [width, height],
            "members": members,
        }
        zf.writestr("manifest.json", json.dumps(manifest, indent=2, sort_keys=True) + "\n")
    return manifest
