"""Local catalogue of renders. Metadata only — SVG bytes are never stored.

The database lives at ``STARWEAVE_DB`` when that variable is set, otherwise
``~/.starweave/catalogue.sqlite``. Connections open lazily inside the public
functions so importing this module does not create a file.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from urllib.parse import quote, urlencode

# Feature flags recorded for every sky. Order is the 1.0 append order.
_FLAG_KEYS = ("lensing", "occultation", "volume", "spectral")


def db_path() -> Path:
    """SQLite path: ``STARWEAVE_DB`` if set, else ``~/.starweave/catalogue.sqlite``."""

    raw = os.environ.get("STARWEAVE_DB", "").strip()
    if raw:
        return Path(raw).expanduser()
    return Path.home() / ".starweave" / "catalogue.sqlite"


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _flags(flags_dict: dict[str, object]) -> dict[str, bool]:
    return {name: bool(flags_dict.get(name, False)) for name in _FLAG_KEYS}


def _connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS skies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created TEXT NOT NULL,
            seed TEXT NOT NULL,
            palette TEXT NOT NULL,
            flags TEXT NOT NULL,
            sha256 TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def _row_dict(row: sqlite3.Row) -> dict[str, object]:
    parsed = json.loads(row["flags"])
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "id": int(row["id"]),
        "created": str(row["created"]),
        "seed": str(row["seed"]),
        "palette": str(row["palette"]),
        "flags": _flags(parsed),
        "sha256": str(row["sha256"]),
    }


def record_render(
    seed: str,
    palette: str,
    flags_dict: dict[str, object],
    svg_text: str,
) -> dict[str, object]:
    """Insert one render. Returns the row. Does not store ``svg_text``."""

    flags = _flags(flags_dict)
    created = _utc_now()
    digest = hashlib.sha256(svg_text.encode("utf-8")).hexdigest()
    conn = _connect()
    try:
        cur = conn.execute(
            """
            INSERT INTO skies (created, seed, palette, flags, sha256)
            VALUES (?, ?, ?, ?, ?)
            """,
            (created, seed, palette, json.dumps(flags), digest),
        )
        conn.commit()
        row_id = int(cur.lastrowid or 0)
    finally:
        conn.close()
    return {
        "id": row_id,
        "created": created,
        "seed": seed,
        "palette": palette,
        "flags": flags,
        "sha256": digest,
    }


def recent(limit: int = 24) -> list[dict[str, object]]:
    """Newest catalogue rows first. ``limit`` defaults to 24."""

    try:
        count = int(limit)
    except (TypeError, ValueError):
        count = 24
    if count < 0:
        count = 0
    conn = _connect()
    try:
        rows = conn.execute(
            """
            SELECT id, created, seed, palette, flags, sha256
            FROM skies
            ORDER BY id DESC
            LIMIT ?
            """,
            (count,),
        ).fetchall()
    finally:
        conn.close()
    return [_row_dict(row) for row in rows]


def _render_href(seed: str, palette: str) -> str:
    query = urlencode((("seed", seed), ("palette", palette)), quote_via=quote)
    return f"/render.svg?{query}"


def catalogue_html(rows: list[dict[str, object]]) -> str:
    """Self-contained HTML list. Each row links at the studio reprint URL.

    The page does not embed SVG and does not load network assets. Reprinting
    is ``GET /render.svg`` on the existing generator.
    """

    body: list[str] = []
    for row in rows:
        seed = str(row.get("seed", ""))
        palette = str(row.get("palette", ""))
        flags = row.get("flags") or {}
        if isinstance(flags, str):
            flags = json.loads(flags)
        if not isinstance(flags, dict):
            flags = {}
        flag_text = " ".join(
            f"{name}={'yes' if bool(flags.get(name, False)) else 'no'}"
            for name in _FLAG_KEYS
        )
        href = _render_href(seed, palette)
        body.append(
            "<tr>"
            f"<td>{escape(str(row.get('id', '')))}</td>"
            f"<td><a href=\"{escape(href, quote=True)}\">{escape(seed)}</a></td>"
            f"<td>{escape(palette)}</td>"
            f"<td><code>{escape(str(row.get('sha256', '')))}</code></td>"
            f"<td>{escape(str(row.get('created', '')))}</td>"
            f"<td>{escape(flag_text)}</td>"
            "</tr>"
        )
    table = "\n".join(body)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Starweave catalogue</title>
<style>
  body{{margin:0;background:#090a10;color:#e7ecf5;font-family:"Avenir Next",Inter,sans-serif}}
  main{{max-width:980px;margin:0 auto;padding:36px 22px 72px}}
  h1{{font-weight:500;letter-spacing:.04em;font-size:28px}}
  p.note{{color:#94a3b8;font-size:14px}}
  table{{border-collapse:collapse;width:100%;font-size:14px}}
  th,td{{border-bottom:1px solid #1e293b;padding:8px 14px 8px 0;text-align:left;vertical-align:top}}
  a{{color:#93c5fd}}
  code{{font-size:12px;color:#cbd5e1}}
</style>
</head>
<body>
<main>
  <h1>Starweave catalogue</h1>
  <p class="note">Recent skies. Links reprint through the studio generator. SVG bytes are not stored.</p>
  <table>
    <thead>
      <tr><th>id</th><th>seed</th><th>palette</th><th>sha256</th><th>created</th><th>flags</th></tr>
    </thead>
    <tbody>
{table}
    </tbody>
  </table>
</main>
</body>
</html>
"""
