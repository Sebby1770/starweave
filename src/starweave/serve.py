"""Local studio HTTP server — stdlib only, bound to 127.0.0.1."""

from __future__ import annotations

import http.server
import socketserver
import sys
import threading
from typing import Any
from urllib.parse import parse_qs, urlparse

from .compare import render_compare_html
from .options import DEFAULT_HEIGHT, DEFAULT_PLANETS, DEFAULT_STARS, DEFAULT_WIDTH, parse_print
from .palette import CHOICES
from .render import render_poster
from .themes import THEME_CHOICES
from .webexport import explorer_html

DEFAULT_PORT = 8765
STUDIO_HOST = "127.0.0.1"


def _first(qs: dict[str, list[str]], name: str, default: str = "") -> str:
    vals = qs.get(name)
    if not vals:
        return default
    return vals[0]


def _as_int(raw: str, default: int, *, lo: int = 1, hi: int = 20_000) -> int:
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"not an integer: {raw!r}") from exc
    if value < lo or value > hi:
        raise ValueError(f"value {value} out of range {lo}..{hi}")
    return value


def _as_flag(raw: str) -> bool:
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def render_from_query(qs: dict[str, list[str]]) -> str:
    """Render a poster from ``/render.svg`` query parameters."""

    seed = _first(qs, "seed", "starweave") or "starweave"
    palette = _first(qs, "palette", "aurora") or "aurora"
    if palette not in CHOICES:
        raise ValueError(f"unknown palette {palette!r}")
    theme = _first(qs, "theme", "") or None
    if theme is not None and theme not in THEME_CHOICES:
        raise ValueError(f"unknown theme {theme!r}")
    width = _as_int(_first(qs, "width"), DEFAULT_WIDTH)
    height = _as_int(_first(qs, "height"), DEFAULT_HEIGHT)
    dpi = _as_int(_first(qs, "dpi"), 96, hi=600)
    print_spec = _first(qs, "print", "")
    if print_spec:
        width, height = parse_print(print_spec, dpi)
    stars = _as_int(_first(qs, "stars"), DEFAULT_STARS, hi=5000)
    planets = _as_int(_first(qs, "planets"), DEFAULT_PLANETS, hi=32)
    variant = _as_int(_first(qs, "variant"), 0, lo=0, hi=10_000)
    caption = _first(qs, "caption", "") or None
    title = _first(qs, "title", "") or None
    return render_poster(
        seed,
        width=width,
        height=height,
        stars=stars,
        planets=planets,
        palette=palette,
        title=title,
        show_title=not _as_flag(_first(qs, "no_title")),
        animate=_as_flag(_first(qs, "animate")),
        variant=variant,
        stamp=_as_flag(_first(qs, "stamp")),
        fingerprint=_as_flag(_first(qs, "fingerprint")),
        theme=theme,
        minify=_as_flag(_first(qs, "minify")),
        caption=caption,
    )


def compare_from_query(qs: dict[str, list[str]]) -> str:
    seed_a = _first(qs, "a", "") or _first(qs, "seed_a", "starweave")
    seed_b = _first(qs, "b", "") or _first(qs, "seed_b", seed_a)
    palette = _first(qs, "palette", "aurora") or "aurora"
    theme = _first(qs, "theme", "") or None
    width = _as_int(_first(qs, "width"), 720)
    height = _as_int(_first(qs, "height"), 450)
    print_spec = _first(qs, "print", "")
    if print_spec:
        dpi = _as_int(_first(qs, "dpi"), 96, hi=600)
        width, height = parse_print(print_spec, dpi)
    stars = _as_int(_first(qs, "stars"), 180, hi=5000)
    planets = _as_int(_first(qs, "planets"), DEFAULT_PLANETS, hi=32)
    return render_compare_html(
        seed_a,
        seed_b,
        palette=palette,
        width=width,
        height=height,
        stars=stars,
        planets=planets,
        theme=theme,
        caption=_first(qs, "caption", "") or None,
    )


class StudioHandler(http.server.BaseHTTPRequestHandler):
    """GET / explorer, GET /render.svg real poster, GET /compare.html."""

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def do_GET(self) -> None:  # noqa: N802 - http.server API
        parsed = urlparse(self.path)
        path = parsed.path or "/"
        qs = parse_qs(parsed.query, keep_blank_values=True)
        try:
            if path in {"/", "/index.html", "/explorer.html"}:
                self._send(200, "text/html; charset=utf-8", explorer_html())
                return
            if path == "/render.svg":
                svg = render_from_query(qs)
                self._send(200, "image/svg+xml; charset=utf-8", svg)
                return
            if path == "/compare.html":
                html = compare_from_query(qs)
                self._send(200, "text/html; charset=utf-8", html)
                return
            if path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
                return
        except ValueError as exc:
            self._send(400, "text/plain; charset=utf-8", f"starweave: {exc}\n")
            return
        self._send(404, "text/plain; charset=utf-8", "not found\n")

    def _send(self, status: int, content_type: str, body: str) -> None:
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


class StudioServer:
    """Background-thread studio, used by tests and ``starweave serve``."""

    def __init__(self, port: int = 0, host: str = STUDIO_HOST) -> None:
        if host != STUDIO_HOST:
            raise ValueError(f"studio binds {STUDIO_HOST} only")

        class _StudioTCPServer(socketserver.ThreadingTCPServer):
            allow_reuse_address = True
            daemon_threads = True

        self.httpd = _StudioTCPServer((host, port), StudioHandler)
        self.host = host
        self.port = int(self.httpd.server_address[1])
        self._thread: threading.Thread | None = None

    @property
    def url(self) -> str:
        return f"http://{self.host}:{self.port}/"

    def start(self) -> "StudioServer":
        self._thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        if self._thread is not None:
            self._thread.join(timeout=2)
            self._thread = None

    def serve_forever(self) -> None:
        try:
            self.httpd.serve_forever()
        finally:
            self.httpd.server_close()


def run_studio(port: int = DEFAULT_PORT, *, open_browser: bool = False) -> int:
    """Block on a localhost studio. Returns 0 after shutdown."""

    server = StudioServer(port=port)
    print(f"Serving Starweave studio on {server.url}")
    print("  GET /              explorer (wired to /render.svg)")
    print("  GET /render.svg    real render_poster SVG")
    print("  GET /compare.html  two-seed compare")
    if open_browser:
        import webbrowser

        webbrowser.open(server.url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    return 0
