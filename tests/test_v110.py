"""Tests for 1.1.0: sqlite catalogue, --record, and /catalogue.html."""

from __future__ import annotations

import contextlib
import hashlib
import http.client
import inspect
import io
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from starweave import __version__, catalogue_html, recent, record_render, render_poster
from starweave.cli import main
from starweave.serve import StudioServer, run_studio
from starweave.world import World

_FLAG_KEYS = ("lensing", "occultation", "volume", "spectral")
_HOME_DB = Path.home() / ".starweave" / "catalogue.sqlite"


def run_cli(args: list[str]) -> tuple[int, str, str]:
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(args)
    return code, out.getvalue(), err.getvalue()


def _home_snapshot() -> tuple[bool, int | None, int | None]:
    if not _HOME_DB.exists():
        return (False, None, None)
    stat = _HOME_DB.stat()
    return (True, stat.st_size, stat.st_mtime_ns)


def _flags(seed: str, palette: str) -> dict[str, bool]:
    world = World.from_seed(seed, palette)
    return {name: bool(world.features[name]) for name in _FLAG_KEYS}


class CatalogueTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.db = self.tmp / "catalogue.sqlite"
        self._prev = os.environ.get("STARWEAVE_DB")
        os.environ["STARWEAVE_DB"] = str(self.db)
        self._home_before = _home_snapshot()

    def tearDown(self) -> None:
        try:
            self.assertEqual(_home_snapshot(), self._home_before)
        finally:
            if self._prev is None:
                os.environ.pop("STARWEAVE_DB", None)
            else:
                os.environ["STARWEAVE_DB"] = self._prev
            self._tmp.cleanup()

    def test_version_is_110(self) -> None:
        self.assertGreaterEqual(tuple(map(int, __version__.split("."))), (1, 1, 0))
        self.assertIs(inspect.signature(StudioServer.__init__).parameters["record"].default, False)
        self.assertIs(inspect.signature(run_studio).parameters["record"].default, True)

    def test_record_then_recent_hashes_svg_and_stores_no_payload(self) -> None:
        seed = "catalogue seed"
        palette = "aurora"
        svg = render_poster(seed, palette=palette, width=160, height=100, stars=8, planets=1)
        older = render_poster("older sky", palette="ember", width=160, height=100, stars=8, planets=1)
        record_render("older sky", "ember", _flags("older sky", "ember"), older)
        row = record_render(seed, palette, _flags(seed, palette), svg)
        rows = recent()
        self.assertEqual([item["seed"] for item in rows], [seed, "older sky"])
        digest = hashlib.sha256(svg.encode("utf-8")).hexdigest()
        self.assertEqual(row["sha256"], digest)
        self.assertEqual(rows[0]["sha256"], digest)
        self.assertEqual(rows[0]["palette"], palette)
        self.assertEqual(rows[0]["flags"], _flags(seed, palette))
        self.assertEqual(set(rows[0]["flags"]), set(_FLAG_KEYS))
        self.assertTrue(all(isinstance(value, bool) for value in rows[0]["flags"].values()))
        blob = self.db.read_bytes()
        self.assertNotIn(b"<svg", blob)
        text = self.db.read_text(encoding="utf-8", errors="replace")
        self.assertNotIn("<svg", text)
        conn = sqlite3.connect(self.db)
        try:
            columns = [info[1] for info in conn.execute("PRAGMA table_info(skies)")]
            stored = "\n".join(
                str(item)
                for item in conn.execute(
                    "SELECT id, created, seed, palette, flags, sha256 FROM skies"
                )
            )
        finally:
            conn.close()
        self.assertEqual(columns, ["id", "created", "seed", "palette", "flags", "sha256"])
        self.assertNotIn("<svg", stored)
        self.assertNotIn(svg[svg.find("<svg") : svg.find("<svg") + 80], stored)

    def test_catalogue_html_links_render_and_includes_seed(self) -> None:
        seed = "catalogue seed"
        svg = render_poster(seed, palette="aurora", width=160, height=100, stars=8, planets=1)
        record_render(seed, "aurora", _flags(seed, "aurora"), svg)
        html_path = self.tmp / "out.html"
        code, out, err = run_cli(["catalogue", "--html", str(html_path)])
        self.assertEqual(code, 0, msg=err)
        self.assertIn(str(html_path), out)
        html = html_path.read_text(encoding="utf-8")
        self.assertIn("/render.svg", html)
        self.assertIn(seed, html)
        self.assertIn("/render.svg?seed=catalogue%20seed", html)
        self.assertIn("palette=aurora", html)
        self.assertNotIn("<svg", html)
        self.assertEqual(html, catalogue_html(recent()))

    def test_studio_records_render_and_serves_catalogue(self) -> None:
        seed = "studio catalogue"
        server = StudioServer(port=0, record=True).start()
        try:
            self.assertEqual(server.host, "127.0.0.1")
            conn = http.client.HTTPConnection(server.host, server.port, timeout=30)
            conn.request(
                "GET",
                "/render.svg?seed=studio%20catalogue&palette=aurora&stars=8&width=160&height=100&planets=1",
            )
            resp = conn.getresponse()
            body = resp.read()
            self.assertEqual(resp.status, 200)
            self.assertIn(b"<svg", body)
            conn.close()
            rows = recent()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["seed"], seed)
            self.assertEqual(rows[0]["palette"], "aurora")
            self.assertEqual(rows[0]["sha256"], hashlib.sha256(body).hexdigest())
            self.assertEqual(rows[0]["flags"], _flags(seed, "aurora"))
            self.assertNotIn(b"<svg", self.db.read_bytes())
            conn = http.client.HTTPConnection(server.host, server.port, timeout=30)
            conn.request("GET", "/catalogue.html")
            resp = conn.getresponse()
            page = resp.read().decode("utf-8")
            self.assertEqual(resp.status, 200)
            self.assertIn(seed, page)
            self.assertIn("/render.svg", page)
            self.assertNotIn("<svg", page)
            conn.close()
        finally:
            server.stop()

    def test_render_without_record_does_not_create_db(self) -> None:
        poster = self.tmp / "poster.svg"
        code, _out, err = run_cli([
            "quiet field",
            "--palette", "aurora",
            "--out", str(poster),
            "--width", "160",
            "--height", "100",
            "--stars", "8",
            "--planets", "1",
            "--quiet",
        ])
        self.assertEqual(code, 0, msg=err)
        self.assertTrue(poster.is_file())
        self.assertIn("<svg", poster.read_text(encoding="utf-8"))
        self.assertFalse(self.db.exists())

    def test_studio_default_does_not_record(self) -> None:
        server = StudioServer(port=0).start()
        try:
            conn = http.client.HTTPConnection(server.host, server.port, timeout=30)
            conn.request("GET", "/render.svg?seed=unrecorded&stars=8&width=160&height=100&planets=1")
            resp = conn.getresponse()
            body = resp.read()
            self.assertEqual(resp.status, 200)
            self.assertIn(b"<svg", body)
            conn.close()
        finally:
            server.stop()
        self.assertFalse(self.db.exists())

    def test_cli_record_matches_svg_hash(self) -> None:
        seed = "recorded field"
        poster = self.tmp / "poster.svg"
        code, _out, err = run_cli([
            seed,
            "--palette", "ember",
            "--out", str(poster),
            "--width", "160",
            "--height", "100",
            "--stars", "8",
            "--planets", "1",
            "--record",
            "--quiet",
        ])
        self.assertEqual(code, 0, msg=err)
        svg = poster.read_text(encoding="utf-8")
        rows = recent()
        self.assertEqual(rows[0]["seed"], seed)
        self.assertEqual(rows[0]["palette"], "ember")
        self.assertEqual(rows[0]["sha256"], hashlib.sha256(svg.encode("utf-8")).hexdigest())
        self.assertEqual(rows[0]["flags"], _flags(seed, "ember"))
        code, table, err = run_cli(["catalogue"])
        self.assertEqual(code, 0, msg=err)
        self.assertIn(seed, table)
        self.assertIn(rows[0]["sha256"], table)


if __name__ == "__main__":
    unittest.main()
