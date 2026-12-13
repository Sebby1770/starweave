"""Moonlight, polar curtains and a sea of reflected stars.

A common tide line and a repeatable moon position tie independently drawable
layers together. A single view is 1,000 units tall across all resolutions.
"""

from __future__ import annotations

from math import cos, degrees, hypot, pi, sin, sqrt
from random import Random

from .frontier import Lettering, _glow, _gradient, _noise, _sky
from .layers import Fingerprint, Layer, Stamp
from .options import RenderOptions
from .palette import _lerp_hex
from .svg import SvgDoc, fmt
from .world import World

# Ink, open water, lower and upper curtain, moonlight.
COLORS = {
    "aurora": ("#030923", "#14386c", "#3ef7ba", "#8764ff", "#fff6db"),
    "midnight": ("#040621", "#193376", "#4cb5ff", "#6368f7", "#edfaff"),
    "synthwave": ("#140a2f", "#51278c", "#fb50a9", "#43e3ff", "#fff6b0"),
    "ember": ("#1d0a24", "#762042", "#ff8f3c", "#df3560", "#ffe3a2"),
    "glacier": ("#031129", "#055085", "#60fbf4", "#499aff", "#edfffd"),
    "rose": ("#1e0a2b", "#602254", "#ff9ca0", "#ef6bc3", "#ffecd4"),
    "solar": ("#140d2a", "#692756", "#ffbe49", "#ff5070", "#fffbd7"),
    "noir": ("#030510", "#343d51", "#e0edf5", "#91a5c0", "#ffffff"),
    "gilded": ("#140b1a", "#58333c", "#ffc660", "#d06841", "#fff3c0"),
    "verdant": ("#051421", "#114d52", "#8dfe82", "#12c5b4", "#fcffcd"),
    "colorblind": ("#050d29", "#064472", "#ffad00", "#56b4e9", "#fffa80"),
}
_TIDE = 704
_DOWN = 'x2="0" y2="1"'


def _colors(world: World) -> tuple[str, ...]:
    if world.blend:
        a, b, t = world.blend
        return tuple(_lerp_hex(x, y, t) for x, y in zip(COLORS[a], COLORS[b]))
    return COLORS[world.palette.name]


def _moon(world: World, width: float) -> tuple[float, float, float]:
    rng = world.stream("tidal.orbit")
    return (
        width * rng.uniform(0.38, 0.62),
        rng.uniform(330, 438),
        min(width * 0.275, rng.uniform(166, 243)),
    )


def _shimmer(doc: SvgDoc, name: str, seconds: float, animate: bool) -> str:
    if not animate:
        return ""
    uid = doc.ref(name)
    doc.add_keyframes(name, "0%,100%{opacity:1}50%{opacity:.46}")
    doc.add_rule(
        f"@media (prefers-reduced-motion:no-preference){{.{uid}{{animation:{uid} {seconds}s ease-in-out infinite}}}}"
    )
    return f' class="{uid}"'


class Night(Layer):
    name = "background"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        ink, sea, lower, _, light = _colors(world)
        w = 1000 * opts.width / opts.height
        x, _, _ = _moon(world, w)
        sky = _gradient(
            doc,
            "polar",
            [
                (0, ink, 1),
                (0.26, _lerp_hex(ink, sea, 0.23), 1),
                (0.52, sea, 1),
                (0.69, _lerp_hex(lower, light, 0.4), 1),
                (1, ink, 1),
            ],
            _DOWN,
        )
        glow = _glow(doc, "shorelight", light)
        _sky(
            doc,
            opts,
            self.name,
            f'<rect width="100%" height="100%" fill="{sky}"/>'
            f'<ellipse cx="{fmt(x)}" cy="685" rx="{fmt(w * 0.48)}" ry="197" fill="{glow}"/>',
        )


class Stars(Layer):
    name = "stars"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        rng = world.stream("tidal.stars")
        w = 1000 * opts.width / opts.height
        light = _colors(world)[-1]
        halo = _glow(doc, "diffraction", light)
        motion = _shimmer(doc, "twinkle", 3.6, opts.animate)
        stars = []
        for _ in range(opts.stars):
            x, y = fmt(rng.random() * w), fmt(rng.random() * _TIDE)
            intensity = rng.random()
            if intensity > 0.98:
                scale = fmt(rng.uniform(0.5, 1.4))
                stars.append(
                    f'<g transform="translate({x} {y}) scale({scale})"{motion}>'
                    f'<circle r="20" fill="{halo}" opacity=".35"/>'
                    '<path d="M-11 0 Q0 -1 0 -17 Q1 0 11 0 Q0 1 0 17 Q-1 0 -11 0"/>'
                    '<circle r="1.8"/></g>'
                )
            else:
                stars.append(
                    f'<circle cx="{x}" cy="{y}" r="{fmt(0.4 + 1.35 * intensity**3)}" opacity="{fmt(rng.uniform(0.25, 0.95))}"/>'
                )
        _sky(doc, opts, self.name, f'<g fill="{light}">' + "".join(stars) + "</g>")


class Aurora(Layer):
    name = "aurora"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        _, _, lower, upper, light = _colors(world)
        w = 1000 * opts.width / opts.height
        body = []
        for k in range(2):
            rng = world.stream(f"tidal.aurora.{k}")
            color = _lerp_hex(lower, upper, 0.7 if k == 0 else 0)
            curtain = _gradient(
                doc,
                f"stream{k}",
                [
                    (0, upper, 0),
                    (0.38, upper, 0.19),
                    (0.67, color, 0.68),
                    (0.86, color, 0.98),
                    (0.88, _lerp_hex(color, light, 0.24), 0.88),
                    (0.95, color, 0.19),
                    (1, color, 0),
                ],
                _DOWN,
            )
            phase, shift = rng.random() * 2 * pi, rng.random() * 2 * pi

            # The projected edge doubles back where the curtain folds. Closely
            # spaced rays overlap there, naturally producing brighter pleats.
            def edge(t: float) -> tuple[float, float]:
                x = t + 0.067 * sin(16 * t + phase) + 0.009 * sin(43 * t + shift)
                y = (
                    340
                    + k * 115
                    + 129 * sin(5 * t + phase)
                    + (31 + world.turbulence * 36) * sin(17 * t + shift)
                    + 21 * cos(37 * t + phase)
                )
                return x * w, y

            count = 660 if k else 420
            rays = []
            for i in range(count):
                t = 1.32 * i / count - 0.16
                x, y = edge(t)
                x1, y1 = edge(t + 1.32 / count)
                height = round(
                    (340 + 90 * cos(9 * t + shift) + 65 * k) * rng.uniform(0.83, 1.34)
                )
                lean = round((x / w - 0.5) * height * 0.5)
                dx = round(x1 - x) + (3 if x1 > x else -3)
                opacity = fmt(
                    rng.uniform(0.19, 0.45)
                    * (0.63 + world.brightness * 0.54)
                    * (0.73 if k == 0 else 1)
                )
                rays.append(
                    f'<path opacity="{opacity}" d="M{round(x)} {round(y)}l{dx} {round(y1 - y)} {lean} -{height} {-dx} 0Z"/>'
                )
            motion = _shimmer(doc, f"curtain{k}", 9 + 4 * k, opts.animate)
            body.append(f'<g fill="{curtain}"{motion}>' + "".join(rays) + "</g>")
        _sky(doc, opts, self.name, "".join(body))


def _craters(rng: Random, sea: str, light: str) -> str:
    """Foreshorten craters toward the limb of a sphere of radius 200."""
    craters = []
    for i in range(112):
        theta = rng.random() * 2 * pi
        d = 197 * sqrt(rng.random())
        x, y = round(d * cos(theta)), round(d * sin(theta))
        r = round(rng.uniform(9, 19) if i < 10 else rng.uniform(1, 8))
        width = r * sqrt(1 - (d / 200) ** 2)
        craters.append(
            f'<g transform="translate({x} {y}) rotate({round(degrees(theta))})">'
            f'<ellipse rx="{fmt(width)}" ry="{r}" fill="{sea}" opacity=".42"/>'
            f'<ellipse rx="{fmt(width * 0.9)}" ry="{fmt(r * 0.9)}" cx="{fmt(r * 0.11 * cos(theta))}" cy="{fmt(-r * 0.11 * sin(theta))}" fill="{light}" opacity=".38"/></g>'
        )
    return "".join(craters)


class Moons(Layer):
    name = "planets"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        w = 1000 * opts.width / opts.height
        ink, sea, lower, _, light = _colors(world)
        x, y, r = _moon(world, w)
        rng = world.stream("tidal.phase")
        phase = rng.uniform(-0.82, 0.68)
        tilt = rng.randint(11, 49)

        # Project the terminator as an ellipse. Thin overlapping slices
        # soften the transition from the bright highlands to the dark side.
        def night_arc(p: float) -> str:
            return f"M0 -200 A200 200 0 1 1 0 200 A{fmt(200 * abs(p))} 200 0 0 {int(p > 0)} 0 -200Z"

        shadow = night_arc(phase)
        dusk = []
        for step in range(35):
            p = phase + (0.91 - phase) * (1 - step / 35) ** 2 * 0.45
            dusk.append(f'<path d="{night_arc(p)}"/>')
        halo = _gradient(
            doc,
            "moonhalo",
            [(0, light, 0.75), (0.57, light, 0.5), (0.69, lower, 0.22), (1, lower, 0)],
        )
        surface = _gradient(
            doc,
            "lunar",
            [
                (0, light, 1),
                (0.52, _lerp_hex(light, lower, 0.27), 1),
                (1, _lerp_hex(lower, sea, 0.56), 1),
            ],
            'cx=".31" cy=".26" r=".79"',
            radial=True,
        )
        dark = _gradient(
            doc,
            "earthshine",
            [(0, ink, 0.99), (0.62, ink, 0.96), (0.94, sea, 0.87), (1, sea, 0.57)],
            'cx="0" cy="0" r="200" gradientUnits="userSpaceOnUse"',
            radial=True,
        )
        rock = _noise(doc, "basalt", rng.randint(1, 18000), ".012", sea, 6, -2.48, 7)
        dust = _noise(doc, "luna", rng.randint(1, 18000), ".118", light, 6, -2.74, 4)
        doc.add_def(f'<clipPath id="{doc.ref("disk")}"><circle r="200"/></clipPath>')
        texture = (
            f'<g clip-path="{doc.url("disk")}"><circle r="200" fill="white" filter="{rock}" opacity=".43"/>'
            + _craters(world.stream("tidal.impact"), sea, light)
            + f'<circle r="200" fill="white" filter="{dust}" opacity=".5"/></g>'
        )
        texture += f'<g fill="{sea}" fill-opacity=".038">' + "".join(dusk) + "</g>"
        points = [(x, y, r)]
        satellites = world.stream("tidal.satellites")
        for i in range(1, opts.planets):
            radius = min(1, w / 850) * satellites.uniform(15, 41) / i**0.48
            for _ in range(60):
                a, b = w * satellites.uniform(0.07, 0.93), satellites.uniform(75, 482)
                if all(
                    hypot(a - px, b - py) > 1.23 * pr + radius for px, py, pr in points
                ):
                    break
            points.append((a, b, radius))
        bodies = []
        for i, (cx, cy, radius) in enumerate(points):
            bodies.append(
                f'<g transform="translate({fmt(cx)} {fmt(cy)}) scale({radius / 200:.5f}) rotate({tilt})">'
                f'<circle r="337" fill="{halo}" opacity=".72"/><circle r="200" fill="{surface}"/>'
                f'{texture if not i else ""}<path d="{shadow}" fill="{dark}"/>'
                f'<circle r="200" fill="none" stroke="{light}" opacity=".7" stroke-width="1.3"/></g>'
            )
        _sky(doc, opts, self.name, "".join(bodies))


def _polygon(points: list[tuple[float, float]]) -> str:
    return "M" + " ".join(f"{round(x)} {round(y)}" for x, y in points) + "Z"


class Sea(Layer):
    name = "sea"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        ink, sea, lower, upper, light = _colors(world)
        w = 1000 * opts.width / opts.height
        cx, _, _ = _moon(world, w)
        water = _gradient(
            doc,
            "ocean",
            [
                (0, _lerp_hex(sea, lower, 0.55), 1),
                (0.16, sea, 1),
                (0.58, _lerp_hex(sea, ink, 0.46), 1),
                (1, ink, 1),
            ],
            _DOWN,
        )
        trail = _gradient(
            doc, "trail", [(0, light, 1), (0.32, lower, 0.46), (1, lower, 0)]
        )
        body = [
            f'<rect y="{_TIDE}" width="100%" height="{1000 - _TIDE}" fill="{water}"/>'
            f'<ellipse cx="{fmt(cx)}" cy="{_TIDE}" rx="{fmt(w * 0.48)}" ry="309" fill="{trail}"/>'
        ]
        doc.add_def(
            f'<clipPath id="{doc.ref("waterline")}"><rect y="{_TIDE}" width="{fmt(w)}" height="{1000 - _TIDE}"/></clipPath>'
        )
        rng = world.stream("tidal.swell")
        waves: list[list[str]] = [[] for _ in range(6)]
        for _ in range(1400):
            t = rng.random()
            y = round(_TIDE + t**1.8 * (1000 - _TIDE))
            x = round(rng.uniform(-0.1, 1.05) * w)
            span = round(rng.uniform(4, 67) * (0.43 + 1.46 * t))
            height = round(rng.uniform(1, 11) * t * t) + 1
            tone = rng.randrange(4)
            waves[tone].append(
                f"M{x} {y}l{span // 3} -{height} {span // 3} {height // 2} {span // 3} 1 {-span // 2} {height}Z"
            )
        # Project the light path as short horizontal streaks. Rough wave facets
        # broaden and darken nearer the viewer.
        for _ in range(710):
            t = rng.random() ** 1.3
            y = round(_TIDE + t * (1000 - _TIDE))
            x = round(cx + rng.gauss(0, w * (0.022 + t * 0.047)))
            span = round(rng.uniform(4, 53) * (0.5 + t))
            height = round(rng.uniform(0, 4) * t) + 1
            tone = 4 if rng.uniform(0, 1) < t else 5
            waves[tone].append(
                f"M{x - span // 2} {y}l{span // 2} -{height} {span // 2} {height} {-span // 2} 1Z"
            )
        for k, (color, opacity) in enumerate(
            (
                (ink, 0.34),
                (ink, 0.55),
                (lower, 0.32),
                (upper, 0.37),
                (lower, 0.49),
                (light, 0.88),
            )
        ):
            motion = _shimmer(doc, f"ripple{k}", 4.2 + 0.7 * k, opts.animate and k >= 3)
            # Cinema moves these same facets in perspective on its own clock.
            kind = "glint" if k >= 4 else "swell"
            body.append(
                f'<g{motion}><path data-ripple="{kind}" opacity="{opacity}" '
                f'fill="{color}" d="{"".join(waves[k])}"/></g>'
            )
        _sky(
            doc,
            opts,
            self.name,
            f'<g clip-path="{doc.url("waterline")}">' + "".join(body) + "</g>",
        )


def _stack(
    rng: Random, x: float, base: int, span: float, height: float, rock: str, light: str
) -> str:
    """Displace the profile of an eroded column, then cut vertical lit faces."""
    top = rng.uniform(0.22, 0.5)
    outline = [
        (0, 0),
        (0.14, 0.19),
        (0.21, 0.24),
        (top, 0.92),
        (top + 0.11, 1),
        (0.65, 0.87),
        (0.72, 0.27),
        (0.83, 0.17),
        (1, 0),
    ]
    ridge = [(x + t * span, base - h * height) for t, h in outline]
    for k in range(3):
        refined = []
        for a, b in zip(ridge, ridge[1:]):
            dx = span * rng.uniform(-0.05, 0.05) * 0.47**k
            dy = height * rng.uniform(-0.14, 0.14) * 0.46**k
            refined.extend(
                [a, ((a[0] + b[0]) / 2 + dx, min(base, (a[1] + b[1]) / 2 + dy))]
            )
        ridge = [*refined, ridge[-1]]
    body = [f'<path d="{_polygon(ridge)}" fill="{rock}"/>']
    faces = [[], []]
    for i in range(28, 64, 3):
        points = ridge[i : i + 4]
        trail = []
        for a, b in reversed(points):
            dy = (base - b) * rng.uniform(0.15, 0.92)
            trail.append((a - dy * 0.07, b + dy))
        faces[rng.randrange(2)].append(_polygon(points + trail))
    for j, paths in enumerate(faces):
        body.append(
            f'<path fill="{light}" opacity="{0.11 + j * 0.22}" d="{"".join(paths)}"/>'
        )
    chips = []
    for _ in range(38):
        a, b = rng.choice(ridge[30:56])
        dy = round((base - b) * rng.uniform(0.09, 0.67))
        chips.append(f"M{round(a)} {round(b)}l{-round(dy * 0.09)} {dy} 3 {-dy // 2}Z")
    body.append(f'<path fill="{light}" opacity=".22" d="{"".join(chips)}"/>')
    if base >= _TIDE:
        reflected = [
            (a + rng.uniform(-5, 5), base + (base - b) * 0.62) for a, b in ridge
        ]
        body.append(f'<path fill="{rock}" opacity=".57" d="{_polygon(reflected)}"/>')
        foam, shade = [], []
        for _ in range(69):
            t = rng.random() ** 1.4
            x0 = round(x + span * (0.45 + rng.uniform(-0.56, 0.56) * (1 - 0.55 * t)))
            y = round(base + t * height * 0.61)
            dest = foam if t < 0.08 else shade
            dest.append(f"M{x0} {y}l{rng.randint(3, 21)} -1 8 2Z")
        body.append(f'<path fill="{light}" opacity=".68" d="{"".join(foam)}"/>')
        body.append(f'<path fill="{rock}" opacity=".84" d="{"".join(shade)}"/>')
    return "".join(body)


class Islands(Layer):
    name = "islands"

    def build(self, world: World, doc: SvgDoc, opts: RenderOptions) -> None:
        ink, sea, lower, _, _ = _colors(world)
        w = 1000 * opts.width / opts.height
        body = []
        for k, color in enumerate(
            (_lerp_hex(sea, lower, 0.35), _lerp_hex(ink, sea, 0.74), ink)
        ):
            rng = world.stream(f"tidal.islands.{k}")
            for sign in (-1, 1):
                offset = 0 if sign == 1 else fmt(w)
                body.append(f'<g transform="translate({offset} 0) scale({sign} 1)">')
                if k == 0:
                    peaks = [(0, _TIDE)]
                    for i in range(60):
                        height = rng.uniform(8, 95) * (1 - i / 60)
                        for j in range(3):
                            peaks.append(
                                (
                                    (i + j / 3) * w / 120,
                                    _TIDE - height * rng.uniform(0.79, 1.22),
                                )
                            )
                    peaks.append((w / 2, _TIDE))
                    body.append(f'<path d="{_polygon(peaks)}" fill="{color}"/>')
                else:
                    x = -0.069 * w
                    for i in range(4 if k == 1 else 3):
                        span = w * rng.uniform(0.17, 0.25) * 0.7**i
                        peak = (
                            (117 if k == 1 else 278) * rng.uniform(0.69, 1.26) * 0.68**i
                        )
                        base = (
                            _TIDE + rng.randint(0, 5)
                            if k == 1
                            else _TIDE + round(63 * 0.5**i)
                        )
                        body.append(
                            _stack(
                                world.stream(f"stack.{k}.{sign}.{i}"),
                                x,
                                base,
                                span,
                                peak,
                                color,
                                lower,
                            )
                        )
                        x += span * rng.uniform(0.67, 1.17)
                body.append("</g>")
        _sky(doc, opts, self.name, "".join(body))


TIDAL_LAYERS: tuple[Layer, ...] = (
    Night(),
    Stars(),
    Aurora(),
    Moons(),
    Sea(),
    Islands(),
    Lettering(),
    Stamp(),
    Fingerprint(),
)
