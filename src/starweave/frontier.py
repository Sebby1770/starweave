"""Frontier, a print-inspired landscape renderer.

The sky is 1,000 units tall. Bodies are drawn in their own coordinate frames
with a radius of 100. Only the final transforms depend on the target size.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .layers import Fingerprint, Layer, Stamp
from .options import RenderOptions
from .palette import _lerp_hex
from .svg import SvgDoc, esc, fmt
from .world import World

# Ink, deep sky, far mountains, reflected light, sun.
COLORS = {
    "aurora": ("#060c20", "#103356", "#467596", "#fc8169", "#ffedb9"),
    "midnight": ("#06071b", "#132357", "#5155ac", "#81b3ff", "#fff8da"),
    "synthwave": ("#120927", "#391963", "#8152be", "#ff66a0", "#ffd5a5"),
    "ember": ("#140b1b", "#431929", "#a13a3f", "#ff672e", "#ffe58a"),
    "glacier": ("#030f1e", "#0a3050", "#287b97", "#5ce3d3", "#f0ffda"),
    "rose": ("#180d25", "#442040", "#9c4d72", "#ff869e", "#ffe0bf"),
    "solar": ("#130c28", "#442555", "#ba5966", "#ffad43", "#fff6c6"),
    "noir": ("#080a10", "#242735", "#606573", "#bfc2c5", "#ffffff"),
    "gilded": ("#120d17", "#422936", "#996350", "#ffb454", "#fff6da"),
    "verdant": ("#041218", "#063932", "#448270", "#a1da85", "#fcffbf"),
    "colorblind": ("#07152a", "#153759", "#56b4e9", "#e69f00", "#f0e442"),
}


def _colors(world: World) -> tuple[str, ...]:
    name = world.palette.name
    if world.blend is not None:
        a, b, t = world.blend
        return tuple(_lerp_hex(x, y, t) for x, y in zip(COLORS[a], COLORS[b]))
    return COLORS[name]


def _gradient(
    doc: SvgDoc,
    name: str,
    stops: list[tuple[float, str, float]],
    direction: str = "",
    *,
    radial: bool = False,
) -> str:
    tag = "radialGradient" if radial or not direction else "linearGradient"
    body = "".join(
        f'<stop offset="{offset}" stop-color="{color}" stop-opacity="{alpha}"/>'
        for offset, color, alpha in stops
    )
    doc.add_def(f'<{tag} id="{doc.ref(name)}" {direction}>{body}</{tag}>')
    return doc.url(name)


def _glow(doc: SvgDoc, name: str, color: str) -> str:
    return _gradient(doc, name, [(0, color, 1), (0.43, color, 0.44), (1, color, 0)])


def _sky(doc: SvgDoc, opts: RenderOptions, name: str, body: str) -> None:
    width = 1000 * opts.width / opts.height
    doc.add(
        f'<svg data-layer="{name}" width="100%" height="100%" '
        f'viewBox="0 0 {fmt(width)} 1000" preserveAspectRatio="none">{body}</svg>'
    )


class Sky(Layer):
    name = "background"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        ink, deep, haze, glow, sun = _colors(world)
        tint = _lerp_hex(haze, glow, 0.56)
        sky = _gradient(
            doc,
            "twilight",
            [
                (0, ink, 1),
                (0.38, deep, 1),
                (0.62, haze, 1),
                (0.73, tint, 1),
                (0.81, glow, 1),
                (0.88, sun, 1),
                (1, glow, 1),
            ],
            'x1="0" x2="0" y2="1"',
        )
        w = 1000 * opts.width / opts.height
        center = w * self.rng(world).uniform(0.36, 0.64)
        light = _glow(doc, "sunrise", sun)
        _sky(
            doc,
            opts,
            self.name,
            f'<rect width="100%" height="100%" fill="{sky}"/>'
            f'<ellipse cx="{fmt(center)}" cy="840" rx="{fmt(w * 0.55)}" ry="216" fill="{light}"/>',
        )


def _noise(
    doc: SvgDoc,
    name: str,
    seed: int,
    frequency: str,
    color: str,
    amplitude: float,
    bias: float,
    octaves: int,
) -> str:
    """Map one noise channel to opacity, leaving the other channels out of the colour."""
    red, green, blue = (int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    doc.add_def(
        f'<filter id="{doc.ref(name)}" x="0" y="0" width="100%" height="100%" '
        'color-interpolation-filters="sRGB">'
        f'<feTurbulence type="fractalNoise" seed="{seed}" baseFrequency="{frequency}" '
        f'numOctaves="{octaves}"/>'
        f'<feColorMatrix values="0 0 0 0 {fmt(red)} 0 0 0 0 {fmt(green)} '
        f'0 0 0 0 {fmt(blue)} {amplitude} 0 0 0 {bias}"/>'
        '<feComposite in2="SourceGraphic" operator="in"/></filter>'
    )
    return doc.url(name)


class Nebula(Layer):
    name = "nebula"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        rng = self.rng(world)
        _, _, haze, glow, sun = _colors(world)
        w = 1000 * opts.width / opts.height
        tilt = rng.choice([-1, 1]) * rng.uniform(13, 32)
        streaks = []
        for i, (color, frequency, strength, bias) in enumerate(
            (
                (_lerp_hex(haze, "#ffffff", 0.38), ".004 .008", 3.3, -1.26),
                (_lerp_hex(glow, sun, 0.35), ".006 .014", 4.2, -2.14),
            )
        ):
            name = f"cirrus{i}"
            mask = _glow(doc, name, "#fff")
            cloud = _noise(
                doc,
                name + "cloud",
                rng.randint(1, 10000),
                frequency,
                color,
                strength,
                bias,
                6,
            )
            streaks.append(
                f'<ellipse cx="0" cy="{i * 48}" rx="{fmt(w * 0.81)}" ry="{330 - i * 90}" '
                f'fill="{mask}" filter="{cloud}" opacity="{fmt(0.43 + world.brightness * 0.36)}"/>'
            )
        _sky(
            doc,
            opts,
            self.name,
            f'<g transform="translate({fmt(w * 0.5)} {rng.randint(310, 490)}) rotate({fmt(tilt)})">'
            + "".join(streaks)
            + "</g>",
        )


class Stars(Layer):
    name = "stars"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        rng = self.rng(world)
        _, _, _, glow, sun = _colors(world)
        w = 1000 * opts.width / opts.height
        halo = _glow(doc, "starlight", sun)
        if opts.animate:
            doc.add_keyframes("pulse", "0%,100%{opacity:1}50%{opacity:.25}")
            doc.add_rule(
                f"@media (prefers-reduced-motion:no-preference){{"
                f".sw-{doc.uid}{{animation:{doc.ref('pulse')} 4s ease-in-out infinite}}}}"
            )
        stars = []
        for _ in range(opts.stars):
            x, y = fmt(rng.random() * w), fmt(800 * rng.random())
            radius = 0.46 + rng.random() ** 5 * 1.66
            color = rng.choice(["#fff", "#fff", "#fff", "#c7e5ff", sun, glow])
            if rng.random() < 0.016:
                size = fmt(rng.uniform(0.42, 1.39))
                delay = fmt(-rng.uniform(0, 4))
                attr = (
                    f' class="sw-{doc.uid}" style="animation-delay:{delay}s"'
                    if opts.animate
                    else ""
                )
                stars.append(
                    f'<g transform="translate({x} {y}) scale({size})"{attr}>'
                    f'<circle r="24" fill="{halo}" opacity=".18"/>'
                    '<path d="M0 -14 Q.55 -.6 10 0 Q.55 .6 0 14 Q-.55 .6 -10 0 Q-.55 -.6 0 -14" '
                    'fill="#fffcdf"/><circle r="1.5" fill="#fff"/></g>'
                )
            else:
                opacity = fmt(rng.uniform(0.32, 0.97))
                stars.append(
                    f'<circle cx="{x}" cy="{y}" r="{fmt(radius)}" '
                    f'fill="{color}" opacity="{opacity}"/>'
                )
        _sky(doc, opts, self.name, "".join(stars))


class Meteors(Layer):
    name = "comets"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        rng = self.rng(world)
        w = 1000 * opts.width / opts.height
        sun = _colors(world)[-1]
        streak = _gradient(doc, "meteor", [(0, sun, 1), (1, sun, 0)], 'x2="1"')
        angle = rng.randint(-43, -20)
        trails = []
        timing = world.stream("frontier.timing")
        for _ in range(rng.randint(2, 5)):
            x, y = fmt(rng.uniform(0.06, 0.86) * w), rng.randint(95, 565)
            length = rng.randint(80, 260)
            motion = ""
            if opts.animate:
                duration = timing.randint(7, 14)
                motion = (
                    f'<animateTransform attributeName="transform" type="translate" '
                    f'values="200 0;-310 0;-310 0" keyTimes="0;.22;1" dur="{duration}s" '
                    'repeatCount="indefinite"/>'
                    f'<animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.08;.22;1" '
                    f'dur="{duration}s" repeatCount="indefinite"/>'
                )
            trails.append(
                f'<g transform="translate({x} {y}) rotate({angle})"><g opacity=".84">{motion}'
                f'<path d="M0 -1.4 L{length} 0 0 1.4Z" fill="{streak}"/>'
                '<circle r="1.8" fill="white"/></g></g>'
            )
        _sky(doc, opts, self.name, "".join(trails))


@dataclass(frozen=True)
class Orbit:
    x: float
    y: float
    radius: float
    angle: float
    opening: float

    @property
    def transform(self) -> str:
        return f"translate({fmt(self.x)} {fmt(self.y)}) scale({self.radius / 100:.5f})"


def _orbit(world: World, width: float) -> Orbit:
    rng = world.stream("frontier.orbit")
    r = min(1000, width * 0.74) * rng.uniform(0.19, 0.267)
    tilt = rng.choice([-1, -1, 1]) * rng.uniform(10, 32)
    return Orbit(
        width * rng.uniform(0.37, 0.63),
        rng.uniform(325, 434),
        r,
        tilt,
        rng.uniform(0.14, 0.33),
    )


def _rings(world: World, orbit: Orbit) -> tuple[str, str]:
    """Split each projected circle at the line of nodes for correct occlusion."""
    rng = world.stream("frontier.rings")
    _, _, haze, glow, sun = _colors(world)
    front, back = [], []
    start = rng.randint(118, 142)
    for i in range(85):
        r = start + i * 0.94
        if 27 < i < 32 or 74 < i < 82:
            continue
        color = rng.choice([haze, glow, sun, sun, "#fff6e9"])
        opacity = rng.uniform(0.3, 0.84) * (0.47 if 52 < i < 82 else 1)
        thickness = rng.uniform(0.5, 1.8) if i < 74 else 0.52
        for side, parts in enumerate((back, front)):
            parts.append(
                f'<path d="M-{fmt(r)} 0 A{fmt(r)} {fmt(r * orbit.opening)} 0 0 {1 - side} {fmt(r)} 0" '
                f'stroke="{color}" opacity="{fmt(opacity)}" stroke-width="{fmt(thickness)}"/>'
            )
    wrap = f'<g fill="none" transform="rotate({fmt(orbit.angle)})">'
    return wrap + "".join(back) + "</g>", wrap + "".join(front) + "</g>"


def _bands(world: World, orbit: Orbit, doc: SvgDoc) -> str:
    """Project bands of latitude from the visible hemisphere onto the disk."""
    rng = world.stream("frontier.bands")
    _, deep, haze, glow, sun = _colors(world)
    clip = doc.ref("limb")
    doc.add_def(f'<clipPath id="{clip}"><circle r="100"/></clipPath>')
    paths = []
    cos_i = math.sqrt(1 - orbit.opening**2)
    for i in range(192):
        y = rng.uniform(-100, 100)
        x = math.sqrt(10000 - y * y)
        radius = x * orbit.opening
        color = rng.choice([deep, haze, glow, sun, sun])
        weight = rng.uniform(0.1, 0.65) if i > 24 else rng.uniform(1, 7)
        paths.append(
            f'<path d="M-{fmt(x)} {fmt(y * cos_i)}a{fmt(x)} {fmt(radius)} 0 0 0 {fmt(2 * x)} 0" '
            f'stroke="{color}" stroke-width="{fmt(weight)}" opacity="{fmt(rng.uniform(0.06, 0.32))}"/>'
        )
    return (
        f'<g clip-path="url(#{clip})" transform="rotate({fmt(orbit.angle)})" fill="none">'
        + "".join(paths)
        + "</g>"
    )


class Planets(Layer):
    name = "planets"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        ink, deep, haze, glow, sun = _colors(world)
        width = 1000 * opts.width / opts.height
        planet = _orbit(world, width)
        light = _glow(doc, "bloom", glow)
        surface = _gradient(
            doc,
            "surface",
            [
                (0, sun, 1),
                (0.26, glow, 1),
                (0.65, _lerp_hex(haze, glow, 0.55), 1),
                (1, deep, 1),
            ],
            'x1=".12" y1=".18" x2=".8" y2=".84"',
        )
        shadow = _gradient(
            doc,
            "shadow",
            [
                (0, ink, 0.96),
                (0.58, ink, 0.86),
                (0.77, ink, 0.51),
                (0.92, deep, 0.06),
                (1, deep, 0),
            ],
            'cx=".78" cy=".76" r=".8"',
            radial=True,
        )
        rim = _gradient(
            doc,
            "rim",
            [(0, sun, 1), (0.36, glow, 0.8), (0.9, haze, 0.12)],
            'x1=".12" y1=".18" x2=".75" y2=".8"',
        )
        texture = _noise(
            doc, "dust", self.rng(world).randint(1, 20000), ".06 .29", sun, 1.6, -0.6, 4
        )
        back, front = _rings(world, planet) if world.has("rings") else ("", "")
        bodies = [
            f'<g transform="{planet.transform}"><circle r="155" fill="{light}" opacity=".38"/>',
            back,
            f'<circle r="100" fill="{surface}"/>',
            _bands(world, planet, doc),
            f'<circle r="100" opacity=".38" filter="{texture}"/>',
            f'<circle r="100" fill="{shadow}"/>',
            f'<circle r="100" stroke="{rim}" stroke-width="1.25" fill="none"/>',
            front,
            "</g>",
        ]
        if not front and world.has("occultation"):
            corona = _gradient(
                doc,
                "corona",
                [
                    (0, sun, 1),
                    (0.489, sun, 1),
                    (0.51, sun, 0.86),
                    (0.57, glow, 0.49),
                    (0.75, glow, 0.16),
                    (1, glow, 0),
                ],
            )
            bodies = [
                f'<g transform="{planet.transform}"><circle r="200" fill="{corona}"/>',
                f'<circle r="99" fill="{ink}" stroke="{sun}" stroke-width="1.2"/>',
                f'<circle cx="-80" cy="-60" r="30" fill="{light}"/>',
                f'<path d="M-81 -61l-64 1 64 1 1 16 1-16 64-1-64-1-1-16Z" fill="{sun}"/></g>',
            ]
        rng = world.stream("frontier.moons")
        points = [planet]
        for index in range(1, opts.planets):
            r = min(width / 900, 1) * rng.uniform(34, 63) / index**0.62
            for _ in range(60):
                x = rng.uniform(r, width - r)
                y = rng.uniform(80, 668)
                if all(
                    math.hypot(x - p.x, y - p.y) > r + p.radius * 1.35 for p in points
                ):
                    break
            moon = Orbit(x, y, r, 0, 0)
            points.append(moon)
            bodies.append(
                f'<g transform="{moon.transform}"><circle r="100" fill="{surface}"/>'
                f'<circle r="100" fill="{shadow}"/>'
                f'<circle r="100" stroke="{rim}" stroke-width="3" fill="none"/></g>'
            )
        _sky(doc, opts, self.name, "".join(bodies))


class Terrain(Layer):
    name = "horizon"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        from .terrain import draw_terrain

        draw_terrain(world, doc, opts, _colors(world))


class Lettering(Layer):
    name = "title"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        if not opts.show_title:
            return
        title = (opts.title if opts.title is not None else world.seed)[:64]
        caption = (opts.caption if opts.caption is not None else world.name)[:80]
        size = min(opts.height * 0.049, opts.width * 0.85 / max(10, len(title)))
        x = fmt(opts.width * 0.038)
        doc.add(
            f'<g fill="#fff8e7" font-family="Helvetica, Arial, sans-serif">'
            f'<text x="{x}" y="{fmt(opts.height * 0.932)}" font-size="{fmt(size)}" '
            f'font-weight="700" letter-spacing=".08em">{esc(title.upper())}</text>'
            f'<text x="{x}" y="{fmt(opts.height * 0.964)}" font-size="{fmt(size * 0.36)}" '
            f'letter-spacing=".22em">{esc(caption.upper())}</text></g>'
        )


FRONTIER_LAYERS: tuple[Layer, ...] = (
    Sky(),
    Nebula(),
    Stars(),
    Meteors(),
    Planets(),
    Terrain(),
    Lettering(),
    Stamp(),
    Fingerprint(),
)
