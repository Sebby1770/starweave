"""Sky coordinates for a seed.

Right ascension, declination, and distance are a pure function of the seed
string (SHA-256). Palette is not an input — building a :class:`World` with a
different palette must not move a sector. Coordinates do not affect poster
pixels unless a layer or ``sector_stamp`` asks for them.
"""

from __future__ import annotations

import hashlib
import math
import random
from html import escape

from . import naming

_NEIGHBOR_MIN = 1
_NEIGHBOR_MAX = 24


def _unit_interval(digest: bytes, offset: int) -> float:
    return int.from_bytes(digest[offset : offset + 8], "big") / float(1 << 64)


def sector_of(seed: str) -> dict[str, float]:
    """Return ``ra`` hours (0..24), ``dec`` degrees (-90..90), and a positive ``distance``.

    Depends only on ``seed``. Does not construct a World and does not read a palette.
    """

    digest = hashlib.sha256(f"starweave|sector|{seed}".encode()).digest()
    ra = min(24.0, max(0.0, round(_unit_interval(digest, 0) * 24.0, 6)))
    dec = min(90.0, max(-90.0, round(_unit_interval(digest, 8) * 180.0 - 90.0, 6)))
    distance = max(0.001, round(1.0 + _unit_interval(digest, 16) * 5000.0, 6))
    return {"ra": ra, "dec": dec, "distance": distance}


def angular_separation_deg(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    """Great-circle separation in degrees. RA is hours; dec is degrees."""

    phi1 = math.radians(dec1)
    phi2 = math.radians(dec2)
    d_ra = math.radians((ra1 - ra2) * 15.0)
    cos_d = math.sin(phi1) * math.sin(phi2) + math.cos(phi1) * math.cos(phi2) * math.cos(d_ra)
    cos_d = max(-1.0, min(1.0, cos_d))
    return math.degrees(math.acos(cos_d))


def _clamp_neighbors(n: int) -> int:
    try:
        value = int(n)
    except (TypeError, ValueError):
        return 8
    if value < _NEIGHBOR_MIN:
        return _NEIGHBOR_MIN
    if value > _NEIGHBOR_MAX:
        return _NEIGHBOR_MAX
    return value


def _neighbor_rng(seed: str, index: int) -> random.Random:
    digest = hashlib.sha256(f"starweave|neighbor|{seed}|{index}".encode()).digest()
    return random.Random(int.from_bytes(digest[:16], "big"))


def neighbors(seed: str, n: int = 8) -> list[dict[str, object]]:
    """Up to 24 nearby catalogue entries, closest angular distance first.

    Child seed is ``"{seed} :: {catalogue name}"``. The name is rolled with
    :func:`naming.constellation_name` on a dedicated RNG from
    ``sha256(f"starweave|neighbor|{seed}|{i}")``. ``n`` is clamped to 1..24.
    """

    count = _clamp_neighbors(n)
    origin = sector_of(seed)
    rows: list[dict[str, object]] = []
    for index in range(count):
        rng = _neighbor_rng(seed, index)
        name = naming.constellation_name(rng)
        child = f"{seed} :: {name}"
        sec = sector_of(child)
        separation = angular_separation_deg(origin["ra"], origin["dec"], sec["ra"], sec["dec"])
        rows.append(
            {
                "seed": child,
                "name": name,
                "ra": sec["ra"],
                "dec": sec["dec"],
                "distance_deg": round(separation, 6),
            }
        )
    rows.sort(key=lambda row: (float(row["distance_deg"]), str(row["seed"])))
    return rows


def format_sector_table(seed: str, n: int = 8) -> str:
    """Text table: ra, dec, angular distance, child seed."""

    origin = sector_of(seed)
    rows = neighbors(seed, n)
    lines = [
        f"seed: {seed}",
        (
            f"origin  ra={origin['ra']:.6f}  dec={origin['dec']:.6f}  "
            f"distance={origin['distance']:.6f}"
        ),
        f"{'ra':>12}  {'dec':>12}  {'distance':>12}  seed",
    ]
    for row in rows:
        lines.append(
            f"{float(row['ra']):12.6f}  {float(row['dec']):12.6f}  "
            f"{float(row['distance_deg']):12.6f}  {row['seed']}"
        )
    return "\n".join(lines) + "\n"


def _strip_xml_decl(svg: str) -> str:
    if svg.startswith("<?xml"):
        return svg.split("?>", 1)[1].lstrip("\n")
    return svg


def render_sector_chart(
    seed: str,
    n: int = 8,
    *,
    palette: str = "aurora",
    thumb_width: int = 280,
    thumb_height: int = 175,
) -> str:
    """Self-contained HTML chart with inline SVG thumbnails of each child seed."""

    # Lazy import: render -> scene must not cycle back through this module at import.
    from .render import render_poster

    origin = sector_of(seed)
    rows = neighbors(seed, n)
    cards: list[str] = []
    for row in rows:
        svg = render_poster(
            str(row["seed"]),
            palette=palette,
            width=thumb_width,
            height=thumb_height,
            stars=40,
            planets=2,
        )
        cards.append(
            "<figure>"
            f"<figcaption>{escape(str(row['name']))}<br>"
            f"ra {float(row['ra']):.4f} h · dec {float(row['dec']):.4f}° · "
            f"{float(row['distance_deg']):.4f}°"
            f"<br><span class=\"seed\">{escape(str(row['seed']))}</span></figcaption>"
            f"{_strip_xml_decl(svg)}</figure>"
        )
    body = "\n".join(cards)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Starweave sector — {escape(seed)}</title>
<style>
  body{{margin:0;background:#07080f;color:#e7ecf5;font-family:"Avenir Next",Inter,"Segoe UI",sans-serif}}
  main{{max-width:1100px;margin:0 auto;padding:28px 20px 64px}}
  h1{{font-size:22px;margin:0 0 8px}}
  p{{color:#94a3b8;font-size:14px}}
  table{{border-collapse:collapse;margin:12px 0 22px;font-variant-numeric:tabular-nums;font-size:13px}}
  th,td{{border-bottom:1px solid #1e293b;padding:6px 12px;text-align:right}}
  th:first-child,td:first-child{{text-align:left}}
  .grid{{display:flex;flex-wrap:wrap;gap:16px}}
  figure{{margin:0;background:#0b0d16;border:1px solid #1e293b;border-radius:12px;overflow:hidden;width:{thumb_width}px}}
  figcaption{{padding:8px 10px 10px;font-size:12px;color:#cbd5e1}}
  .seed{{color:#64748b}}
  svg{{display:block;width:100%;height:auto}}
</style>
</head>
<body>
<main>
  <h1>Sector · {escape(seed)}</h1>
  <p>Coordinates are a function of the seed string only. Palette does not move the chart.</p>
  <table>
    <tr><th>ra (h)</th><th>dec (°)</th><th>distance</th></tr>
    <tr><td>{origin['ra']:.6f}</td><td>{origin['dec']:.6f}</td><td>{origin['distance']:.6f}</td></tr>
  </table>
  <div class="grid">
{body}
  </div>
</main>
</body>
</html>
"""
