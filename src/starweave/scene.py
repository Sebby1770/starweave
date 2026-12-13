"""Compose a :class:`~starweave.world.World` and a stack of layers into SVG."""

from __future__ import annotations

import hashlib

from . import __version__
from .layers import DEFAULT_LAYERS, Layer
from .options import RenderOptions
from .svg import SvgDoc
from .world import World


def _uid(world: World, opts: RenderOptions) -> str:
    material = f"{world.seed}|{opts.width}|{opts.height}|{world.palette.name}|{world.variant}"
    # Animated layers also use the prefix in CSS selectors and keyframe names.
    prefix = "sw-" if opts.animate else ""
    return prefix + hashlib.sha1(material.encode()).hexdigest()[:10]


def hash_material(world: World, opts: RenderOptions) -> str:
    """Canonical seed + render-param string hashed for stamp / fingerprint."""

    material = (
        f"starweave|{world.seed}|{world.palette.name}|{world.variant}|"
        f"{opts.width}x{opts.height}|s{opts.stars}|p{opts.planets}|"
        f"a{int(opts.animate)}|t{int(opts.show_title)}"
    )
    if opts.caption:
        material += f"|c{opts.caption}"
    return material


def content_hash(world: World, opts: RenderOptions) -> str:
    """Short content hash of seed + render params (for metadata + stamp)."""

    return hashlib.sha256(hash_material(world, opts).encode()).hexdigest()[:10]


def fingerprint_hex(world: World, opts: RenderOptions) -> str:
    """64-bit hex (16 chars) that paints the 8×8 fingerprint glyph."""

    return hashlib.sha256(hash_material(world, opts).encode()).hexdigest()[:16]


def fingerprint_matrix(digest_hex: str) -> tuple[tuple[int, ...], ...]:
    """Decode a hex digest into an 8×8 on/off grid (row-major, MSB first)."""

    raw = bytes.fromhex(digest_hex[:16].ljust(16, "0"))
    bits: list[int] = []
    for byte in raw:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
    return tuple(tuple(bits[row * 8 : (row + 1) * 8]) for row in range(8))


def build_document(
    world: World,
    opts: RenderOptions,
    layers: tuple[Layer, ...] = DEFAULT_LAYERS,
    *,
    spans: list[tuple[str, int, int]] | None = None,
) -> SvgDoc:
    label = f"{world.seed} star poster"
    doc = SvgDoc(opts.width, opts.height, label, _uid(world, opts))
    stamp = content_hash(world, opts)
    mark = fingerprint_hex(world, opts)
    doc.shared["stamp"] = stamp
    doc.shared["fingerprint"] = mark
    for layer in layers:
        if layer.applies(world):
            start = len(doc.body)
            layer.build(world, doc, opts)
            if spans is not None and start < len(doc.body):
                spans.append((layer.name, start, len(doc.body)))
    doc.metadata = {
        "generator": f"starweave {__version__}",
        "size": [opts.width, opts.height],
        "stars": opts.stars,
        "planets": opts.planets,
        "animated": doc.animated,
        "stamp": stamp,
        "world": world.summary(),
    }
    if opts.caption is not None:
        doc.metadata["caption"] = opts.caption
    if opts.stamp or opts.fingerprint:
        # Only when the glyph is painted — default posters stay byte-stable.
        doc.metadata["fingerprint"] = mark
    if opts.sector_stamp:
        # Opt-in. Default posters omit sector so pinned SVG bytes stay put.
        from .sector import sector_of

        sec = sector_of(world.seed)
        doc.metadata["sector"] = {
            "ra": sec["ra"],
            "dec": sec["dec"],
            "distance": sec["distance"],
        }
    return doc


def render_scene(
    world: World,
    opts: RenderOptions,
    layers: tuple[Layer, ...] = DEFAULT_LAYERS,
) -> str:
    return build_document(world, opts, layers).render()
