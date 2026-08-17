"""Seed atlas — a catalogue of worlds (name, features, constellation, epigraph)."""

from __future__ import annotations

from .layers import constellation_catalog_name
from .world import World


def atlas_entry(seed: str, palette: str = "aurora", variant: int = 0) -> dict[str, object]:
    """One atlas row for ``seed``."""

    world = World.from_seed(seed, palette, variant)
    return {
        "seed": world.seed,
        "world_name": world.name,
        "features": [k for k, v in world.features.items() if v],
        "constellation_name": constellation_catalog_name(world),
        "epigraph": world.epigraph,
        "palette": world.palette.name,
        "variant": world.variant,
    }


def build_atlas(
    seeds: list[str],
    *,
    palette: str = "aurora",
    variant: int = 0,
) -> list[dict[str, object]]:
    """Catalogue every seed: world name, features, constellation, epigraph."""

    if not seeds:
        raise ValueError("atlas requires at least one seed")
    return [atlas_entry(seed, palette=palette, variant=variant) for seed in seeds]
