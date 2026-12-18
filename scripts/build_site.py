"""Build a self-hosted Starweave Studio in dist/site, including Python/WebAssembly."""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import shutil
import ssl
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "src" / "starweave"
OUTPUT = ROOT / "dist" / "site"
CACHE = ROOT / "build" / "site-cache"
VERSION = "314.0.8"
# npm view pyodide@314.0.8 dist.integrity
INTEGRITY = "74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ=="
RUNTIME = (
    "pyodide.mjs",
    "pyodide.asm.mjs",
    "pyodide.asm.wasm",
    "pyodide-lock.json",
    "python_stdlib.zip",
)
LICENSES = {
    "Pyodide": (
        "pyodide/pyodide",
        VERSION,
        "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5",
    ),
    "CPython": (
        "python/cpython",
        "v3.14.2",
        "b0e25a78cffb43f4d92de8b61ccfa1f1f98ecbc22330b54b5251e7b6ba010231",
    ),
    "Emscripten": (
        "emscripten-core/emscripten",
        "5.0.3",
        "620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86",
    ),
}


def fetch(name: str, url: str, digest: bytes, offline: bool) -> bytes:
    """Verify downloaded and cached files before unpacking anything."""
    path = CACHE / name
    if path.exists():
        data = path.read_bytes()
    elif offline:
        raise SystemExit(f"Missing {path}. Run once without --offline.")
    else:
        print(f"Fetching {name}")
        context = ssl.create_default_context()
        # Some python.org macOS installations have no configured CA bundle.
        if sys.platform == "darwin" and not context.get_ca_certs():
            context.load_verify_locations("/etc/ssl/cert.pem")
        with urllib.request.urlopen(url, context=context, timeout=60) as response:
            data = response.read(16 * 1024 * 1024)
    checksum = hashlib.sha512 if len(digest) == 64 else hashlib.sha256
    if checksum(data).digest() != digest:
        raise SystemExit(
            f"Integrity check failed for {name}. Check the source and {path}."
        )
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def runtime(site: Path, offline: bool) -> None:
    name = f"pyodide-{VERSION}.tgz"
    data = fetch(
        name,
        f"https://registry.npmjs.org/pyodide/-/{name}",
        base64.b64decode(INTEGRITY),
        offline,
    )
    directory = site / "runtime"
    directory.mkdir()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for filename in RUNTIME:
            member = archive.extractfile("package/" + filename)
            if member is None:
                raise SystemExit(f"Missing runtime file {filename}")
            (directory / filename).write_bytes(member.read())

    notices = []
    for label, (project, tag, checksum) in LICENSES.items():
        url = f"https://raw.githubusercontent.com/{project}/{tag}/LICENSE"
        text = fetch(f"{label}-LICENSE.txt", url, bytes.fromhex(checksum), offline)
        notices.append(
            f"{label} {tag}\nhttps://github.com/{project}/tree/{tag}\n\n{text.decode()}"
        )
    (site / "THIRD-PARTY.txt").write_text("\n\n".join(notices), encoding="utf-8")


def build(site: Path, offline: bool) -> None:
    runtime(site, offline)
    for asset in (PACKAGE / "static").iterdir():
        if asset.is_file() and asset.suffix.lower() in {
            ".html",
            ".js",
            ".json",
            ".css",
            ".svg",
            ".woff2",
            ".txt",
        }:
            shutil.copyfile(asset, site / asset.name)
    for module in ("renderer.js", "transport.js"):
        shutil.copyfile(ROOT / "scripts" / "site" / module, site / module)
    shutil.copyfile(ROOT / "LICENSE", site / "LICENSE.txt")
    # Stable timestamps and ordering keep rebuilds independent of checkout time.
    with zipfile.ZipFile(site / "starweave.zip", "w") as archive:
        sources = [
            *PACKAGE.glob("*.py"),
            PACKAGE / "static" / "timeline.js",
            PACKAGE / "static" / "viewer.txt",
            PACKAGE / "static" / "orbit-viewer.txt",
            *(PACKAGE / "static").glob("planet-*.js"),
            *(PACKAGE / "static").glob("orrery-*.js"),
            PACKAGE / "static" / "icons.js",
            PACKAGE / "static" / "studio.css",
            PACKAGE / "static" / "orrery.css",
        ]
        for source in sorted(sources):
            info = zipfile.ZipInfo(
                "starweave/" + source.relative_to(PACKAGE).as_posix()
            )
            archive.writestr(
                info, source.read_bytes(), compress_type=zipfile.ZIP_DEFLATED
            )
    if not (site / "index.html").is_file():
        raise SystemExit("Missing src/starweave/static/index.html")
    (site / ".starweave-site").touch()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--offline", action="store_true", help="Use verified cached files only"
    )
    args = parser.parse_args()
    OUTPUT.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent) as staging:
        site = Path(staging) / "site"
        site.mkdir()
        build(site, args.offline)
        if OUTPUT.exists():
            if not (OUTPUT / ".starweave-site").is_file():
                raise SystemExit(
                    f"Refusing to replace an unrecognized directory at {OUTPUT}"
                )
            shutil.rmtree(OUTPUT)
        site.rename(OUTPUT)
    size = sum(path.stat().st_size for path in OUTPUT.rglob("*") if path.is_file())
    print(f"Built {OUTPUT} ({size / 2**20:.1f} MiB)")


if __name__ == "__main__":
    main()
