"""Render options shared between the scene and its layers."""

from __future__ import annotations

from dataclasses import dataclass

DEFAULT_WIDTH = 1440
DEFAULT_HEIGHT = 900
DEFAULT_STARS = 300
DEFAULT_PLANETS = 4
DEFAULT_PRINT_DPI = 96

#: Named desktop wallpaper size presets (WxH). Independent of print presets.
WALLPAPER_PRESETS: dict[str, tuple[int, int]] = {
    "desktop": (1920, 1080),
    "1080p": (1920, 1080),
    "1440p": (2560, 1440),
    "4k": (3840, 2160),
}

#: Print page sizes as ``(width, height, unit)`` where unit is ``mm`` or ``in``.
#: Converted to pixels via :func:`parse_print` at 96 or 300 dpi (default 96).
PRINT_PRESETS: dict[str, tuple[float, float, str]] = {
    "a4": (210.0, 297.0, "mm"),
    "a3": (297.0, 420.0, "mm"),
    "letter": (8.5, 11.0, "in"),
    "tabloid": (11.0, 17.0, "in"),
    "poster-18x24": (18.0, 24.0, "in"),
}

MM_PER_INCH = 25.4


def parse_wallpaper(spec: str) -> tuple[int, int]:
    """Parse a wallpaper size: preset name (``desktop``, ``1080p``, …) or ``WxH``."""

    key = spec.strip().lower()
    if key in WALLPAPER_PRESETS:
        return WALLPAPER_PRESETS[key]
    if "x" in key:
        left, _, right = key.partition("x")
        try:
            width = int(left)
            height = int(right)
        except ValueError as exc:
            raise ValueError(
                f"invalid wallpaper size {spec!r}; use WxH or one of: "
                + ", ".join(sorted(WALLPAPER_PRESETS))
            ) from exc
        if width <= 0 or height <= 0:
            raise ValueError("wallpaper width and height must be greater than zero")
        return width, height
    raise ValueError(
        f"unknown wallpaper preset {spec!r}; use WxH or one of: "
        + ", ".join(sorted(WALLPAPER_PRESETS))
    )


def mm_to_px(mm: float, dpi: int = DEFAULT_PRINT_DPI) -> int:
    """Convert millimetres to CSS/print pixels at ``dpi``."""

    return round(mm / MM_PER_INCH * dpi)


def inch_to_px(inches: float, dpi: int = DEFAULT_PRINT_DPI) -> int:
    """Convert inches to CSS/print pixels at ``dpi``."""

    return round(inches * dpi)


LANDSCAPE_SUFFIX = "-landscape"


def print_preset_names() -> list[str]:
    """Portrait preset names plus their ``*-landscape`` twins (swapped w/h)."""

    names: list[str] = []
    for key in sorted(PRINT_PRESETS):
        names.append(key)
        names.append(f"{key}{LANDSCAPE_SUFFIX}")
    return names


def parse_print(spec: str, dpi: int = DEFAULT_PRINT_DPI) -> tuple[int, int]:
    """Parse a print preset (``a4``, ``letter``, ``a4-landscape``, …) into pixels.

    Physical sizes are converted at ``dpi`` (96 by default, or 300 for print).
    A ``-landscape`` suffix swaps width and height of the portrait preset.
    Wallpaper presets are intentionally not accepted here.
    """

    if dpi <= 0:
        raise ValueError("dpi must be greater than zero")
    key = spec.strip().lower()
    landscape = False
    if key.endswith(LANDSCAPE_SUFFIX):
        landscape = True
        key = key[: -len(LANDSCAPE_SUFFIX)]
    if key not in PRINT_PRESETS:
        raise ValueError(
            f"unknown print preset {spec!r}; choose from: "
            + ", ".join(print_preset_names())
        )
    width, height, unit = PRINT_PRESETS[key]
    if unit == "mm":
        px_w, px_h = mm_to_px(width, dpi), mm_to_px(height, dpi)
    elif unit == "in":
        px_w, px_h = inch_to_px(width, dpi), inch_to_px(height, dpi)
    else:
        raise ValueError(f"unknown print unit {unit!r} for preset {key!r}")
    if landscape:
        return px_h, px_w
    return px_w, px_h


@dataclass(frozen=True)
class RenderOptions:
    width: int = DEFAULT_WIDTH
    height: int = DEFAULT_HEIGHT
    stars: int = DEFAULT_STARS
    planets: int = DEFAULT_PLANETS
    title: str | None = None
    show_title: bool = True
    animate: bool = False
    #: When true, draw a corner micro-label with a short content hash.
    stamp: bool = False
    #: When true, draw the content-hash fingerprint glyph. Also implied by
    #: ``stamp`` so ``--stamp`` and ``--fingerprint`` both mark the poster.
    fingerprint: bool = False
    #: Caption override drawn as a faint line under the title. ``None`` uses
    #: the world's deterministic epigraph.
    caption: str | None = None
    #: When true, embed sector ra/dec/distance in SVG metadata. Default false
    #: so pinned posters stay byte-stable (coordinates do not change pixels).
    sector_stamp: bool = False
