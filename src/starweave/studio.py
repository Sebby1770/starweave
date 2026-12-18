"""Local, stateless Starweave Studio and its JSON render API."""

from __future__ import annotations

import argparse
import logging
import re
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.resources import files
from socket import socket
from typing import Any

from .studio_api import JSON, MAX_BODY as MAX_BODY, RequestError, StudioAPI, body_limit, json_bytes

DEFAULT_PORT = 8741
_ASSETS = {
    "html": "text/html; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "svg": "image/svg+xml",
    "woff2": "font/woff2",
}
_CSP = (
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
    "worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
)


class _Handler(BaseHTTPRequestHandler):
    server: StudioHTTPServer
    timeout = 10  # idle socket timeout, including incomplete request bodies
    server_version = "Starweave"
    sys_version = ""

    def log_message(self, format: str, *args: Any) -> None:
        # Request URLs can contain private user input. Do not log them.
        pass

    def _send(
        self, status: int, mime: str, data: bytes, cache: str | None = None
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", _CSP)
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        if cache is not None:
            self.send_header("X-Starweave-Cache", cache)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_error(
        self, code: int, message: str | None = None, explain: str | None = None
    ) -> None:
        self.close_connection = True
        self._send(
            code, JSON, json_bytes({"error": message or self.responses[code][0]})
        )

    def _check_origin(self) -> None:
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        if len(hosts) != 1 or hosts[0].lower() not in self.server.hosts:
            raise RequestError(403, "Use the Studio localhost URL.")
        origin = "http://" + hosts[0].lower()
        if origins and origins != [origin.removesuffix(":80")]:
            raise RequestError(403, "Cross-origin requests are disabled.")

    def _read_json(self, path: str) -> str:
        if self.headers.get_content_type() != "application/json":
            raise RequestError(415, "Expected application/json.")
        sizes = self.headers.get_all("Content-Length", [])
        if "Transfer-Encoding" in self.headers or len(sizes) != 1:
            raise RequestError(411, "Send a single Content-Length header.")
        if not re.fullmatch("[0-9]+", sizes[0]):
            raise RequestError(400, "Invalid Content-Length.")
        if len(sizes[0]) > 10 or int(sizes[0]) > body_limit(path):
            raise RequestError(413, f"Request too large. Maximum {body_limit(path)//1024} KiB.")
        try:
            raw = self.rfile.read(int(sizes[0]))
        except TimeoutError as exc:
            raise RequestError(408, "Timed out reading request body.") from exc
        if len(raw) != int(sizes[0]):
            raise RequestError(400, "Incomplete request body.")
        try:
            return raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise RequestError(400, "Expected UTF-8 JSON.") from exc

    def _static(self, path: str) -> None:
        name = "index.html" if path == "/" else path.removeprefix("/")
        ext = name.rpartition(".")[2]
        parts = name.split("/")
        if ext in _ASSETS and all(
            re.fullmatch("[A-Za-z0-9_-][A-Za-z0-9_.-]*", p) for p in parts
        ):
            asset = files("starweave").joinpath("static")
            for part in parts:
                asset = asset.joinpath(part)
            try:
                data = asset.read_bytes()
            except OSError:
                pass
            else:
                self._send(200, _ASSETS[ext], data)
                return
        raise RequestError(404, "Unknown Studio resource.")

    def _dispatch(self) -> None:
        try:
            self._check_origin()
            path = self.path.partition("?")[0]
            if path.startswith("/api/"):
                body = self._read_json(path) if self.command == "POST" else None
                self._send(*self.server.api.request(path, body))
            elif self.command == "POST":
                raise RequestError(404, "Unknown Studio endpoint.")
            else:
                self._static(path)
        except RequestError as exc:
            self.send_error(exc.status, str(exc))
        except (ConnectionError, TimeoutError):
            # Browsers can cancel a preview while its replacement is rendering.
            pass
        except Exception:
            logging.exception("Studio request failed")
            self.send_error(500, "Studio could not complete this request.")

    do_GET = do_POST = do_HEAD = _dispatch


class StudioHTTPServer(ThreadingHTTPServer):
    """Loopback only. Bound idle connections separately from active render jobs."""

    # Allow bursts of module requests to queue on a cold browser load.
    # The semaphore below still bounds the number of active handlers.
    request_queue_size = 64

    def __init__(self, port: int = DEFAULT_PORT, *, max_bytes: int = 32 * 1024 * 1024):
        self.api = StudioAPI(max_bytes)
        self._connections = threading.BoundedSemaphore(16)
        super().__init__(("127.0.0.1", port), _Handler)
        self.hosts = {f"127.0.0.1:{self.server_port}", f"localhost:{self.server_port}"}
        if self.server_port == 80:
            self.hosts.update({"127.0.0.1", "localhost"})

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_port}/"

    def verify_request(self, request: socket, client_address: tuple[str, int]) -> bool:
        return self._connections.acquire(timeout=0.25)

    def process_request_thread(
        self, request: socket, client_address: tuple[str, int]
    ) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._connections.release()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="starweave studio", description=__doc__)
    parser.add_argument(
        "--port", type=int, default=DEFAULT_PORT, help="Port (0 selects a free port)"
    )
    parser.add_argument(
        "--open", action="store_true", help="Open Studio in your browser"
    )
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    try:
        server = StudioHTTPServer(args.port)
    except OSError as exc:
        parser.error(f"Could not start Studio ({exc}). Try --port 0.")
    with server:
        print(f"Starweave Studio  {server.url}", flush=True)
        if args.open:
            webbrowser.open(server.url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
    return 0
