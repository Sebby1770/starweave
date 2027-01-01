"""Rebuild the JWST transmission spectra offline. See docs/prism-data.md."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import ssl
import sys
import time
from decimal import Decimal
from pathlib import Path
from typing import NamedTuple
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "scripts/data/prism"
OUTPUT = ROOT / "src/starweave/static/prism-data.json"
ARCHIVE = "https://exoplanetarchive.ipac.caltech.edu"
HEADER = "wavelength_um,depth_ppm,error_ppm"


class Spectrum(NamedTuple):
    slug: str
    planet: str
    mode: str
    reference: str
    doi: str
    path: str  # spec_path in the NASA Exoplanet Archive TAP spectra table
    count: int
    table_sha: str
    csv_sha: str


SPECTRA = (
    Spectrum(
        "wasp-39-prism",
        "WASP-39 b",
        "PRISM",
        "Rustamkulov et al. (2023)",
        "10.1038/s41586-022-05677-y",
        "48/21/79/45/WASP_39_b_3.11466_5087_1.tbl",
        207,
        "135d6f22f6cf04f6d5a757d8570fbb50a0b2a0ef9f1f347dbaabef6a18e863e7",
        "0d172b36e09eb1690a66e8299b3feeb905faa643f0462c7422366da6070b109d",
    ),
    Spectrum(
        "wasp-39-g395h",
        "WASP-39 b",
        "G395H",
        "Alderson et al. (2023)",
        "10.1038/s41586-022-05591-3",
        "90/40/28/43/WASP_39_b_3.11466_5077_1.tbl",
        344,
        "673864e0da003115352d832c686a6b50abb975f21b6b6368fee61f771ce2a7a8",
        "17cec1b9595060510ec444435ee45730a16aeae392382faa73bef47da2e2bad5",
    ),
    Spectrum(
        "hip-67522-g395h",
        "HIP 67522 b",
        "G395H",
        "Thao et al. (2024)",
        "10.3847/1538-3881/ad81d7",
        "99/90/46/44/HIP_67522_b_3.12561_5512_1.tbl",
        230,
        "bb4736b43c938b5d4f119b26212d6d6608bd1975be542ad596fa5c1809862e59",
        "2463ff1e989716c439a6d3047ffd0642b3b258b72f66a522f5cce949cd05b39b",
    ),
    Spectrum(
        "lhs-475-g395h",
        "LHS 475 b",
        "G395H",
        "Lustig-Yaeger et al. (2023)",
        "10.1038/s41550-023-02064-z",
        "51/23/34/60/LHS_475_b_3.13814_5239_4.tbl",
        56,
        "6fed7003e42f4091c84482409b4ba1a3f40974203efbd761fd32d083b439d0b4",
        "ee3513e4a8dbfad9b0fc56874aa7b12dc9fe6b1a068c170fd911a2f933e12ca9",
    ),
)


def verify(data: bytes, digest: str, name: str) -> None:
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(
            f"SHA-256 mismatch for {name}. Review the source before updating."
        )


def extract(data: bytes, source: Spectrum) -> bytes:
    """Check the original IPAC table, preserving its order and decimal precision."""
    verify(data, source.table_sha, source.path)
    lines = data.decode("ascii").splitlines()
    headers = [
        [s.strip() for s in line.split("|")[1:7]]
        for line in lines
        if line.startswith("|")
    ]
    if (
        f"\\PL_NAME = {source.planet}" not in lines
        or len(headers) != 4
        or headers[0]
        != [
            "CENTRALWAVELNG",
            "BANDWIDTH",
            "PL_TRANDEP",
            "PL_TRANDEPERR1",
            "PL_TRANDEPERR2",
            "PL_TRANDEPLIM",
        ]
        or headers[2][:3] != ["microns", "microns", "%"]
    ):
        raise ValueError(f"Unexpected source, columns or units for {source.slug}")
    rows = [HEADER]
    for line in lines:
        if not line.strip() or line.startswith(("\\", "|")):
            continue
        wavelength, _, depth, plus, minus, flag, _ = line.split(maxsplit=6)
        if flag != "0" or Decimal(plus) != -Decimal(minus):
            raise ValueError("Expected reported depths with symmetric uncertainties")
        # Percent to ppm. The source depth and error each have five decimal places.
        rows.append(
            f"{wavelength},{Decimal(depth).scaleb(4):f},{Decimal(plus).scaleb(4):f}"
        )
    return ("\n".join(rows) + "\n").encode("ascii")


def download(suffix: str) -> bytes:
    context = ssl.create_default_context()
    if sys.platform == "darwin" and Path("/etc/ssl/cert.pem").is_file():
        context.load_verify_locations("/etc/ssl/cert.pem")
    for delay in (1, 2, None):
        try:
            with urlopen(ARCHIVE + suffix, timeout=45, context=context) as response:
                return response.read()
        except (URLError, TimeoutError, ConnectionError) as exc:
            if delay is None or (isinstance(exc, HTTPError) and exc.code < 500):
                raise
            time.sleep(delay)


def archive_folder() -> str:
    # The archive's documented wget downloads use a per-session directory.
    page = download("/cgi-bin/atmospheres/nph-firefly?atmospheres")
    folder = re.search(rb"/workspace/TMP_[a-zA-Z0-9_]+", page)
    if not folder:
        raise ValueError("Cannot locate the Atmospheric Spectroscopy Table workspace")
    return folder.group().decode("ascii") + "/atmospheres/tab1/data/"


def convert(data: bytes, source: Spectrum) -> dict:
    verify(data, source.csv_sha, source.slug)
    header, *lines = data.decode("ascii").splitlines()
    if header != HEADER or len(lines) != source.count:
        raise ValueError(f"Unexpected CSV layout for {source.slug}")
    rows = []
    previous = 0.0
    for line in lines:
        wavelength, depth, error = map(float, line.split(","))
        if not (
            previous < wavelength < math.inf
            and math.isfinite(depth)
            and 0 < error < math.inf
        ):
            raise ValueError(f"Invalid spectrum row in {source.slug}")
        rows.append([wavelength, depth, error])
        previous = wavelength
    return dict(
        id=source.slug,
        planet=source.planet,
        instrument=f"NIRSpec {source.mode}",
        reference=source.reference,
        url=f"https://doi.org/{source.doi}",
        rows=rows,
    )


def build(verify_upstream: bool = False) -> bytes:
    folder = archive_folder() if verify_upstream else None
    spectra = []
    for source in SPECTRA:
        data = (SOURCES / f"{source.slug}.csv").read_bytes().replace(b"\r\n", b"\n")
        spectra.append(convert(data, source))
        if folder and extract(download(folder + source.path), source) != data:
            raise ValueError(f"Archive rows differ for {source.slug}")
    return (
        json.dumps({"spectra": spectra}, allow_nan=False, separators=(",", ":")) + "\n"
    ).encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--verify-upstream",
        action="store_true",
        help="Download all four IPAC tables and compare every measurement with the CSVs.",
    )
    try:
        data = build(parser.parse_args().verify_upstream)
    except (URLError, TimeoutError, ConnectionError, ValueError) as exc:
        raise SystemExit(f"Prism data verification failed. {exc}") from exc
    OUTPUT.write_bytes(data)
