"""Build Voyager's pinned NASA Exoplanet Archive snapshot. See docs/voyager-data.md."""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import re
import ssl
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ARCHIVE = Path(__file__).resolve().parent / "data" / "pscomppars.csv.gz"
OUTPUT = Path(__file__).resolve().parents[1] / "src/starweave/static/voyager-data.json"
DATE = "2026-12-18"
COUNT = 6488
SHA256 = "804e216da0869a952abbbaf456893d621eb1ae3df1594f9f37c700caed21f151"
COLUMNS = (
    "pl_name",
    "hostname",
    "ra",
    "dec",
    "sy_dist",
    "disc_year",
    "discoverymethod",
    "pl_orbper",
    "pl_rade",
    "pl_bmasse",
    "pl_bmassprov",
    "pl_orbsmax",
    "pl_eqt",
    "st_teff",
    "st_rad",
    "st_mass",
    "pl_insol",
)
TEXT = {"pl_name", "hostname", "discoverymethod", "pl_bmassprov"}
LIMITED = tuple(k for k in COLUMNS if k.startswith(("pl_", "st_")) and k not in TEXT)
HEADER = COLUMNS + tuple(f"{k}lim" for k in LIMITED)
QUERY = f"select {','.join(HEADER)} from pscomppars order by pl_name"


def tap(query: str) -> bytes:
    url = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync?"
    url += urlencode({"query": query, "format": "csv"})
    context = ssl.create_default_context()
    if sys.platform == "darwin" and Path("/etc/ssl/cert.pem").is_file():
        context.load_verify_locations("/etc/ssl/cert.pem")
    with urlopen(url, context=context, timeout=90) as response:
        return response.read()


def value(key: str, raw: str) -> str | float | int | None:
    if key in TEXT:
        # Review new punctuation before publishing to HTML and spreadsheet exports.
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9 '.()+/\-]{0,99}", raw):
            raise ValueError(f"Unexpected text in {key}")
        return raw
    if not raw and key in (*LIMITED, "sy_dist"):
        return None
    number = float(raw)
    if key == "ra":
        valid = 0 <= number < 360
    elif key == "dec":
        valid = -90 <= number <= 90
    elif key == "disc_year":
        valid = number.is_integer() and 1900 <= number <= 9999
    elif key == "pl_insol":
        valid = number >= 0  # TAP rounds very small values to zero.
    else:
        valid = number > 0
    if not valid or not math.isfinite(number):
        raise ValueError(f"Invalid {key}")
    return int(number) if number.is_integer() else number


def snapshot(raw: bytes, date: str, expected: int) -> bytes:
    reader = csv.reader(io.StringIO(raw.decode("utf-8")), strict=True)
    if next(reader, None) != list(HEADER):
        raise ValueError("Unexpected TAP header")
    rows = []
    names = set()
    positions = {}
    for line, fields in enumerate(reader, 2):
        try:
            record = dict(zip(HEADER, fields, strict=True))
            name, host = record["pl_name"], record["hostname"]
            if name in names:
                raise ValueError(f"Duplicate planet {name}")
            names.add(name)
            row = {key: value(key, record[key]) for key in COLUMNS}
            position = (row["ra"], row["dec"], row["sy_dist"])
            if positions.setdefault(host, position) != position:
                raise ValueError(f"Conflicting coordinates for {host}")
            for key in LIMITED:
                flag = record[f"{key}lim"]
                if flag in ("-1", "1"):
                    row[key] = None  # Never present bounds as point estimates.
                elif flag != "0" and not (flag == "" and row[key] is None):
                    raise ValueError(f"Invalid limit flag for {key}")
            rows.append(list(row.values()))
        except ValueError as exc:
            raise ValueError(f"Row {line}: {exc}") from exc
    if len(rows) != expected or not rows:
        raise ValueError(f"Expected {expected} planets, received {len(rows)}")
    rows.sort(key=lambda r: r[0])
    data = {"version": 1, "date": date, "columns": COLUMNS, "rows": rows}
    return (json.dumps(data, separators=(",", ":"), allow_nan=False) + "\n").encode()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--csv", type=Path, help="Rebuild from the pinned TAP response")
    source.add_argument(
        "--refresh",
        action="store_true",
        help="Fetch and write a new snapshot for review",
    )
    args = parser.parse_args()
    if args.refresh:
        raw = tap(QUERY)
    elif args.csv:
        raw = args.csv.read_bytes()
    else:
        raw = gzip.decompress(ARCHIVE.read_bytes())
    digest = hashlib.sha256(raw).hexdigest()
    if args.refresh:
        date = datetime.now(timezone.utc).date().isoformat()
        # An independent row count catches truncated but syntactically valid CSV.
        header, count_text = tap("select count(*) as n from pscomppars").splitlines()
        if header != b"n":
            parser.error("Unexpected count response")
        count = int(count_text)
    else:
        if digest != SHA256:
            parser.error(
                "Source SHA-256 changed. See docs/voyager-data.md before refreshing."
            )
        date, count = DATE, COUNT
    payload = snapshot(raw, date, count)
    if args.refresh:
        ARCHIVE.write_bytes(gzip.compress(raw, mtime=0))
    OUTPUT.write_bytes(payload)
    print(
        f"{date}  {count} planets\nCSV   {digest}\nJSON  {hashlib.sha256(payload).hexdigest()}"
    )


if __name__ == "__main__":
    main()
