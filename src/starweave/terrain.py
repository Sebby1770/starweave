"""A mountain landscape cut from overlapping, independently seeded ridgelines."""

from __future__ import annotations

from math import sin
from random import Random

from .options import RenderOptions
from .palette import _lerp_hex
from .svg import SvgDoc
from .world import World

# Integer coordinates keep paths compact. Layout is invariant under uniform resizing.
_HEIGHT = 2400
_Point = tuple[int, int]


def _path(points: list[_Point]) -> str:
    return "M" + " ".join(f"{x} {y}" for x, y in points) + "Z"


def _profile(rng: Random, width: int, valley: int, level: int) -> list[_Point]:
    """Displace each interval recursively, leaving a pass above the river."""
    # Altitudes in SVG space (positive downwards). Nearer ranges frame the valley.
    edge, floor, roughness = (
        (1770, 1950, 55),
        (1750, 1995, 88),
        (1830, 2045, 105),
        (1860, 2115, 59),
        (1870, 2135, 45),
        (1995, 2450, 32),
    )[level]
    n = min(28, round(width / 165))
    left = rng.randint(1, max(1, n // 6))
    right = n - rng.randint(1, max(1, n // 5))
    peaks = []
    for i in range(n + 1):
        x = round(i * width / n)
        distance = abs(x - valley) / (valley if x < valley else width - valley)
        weight = min(1.0, distance * 1.15)
        elevation = edge + rng.uniform(-roughness, roughness)
        if level == 2 and i in (left, right):
            elevation = rng.uniform(1510, 1620)
        if level in (3, 4):
            weight = min(1.0, weight ** (0.71 if (level == 3) == (x < valley) else 1.8))
        peaks.append((x, round(floor + weight * (elevation - floor))))
    # The central mountains use twice as many samples for the snow line.
    for depth in range(5 if level == 2 else 4):
        refined = []
        for (x0, y0), (x1, y1) in zip(peaks, peaks[1:]):
            x = round((x0 + x1) / 2)
            amplitude = (
                roughness * (0.56**depth) * 0.72 * min(1, 0.25 + abs(x - valley) / width * 3)
            )
            refined.extend(
                [(x0, y0), (x, round((y0 + y1) / 2 + rng.uniform(-amplitude, amplitude)))]
            )
        peaks = [*refined, peaks[-1]]
    return peaks


def _engrave(rng: Random, ridge: list[_Point], valley: int, light: str, shadow: str) -> str:
    """Cut glints from sun-facing rock down to a jagged snow line."""
    cuts: list[list[str]] = [[] for _ in range(5)]
    i = 0
    while i < len(ridge) - 1:
        end = min(i + rng.randint(3, 12), len(ridge) - 1)
        x0, y0 = ridge[i]
        x1, y1 = ridge[end]
        side = 1 if x0 < valley else -1
        exposure = side * (y1 - y0) / (x1 - x0)
        depth = rng.uniform(38, 160) * (0.6 + min(abs(exposure), 0.8))
        slope = rng.uniform(-0.67, 0.4) * side
        # Break the lower edge into streaks, preserving their prevailing direction.
        fan = ridge[i : end + 1]
        fringe = []
        for x, y in reversed(fan):
            dy = round(depth * rng.uniform(0.08, 0.81))
            dx = round(slope * dy)
            fringe.append((x + dx - side * dy // 5, y + dy))
        tone = sum(exposure > threshold for threshold in (-0.7, 0, 0.36))
        cuts[tone].append(_path(fan + fringe))
        if tone >= 2:
            lace = []
            for x, y in reversed(fan):
                dy = round(depth * rng.uniform(0.0, 0.3))
                dx = round(slope * dy)
                lace.append((x + dx - side * dy // 4, y + dy))
            cuts[4].append(_path(fan + lace))
        i = end
    opacities = (0.57, 0.22, 0.17, 0.34, 0.5)
    return "".join(
        f'<path fill="{shadow if i < 2 else light}" opacity="{opacities[i]}" d="{"".join(paths)}"/>'
        for i, paths in enumerate(cuts)
        if paths
    )


def _river(world: World, doc: SvgDoc, width: int, valley: int, colors: tuple[str, ...]) -> None:
    """Reflect horizontal slivers of sky, growing broader toward the viewer."""
    _, blue, violet, rose, sun = colors
    rng = world.stream("terrain/river")
    doc.add_def(
        f'<linearGradient id="{doc.ref("water")}" x2="0" y2="1">'
        f'<stop stop-color="{sun}"/><stop offset=".19" stop-color="{rose}"/>'
        f'<stop offset=".65" stop-color="{violet}"/><stop offset="1" stop-color="{blue}"/>'
        "</linearGradient>"
    )
    left, right, ripples = [], [], []
    start = 2115
    speed = rng.uniform(10, 14)
    phase = rng.uniform(-0.6, 0.6)
    direction = rng.choice([-1, 1])
    for y in range(start, _HEIGHT + 2, 2):
        t = (y - start) / (_HEIGHT - start)
        radius = width * (0.0003 + (t**1.65) * 0.068)
        x = valley + direction * width * t * 0.097 * sin(speed * t**0.45 + phase)
        left.append((round(x - radius * rng.uniform(0.85, 1.1)), y))
        right.append((round(x + radius * rng.uniform(0.85, 1.1)), y))
        center = round(x + radius * rng.uniform(-0.73, 0.73))
        half = round(radius * rng.uniform(0.025, 0.32))
        ripples.append(f"M{center - half} {y}l{2 * half} 1h{-2 * half}Z")
    banks = _path(left + right[::-1])
    doc.add(
        f'<path fill="none" stroke="{violet}" stroke-width="10" '
        f'stroke-linejoin="round" opacity=".48" d="{banks}"/>'
    )
    doc.add(f'<path fill="{doc.url("water")}" d="{banks}"/>')
    doc.add(f'<path fill="{sun}" opacity=".42" d="{"".join(ripples)}"/>')


def _grove(doc: SvgDoc, rng: Random, ridge: list[_Point], level: int) -> None:
    """Stands of evergreens on the two closest silhouettes."""
    if level == 4:
        pines = "".join(f"M{x - 5} {y + 6}l5 -{rng.randint(6, 18)} 5 18Z" for x, y in ridge)
        doc.add(f'<path d="{pines}"/>')
        return

    # Reuse a small set of conifer silhouettes with staggered branches.
    for tree in range(3):
        sides = []
        for side in (-1, 1):
            points = []
            for height in range(84, 4, -6):
                spread = 3 + (95 - height) // 6
                points.append(
                    (side * rng.randint(spread - 2, spread), -height + rng.randint(-2, 2))
                )
                points.append((side * (spread // 2), -height - rng.randint(0, 6)))
            sides.append(points)
        trunk = [(-2, -10), (-2, 8), (2, 8), (2, -10)]
        pine = _path([(0, -100), *sides[0], *trunk, *reversed(sides[1])])
        doc.add_def(f'<path id="{doc.ref(f"fir{tree}")}" d="{pine}"/>')
    for x, y in ridge:
        if y > _HEIGHT or rng.random() < 0.22:
            continue
        size = rng.uniform(0.17, 1) * (0.71 + 0.33 * sin(x / 125))
        species = doc.ref(f"fir{rng.randrange(3)}")
        doc.add(f'<use href="#{species}" transform="translate({x} {y}) scale({size:.2f})"/>')


def draw_terrain(world: World, doc: SvgDoc, opts: RenderOptions, colors: tuple[str, ...]) -> None:
    """Paint six ridges into the bottom third of the scene.

    Colors are ordered from the ink of the nearest trees to the sunlit haze.
    Limit the geometry budget for panoramas, and keep enough samples to shape
    a river even on narrow portrait canvases.
    """
    ink, blue, violet, rose, sun = colors
    width = round(_HEIGHT * max(0.65, min(2.2, opts.width / opts.height)))
    valley = round(width * world.stream("terrain").uniform(0.43, 0.57))
    doc.add(
        f'<g data-layer="horizon" transform="scale({opts.width / width:.9f} {opts.height / _HEIGHT:.9f})">'
    )
    shades = [
        (_lerp_hex(violet, rose, 0.63), _lerp_hex(rose, sun, 0.65)),
        (_lerp_hex(violet, rose, 0.23), rose),
        (_lerp_hex(blue, ink, 0.55), _lerp_hex(violet, rose, 0.67)),
        (_lerp_hex(blue, violet, 0.31), _lerp_hex(violet, rose, 0.32)),
        (blue, blue),
        (ink, ink),
    ]
    for index, (top, bottom) in enumerate(shades):
        rng = world.stream(f"terrain/{index}")
        if index == 5:
            doc.add_def(
                f'<radialGradient id="{doc.ref("mist")}">'
                f'<stop stop-color="{sun}" stop-opacity=".85"/><stop offset=".37" stop-color="{rose}" stop-opacity=".47"/>'
                f'<stop offset="1" stop-color="{rose}" stop-opacity="0"/>'
                "</radialGradient>"
            )
            doc.add(
                f'<ellipse cx="{valley}" cy="2080" rx="{round(width * 0.43)}" ry="450" fill="{doc.url("mist")}"/>'
            )
        ridge = _profile(rng, width, valley, index)
        name = f"ridge-{index}"
        path = _path([*ridge, (width, _HEIGHT), (0, _HEIGHT)])
        if index >= 4:
            doc.add(f'<g fill="{top}"><path d="{path}"/>')
            _grove(doc, rng, ridge, index)
            doc.add("</g>")
            if index == 4:
                _river(world, doc, width, valley, colors)
            continue
        doc.add_def(
            f'<linearGradient id="{doc.ref(name)}" x2="0" y2="1">'
            f'<stop stop-color="{top}"/><stop offset=".72" stop-color="{bottom}"/>'
            "</linearGradient>"
        )
        doc.add(f'<path fill="{doc.url(name)}" d="{path}"/>')
        if index in (1, 2):
            doc.add_def(f'<clipPath id="{doc.ref(name + "-clip")}"><path d="{path}"/></clipPath>')
            doc.add(f'<g clip-path="{doc.url(name + "-clip")}">')
            doc.add(
                _engrave(rng, ridge, valley, _lerp_hex(sun, rose, 0.28), _lerp_hex(top, ink, 0.36))
            )
            doc.add("</g>")
    doc.add("</g>")
