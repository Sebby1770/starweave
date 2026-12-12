"""Tests for 1.0.0: pinned posters, noise, sector, zine, studio routes."""

from __future__ import annotations

import contextlib
import hashlib
import http.client
import io
import json
import random
import tempfile
import unittest
import xml.dom.minidom as minidom
from html import escape
from pathlib import Path

from starweave import __version__, neighbors, render_poster, render_zine, sector_of, value_noise
from starweave.cli import main
from starweave.layers import DEFAULT_LAYERS
from starweave.options import RenderOptions
from starweave.scene import render_scene
from starweave.serve import StudioServer, render_from_query, song_from_query
from starweave.webexport import _HTML, explorer_html
from starweave.world import World

_V1_FLAGS = ("lensing", "occultation", "volume", "spectral")
_GOLDEN = Path(__file__).resolve().parent / "golden_posters.json"
_ROOT = Path(__file__).resolve().parents[1]


def run_cli(args: list[str]) -> tuple[int, str, str]:
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(args)
    return code, out.getvalue(), err.getvalue()


def _params(svg: str) -> dict:
    node = minidom.parseString(svg).getElementsByTagName("starweave")[0]
    return json.loads(node.getAttribute("data-params"))


def _strip_metadata(svg: str) -> str:
    start = svg.find("<metadata>")
    end = svg.find("</metadata>")
    if start >= 0 and end > start:
        return svg[:start] + svg[end + len("</metadata>") :]
    return svg


def _flags_off(seed: str, palette: str) -> str:
    world = World.from_seed(seed, palette)
    for name in _V1_FLAGS:
        world.features[name] = False
    return render_scene(world, RenderOptions())


class VersionTests(unittest.TestCase):
    def test_version_is_100(self) -> None:
        self.assertGreaterEqual(tuple(map(int, __version__.split("."))), (1, 0, 0))


class GoldenPosterTests(unittest.TestCase):
    def test_pinned_posters_match_when_v1_flags_do_not_paint(self) -> None:
        """0.8.0 full-SVG pins.

        The raw scene carries the current generator string. With the four new
        feature flags forced off, that token is the only byte difference.
        """

        pinned = json.loads(_GOLDEN.read_text(encoding="utf-8"))
        self.assertEqual(pinned["generator"], "starweave 0.8.0")
        for item in pinned["posters"]:
            seed, palette = item["seed"], item["palette"]
            world = World.from_seed(seed, palette)
            hot = any(world.features[name] for name in _V1_FLAGS)
            direct = render_poster(seed, palette=palette)
            forced = _flags_off(seed, palette)
            if hot:
                self.assertNotEqual(_strip_metadata(direct), _strip_metadata(forced))
            else:
                self.assertEqual(_strip_metadata(direct), _strip_metadata(forced))
            self.assertIn(f"starweave {__version__}", forced)
            self.assertNotIn("starweave 0.8.0", forced)
            normalized = forced.replace(f"starweave {__version__}", "starweave 0.8.0")
            digest = hashlib.sha256(normalized.encode()).hexdigest()
            self.assertEqual(digest, item["sha256"], msg=seed)
            self.assertNotIn("sector", _params(direct))


class NoiseTests(unittest.TestCase):
    def test_same_seed_same_value_and_range(self) -> None:
        a = value_noise(random.Random(42), 1.25, -3.5, octaves=4)
        b = value_noise(random.Random(42), 1.25, -3.5, octaves=4)
        self.assertEqual(a, b)
        rng = random.Random(7)
        for i in range(24):
            value = value_noise(rng, i * 0.37 - 2.0, -i * 0.21, octaves=4)
            self.assertGreaterEqual(value, 0.0)
            self.assertLessEqual(value, 1.0)

    def test_two_octaves_differ_from_one(self) -> None:
        one = value_noise(random.Random(1), 0.3, 1.7, octaves=1)
        two = value_noise(random.Random(1), 0.3, 1.7, octaves=2)
        self.assertNotEqual(one, two)


class SectorTests(unittest.TestCase):
    def test_sector_ignores_palette(self) -> None:
        seed = "deep field"
        base = sector_of(seed)
        self.assertGreaterEqual(base["ra"], 0.0)
        self.assertLessEqual(base["ra"], 24.0)
        self.assertGreaterEqual(base["dec"], -90.0)
        self.assertLessEqual(base["dec"], 90.0)
        self.assertGreater(base["distance"], 0.0)
        for palette in ("aurora", "ember", "synthwave", "auto", "noir"):
            world = World.from_seed(seed, palette)
            self.assertEqual(sector_of(world.seed), base)
        self.assertNotEqual(sector_of("deep field"), sector_of("late night code"))

    def test_neighbors_sorted_and_stable(self) -> None:
        seed = "deep field"
        rows = neighbors(seed, 8)
        again = neighbors(seed, 8)
        self.assertEqual(rows, again)
        distances = [float(row["distance_deg"]) for row in rows]
        self.assertEqual(distances, sorted(distances))
        self.assertEqual(len(neighbors(seed, 0)), 1)
        self.assertEqual(len(neighbors(seed, 100)), 24)
        self.assertTrue(all(str(row["seed"]).startswith(f"{seed} :: ") for row in rows))
        # Dedicated sha256 neighbor stream, index 0, matches constellation_name.
        import hashlib

        from starweave import naming

        digest = hashlib.sha256(f"starweave|neighbor|{seed}|0".encode()).digest()
        name = naming.constellation_name(random.Random(int.from_bytes(digest[:16], "big")))
        self.assertIn(f"{seed} :: {name}", {row["seed"] for row in neighbors(seed, 8)})


class LensingStreamTests(unittest.TestCase):
    def test_lensing_flag_does_not_consume_stars_stream(self) -> None:
        seed = "lensing stream probe"
        off = World.from_seed(seed, "aurora")
        off.features["lensing"] = False
        on = World.from_seed(seed, "aurora")
        on.features["lensing"] = True
        on.features["galaxy"] = True
        self.assertEqual(
            [off.stream("stars").random() for _ in range(6)],
            [on.stream("stars").random() for _ in range(6)],
        )
        opts = RenderOptions(width=360, height=220, stars=30)
        layers = tuple(layer for layer in DEFAULT_LAYERS if layer.name in ("background", "stars"))
        painted_off = render_scene(off, opts, layers)
        painted_on = render_scene(on, opts, layers)
        self.assertEqual(_strip_metadata(painted_off), _strip_metadata(painted_on))

    def test_spectral_branch_is_not_inside_stars(self) -> None:
        off = World.from_seed("spectral paint", "synthwave")
        off.features["spectral"] = False
        on = World.from_seed("spectral paint", "synthwave")
        on.features["spectral"] = True
        opts = RenderOptions(width=300, height=180, stars=20)
        stars_only = tuple(layer for layer in DEFAULT_LAYERS if layer.name == "stars")
        self.assertEqual(
            _strip_metadata(render_scene(off, opts, stars_only)),
            _strip_metadata(render_scene(on, opts, stars_only)),
        )
        self.assertNotEqual(render_scene(off, opts), render_scene(on, opts))
        self.assertIn('class="spectral"', render_scene(on, opts))


class ZineTests(unittest.TestCase):
    def test_zine_contains_text_and_escapes(self) -> None:
        seed = 'a <script>alert("x")</script>'
        html = render_zine(seed, palette="aurora", neighbors=2, width=240, height=150, stars=12, planets=1)
        world = World.from_seed(seed, "aurora")
        self.assertIn(escape(world.epigraph), html)
        self.assertIn(escape(world.myth), html)
        for row in neighbors(seed, 2):
            self.assertIn(escape(str(row["name"])), html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotIn("<script>", html)
        self.assertIn("<svg", html)

    def test_cli_zine_and_sector(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            zine_path = Path(directory) / "zine.html"
            chart_path = Path(directory) / "chart.html"
            code, _out, _err = run_cli([
                "zine", "deep field", "--out", str(zine_path),
                "--palette", "synthwave", "--neighbors", "2", "--print", "a4", "--quiet",
            ])
            self.assertEqual(code, 0)
            html = zine_path.read_text(encoding="utf-8")
            self.assertIn('width="794"', html)
            self.assertIn("Myth", html)
            code, table, _err = run_cli([
                "sector", "deep field", "--neighbors", "3", "--html", str(chart_path), "--quiet",
            ])
            self.assertEqual(code, 0)
            self.assertIn("deep field ::", table)
            self.assertIn("ra", table.splitlines()[2])
            chart = chart_path.read_text(encoding="utf-8")
            self.assertIn("<svg", chart)
            self.assertIn("deep field ::", chart)
            distances = []
            for line in table.splitlines()[3:]:
                distances.append(float(line.split()[2]))
            self.assertEqual(distances, sorted(distances))


class SectorStampTests(unittest.TestCase):
    def test_default_omits_sector_stamp_adds_it(self) -> None:
        plain = render_poster("stamp sector", width=280, height=180, stars=16, planets=1)
        self.assertNotIn("sector", _params(plain))
        stamped = render_poster(
            "stamp sector", width=280, height=180, stars=16, planets=1, sector_stamp=True,
        )
        sector = _params(stamped)["sector"]
        self.assertIn("ra", sector)
        self.assertIn("dec", sector)
        self.assertEqual(sector["ra"], sector_of("stamp sector")["ra"])
        self.assertNotEqual(plain, stamped)

    def test_reproduce_round_trips_stamp_and_old_svg_without_sector(self) -> None:
        original = render_poster(
            "round sector", palette="auto", width=300, height=180,
            stars=16, planets=1, sector_stamp=True,
        )
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "orig.svg"
            dst = Path(directory) / "again.svg"
            src.write_text(original, encoding="utf-8")
            code, _out, err = run_cli(["--reproduce", str(src), "--out", str(dst), "--quiet"])
            self.assertEqual(code, 0, msg=err)
            self.assertEqual(dst.read_text(encoding="utf-8"), original)

            legacy = Path(directory) / "legacy.svg"
            legacy.write_text(
                """<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg">
<metadata><starweave xmlns="https://github.com/Sebby1770/starweave" data-params="{&quot;animated&quot;: false, &quot;generator&quot;: &quot;starweave 0.2.0&quot;, &quot;planets&quot;: 1, &quot;size&quot;: [200, 120], &quot;stars&quot;: 8, &quot;world&quot;: {&quot;palette&quot;: &quot;aurora&quot;, &quot;seed&quot;: &quot;tiny old&quot;, &quot;variant&quot;: 0}}" /></metadata>
</svg>
""",
                encoding="utf-8",
            )
            out = Path(directory) / "from-legacy.svg"
            code, _out, err = run_cli(["--reproduce", str(legacy), "--out", str(out), "--quiet"])
            self.assertEqual(code, 0, msg=err)
            text = out.read_text(encoding="utf-8")
            self.assertIn("<svg", text)
            self.assertNotIn('"sector"', _params(text) and json.dumps(_params(text)))

            example = _ROOT / "examples" / "sebby-launch.svg"
            reproduced = Path(directory) / "sebby.svg"
            code, _out, err = run_cli([
                "--reproduce", str(example), "--out", str(reproduced), "--quiet",
            ])
            self.assertEqual(code, 0, msg=err)
            self.assertIn("<svg", reproduced.read_text(encoding="utf-8"))


class StudioRouteTests(unittest.TestCase):
    def test_query_helpers_wallpaper_without_and_song(self) -> None:
        svg = render_from_query({"seed": ["wall"], "wallpaper": ["desktop"], "stars": ["12"]})
        self.assertIn("<svg", svg)
        self.assertIn('width="1920"', svg)
        full = render_from_query({"seed": ["trim"], "width": ["220"], "height": ["140"], "stars": ["10"]})
        trimmed = render_from_query({
            "seed": ["trim"], "width": ["220"], "height": ["140"], "stars": ["10"],
            "without": ["nebula"],
        })
        self.assertNotEqual(full, trimmed)
        wav = song_from_query({"seed": ["orbit coffee"], "seconds": ["1"]})
        self.assertTrue(wav.startswith(b"RIFF"))

    def test_http_song_and_render(self) -> None:
        server = StudioServer(port=0).start()
        try:
            self.assertEqual(server.host, "127.0.0.1")
            conn = http.client.HTTPConnection(server.host, server.port, timeout=30)
            conn.request("GET", "/render.svg?seed=orbit%20coffee&stars=12&width=200&height=120")
            resp = conn.getresponse()
            body = resp.read()
            self.assertEqual(resp.status, 200)
            self.assertIn(b"<svg", body)
            conn.close()
            conn = http.client.HTTPConnection(server.host, server.port, timeout=30)
            conn.request("GET", "/song.wav?seed=orbit%20coffee&seconds=1")
            resp = conn.getresponse()
            wav = resp.read()
            ctype = resp.getheader("Content-Type") or ""
            self.assertEqual(resp.status, 200)
            self.assertIn("wav", ctype)
            self.assertTrue(wav.startswith(b"RIFF"))
            conn.close()
        finally:
            server.stop()

    def test_refuses_non_loopback(self) -> None:
        with self.assertRaises(ValueError):
            StudioServer(port=0, host="0.0.0.0")


class ExplorerTests(unittest.TestCase):
    def test_explorer_matches_generator_and_has_studio_controls(self) -> None:
        html = explorer_html()
        self.assertEqual(html, _HTML)
        self.assertEqual(html, (_ROOT / "web" / "explorer.html").read_text(encoding="utf-8"))
        self.assertIn("starweave serve", html)
        self.assertIn("/sector.html?seed=", html)
        self.assertIn("/song.wav?seed=", html)
        self.assertIn('id="wall"', html)
        self.assertIn('id="layers"', html)
        for layer in DEFAULT_LAYERS:
            self.assertIn(layer.name, html)


if __name__ == "__main__":
    unittest.main()
