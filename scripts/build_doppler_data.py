"""Build the pinned Keck radial velocities offline. See docs/doppler-data.md."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import ssl
import sys
from decimal import Decimal
from pathlib import Path
from typing import NamedTuple
from urllib.request import urlopen

SOURCES = Path(__file__).resolve().parent / "data"
STATIC = SOURCES.parents[1] / "src/starweave/static"
OUTPUT = STATIC / "doppler-data.json"


class Target(NamedTuple):
    slug: str
    planet: str
    uid: str
    table: str
    reference: str
    count: int
    csv_sha: str
    table_sha: str

    @property
    def url(self) -> str:
        return (
            f"https://exoplanetarchive.ipac.caltech.edu/data/ExoData/{self.uid[:4]}/"
            f"{self.uid}/data/UID_{self.uid}_RVC_{self.table}.tbl"
        )


TARGETS = (
    Target(
        "51-peg",
        "51 Peg b",
        "0113357",
        "004",
        "Howard & Fulton (2016)",
        41,
        "4f7bf3c0683048e0bf5b73dd8fd7973e392ce4a8807a45a3bc934ebd83326f76",
        "f4978a6c4d6fc0b99544c10e4137d021617512c013de24b2f86461c24236c74e",
    ),
    Target(
        "gj-876",
        "GJ 876 b",
        "0113020",
        "004",
        "Rivera et al. (2005)",
        155,
        "530121c232c371261901bafa98542a57b3cd9501b04ba076766190c2a6c912ae",
        "4bb5454781c7bbd4e60143cfc308137c340ebc8b902f3bef9240369a1d4516ea",
    ),
    Target(
        "hd-3651",
        "HD 3651 b",
        "0003093",
        "008",
        "Howard & Fulton (2016)",
        54,
        "564a5ced70251e2da9e726fbc1e3b22697b38cd1e47af3197aa9cf6494d8466c",
        "faff215af9fba43fc3dc3dde0600ee00d6bbe53b8797de05d756d087e262f53d",
    ),
)


def verify(data: bytes, sha: str, name: str) -> None:
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(
            f"SHA-256 mismatch for {name}. Review the source before updating."
        )


def extract(raw: bytes, target: Target) -> bytes:
    """Keep all measurements at their original precision, removing the IPAC header."""
    verify(raw, target.table_sha, target.url)
    lines = raw.decode("ascii").splitlines()
    rows = [s.split() for s in lines if s.strip() and s[0] not in "\\|"]
    return ("time,rv,error\n" + "".join(",".join(r) + "\n" for r in rows)).encode(
        "ascii"
    )


def download(target: Target) -> bytes:
    context = ssl.create_default_context()
    if sys.platform == "darwin" and Path("/etc/ssl/cert.pem").is_file():
        context.load_verify_locations("/etc/ssl/cert.pem")
    with urlopen(target.url, timeout=30, context=context) as response:
        return extract(response.read(), target)


def convert(data: bytes, target: Target, catalog: dict) -> dict:
    verify(data, target.csv_sha, target.slug)
    header, *rows = data.decode("ascii").splitlines()
    if header != "time,rv,error" or len(rows) != target.count:
        raise ValueError(f"Unexpected CSV layout for {target.slug}")
    dates, velocities, errors = zip(*(s.split(",") for s in rows), strict=True)
    epoch = Decimal(dates[0])
    # Subtract decimal epochs before conversion to avoid cancellation in float.
    time = [float(Decimal(t) - epoch) for t in dates]
    rv = list(map(float, velocities))
    error = list(map(float, errors))
    if not all(math.isfinite(x) for x in time + rv + error):
        raise ValueError("Non-finite observation")
    if any(a >= b for a, b in zip(time, time[1:])) or min(error) <= 0:
        raise ValueError("Expected increasing dates and positive uncertainties")
    return dict(
        id=target.slug,
        name=catalog["hostname"],
        planet=target.planet,
        instrument="Keck HIRES",
        reference=target.reference,
        url=target.url,
        epoch=float(epoch),
        time=time,
        rv=rv,
        error=error,
        starMass=catalog["st_mass"],
        period=catalog["pl_orbper"],
    )


def build(verify_upstream: bool = False) -> bytes:
    voyager = json.loads((STATIC / "voyager-data.json").read_bytes())
    index = voyager["columns"].index("pl_name")
    catalog = {
        row[index]: dict(zip(voyager["columns"], row, strict=True))
        for row in voyager["rows"]
    }
    series = []
    for target in TARGETS:
        data = (SOURCES / f"{target.slug}.csv").read_bytes().replace(b"\r\n", b"\n")
        if verify_upstream and download(target) != data:
            raise ValueError(f"Archive rows differ for {target.slug}")
        series.append(convert(data, target, catalog[target.planet]))
    return (json.dumps(series, allow_nan=False, separators=(",", ":")) + "\n").encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--verify-upstream",
        action="store_true",
        help="Also fetch the three IPAC tables and compare every measurement to the CSVs.",
    )
    OUTPUT.write_bytes(build(parser.parse_args().verify_upstream))
