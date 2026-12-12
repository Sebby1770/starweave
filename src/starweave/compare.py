"""Side-by-side HTML compare of two seeds (posters + World diff)."""

from __future__ import annotations

from html import escape

from .options import DEFAULT_PLANETS
from .render import render_poster
from .themes import apply_theme, get_theme
from .world import World, diff_worlds


def _strip_xml_decl(svg: str) -> str:
    if svg.startswith("<?xml"):
        return svg.split("?>", 1)[1].lstrip("\n")
    return svg


def _knob_rows(diff: dict[str, object], a: World, b: World) -> list[tuple[str, str, str, bool]]:
    """Named knobs for the table: value on A, value on B, and whether they differ."""

    pairs = (
        ("palette", a.palette.name, b.palette.name),
        ("mood", a.palette.mood, b.palette.mood),
        ("name", a.name, b.name),
        ("turbulence", f"{a.turbulence:.3f}", f"{b.turbulence:.3f}"),
        ("brightness", f"{a.brightness:.3f}", f"{b.brightness:.3f}"),
        ("density", f"{a.density:.3f}", f"{b.density:.3f}"),
        ("variant", str(a.variant), str(b.variant)),
        ("epigraph", a.epigraph, b.epigraph),
    )
    knobs = diff.get("knobs") if isinstance(diff.get("knobs"), dict) else {}
    rows: list[tuple[str, str, str, bool]] = []
    for key, va, vb in pairs:
        differs = va != vb or (isinstance(knobs, dict) and key in knobs)
        rows.append((key, va, vb, differs))
    return rows


def render_compare_html(
    seed_a: str,
    seed_b: str,
    *,
    palette: str = "aurora",
    width: int = 720,
    height: int = 450,
    stars: int = 180,
    planets: int = DEFAULT_PLANETS,
    variant_a: int = 0,
    variant_b: int = 0,
    theme: str | None = None,
    caption: str | None = None,
    animate: bool = False,
    style: str = "classic",
) -> str:
    """Two posters plus a :func:`~starweave.world.diff_worlds` table."""

    svg_a = render_poster(
        seed_a,
        width=width,
        height=height,
        stars=stars,
        planets=planets,
        palette=palette,
        variant=variant_a,
        theme=theme,
        caption=caption,
        animate=animate,
        style=style,
    )
    svg_b = render_poster(
        seed_b,
        width=width,
        height=height,
        stars=stars,
        planets=planets,
        palette=palette,
        variant=variant_b,
        theme=theme,
        caption=caption,
        animate=animate,
        style=style,
    )
    theme_obj = get_theme(theme) if theme is not None else None
    if theme_obj is not None:
        palette = theme_obj.palette
    world_a = World.from_seed(seed_a, palette, variant_a)
    world_b = World.from_seed(seed_b, palette, variant_b)
    if theme_obj is not None:
        apply_theme(world_a, theme_obj)
        apply_theme(world_b, theme_obj)
    diff = diff_worlds(world_a, world_b)
    return format_compare_html(seed_a, seed_b, svg_a, svg_b, diff, world_a, world_b)


def format_compare_html(
    seed_a: str,
    seed_b: str,
    svg_a: str,
    svg_b: str,
    diff: dict[str, object],
    world_a: World,
    world_b: World,
) -> str:
    """Assemble the compare page (also useful when SVGs are already rendered)."""

    identical = bool(diff.get("identical"))
    verdict = (
        "These worlds do not differ."
        if identical
        else "These worlds differ."
    )
    rows = _knob_rows(diff, world_a, world_b)
    table_body = []
    for key, va, vb, differs in rows:
        mark = "differ" if differs else "same"
        cls = "diff" if differs else "same"
        table_body.append(
            "<tr class=\"" + cls + "\">"
            f"<td>{escape(key)}</td>"
            f"<td>{escape(va)}</td>"
            f"<td>{escape(vb)}</td>"
            f"<td>{mark}</td>"
            "</tr>"
        )
    feats = diff.get("features") if isinstance(diff.get("features"), dict) else {}
    only_a = feats.get("only_a") if isinstance(feats, dict) else []
    only_b = feats.get("only_b") if isinstance(feats, dict) else []
    shared = feats.get("shared") if isinstance(feats, dict) else []
    if not isinstance(only_a, list):
        only_a = []
    if not isinstance(only_b, list):
        only_b = []
    if not isinstance(shared, list):
        shared = []
    feat_html = (
        f"<p><b>features only in a:</b> {escape(', '.join(only_a) or '—')}</p>"
        f"<p><b>features only in b:</b> {escape(', '.join(only_b) or '—')}</p>"
        f"<p><b>shared features:</b> {escape(', '.join(shared) or '—')}</p>"
    )
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Starweave compare — {escape(seed_a)} · {escape(seed_b)}</title>
<style>
  :root {{ color-scheme: dark; }}
  body {{ margin: 0; background: #06070d; color: #e2e8f0;
         font-family: "Avenir Next", Inter, "Segoe UI", system-ui, sans-serif; }}
  header {{ padding: 28px 32px 8px; }}
  header h1 {{ margin: 0; font-size: 22px; letter-spacing: 1px; }}
  header p {{ margin: 6px 0 0; color: #94a3b8; font-size: 13px; }}
  .pair {{ display: grid; gap: 18px; padding: 20px 32px 8px;
          grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }}
  .cell {{ margin: 0; background: #0b0d16; border: 1px solid #1e2330;
          border-radius: 12px; overflow: hidden; box-shadow: 0 8px 24px rgba(0,0,0,.35); }}
  .cell svg {{ display: block; width: 100%; height: auto; }}
  figcaption {{ padding: 10px 14px; font-size: 12px; color: #94a3b8; }}
  figcaption b {{ color: #e2e8f0; }}
  .diffbox {{ padding: 8px 32px 48px; }}
  .verdict {{ font-size: 15px; margin: 12px 0; }}
  table {{ border-collapse: collapse; width: 100%; max-width: 960px;
          font-size: 13px; }}
  th, td {{ text-align: left; padding: 7px 10px; border-bottom: 1px solid #1e2330; }}
  th {{ color: #94a3b8; font-weight: 600; }}
  tr.diff td {{ color: #fbbf24; }}
  tr.same td {{ color: #94a3b8; }}
  .feats {{ color: #cbd5e1; font-size: 13px; }}
</style>
</head>
<body>
<header>
  <h1>Starweave compare</h1>
  <p>seed a: {escape(seed_a)} · seed b: {escape(seed_b)}</p>
  <p class="verdict">{verdict}</p>
</header>
<main>
  <div class="pair">
    <figure class="cell">
      {_strip_xml_decl(svg_a)}
      <figcaption><b>seed a</b> — {escape(seed_a)}</figcaption>
    </figure>
    <figure class="cell">
      {_strip_xml_decl(svg_b)}
      <figcaption><b>seed b</b> — {escape(seed_b)}</figcaption>
    </figure>
  </div>
  <section class="diffbox">
    <h2>World knobs</h2>
    <table>
      <thead><tr><th>knob</th><th>a</th><th>b</th><th>status</th></tr></thead>
      <tbody>
{"".join(table_body)}
      </tbody>
    </table>
    <div class="feats">
      {feat_html}
    </div>
  </section>
</main>
</body>
</html>
"""
