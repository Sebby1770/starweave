# Starweave

Starweave turns any phrase into a **deterministic** SVG space poster. The same
seed always produces the same universe — so a poster is fully described by its
seed, and you can regenerate it from the metadata baked into the file.

![Example poster](examples/sebby-launch.svg)

It's pure standard-library Python at runtime (no dependencies), and it can emit
static posters, **self-contained animated SVGs**, **wallpaper-sized canvases**,
**seed families** with manifests, and **HTML contact-sheet galleries**.

## The idea

A seed phrase doesn't draw a picture directly. It expands into a **World** — a
small bundle of facts (a mood, intensity knobs, which celestial features exist,
a generated catalogue name) plus a factory of independent random streams. A
stack of **Layers** then paints that world onto an SVG document:

```
 seed ── sha256 ──▶  World ────────────────▶  Scene (layer stack) ──▶  SVG
                    │ mood, density,          │ background, nebula,     │ static
                    │ turbulence,             │ clusters, blackhole,    │ animated
                    │ features{galaxy,moon,   │ wormhole, supernova,    │ gallery
                    │  blackhole,wormhole,    │ galaxy, orbits, stars,  │ batch
                    │  satellite,supernova,   │ planets, satellite,     │ wallpaper
                    │  constellation…}        │ constellation, moon,    │ print
                    │ name "Sigma Lyrae"      │ horizon, title, stamp
                    └ stream("stars") …
```

Two properties fall out of that design:

- **Reproducible** — `(seed, palette, variant)` fully determines the poster.
  The world summary, content hash stamp, and generation params are embedded in
  the SVG `<metadata>`.
- **Composable** — every layer draws from its *own* named RNG stream
  (`world.stream("stars")`), so adding, dropping, or reordering layers never
  changes another layer's output. The galaxy looks identical whether or not a
  wormhole is drawn.

## Quick start

```bash
python3 -m starweave "Sebby's launch" --palette aurora --out poster.svg
```

Install the CLI:

```bash
python3 -m venv .venv && source .venv/bin/activate
python3 -m pip install -e .
starweave "late night code" --palette auto --out poster.svg --open
```

## Things to try

```bash
# Animated SVG — twinkling stars, drifting nebulae, orbiting planets.
starweave "midnight compiler" --palette synthwave --animate --out anim.svg

# Desktop wallpaper sizes (presets or WxH).
starweave "deep field" --wallpaper 4k --out wall-4k.svg
starweave "deep field" --wallpaper 1920x1080 --out wall-hd.svg
starweave "deep field" --wallpaper desktop --out wall.svg

# Print sizes (mm/in → px at 96 dpi, or 300 dpi). Landscape swaps w/h.
starweave "deep field" --print a4 --out a4.svg
starweave "deep field" --print a4-landscape --out a4-wide.svg
starweave "deep field" --print letter --dpi 300 --out letter-300.svg
starweave "deep field" --print letter-landscape --out letter-wide.svg
starweave "deep field" --print poster-18x24 --out poster.svg

# Caption / epigraph under the title (omit --caption for a seed-stable line).
starweave "tidal lock" --caption "we keep a lantern for the long dark" --out captioned.svg

# Let the seed choose its own signature palette.
starweave "tidal lock" --palette auto

# A contact sheet of 9 deterministic variants of one phrase.
starweave "deep field" --gallery 9 --out gallery.html --open

# One poster per built-in palette, side by side.
starweave "deep field" --gallery-palettes --out palettes.html

# Seed family: 12 related posters (base#0 … base#11) + index.html + manifest.json
starweave batch "deep field" --count 12 --out family/

# Compare two seeds in World-space (knobs, features, reading).
starweave diff "orbit coffee" "midnight compiler"
starweave diff "orbit coffee" "midnight compiler" --json

# Two posters + a World-diff table as a single HTML page.
starweave compare "orbit coffee" "midnight compiler" --html compare.html

# Read the seed phrase from a file.
echo "the long quiet between stars" > seed.txt
starweave --seed-file seed.txt --out quiet.svg

# Corner hash stamp + optional 8×8 fingerprint glyph from the content hash.
starweave "catalog entry" --stamp --out stamped.svg
starweave "catalog entry" --fingerprint --out marked.svg

# Local studio: real Python SHA-256 SVGs in the browser (127.0.0.1 only).
starweave serve --port 8765
# then open http://127.0.0.1:8765/  — preview is GET /render.svg?seed=…
# also GET /song.wav  /sector.html  /zine.html  /catalogue.html
# `serve` records each /render.svg. The db is ~/.starweave/catalogue.sqlite
# unless STARWEAVE_DB is set. SVG bytes are not stored.

# Opt-in catalogue row (default renders do not open the db).
starweave "deep field" --record --out deep.svg
starweave catalogue
starweave catalogue --html catalogue.html

# Where the seed sits on the sky, plus nearest catalogue neighbours.
starweave sector "deep field" --neighbors 8
starweave sector "deep field" --neighbors 8 --html chart.html

# A self-contained zine: cover SVG, epigraph, myth, sector, neighbours.
starweave zine "deep field" --palette synthwave --neighbors 3 --out zine.html
starweave zine "deep field" --print a4 --out zine-a4.html

# Opt in to sector coordinates inside SVG metadata (default posters omit them).
starweave "deep field" --sector-stamp --out stamped.svg

# Poster pack: one SVG per seed + manifest.json in a zip.
starweave pack "orbit coffee" "midnight compiler" "tidal lock" --out pack.zip
starweave --seed-list seeds.txt --pack pack.zip

# Seed atlas: world name, features, constellation, epigraph.
starweave atlas --seed-list seeds.txt --json atlas.json

# Export the world as JSON (no render), or dump + render together.
starweave "orbit coffee" --dump-world world.json
starweave "orbit coffee" --dump-world world.json --out poster.svg

# Swatch strip of every built-in palette.
starweave palette-preview --out palettes.svg

# Seed-space morph: walk the path between two phrases.
starweave "ember tide" --morph "glacial drift" --frames 9 --out morph.html

# A self-contained web explorer — type a phrase, morph, save the SVG. No deps.
# Opened as file:// it is a hint page; `starweave serve` wires it to /render.svg.
starweave --explorer --out web/explorer.html

# Hear the seed: deterministic WAV from the same World.
starweave "the long quiet between stars" --sonify --seconds 12 --out song.wav

# Terminal star-art (denser ramp; width via --ascii-width or --cols).
starweave "the long quiet between stars" --ascii --ascii-width 90

# Force or drop layers (wormhole, satellite, blackhole, …).
starweave "singularity" --without comets,grid
starweave "minimal" --only background,stars,wormhole,title

# Reproduce any poster from its embedded metadata.
starweave --reproduce poster.svg --out again.svg
```

Some seeds host a **named constellation** (5–9 linked stars and a catalogue
label), a **wormhole** (concentric funnel rings into a dark throat), a
**black hole**, a **satellite** docked near a planet, a **supernova remnant**,
denser **nebula clusters**, a **strange attractor**, or an **L-system filament**
— each on its own stream so the rest of the sky never jitters when a feature flips.

1.0 adds four more, still append-only on the features stream: a decorative
**lensing** ring (its own center — it does not move existing stars), an
**occultation** mask that clips only dots drawn in that layer, **volume**
nebula blobs placed with value noise, and a **spectral** tint overlay. The
stars layer itself is not recolored when `spectral` is off.

### Stability promise

Three default posters are pinned in [`tests/golden_posters.json`](tests/golden_posters.json)
(`Sebby's launch` / aurora, `late night code` / auto, `deep field` / synthwave,
1440×900, not animated). New features are new flags at the end of
`_FEATURE_ODDS`, new RNG streams, and new layers. They do not rewrite the
bytes of older layers on seeds that do not roll the new flags. Sector
coordinates are not part of the default SVG: pass `--sector-stamp` to embed
ra/dec. Old SVGs that lack a sector field still `--reproduce`.

### Catalogue (1.1.0)

`--record` appends one row after a successful poster render: seed, palette,
the lensing / occultation / volume / spectral flags, and the sha256 of the
SVG. The database does **not** store SVG bytes. It is
`~/.starweave/catalogue.sqlite`, or the file named by `STARWEAVE_DB`.
The flag is off by default, so a normal render never opens that file.

`starweave catalogue` prints recent rows (id, seed, palette, sha256).
`starweave catalogue --html out.html` writes a self-contained page (no
network assets) whose rows link to `/render.svg?seed=…&palette=…`. Reprinting
uses the existing generator; the page does not embed the SVG.

`starweave serve` records every `GET /render.svg` and lists them at
`GET /catalogue.html`. The server still binds `127.0.0.1` only.

A prebuilt explorer lives at [`web/explorer.html`](web/explorer.html). Inspect a
seed with:

```bash
starweave "the long quiet between stars" --describe
starweave "orbit coffee" --myth
```

## CLI reference

| Flag / command | Meaning |
| --- | --- |
| `seed` | Phrase used to generate the poster. |
| `--seed-file PATH` | Read seed phrase from a file (first non-empty, non-`#` line). |
| `--out PATH` | Output file (`.svg`, or `.html` for galleries). |
| `--width` / `--height` | Canvas size (default 1440×900). |
| `--wallpaper SPEC` | Size preset (`desktop`, `1080p`, `1440p`, `4k`) or `WxH`. |
| `--print PRESET` | Print size (`a4`, `a4-landscape`, `letter`, `poster-18x24`, …). |
| `--dpi N` | DPI for `--print` (96 default, or 300). |
| `--caption TEXT` | Epigraph under the title (default: deterministic 6–10 word line). |
| `--stars` / `--planets` | Counts (the world scales density around these). |
| `--palette NAME` | One of the built-ins, or `auto` to pick from the seed. |
| `--variant N` | A different deterministic draw of the same seed. |
| `--animate` | Emit an animated SVG (twinkle / drift / orbit). |
| `--stamp` | Draw a corner micro-label with a short content hash (also paints the fingerprint). |
| `--fingerprint` | Draw an 8×8 content-hash glyph (default posters stay hash-stable). |
| `--only A,B` / `--without A,B` | Include or exclude layers by name. |
| `--gallery [N]` | HTML contact sheet of N seed variants (default 6). |
| `--gallery-palettes` | Gallery with one poster per palette. |
| `--quiet` | Hide progress and “Wrote …” status lines. |
| `--morph SEED_B [--frames N]` | Interpolate seed-space from the seed to `SEED_B`. |
| `--explorer` | Write a self-contained interactive web explorer (HTML). |
| `--sonify [--seconds N]` | Render the seed as a deterministic WAV tune. |
| `--ascii [--ascii-width N]` | Terminal star-art (`--cols` is an alias). |
| `--describe` | Print the seed's world as JSON and exit. |
| `--dump-world FILE` | Write world JSON to FILE (no render unless `--out` too). |
| `--myth` | Print the constellation's generated origin myth. |
| `--reproduce FILE` | Regenerate a poster from an SVG's embedded metadata. |
| `--sector-stamp` | Embed sector ra/dec/distance in metadata (default off). |
| `--record` | After a successful poster, store seed, palette, flags, and sha256 (default off; no SVG bytes). |
| `sector SEED [--neighbors N] [--html FILE]` | Text table of ra, dec, distance, child seed; optional HTML chart. |
| `zine SEED --out FILE [--palette] [--neighbors N] [--print]` | HTML zine with an inline cover poster. |
| `catalogue [--html FILE]` | Print recent catalogue rows, or write the HTML page and print the path. |
| `serve` routes | `/`, `/render.svg` (`only`, `without`, `wallpaper`, `print`), `/compare.html`, `/song.wav`, `/sector.html`, `/zine.html`, `/catalogue.html`. |
| `--title` / `--no-title` | Override or hide the poster title. |
| `--list-palettes` / `--list-layers` | Discoverability. |
| `batch BASE --count N --out DIR` | Seed family `BASE#0`…`BASE#N-1` + index + manifest. |
| `diff SEED_A SEED_B [--json]` | Compare World knobs / features between two seeds. |
| `compare SEED_A SEED_B --html FILE` | Two posters + a World-diff table. |
| `serve [--port 8765]` | Local studio on 127.0.0.1 only (`/`, `/render.svg`, `/compare.html`, `/song.wav`, `/sector.html`, `/zine.html`, `/catalogue.html`). Records each `/render.svg`. |
| `pack SEED… --out ZIP` | Zip of SVGs + `manifest.json` (also `--seed-list` / `--pack`). |
| `atlas --seed-list FILE --json FILE` | Catalogue: name, features, constellation, epigraph. |
| `palette-preview --out FILE` | SVG swatch strip of every palette. |

Ten palettes ship in the box: `aurora`, `ember`, `midnight`, `solar`, `rose`,
`noir`, `synthwave`, `glacier`, `verdant`, `gilded` — plus `auto`.

## Library use

```python
from starweave import render_poster, World, diff_worlds, parse_wallpaper, parse_print

svg = render_poster("late night code", palette="auto", animate=True, stamp=True)

world = World.from_seed("late night code", "auto")
print(world.name, world.summary()["features"], world.epigraph)

w, h = parse_wallpaper("4k")
aw, ah = parse_print("a4")          # 794×1123 at 96 dpi
lw, lh = parse_print("a4-landscape")  # 1123×794
pw, ph = parse_print("letter", 300) # 2550×3300 at 300 dpi
diff = diff_worlds(World.from_seed("a"), World.from_seed("b"))
```

## Project layout

```
src/starweave/
  world.py           seed -> World (mood, knobs, features, name, RNG streams, diff)
  layers.py          composable Layer classes painted back-to-front
  noise.py           deterministic value noise (0..1)
  sector.py          seed -> ra/dec/distance and neighbour chart
  zine.py            self-contained HTML zine
  scene.py           World + layers -> SvgDoc (+ content hash stamp)
  svg.py             SVG document builder
  options.py         RenderOptions + wallpaper / print presets
  palette.py         ten palettes + deterministic "auto"
  palette_preview.py swatch-strip SVG for all palettes
  batch.py           seed-family rendering + manifest.json
  compare.py         two-poster HTML + World-diff table
  serve.py           localhost studio (explorer + /render.svg + /catalogue.html)
  catalogue.py       sqlite render catalogue (metadata only; STARWEAVE_DB or ~/.starweave)
  pack.py            zip packs + manifest.json
  atlas.py           seed catalogue (name, features, constellation, epigraph)
  epigraph.py        deterministic 6–10 word captions
  naming.py          catalogue names, captions, myths
  gallery.py         many posters on one HTML page
  ascii_art.py       terminal star-art
  cli.py             argument parsing and file output
```

## Development

```bash
python3 -m pip install -e . -q
python3 -m pytest tests/ -q
# or: PYTHONPATH=src python3 -m unittest discover -s tests
```

CI runs the suite on Python 3.10–3.13 and smoke-tests the CLI on every push.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT — see [LICENSE](LICENSE).
