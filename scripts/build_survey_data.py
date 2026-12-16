"""Regenerate the two public Kepler Q1 samples. See docs/survey-data.md."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import ssl
import statistics
import struct
import subprocess
import sys
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = "https://archive.stsci.edu/pub/kepler/lightcurves"
CATALOG = "https://exoplanetarchive.ipac.caltech.edu/overview"
# Reference periods from the Q1–Q17 DR25 supplemental KOI table.
TARGETS = (
    (
        "Kepler-1",
        "11446443",
        "TrES-2 b",
        2.470613377,
        "KIC%2011446443",
        "10bfca91bdd928deda2e638de7a27cdc940b879452408a96b5be6146944639e9",
    ),
    (
        "Kepler-6",
        "10874614",
        "Kepler-6 b",
        3.234699282,
        "Kepler-6",
        "9fa1cfd9ec06c1640dd622cbcc68808219d6d7af8630798d2402e97509d1d615",
    ),
)


def download(source: str) -> bytes:
    """Use the system trust store on Macs missing Python's CA bundle."""
    try:
        with urlopen(source, timeout=30) as response:
            return response.read(1_000_000)
    except URLError as exc:
        if sys.platform != "darwin" or not isinstance(
            exc.reason, ssl.SSLCertVerificationError
        ):
            raise
        # The macOS client consults Keychain. Keep HTTPS verification on.
        return subprocess.check_output(
            [
                "/usr/bin/curl",
                "--disable",
                "--fail",
                "--silent",
                "--show-error",
                "--location",
                "--proto",
                "=https",
                "--max-time",
                "30",
                "--max-filesize",
                "1000000",
                source,
            ]
        )


def extract(raw: bytes, checksum: str) -> tuple[list[float], list[float]]:
    """Read only these two pinned FITS tables, never arbitrary FITS files."""
    if hashlib.sha256(raw).hexdigest() != checksum:
        raise ValueError(
            "Kepler source SHA-256 mismatch. Check the product and release."
        )

    # After two primary and five extension header blocks, the LIGHTCURVE table
    # has 1,639 big-endian 100-byte rows. TIME, PDCSAP_FLUX and SAP_QUALITY
    # are at offsets 0, 32 and 40 (TFORM1 = D, TFORM8 = E, TFORM10 = J).
    row = struct.Struct(">d24xf4xi56x")
    start = 7 * 2880
    table = memoryview(raw)[start : start + 1639 * row.size]
    clean = [
        (t, f)
        for t, f, quality in row.iter_unpack(table)
        if quality == 0 and math.isfinite(t) and math.isfinite(f) and f > 0
    ]
    median = statistics.median(f for _, f in clean)
    return [round(t, 8) for t, _ in clean], [round(f / median, 8) for _, f in clean]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fits-dir", type=Path, help="Read downloaded files instead of using MAST"
    )
    args = parser.parse_args()

    samples = []
    for name, kic, planet, period, slug, checksum in TARGETS:
        ident = kic.zfill(9)
        filename = f"kplr{ident}-2009166043257_llc.fits"
        source = f"{ARCHIVE}/{ident[:4]}/{ident}/{filename}"
        if args.fits_dir:
            raw = (args.fits_dir / filename).read_bytes()
        else:
            raw = download(source)
        times, fluxes = extract(raw, checksum)
        samples.append(
            {
                "id": name.lower(),
                "name": name,
                "mission": "Kepler · Q1",
                "kic": kic,
                "referencePeriod": period,
                "referenceName": planet,
                "source": source,
                "referenceUrl": f"{CATALOG}/{slug}",
                "time": times,
                "flux": fluxes,
            }
        )
        print(f"{name}  {len(times)} samples  {times[0]} to {times[-1]} BKJD")

    data = json.dumps(
        samples, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    )
    script = ROOT / "src/starweave/static/survey-data.js"
    script.write_bytes(f"globalThis.SurveyData = {data};\n".encode("utf-8"))
    first = samples[0]
    pairs = zip(first["time"], first["flux"], strict=True)
    csv = "time,flux\n" + "".join(f"{t:.8f},{f:.8f}\n" for t, f in pairs)
    (ROOT / "examples/kepler.csv").write_bytes(csv.encode("ascii"))


if __name__ == "__main__":
    main()
