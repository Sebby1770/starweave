"""Starweave — deterministic generative SVG space posters.

A seed phrase expands into a :class:`~starweave.world.World`, which a stack of
:mod:`~starweave.layers` paints onto an :class:`~starweave.svg.SvgDoc`.
"""

__version__ = "2.0.0"

from .catalogue import catalogue_html, recent, record_render
from .film import normalize_project, render_film
from .survey import render_survey
from .voyager import query_voyager, render_voyager
from .noise import value_noise
from .observatory import render_system, light_curve
from .orrery import normalize_system
from .orbit import normalize_orbit, render_orbit
from .options import RenderOptions, parse_print, parse_wallpaper
from .recipe import normalize_recipe, recipe_from_svg, render_recipe, style_layers, verify_svg
from .render import render_poster
from .scene import build_document, content_hash, fingerprint_hex, render_scene
from .sector import neighbors, sector_of
from .themes import THEMES, apply_theme, get_theme
from .world import World, diff_worlds, format_diff
from .zine import render_zine

__all__ = [
    "render_poster",
    "render_survey",
    "render_voyager",
    "query_voyager",
    "normalize_system",
    "render_system",
    "light_curve",
    "normalize_orbit",
    "render_orbit",
    "normalize_project",
    "render_film",
    "recipe_from_svg",
    "render_recipe",
    "verify_svg",
    "normalize_recipe",
    "style_layers",
    "render_scene",
    "build_document",
    "content_hash",
    "World",
    "RenderOptions",
    "parse_wallpaper",
    "parse_print",
    "fingerprint_hex",
    "diff_worlds",
    "format_diff",
    "THEMES",
    "get_theme",
    "apply_theme",
    "value_noise",
    "sector_of",
    "neighbors",
    "render_zine",
    "record_render",
    "recent",
    "catalogue_html",
    "__version__",
]
