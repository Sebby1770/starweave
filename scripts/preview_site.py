"""Preview a static Studio build under /site/ on the loopback interface."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class PreviewServer(ThreadingHTTPServer):
    # A cold navigation fetches several independent ES modules in parallel.
    # Python's older five-connection backlog can drop one on a local reload.
    request_queue_size = 64


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1] / "dist"
    if not (root / "site" / ".starweave-site").is_file():
        parser.error("Build the site first with python scripts/build_site.py")
    handler = partial(SimpleHTTPRequestHandler, directory=str(root))
    with PreviewServer(("127.0.0.1", args.port), handler) as server:
        print(
            f"Preview Studio at http://127.0.0.1:{server.server_port}/site/", flush=True
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
