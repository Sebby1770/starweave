"""Metropolis, a harbour city under a banded sun.

Each plane uses the same projection and a private random stream. The skyline
and the water agree on a vanishing point even if the sun layer is omitted.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from random import Random

from .frontier import _gradient, _glow, _noise
from .layers import Fingerprint, Layer, Stamp
from .options import RenderOptions
from .palette import _lerp_hex as mix
from .svg import SvgDoc, esc, fmt
from .world import World

# Ink, deep sky, atmospheric haze, reflected light, sun.
COLORS = {
    "aurora": ("#050a22", "#142e64", "#7b62af", "#ff6557", "#ffef98"),
    "synthwave": ("#090721", "#201353", "#833fb1", "#ff2476", "#ffde64"),
    "ember": ("#10091d", "#35163c", "#8f364d", "#fc521c", "#ffee72"),
    "midnight": ("#03091b", "#0a1851", "#464a9d", "#6ca7ff", "#ffe2be"),
    "glacier": ("#020e21", "#073466", "#2486a4", "#47ddd7", "#ffeabb"),
    "solar": ("#150e27", "#332153", "#a54975", "#ff9336", "#fff095"),
    "rose": ("#14091f", "#40174e", "#a14987", "#ff6895", "#ffe7a6"),
    "gilded": ("#100d18", "#31223a", "#966350", "#ff9e26", "#fff9a3"),
    "noir": ("#050812", "#192030", "#687581", "#c5ced5", "#ffffff"),
    "colorblind": ("#081021", "#06336c", "#548bcc", "#e69f00", "#fff18a"),
    "verdant": ("#021318", "#063737", "#3f857a", "#8ddd75", "#fff5a1"),
}


@dataclass(frozen=True)
class View:
    width: int
    x: int
    y: int
    radius: int
    colors: tuple[str, ...]

    @classmethod
    def project(cls, world: World, opts: RenderOptions) -> View:
        # Limit building counts for extreme aspect ratios. At ordinary poster
        # sizes, a unit is 1/1000 of the canvas height in both directions.
        w = max(460, min(3000, round(opts.width * 1000 / opts.height)))
        rng = world.stream("metropolis.projection")
        x = round(w * rng.uniform(0.425, 0.575))
        r = round(min(1, w / 850) * rng.uniform(211, 264))
        y = round(510 - r * rng.uniform(0.2, 0.41))
        if world.blend:
            a, b, t = world.blend
            colors = tuple(mix(c, d, t) for c, d in zip(COLORS[a], COLORS[b]))
        else:
            colors = COLORS[world.palette.name]
        return cls(w, x, y, r, colors)

    def landmarks(self, world: World) -> tuple[int, int]:
        rng = world.stream("metro.landmarks")
        return round(self.x * rng.uniform(0.29, 0.49)), round(
            self.width - (self.width - self.x) * rng.uniform(0.29, 0.49)
        )

    def draw(self, doc: SvgDoc, name: str, parts: list[str]) -> None:
        doc.add(
            f'<svg data-layer="{name}" width="100%" height="100%" '
            f'viewBox="0 0 {self.width} 1000" preserveAspectRatio="none">'
            + "".join(parts)
            + "</svg>"
        )


def _vertical(doc: SvgDoc, name: str, *colors: str) -> str:
    stops = [
        (round(i / (len(colors) - 1), 3), color, 1) for i, color in enumerate(colors)
    ]
    return _gradient(doc, name, stops, 'x2="0" y2="1"')


class Sky(Layer):
    name = "background"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, deep, haze, glow, sun = v.colors
        sky = _gradient(
            doc,
            "dusk",
            [
                (0, ink, 1),
                (0.27, deep, 1),
                (0.47, haze, 1),
                (0.63, glow, 1),
                (0.71, sun, 1),
                (1, ink, 1),
            ],
            'x2="0" y2="1"',
        )
        parts = [f'<rect width="100%" height="100%" fill="{sky}"/>']
        rng = self.rng(world)
        # Horizontally sheared cirrus and scattered sunlit edges.
        for i, (color, f, y) in enumerate(
            ((haze, ".003 .014", 270), (glow, ".005 .037", 465))
        ):
            cloud = _noise(
                doc, f"mist{i}", rng.randrange(10_000), f, color, 4, -1.74, 4
            )
            mask = _glow(doc, f"mistFalloff{i}", sun)
            parts.append(
                f'<ellipse cx="{v.width // 2}" cy="{y}" rx="{v.width}" ry="235" '
                f'fill="{mask}" filter="{cloud}" opacity="{fmt(0.23 + world.turbulence * 0.44)}"/>'
            )
        for _ in range(42):
            x = rng.randrange(v.width)
            y = rng.randrange(240, 580)
            span = rng.randrange(12, 255)
            color = glow if y < 400 else sun
            parts.append(
                f'<path d="M{x} {y}l{span} 1 -{span * 2} {rng.randrange(1, 5)}Z" '
                f'fill="{color}" opacity="{fmt(rng.uniform(0.06, 0.24))}"/>'
            )
        v.draw(doc, self.name, parts)


class Stars(Layer):
    name = "stars"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        rng = self.rng(world)
        flares, points = [], [[] for _ in range(4)]
        # Batch distant stars into subpaths to keep even dense skies compact.
        for _ in range(opts.stars):
            x = rng.randrange(v.width)
            y = rng.randrange(550)
            k = rng.randrange(4)
            if rng.random() < 0.018:
                flares.append(f"M{x} {y}m0 -8l1 7 6 1-6 1-1 8-1-8-6-1 6-1Z")
            else:
                points[k].append(f"M{x} {y}h.2")
        parts = []
        for i, points_at_size in enumerate(points):
            pulse = ""
            if opts.animate:
                pulse = (
                    f'<animate attributeName="opacity" values=".25;.94;.25" '
                    f'dur="{5 + i}s" begin="-{i * 2}s" repeatCount="indefinite"/>'
                )
            parts.append(
                f'<path d="{"".join(points_at_size)}" stroke="#fff" stroke-linecap="round" '
                f'stroke-width="{1 + i * 0.32}" opacity="{fmt(0.23 + i * 0.18)}">{pulse}</path>'
            )
        parts.append(f'<path d="{"".join(flares)}" fill="{v.colors[-1]}"/>')
        v.draw(doc, self.name, parts)


class Planets(Layer):
    name = "planets"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, deep, haze, glow, sun = v.colors
        r = v.radius
        fire = _gradient(
            doc,
            "solar",
            [
                (0, mix(sun, "#ffffff", 0.43), 1),
                (0.37, sun, 1),
                (0.66, mix(sun, glow, 0.38), 1),
                (1, mix(glow, sun, 0.15), 1),
            ],
            'x2="0" y2="1"',
        )
        corona = _gradient(
            doc,
            "corona",
            [
                (0, deep, 0.38),
                (0.36, glow, 0.84),
                (0.415, glow, 0.81),
                (0.49, glow, 0.32),
                (0.68, glow, 0.11),
                (1, glow, 0),
            ],
        )
        # Visible strips are circular segments, so gaps reveal the sky below.
        half = fmt(math.sqrt(1 - 0.24**2) * r)
        strips = [f"M-{half} {fmt(-r * 0.24)}A{r} {r} 0 0 1 {half} {fmt(-r * 0.24)}Z"]
        for i in range(13):
            y0 = r * (1.24 * (i / 13) ** 1.18 - 0.24) + 0.5
            y1 = (
                r * (1.24 * ((i + 1) / 13) ** 1.18 - 0.24) - r * (i / 13) ** 1.1 * 0.094
            )
            x0 = math.sqrt(r * r - y0 * y0)
            x1 = math.sqrt(r * r - y1 * y1)
            strips.append(
                f"M{fmt(-x0)} {fmt(y0)}H{fmt(x0)}A{r} {r} 0 0 1 {fmt(x1)} {fmt(y1)}"
                f"H{fmt(-x1)}A{r} {r} 0 0 1 {fmt(-x0)} {fmt(y0)}Z"
            )
        parts = [
            f'<g transform="translate({v.x} {v.y})"><circle r="{fmt(r * 2.4)}" fill="{corona}"/>'
            f'<circle r="{fmt(r * 1.09)}" fill="none" stroke="{sun}" opacity=".24"/>'
            f'<circle r="{fmt(r * 1.13)}" fill="none" stroke="{sun}" opacity=".13"/>'
            f'<path fill="{fire}" d="{"".join(strips)}"/></g>'
        ]
        rng = self.rng(world)
        moons = []
        landmarks = v.landmarks(world)
        shade = _gradient(
            doc,
            "phase",
            [
                (0, ink, 1),
                (0.6, deep, 1),
                (0.86, haze, 1),
                (1, glow, 1),
            ],
            'cx=".34" cy=".28" r=".75"',
            radial=True,
        )
        for i in range(1, opts.planets):
            radius = max(2, round(rng.uniform(18, 40) / i**0.63))
            side = -1 if i % 2 else 1
            for _ in range(16):
                x = v.x + side * int(rng.uniform(0.24, 0.89) * min(v.x, v.width - v.x))
                y = rng.randrange(58, 204)
                if math.hypot(x - v.x, y - v.y) < r * 1.2 + radius:
                    continue
                if any(abs(x - mx) < radius + 14 for mx in landmarks):
                    continue
                if all(
                    math.hypot(x - mx, y - my) > radius + mr + 13
                    for mx, my, mr in moons
                ):
                    break
            moons.append((x, y, radius))
            parts.append(
                f'<g transform="translate({x} {y}) scale({-side} 1)">'
                f'<circle r="{radius}" fill="{shade}" stroke="{haze}"/>'
                f'<path d="M0 {radius}a{radius} {radius} 0 0 0 {radius} -{radius}" '
                f'fill="none" stroke="{sun}" stroke-width="1.5"/></g>'
            )
        v.draw(doc, self.name, parts)


def _windows(doc: SvgDoc, rng: Random, name: str, color: str, scale: float) -> str:
    """Tile a block of irregularly lit apartments across glass facades."""
    panes = []
    for y in range(0, 180, 6):
        power = rng.uniform(0.08, 0.78)
        for x in range(0, 114, 6):
            if rng.random() < power:
                panes.append(f"M{x} {y}h{rng.choice([2, 3, 4])}")
    doc.add_def(
        f'<pattern id="{doc.ref(name)}" patternUnits="userSpaceOnUse" width="114" height="180" '
        f'patternTransform="scale({scale})"><path d="{"".join(panes)}" '
        f'stroke="{color}" stroke-width="1.8"/></pattern>'
    )
    return doc.url(name)


def _district(rng: Random, v: View, pitch: int, floor: int, height: int) -> str:
    """Join distant roofs into one stepped silhouette with narrow antennas."""
    x = -20
    path = [f"M{x} {floor}"]
    while x < v.width + 30:
        gap = min(1, abs(x - v.x) / (v.width * 0.33))
        h = round(rng.uniform(0.28, 1) * height * (0.32 + gap * 0.68))
        w = rng.randint(pitch // 2, pitch * 2)
        path.append(f"V{floor - h}h{w // 2}")
        remaining = w - w // 2
        if rng.random() < 0.32:
            mast = rng.randrange(8, 73)
            path.append(f"v-{mast}h2v{mast}")
            remaining -= 2
        path.append(f"h{remaining}v{rng.randrange(3, 19)}")
        x += w
    return "".join(path) + f"V{floor}Z"


class Skyline(Layer):
    name = "skyline"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, deep, haze, glow, sun = v.colors
        lit = _windows(doc, world.stream("metro.avenues"), "avenues", sun, 0.72)
        parts = []
        waterline = 782
        for i, (pitch, floor, h, color) in enumerate(
            [
                (12, 665, 302, mix(haze, glow, 0.52)),
                (18, 714, 324, haze),
                (23, 752, 299, mix(haze, deep, 0.42)),
                (25, waterline, 188, deep),
            ]
        ):
            road = world.stream(f"metro.road{i}")
            outline = _district(
                road, v, round(pitch * (1.25 - world.density * 0.4)), floor, h
            )
            wash = _vertical(doc, f"alley{i}", color, mix(color, glow, 0.3))
            parts.append(f'<path d="{outline}" fill="{wash}"/>')
            if i > 0:
                parts.append(
                    f'<path d="{outline}" fill="{lit}" opacity="{fmt(0.22 * i * world.brightness)}"/>'
                )
        light = _glow(doc, "horizon", sun)
        parts.append(
            f'<ellipse cx="{v.x}" cy="682" rx="{v.radius * 2}" ry="317" fill="{light}" opacity=".54"/>'
        )
        # Horizontal shards mirror the setting sun and windows across the bay.
        sea = _vertical(doc, "water", mix(deep, haze, 0.5), deep, ink)
        parts.append(f'<path fill="{sea}" d="M0 {waterline}H{v.width}V1000H0Z"/>')
        parts.append(
            f'<ellipse cx="{v.x}" cy="{waterline}" rx="{v.radius}" ry="212" fill="{light}" opacity=".52"/>'
        )
        rng = self.rng(world)
        for i, color in enumerate([ink, haze, glow, sun]):
            shards = []
            for _ in range(280):
                y = rng.randrange(0, 218)
                x = round(rng.gauss(v.x, (v.width * 0.21 if i < 2 else 42 + y * 0.24)))
                width = round(rng.uniform(1, 18 + y * 0.21))
                shards.append(f"M{x} {waterline + y}h{width}")
            parts.append(
                f'<path d="{"".join(shards)}" stroke="{color}" stroke-width="1.6" opacity=".63"/>'
            )
        v.draw(doc, self.name, parts)


def _accent(haze: str) -> str:
    # Fade electric blue toward silver as the sky becomes monochrome.
    channels = [int(haze[i : i + 2], 16) for i in (1, 3, 5)]
    return mix("#e7f0ff", "#6beeff", min(1, (max(channels) - min(channels)) / 68))


def _building(
    rng: Random,
    width: int,
    height: int,
    color: str,
    side: str,
    glass: str,
    light: str,
    signal: str,
    landmark: str | None = None,
) -> str:
    """Build an inward-facing stepped tower in local roof coordinates."""
    w, h = width, height
    step = max(3, w // 8)
    edge = w - step
    # Offset side walls and thin edge lighting give each volume two faces.
    roof = rng.choice(
        [
            f"V{step * 3}H{step}V{step}H{step * 2}V0H{edge}",
            f"V{step * 2}L{edge} 0",
            f"V0H{edge}",
            f"V{step * 4}H{step * 3}V0H{edge}",
        ]
    )
    if landmark:
        roof = f"V{step * 3}H{step}V{step}H{step * 2}V0H{edge}"
    facade = f"M0 {h}{roof}V{step * 5}H{w}V{h}Z"
    parts = [
        f'<path d="{facade}" fill="{color}"/>',
        f'<path d="M{edge - step} 0h{step}v{step * 5}h{step}V{h}h-{step * 2}Z" fill="{side}"/>',
        f'<path d="M{edge} 0v{step * 5}h{step}V{h}" fill="none" stroke="{light}" opacity=".75"/>',
        f'<path d="M3 {step * 4}h{edge - step - 5}V{h}H3Z" fill="{glass}" opacity="{fmt(rng.uniform(0.48, 0.95))}"/>',
    ]
    # External ribs divide the facade into bays.
    ribs = "".join(f"M{x} {step * 4}V{h}" for x in range(step, edge - 1, step))
    parts.append(f'<path d="{ribs}" stroke="{color}" stroke-width="2"/>')
    for _ in range(rng.randint(2, 5)):
        y = rng.randint(step * 5, max(step * 6, h - 20))
        parts.append(
            f'<path fill="{color}" d="M-2 {y}h{w + 4}v{step}H-2Z"/>'
            f'<path stroke="{signal}" opacity=".83" d="M{edge - step} {y}h{step * 2}"/>'
        )
    if landmark:
        # Observation deck, illuminated belt and tapered transmitter.
        cx = round(w * 0.53)
        antenna = rng.randint(76, 151)
        parts.append(
            f'<path d="M{step * 3} 0v-22h{step}l{step // 2} -{antenna} {step // 2} {antenna}h{step}V0Z" fill="{color}"/>'
            f'<path d="M{cx} -8V-{antenna + 31}M{cx + step} 0v-61" stroke="{color}" stroke-width="2"/>'
            f'<circle cx="{cx}" cy="-{antenna + 31}" r="3" fill="{signal}"/>'
            f'<path d="M{step * 2} -2h{step * 5}M{edge} 0v{step * 5}" stroke="{light}" stroke-width="3"/>'
        )
        deck = rng.randrange(73, 136)
        lattice = "".join(f"M{w // 2 + j * 4} 20v{deck - 22}" for j in range(5))
        parts.append(f'<path d="{lattice}" stroke="{light}" opacity=".68"/>')
        if landmark == "deck":
            parts.append(
                f'<path d="M-19 {deck}h{w + 38}l-20 24H1Z" fill="{color}"/>'
                f'<ellipse cx="{w // 2}" cy="{deck}" rx="{w // 2 + 19}" ry="6" fill="{side}"/>'
                f'<path d="M-18 {deck + 2}q{w // 2 + 18} 10 {w + 36} 0" stroke="{signal}" stroke-width="3" fill="none"/>'
                f'<path d="M0 {deck + 20}h{w}" stroke="{light}" stroke-dasharray="4 2" stroke-width="3"/>'
            )
        else:
            parts.append(
                f'<path fill="none" stroke="{signal}" stroke-width="4" '
                f'd="M{step} {deck + 176}V{deck}l{step * 3} -{step * 3}v{step * 8}"/>'
            )
    else:
        mast = rng.randint(8, 76)
        parts.append(
            f'<path d="M{w // 2} {step * 2}V-{mast}" stroke="{color}" stroke-width="2"/>'
        )
        if rng.random() < 0.65:
            parts.append(
                f'<circle cx="{w // 2}" cy="-{mast}" r="1.8" fill="{signal}"/>'
            )
    if w > 28:
        x = edge + step // 2
        parts.append(
            f'<path stroke="{signal}" stroke-width="2.5" d="M{x} {step * 6}v{round(h * rng.uniform(0.15, 0.45))}"/>'
        )
        if rng.random() < 0.53:
            stripe = rng.randrange(step * 2, step * 4)
            parts.append(
                f'<path stroke="{light}" stroke-width="1.3" stroke-dasharray="3 4" '
                f'd="M{stripe} {step * 5}V{h - 12}M{stripe + 3} {step * 5}V{h - 12}"/>'
            )
    return "".join(parts)


class Towers(Layer):
    name = "towers"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, deep, haze, glow, sun = v.colors
        neon = _accent(haze)
        parts = []
        deck = world.stream("metro.deck").choice([-1, 1])
        left, right = v.landmarks(world)
        for i, (color, light, scale) in enumerate(
            [
                (mix(deep, haze, 0.26), sun, 0.87),
                (ink, neon, 1.12),
            ]
        ):
            rng = world.stream(f"metro.towers{i}")
            front = _vertical(doc, f"tower{i}", color, mix(color, haze, 0.33), color)
            glass = _windows(
                doc, world.stream(f"metro.panes{i}"), f"rooms{i}", light, scale
            )
            side = mix(color, glow, 0.33)
            for sign, span in ((1, v.x), (-1, v.width - v.x)):
                origin = 0 if sign == 1 else v.width
                parts.append(f'<g transform="translate({origin} 0) scale({sign} 1)">')
                unit = min(1, span / 550)
                edge = span * (0.88 - i * 0.14)
                x = -30
                while x < edge:
                    width = max(19, round(rng.uniform(34, 95) * unit))
                    floor = 785 + i * 42 + rng.randrange(13)
                    depth = max(0, 1 - x / edge)
                    height = round(rng.uniform(126, 224) + depth * rng.uniform(55, 336))
                    if i and 0.24 < x / span < 0.48:
                        height = round(height * 0.58)
                    signal = rng.choice([glow, sun, neon])
                    body = _building(
                        rng, width, height, front, side, glass, light, signal
                    )
                    parts.append(
                        f'<g transform="translate({x} {floor - height})">{body}</g>'
                    )
                    x += width + rng.randint(-8, 14)
                if i == 0:
                    # The landmark rises out of the middle distance.
                    width = max(43, round(rng.uniform(72, 126) * unit))
                    x = (left if sign == 1 else v.width - right) - width // 2
                    floor = 789
                    peak = rng.randrange(204, 342)
                    body = _building(
                        rng,
                        width,
                        floor - peak,
                        deep,
                        mix(deep, glow, 0.44),
                        glass,
                        sun,
                        rng.choice([neon, glow]),
                        landmark="deck" if sign == deck else "fin",
                    )
                    parts.append(f'<g transform="translate({x} {peak})">{body}</g>')
                parts.append("</g>")
        v.draw(doc, self.name, parts)


class Transit(Layer):
    name = "transit"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, deep, _, glow, sun = v.colors
        rng = self.rng(world)
        parts = []
        # Passenger skiffs against the light, with a tapering ion wake.
        count = rng.randint(3, 6)
        for index in range(count):
            x = round(rng.uniform(0.28, 0.77) * v.width)
            y = round(190 + (index + rng.uniform(0.14, 0.85)) * 355 / count)
            size = fmt(rng.uniform(0.24, 0.83) * min(1, v.width / 765))
            direction = rng.choice([-1, 1])
            motion = ""
            if opts.animate:
                motion = (
                    f'<animateTransform attributeName="transform" type="translate" '
                    f'values="-{v.width} 0;{v.width} 0" dur="{22 + index * 3}s" '
                    f'begin="-{fmt((22 + index * 3) / 2)}s" repeatCount="indefinite"/>'
                )
            # Cinema extracts each vehicle as a small sprite. The bounds
            # and horizontal velocity are in the same units as the viewBox.
            left = x - (210 if direction == 1 else 56)
            speed = fmt(direction * 2 * v.width / (22 + index * 3))
            parts.append(
                f'<g data-travel="{left} {y - 20} 266 50 {speed}" '
                f'transform="translate({x} {y}) scale({direction} 1)"><g>{motion}'
                f'<g transform="scale({size}) rotate(-5)">'
                f'<path d="M-240 2L0 0V3Z" fill="{sun}" opacity=".6"/>'
                f'<path d="M0 0l-4-8 14 7h17l10-5h12l15 6-14 4H0Z" fill="{ink}"/>'
                f'<path stroke="{glow}" stroke-width="3" d="M-6 1H6"/>'
                f'<path stroke="{sun}" stroke-width="2" d="M39 -3h12"/></g></g></g>'
            )
        # Elevated railway with pylons and alternating braces.
        width = v.width
        level = rng.randrange(712, 745)
        parts.append(f'<g transform="translate(0 {level})">')
        span = min(260, v.width // 3)
        # Centre a clear span under the sun.
        first_pier = (v.x - span // 2) % span - span
        for x in range(first_pier, width + span, span):
            parts.append(
                f'<path fill="{ink}" d="M{x - 45} 10h90l-31 27v53h-28V37ZM{x - 23} 83h46v9h-46Z"/>'
                f'<path fill="{deep}" d="M{x} 25h18l-8 15v44H{x}Z"/>'
            )
        braces = "".join(f"M{x} 4l12 12 12 -12" for x in range(-10, width, 24))
        parts.append(
            f'<path stroke="{ink}" stroke-width="3" fill="none" d="{braces}"/>'
            f'<path stroke="{ink}" stroke-width="7" d="M0 2H{width}M0 16H{width}"/>'
            f'<path stroke="{glow}" stroke-width="2" d="M0 0H{width}"/>'
        )
        length = min(405, round(width * 0.37))
        x = round(v.x + rng.uniform(0.06, 0.79) * length)
        animation = ""
        if opts.animate:
            animation = (
                f'<animateTransform attributeName="transform" type="translate" '
                f'from="-{x + 50} 0" to="{width + length - x + 20} 0" '
                f'begin="-{fmt(14 * (x + 50) / (width + length + 70))}s" dur="14s" repeatCount="indefinite"/>'
            )
        speed = fmt((width + length + 70) / 14)
        parts.append(
            f'</g><g data-travel="{x - length - 17} {level - 27} {length + 86} 30 {speed}" '
            f'transform="translate({x} {level})"><g>{animation}'
            f'<path fill="{deep}" stroke="{glow}" d="M0 -21h-{length}l-12 17H43Q29 -21 0 -21Z"/>'
            f'<path fill="{sun}" d="M0 -17h-{length}v6H21Q13 -17 0 -17Z"/>'
            f'<path stroke="{ink}" stroke-dasharray="2 9" stroke-width="8" d="M0 -14h-{length}"/>'
            f'<path stroke="{ink}" stroke-dasharray="5 72" stroke-width="17" d="M0 -13h-{length}"/>'
            f'<path stroke="{glow}" stroke-width="2" d="M-6 -6h-{length}"/>'
            f'<path stroke="{sun}" stroke-width="2" d="M33 -7h32"/></g></g>'
        )
        v.draw(doc, self.name, parts)


def _quay(rng: Random, v: View, span: int, glass: str, crane: bool) -> str:
    """Pier buildings, loading gantry and cable masts, facing the harbour."""
    ink, deep, haze, glow, sun = v.colors
    signal = rng.choice([sun, glow, _accent(haze)])
    width = round(span * rng.uniform(0.18, 0.32))
    roof = rng.randint(578, 759)
    reach = round(span * rng.uniform(0.58, 0.80))
    wharf = rng.randint(871, 935)
    parts = [
        f'<path d="M0 {roof}H{width}V1000H0Z"/>',
        f'<path d="M0 {roof + 4}H{width}" stroke="{glow}" stroke-width="3"/>',
        f'<path d="M0 {roof + 28}H{width - 9}V1000H0Z" fill="{glass}" opacity=".57"/>',
    ]
    for _ in range(4):
        dx = rng.randrange(width)
        peak = roof - rng.randint(38, 184)
        parts.append(
            f'<path d="M{dx} {roof}V{peak}" stroke="{ink}" stroke-width="4"/>'
            f'<circle cx="{dx}" cy="{peak}" r="2" fill="{glow}"/>'
            f'<path d="M{dx} {peak + 12}Q0 {peak + 110} -44 {peak}" stroke="{ink}" stroke-width="2" fill="none"/>'
        )
    for _ in range(14):
        x = rng.randrange(width)
        h = rng.randrange(4, 27)
        parts.append(f'<path d="M{x} {roof}v-{h}h{rng.randrange(4, 32)}v{h}Z"/>')
    # Neon and maintenance rails on the waterfront facade.
    parts.append(
        f'<path d="M{width - 10} {roof + 24}v141h21V{roof + 24}Z" stroke="{deep}" stroke-width="4"/>'
        f'<path stroke="{signal}" stroke-width="7" stroke-dasharray="10 6" '
        f'd="M{width} {roof + 33}v120"/>'
        f'<path stroke="{deep}" stroke-width="6" d="M0 {roof + 19}H{width - 12}M0 {roof + 142}H{width - 12}"/>'
    )
    x = 0
    while x < reach:
        size = rng.randint(29, 93)
        top = wharf - rng.randint(6, 77)
        parts.append(
            f'<path d="M{x} {top}h{size}V1000H{x}Z"/>'
            f'<path d="M{x} {top}h{size}" stroke="{haze}" stroke-width="2"/>'
            f'<path d="M{x + 5} {top + 7}h{size - 10}" stroke="{signal}" stroke-width="3" stroke-dasharray="6 3"/>'
            f'<path d="M{x + 3} {top + 23}h{size - 7}V1000H{x + 3}Z" fill="{glass}" opacity=".42"/>'
        )
        x += size
    # A close silhouette with a receding safety barrier and apron lights.
    parts.append(
        f'<path d="M0 956L{reach} {wharf}v13L{reach // 3} 1000H0Z"/>'
        f'<path d="M0 955L{reach} {wharf}" stroke="{deep}" stroke-width="8"/>'
        f'<path d="M0 951L{reach} {wharf - 4}" stroke="{glow}" stroke-width="2"/>'
        f'<path d="M0 951L{reach} {wharf - 4}" stroke="{signal}" stroke-width="3" stroke-dasharray="3 46"/>'
    )
    if crane:
        x = round(reach * 0.76)
        y = wharf - rng.randint(66, 94)
        size = round(min(1, span / 510), 2)
        leg = math.ceil((wharf - y) / size)
        parts.append(
            f'<g transform="translate({x} {y}) scale({size})">'
            f'<path d="M-5 0h11l11 {leg}h-32ZM-61 -7H92V2H-61ZM-57 -1h21v14h-21ZM-16 -16h24v29h-24Z"/>'
            f'<path d="M-60 -6L0 -43 90 -7M0 -43V0M76 0v39l4 6h-7" fill="none" stroke="{ink}" stroke-width="2"/>'
            f'<path d="M-14 -12h11v6h-11Z" fill="{sun}"/><circle cy="-43" r="2.8" fill="{glow}"/></g>'
        )
    return "".join(parts)


class Foreground(Layer):
    name = "foreground"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        v = View.project(world, opts)
        ink, _, haze, _, _ = v.colors
        rng = self.rng(world)
        glass = _windows(doc, world.stream("metro.docks"), "warehouse", haze, 2)
        crane = rng.choice([-1, 1])
        parts = []
        for sign, span in ((1, v.x), (-1, v.width - v.x)):
            origin = 0 if sign == 1 else v.width
            parts.append(
                f'<g transform="translate({origin} 0) scale({sign} 1)" fill="{ink}">'
                + _quay(rng, v, span, glass, sign == crane)
                + "</g>"
            )
        v.draw(doc, self.name, parts)


class Lettering(Layer):
    name = "title"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        if not opts.show_title:
            return
        title = (opts.title if opts.title is not None else world.seed)[:70].upper()
        caption = (opts.caption if opts.caption is not None else world.name)[:80]
        ink, _, _, _, sun = View.project(world, opts).colors
        fade = _gradient(doc, "caption", [(0, ink, 0), (1, ink, 0.94)], 'x2="0" y2="1"')
        x = fmt(opts.width * 0.045)
        size = min(opts.height * 0.059, opts.width * 0.82 / max(11, len(title)))
        small = min(opts.height * 0.017, opts.width * 0.82 / max(24, len(caption)))
        doc.add(
            f'<g data-layer="title" font-family="Helvetica,Arial,sans-serif">'
            f'<rect width="100%" height="22%" y="78%" fill="{fade}"/>'
            f'<text x="{x}" y="92%" font-weight="700" font-size="{fmt(size)}" '
            f'letter-spacing=".1em" fill="#fff">{esc(title)}</text>'
            f'<text x="{x}" y="96%" font-size="{fmt(small)}" letter-spacing=".23em" '
            f'fill="{sun}">{esc(caption)}</text></g>'
        )


METROPOLIS_LAYERS: tuple[Layer, ...] = (
    Sky(),
    Stars(),
    Planets(),
    Skyline(),
    Towers(),
    Transit(),
    Foreground(),
    Lettering(),
    Stamp(),
    Fingerprint(),
)
