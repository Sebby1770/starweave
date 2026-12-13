"""Exercise the same loopback HTTP interface as the bundled Studio."""

from __future__ import annotations

import hashlib
import io
import json
import threading
import unittest
import wave
from http.client import HTTPConnection

from starweave import __version__, render_poster
from starweave.palette import PALETTES
from starweave.recipe import recipe_from_svg
from starweave.sonify import SAMPLE_RATE
from starweave.studio import MAX_BODY, StudioHTTPServer


class StudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = StudioHTTPServer(0)
        cls.worker = threading.Thread(
            target=cls.server.serve_forever, args=(0.01,), daemon=True
        )
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.worker.join(2)
        cls.server.server_close()

    def request(self, path, status=200, *, body=None, headers=None, method=None):
        conn = HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)
        try:
            if isinstance(body, dict):
                body = json.dumps(body).encode()
            headers = {"Content-Type": "application/json", **(headers or {})}
            conn.request(
                method or ("POST" if body is not None else "GET"), path, body, headers
            )
            response = conn.getresponse()
            data = response.read()
            self.assertEqual(response.status, status, data[:200])
            if method != "HEAD":
                self.assertEqual(int(response.headers["Content-Length"]), len(data))
                if response.headers.get_content_type() == "application/json":
                    data = json.loads(data)
            if status >= 400:
                self.assertTrue(data["error"])
            return data, response.headers
        finally:
            conn.close()

    def test_loopback_static_assets_and_headers(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        index, headers = self.request("/?v=1")
        self.assertIn(b"starweave", index.lower())
        self.assertEqual(headers.get_content_type(), "text/html")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        data, head = self.request("/index.html", method="HEAD")
        self.assertEqual(data, b"")
        self.assertEqual(int(head["Content-Length"]), len(index))
        for path in (
            "/../studio.py",
            "/%2e%2e/index.html",
            "/.git/config",
            "/api/no-such-resource",
        ):
            self.request(path, 404)

    def test_catalog(self):
        data, _ = self.request("/api/catalog")
        self.assertEqual(data["version"], __version__)
        self.assertEqual(
            {palette["name"] for palette in data["palettes"]}, set(PALETTES)
        )
        for palette in data["palettes"]:
            self.assertTrue(palette["frontier"])
        self.assertEqual(set(data["layers"]), {"frontier", "classic", "tidal", "metropolis"})
        for layers in data["layers"].values():
            self.assertTrue(layers)
            self.assertEqual(len(layers), len(set(layers)))

    def test_render_replay_and_cache(self):
        payload = {
            "seed": "Coral & Δ <雪>",
            "palette": "auto",
            "variant": -7,
            "animate": True,
        }
        data, headers = self.request(
            "/api/render", body=payload, headers={"Origin": self.server.url.rstrip("/")}
        )
        self.assertEqual(headers["X-Starweave-Cache"], "miss")
        svg = data["svg"]
        recipe = recipe_from_svg(svg)
        self.assertEqual(recipe["style"], "frontier")
        self.assertEqual(recipe["seed"], payload["seed"])
        self.assertEqual(data["metadata"]["recipe"], recipe)
        self.assertEqual(data["sha256"], hashlib.sha256(svg.encode()).hexdigest())
        self.assertEqual(svg, render_poster(**payload, style="frontier"))
        # Explicit defaults, JSON order and auto palette spelling are irrelevant.
        again, headers = self.request("/api/render", body=recipe)
        self.assertEqual(headers["X-Starweave-Cache"], "hit")
        self.assertEqual(again, data)
        changed, headers = self.request(
            "/api/render", body={**payload, "title": "Other"}
        )
        self.assertEqual(headers["X-Starweave-Cache"], "miss")
        self.assertNotEqual(changed["sha256"], data["sha256"])
        stats, _ = self.request("/api/stats")
        self.assertGreaterEqual(stats["hits"], 1)
        self.assertGreaterEqual(stats["misses"], 2)
        self.assertGreater(stats["bytes"], 0)
        self.assertLessEqual(stats["bytes"], stats["max_bytes"])
        self.assertEqual(stats["in_flight"], 0)
        self.assertNotIn("Coral", str(stats))

    def test_classic_subset(self):
        payload = {
            "seed": "Moonrise",
            "style": "classic",
            "theme": "ice",
            "caption": "A & B",
            "layers": ["background", "stars"],
            "minify": True,
            "sector_stamp": True,
        }
        data, _ = self.request("/api/render", body=payload)
        recipe = data["metadata"]["recipe"]
        self.assertEqual(recipe["palette"], "glacier")
        self.assertEqual(recipe["layers"], payload["layers"])
        self.assertIn("sector", data["metadata"])

    def test_audio_cache_ignores_visual_edits(self):
        payload = {"seed": "Music", "theme": "ember", "seconds": 1}
        data, headers = self.request("/api/audio", body=payload)
        self.assertEqual(headers.get_content_type(), "audio/wav")
        with wave.open(io.BytesIO(data), "rb") as audio:
            self.assertEqual(audio.getnframes(), SAMPLE_RATE)
            self.assertEqual(audio.getsampwidth(), 2)
        again, headers = self.request(
            "/api/audio", body={**payload, "width": 360, "stamp": True}
        )
        self.assertEqual(data, again)
        self.assertEqual(headers["X-Starweave-Cache"], "hit")
        for seconds in (True, 0, 31, 2.5):
            self.request("/api/audio", 400, body={**payload, "seconds": seconds})

    def test_bad_inputs_fail_before_rendering(self):
        stats, _ = self.request("/api/stats")
        for body in (
            b"{",
            b"[]",
            b'{"seed":"a","seed":"b"}',
            b"\xff",
            {},
            {"seed": "  "},
            {"seed": "\x00"},
            {"seed": "x" * 257},
            {"seed": "a", "width": 8193},
            {"seed": "a", "stars": True},
            {"seed": "a", "planets": 25},
            {"seed": "a", "layers": [[]]},
            {"seed": "a", "style": "surprise"},
            {"seed": "a", "palette": "missing"},
            {"seed": "a", "animate": "true"},
            {"seed": "a", "layers": ["missing"]},
            {"seed": "a", "unknown": False},
        ):
            with self.subTest(payload=body):
                self.request("/api/render", 400, body=body)
        self.request("/api/render", 413, body=b"x" * (MAX_BODY + 1))
        self.request(
            "/api/render", 415, body=b"{}", headers={"Content-Type": "text/plain"}
        )
        self.request("/api/render", 405)
        self.request(
            "/api/render", 403, body={}, headers={"Origin": "https://example.com"}
        )
        self.request("/api/catalog", 403, headers={"Host": "other.example"})
        self.assertEqual(self.request("/api/stats")[0], stats)
