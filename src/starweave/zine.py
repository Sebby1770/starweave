"""A self-contained HTML zine for one seed: cover poster, myth, sector, neighbors."""

from __future__ import annotations

from html import escape

from .options import DEFAULT_HEIGHT, DEFAULT_PLANETS, DEFAULT_STARS, DEFAULT_WIDTH
from .render import render_poster
from .sector import neighbors as neighbor_rows
from .sector import sector_of
from .world import World


def _strip_xml_decl(svg: str) -> str:
    if svg.startswith("<?xml"):
        return svg.split("?>", 1)[1].lstrip("\n")
    return svg


def render_zine(
    seed: str,
    palette: str = "auto",
    neighbors: int = 3,
    *,
    width: int = DEFAULT_WIDTH,
    height: int = DEFAULT_HEIGHT,
    stars: int = DEFAULT_STARS,
    planets: int = DEFAULT_PLANETS,
) -> str:
    """Return one HTML page. No network URLs; the cover SVG is inlined.

    ``neighbors`` is clamped to 1..24 by :func:`starweave.sector.neighbors`.
    ``width`` and ``height`` are passed through to :func:`render_poster`
    (use a print preset's pixel size when the CLI is given ``--print``).
    """

    count = neighbors
    svg = _strip_xml_decl(
        render_poster(
            seed,
            palette=palette,
            width=width,
            height=height,
            stars=stars,
            planets=planets,
        )
    )
    world = World.from_seed(seed, palette)
    origin = sector_of(seed)
    rows = neighbor_rows(seed, count)
    items = []
    for row in rows:
        items.append(
            "<li>"
            f"<b>{escape(str(row['name']))}</b> "
            f"<span>ra {float(row['ra']):.4f} h · dec {float(row['dec']):.4f}° · "
            f"{float(row['distance_deg']):.4f}°</span>"
            "</li>"
        )
    neighbor_html = "\n".join(items)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Starweave zine — {escape(seed)}</title>
<style>
  body{{margin:0;background:#090a10;color:#e7ecf5;font-family:Georgia,"Iowan Old Style",Palatino,serif}}
  article{{max-width:920px;margin:0 auto;padding:36px 22px 72px}}
  .kicker{{letter-spacing:.18em;font-size:12px;color:#94a3b8;font-family:"Avenir Next",Inter,sans-serif}}
  h1{{font-size:40px;line-height:1.1;margin:8px 0 18px}}
  h2{{font-family:"Avenir Next",Inter,sans-serif;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#94a3b8;margin:28px 0 8px}}
  .cover{{border-radius:14px;overflow:hidden;line-height:0;box-shadow:0 16px 40px rgba(0,0,0,.45)}}
  .cover svg{{width:100%;height:auto;display:block}}
  .epi{{font-style:italic;font-size:20px;color:#f8fafc}}
  table{{border-collapse:collapse;font-variant-numeric:tabular-nums;font-family:"Avenir Next",Inter,sans-serif;font-size:14px}}
  th,td{{border-bottom:1px solid #1e293b;padding:6px 14px 6px 0;text-align:left}}
  ul{{padding-left:18px}}
  li{{margin:6px 0}}
  li span{{color:#94a3b8;font-family:"Avenir Next",Inter,sans-serif;font-size:13px}}
</style>
</head>
<body>
<article>
  <p class="kicker">STARWEAVE · {escape(world.name)}</p>
  <h1>{escape(seed)}</h1>
  <div class="cover">{svg}</div>
  <h2>Epigraph</h2>
  <p class="epi">{escape(world.epigraph)}</p>
  <h2>Myth</h2>
  <p>{escape(world.myth)}</p>
  <h2>Sector</h2>
  <table>
    <tr><th>ra (h)</th><th>dec (°)</th><th>distance</th></tr>
    <tr><td>{origin['ra']:.6f}</td><td>{origin['dec']:.6f}</td><td>{origin['distance']:.6f}</td></tr>
  </table>
  <h2>Neighbors</h2>
  <ul>
{neighbor_html}
  </ul>
</article>
</body>
</html>
"""
