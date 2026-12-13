"""Tests for 0.8.0: studio server, landscape print, fingerprint, pack, atlas."""

from __future__ import annotations

import contextlib
import http.client
import io
import json
import tempfile
import unittest
import xml.dom.minidom as minidom
import zipfile
from pathlib import Path

from starweave import __version__, parse_print, render_poster
from starweave.atlas import build_atlas
from starweave.cli import main
from starweave.layers import DEFAULT_LAYERS, Fingerprint, constellation_catalog_name
from starweave.options import PRINT_PRESETS, RenderOptions
from starweave.scene import fingerprint_hex, fingerprint_matrix
from starweave.serve import StudioServer
from starweave.webexport import explorer_html
from starweave.world import World


def parse(svg: str) -> minidom.Document:
    return minidom.parseString(svg)


def run_cli(args: list[str]) -> tuple[int, str, str]:
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(args)
    return code, out.getvalue(), err.getvalue()


def _fingerprint_attr(svg: str) -> str:
    marker = 'data-fingerprint="'
    start = svg.find(marker)
    if start < 0:
        return ""
    start += len(marker)
    end = svg.find('"', start)
    return svg[start:end]


class VersionTests(unittest.TestCase):
    def test_version_is_080(self) -> None:
        # Package version advances with each release; 0.8 features remain.
        self.assertGreaterEqual(tuple(int(p) for p in __version__.split(".")[:2]), (0, 8))


class LandscapePrintTests(unittest.TestCase):
    def test_landscape_swaps_portrait_dimensions(self) -> None:
        self.assertEqual(parse_print("a4-landscape"), (1123, 794))
        self.assertEqual(parse_print("a3-landscape"), (1587, 1123))
        self.assertEqual(parse_print("letter-landscape"), (1056, 816))
        self.assertEqual(parse_print("tabloid-landscape"), (1632, 1056))
        self.assertEqual(parse_print("poster-18x24-landscape"), (2304, 1728))

    def test_landscape_300dpi(self) -> None:
        self.assertEqual(parse_print("a4-landscape", 300), (3508, 2480))
        self.assertEqual(parse_print("letter-landscape", 300), (3300, 2550))

    def test_portrait_presets_unchanged(self) -> None:
        self.assertEqual(parse_print("a4"), (794, 1123))
        self.assertEqual(
            set(PRINT_PRESETS),
            {"a4", "a3", "letter", "tabloid", "poster-18x24"},
        )

    def test_cli_print_a4_landscape(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "a4l.svg"
            code, _, _ = run_cli([
                "wide sky", "--print", "a4-landscape", "--out", str(out),
                "--stars", "16", "--quiet",
            ])
            self.assertEqual(code, 0)
            svg = out.read_text(encoding="utf-8")
            self.assertIn('width="1123"', svg)
            self.assertIn('height="794"', svg)

    def test_unknown_landscape_base_errors(self) -> None:
        with self.assertRaises(ValueError):
            parse_print("desktop-landscape")


class FingerprintTests(unittest.TestCase):
    def test_layer_registered(self) -> None:
        names = {layer.name for layer in DEFAULT_LAYERS}
        self.assertIn("fingerprint", names)
        self.assertIsInstance(Fingerprint(), Fingerprint)

    def test_default_render_has_no_glyph(self) -> None:
        svg = render_poster("plain sky", width=400, height=300, stars=20)
        self.assertNotIn("data-fingerprint", svg)
        self.assertNotIn("-fingerprint", svg)
        params = json.loads(
            parse(svg).getElementsByTagName("starweave")[0].getAttribute("data-params")
        )
        self.assertNotIn("fingerprint", params)

    def test_same_seed_same_glyph_different_seeds_differ(self) -> None:
        a1 = render_poster("glyph alpha", width=400, height=300, stars=20, fingerprint=True)
        a2 = render_poster("glyph alpha", width=400, height=300, stars=20, fingerprint=True)
        b1 = render_poster("glyph beta", width=400, height=300, stars=20, fingerprint=True)
        self.assertEqual(_fingerprint_attr(a1), _fingerprint_attr(a2))
        self.assertTrue(_fingerprint_attr(a1))
        self.assertNotEqual(_fingerprint_attr(a1), _fingerprint_attr(b1))
        parse(a1)
        parse(b1)

    def test_stamp_also_draws_fingerprint(self) -> None:
        stamped = render_poster("stamp glyph", width=400, height=300, stars=18, stamp=True)
        self.assertIn("data-fingerprint", stamped)
        world = World.from_seed("stamp glyph", "aurora")
        opts = RenderOptions(width=400, height=300, stars=18, stamp=True)
        self.assertEqual(_fingerprint_attr(stamped), fingerprint_hex(world, opts))

    def test_matrix_is_8x8(self) -> None:
        grid = fingerprint_matrix("ffffffffffffffff")
        self.assertEqual(len(grid), 8)
        self.assertTrue(all(len(row) == 8 for row in grid))
        self.assertTrue(all(bit == 1 for row in grid for bit in row))
        empty = fingerprint_matrix("0000000000000000")
        self.assertTrue(all(bit == 0 for row in empty for bit in row))

    def test_cli_fingerprint(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "fp.svg"
            code, _, _ = run_cli([
                "cli glyph", "--fingerprint", "--out", str(out),
                "--width", "360", "--height", "240", "--stars", "14", "--quiet",
            ])
            self.assertEqual(code, 0)
            self.assertIn("data-fingerprint", out.read_text(encoding="utf-8"))

    def test_fingerprint_stream_independent(self) -> None:
        w = World.from_seed("stream island mark", "ember")
        a = w.stream("fingerprint").random()
        b = w.stream("stars").random()
        self.assertNotEqual(a, b)
        self.assertEqual(a, w.stream("fingerprint").random())

    def test_default_bytes_match_without_flag(self) -> None:
        plain = render_poster("stable default", width=360, height=240, stars=16)
        again = render_poster("stable default", width=360, height=240, stars=16, fingerprint=False)
        self.assertEqual(plain, again)


class PackTests(unittest.TestCase):
    def test_cli_pack_zip_members(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            dest = Path(directory) / "pack.zip"
            code, stdout, _ = run_cli([
                "pack", "alpha sky", "beta sky", "gamma sky",
                "--out", str(dest), "--width", "320", "--height", "200",
                "--stars", "12", "--quiet",
            ])
            self.assertEqual(code, 0)
            self.assertTrue(dest.is_file())
            with zipfile.ZipFile(dest) as zf:
                names = set(zf.namelist())
                self.assertIn("manifest.json", names)
                svgs = [n for n in names if n.endswith(".svg")]
                self.assertEqual(len(svgs), 3)
                manifest = json.loads(zf.read("manifest.json"))
            self.assertEqual(manifest["count"], 3)
            self.assertEqual(len(manifest["members"]), 3)
            for member in manifest["members"]:
                self.assertIn("seed", member)
                self.assertIn("hash", member)
                self.assertIn("palette", member)
                self.assertIn("size", member)
                self.assertEqual(member["size"], [320, 200])
                self.assertEqual(len(member["hash"]), 10)

    def test_seed_list_pack_flag(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            seeds = Path(directory) / "seeds.txt"
            seeds.write_text("one seed\n# skip\ntwo seed\n", encoding="utf-8")
            dest = Path(directory) / "from-list.zip"
            code, _, _ = run_cli([
                "--seed-list", str(seeds), "--pack", str(dest),
                "--width", "280", "--height", "180", "--stars", "10", "--quiet",
            ])
            self.assertEqual(code, 0)
            with zipfile.ZipFile(dest) as zf:
                self.assertIn("manifest.json", zf.namelist())
                self.assertEqual(len([n for n in zf.namelist() if n.endswith(".svg")]), 2)


class AtlasTests(unittest.TestCase):
    def test_json_length_matches_seeds(self) -> None:
        seeds = ["atlas one", "atlas two", "atlas three"]
        rows = build_atlas(seeds)
        self.assertEqual(len(rows), 3)
        for seed, row in zip(seeds, rows):
            self.assertEqual(row["seed"], seed)
            self.assertIn("world_name", row)
            self.assertIsInstance(row["features"], list)
            self.assertIn("epigraph", row)
            self.assertIn("constellation_name", row)
            world = World.from_seed(seed, "aurora")
            self.assertEqual(row["world_name"], world.name)
            self.assertEqual(row["epigraph"], world.epigraph)
            self.assertEqual(row["constellation_name"], constellation_catalog_name(world))

    def test_cli_atlas_seed_list(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            seeds = Path(directory) / "seeds.txt"
            lines = ["harbor wind", "ember tide", "quiet meridian"]
            seeds.write_text("\n".join(lines) + "\n", encoding="utf-8")
            out = Path(directory) / "atlas.json"
            code, _, _ = run_cli([
                "atlas", "--seed-list", str(seeds), "--json", str(out), "--quiet",
            ])
            self.assertEqual(code, 0)
            data = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(len(data), 3)
            self.assertEqual([row["seed"] for row in data], lines)


class ServeTests(unittest.TestCase):
    server: StudioServer

    @classmethod
    def setUpClass(cls) -> None:
        cls.server = StudioServer(port=0)
        cls.server.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.stop()

    def _get(self, path: str) -> tuple[int, str, str]:
        conn = http.client.HTTPConnection("127.0.0.1", self.server.port, timeout=8)
        try:
            conn.request("GET", path)
            resp = conn.getresponse()
            body = resp.read().decode("utf-8")
            ctype = resp.getheader("Content-Type") or ""
            return resp.status, body, ctype
        finally:
            conn.close()

    def test_binds_localhost(self) -> None:
        self.assertEqual(self.server.host, "127.0.0.1")
        self.assertEqual(self.server.httpd.server_address[0], "127.0.0.1")

    def test_render_svg_is_real_poster(self) -> None:
        status, body, ctype = self._get("/render.svg?seed=orbit%20coffee&palette=aurora")
        self.assertEqual(status, 200)
        self.assertIn("svg", ctype)
        self.assertIn("<svg", body)
        self.assertIn("orbit coffee", body)
        parse(body)
        params = json.loads(
            parse(body).getElementsByTagName("starweave")[0].getAttribute("data-params")
        )
        self.assertEqual(params["world"]["seed"], "orbit coffee")
        expected = render_poster("orbit coffee", palette="aurora")
        self.assertEqual(body, expected)

    def test_render_print_and_theme(self) -> None:
        status, body, _ = self._get("/render.svg?seed=print%20lab&print=a4&theme=ice")
        self.assertEqual(status, 200)
        self.assertIn('width="794"', body)
        self.assertIn('height="1123"', body)
        self.assertIn("print lab", body)

    def test_index_is_explorer(self) -> None:
        status, body, ctype = self._get("/")
        self.assertEqual(status, 200)
        self.assertIn("html", ctype)
        self.assertIn("/render.svg", body)
        self.assertIn("starweave serve", body)

    def test_compare_html(self) -> None:
        status, body, _ = self._get("/compare.html?a=seed%20alpha&b=seed%20beta")
        self.assertEqual(status, 200)
        self.assertIn("seed alpha", body)
        self.assertIn("seed beta", body)
        self.assertIn("<svg", body)


class ExplorerV080Tests(unittest.TestCase):
    def test_explorer_wired_to_render_and_serve_hint(self) -> None:
        html = explorer_html()
        self.assertIn("/render.svg", html)
        self.assertIn("starweave serve", html)
        self.assertIn("printsz", html)
        self.assertIn("a4-landscape", html)
        self.assertIn("poster-18x24", html)
        self.assertIn("download SVG", html)
        self.assertIn("copy-seed", html)
        self.assertIn("?print=", html)
        self.assertIn("epigraph", html)


if __name__ == "__main__":
    unittest.main()
