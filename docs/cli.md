# Command line guide

Install with `python3 -m pip install -e .` inside a virtual environment.
Run `starweave --help` or `starweave COMMAND --help` to see the current options.

```bash
starweave studio --open
starweave voyager --out voyager.html
starweave voyager --view gravity --out gravity.html
starweave voyager --verify-gravity examples/gravity.json
starweave voyager --within 100 --method Transit --out nearby.csv
starweave survey --out survey.html
starweave survey --csv examples/kepler.csv --out blind.html
starweave orrery --project examples/solara.json --planet 3 --out aurelia.csv
starweave orbit --project examples/aurelia.json --out aurelia.html
starweave film examples/afterglow.json --check
starweave film examples/afterglow.json --out afterglow.html
starweave --recipe examples/vesper-ridge.json --out local.svg
starweave verify local.svg
starweave "Solstice" --style frontier --palette gilded --no-title --out eclipse.svg
```

Use `--style frontier`, `--style tidal` or `--style metropolis` on individual renders, seed lists, packs, batches,
comparisons, galleries and morphs. The CLI defaults to Classic. Style names
have different layer lists. Run `starweave --style frontier --list-layers`
and `starweave --list-layers` to inspect them. Selecting a conditional
layer leaves the decision about whether to paint it with the seed.

## CLI reference

| Flag / command | Meaning |
| --- | --- |
| `studio [--open] [--port PORT]` | Open the editor on loopback. Default port 8741. |
| `voyager [--view VIEW] [--planet NAME] [--within LY] [--method NAME] [--size CLASS] [--year YYYY] [--out FILE]` | Build an offline [Voyager](voyager.md) map or query the bundled archive as CSV or JSON. [Filters and units](voyager-cli.md). |
| `voyager --view prism [--planet NAME]` | Measure bands in [published JWST spectra](prism.md) in a portable viewer. |
| `voyager --spectrum ID --bands A B C D E F --out FILE.json` | [Fit a spectral band](voyager-cli.md#measure-a-spectral-band). Use `--spectrum-csv FILE` in place of `--spectrum ID` for local data. |
| `voyager --verify-prism REPORT.json` | Recompute the fitted continuum, excess depth and uncertainty. |
| `voyager --view doppler [--planet NAME]` | [Fit archived stellar velocities](doppler.md) in a portable viewer. |
| `voyager --rv-csv DATA.csv --star-mass SOLAR --out FILE.html` | Embed a local velocity table and stellar mass in an offline viewer. |
| `voyager --verify-doppler REPORT.json` | [Refit a velocity report](doppler-verification.md) locally at its saved orbital geometry. |
| `voyager --verify-gravity REPORT.json` | Independently [check a Gravity snapshot](gravity-verification.md) against the bundled catalog with a Python Runge–Kutta solver. |
| `survey [--csv DATA] [--out survey.html]` | Generate [Survey](survey.md) as a single HTML file. Opening it runs the transit search. A supplied CSV is embedded in the file. |
| `survey --verify REPORT.json` | Refit declared periods and check the selected events in exported analysis JSON. No network or browser required. |
| `orbit [SEED] [--biome NAME] [--sea N] [--out planet.html]` | Build an [interactive planet](orbit.md) from a seed. Defaults to Aurelia. |
| `orbit --project FILE [--check]` | Load Orbit JSON. Accepts `--biome`, `--sea` and `--out`. Use `--check` to validate without writing. |
| `orrery [SEED] [--out FILE]` | Build an [interactive system](orrery.md). Defaults to Solara and `system.html`. Choose `.json` for an editable project or `.csv` for a light curve. |
| `orrery --project FILE [--planet N] [--day D] [--check]` | Load system JSON. Both forms accept a one-based planet number, fractional simulation day and `--out`. Use `--check` to report the period and next passage without writing. |
| `film PROJECT [--out film.html] [--check]` | Make an offline HTML player from a [Cinema project](api.md#cinema-projects). Use `--check` for validation only. |
| `--style NAME` | Select `classic` (default), `frontier`, `tidal` or `metropolis`. |
| `--recipe FILE` | Render a JSON recipe. |
| `verify FILE… [--json]` | Replay SVGs and compare the complete files. |
| `validate FILE…` | Check XML and basic Starweave metadata. |
| `--theme NAME` | Choose a palette and mood preset. List choices with `--list-themes`. |
| `--minify` | Strip inter-tag whitespace. |
| `--seed-list FILE --out DIR` | Render one non-comment phrase per line. |
| `seed` | Phrase used to generate the poster. |
| `--seed-file PATH` | Read seed phrase from a file (first non-empty, non-`#` line). |
| `--out PATH` | Output file (`.svg`, or `.html` for galleries). |
| `--width` / `--height` | Canvas size (default 1440×900). |
| `--wallpaper SPEC` | Size preset (`desktop`, `1080p`, `1440p`, `4k`) or `WxH`. |
| `--print PRESET` | Print size (`a4`, `a4-landscape`, `letter`, `poster-18x24`, …). |
| `--dpi N` | DPI for `--print` (96 default, or 300). |
| `--caption TEXT` | Caption under the title. The default depends on the style. |
| `--stars` / `--planets` | Object counts. Classic scales the star count by density. |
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
| `--explorer` | Write the legacy HTML client for the `serve` endpoint. |
| `--sonify [--seconds N]` | Render the seed as a deterministic WAV tune. |
| `--ascii [--ascii-width N]` | Terminal star-art (`--cols` is an alias). |
| `--describe` | Print the seed's world as JSON and exit. |
| `--dump-world FILE` | Write world JSON to FILE (no render unless `--out` too). |
| `--myth` | Print the constellation's generated origin myth. |
| `--reproduce FILE` | Regenerate a poster from an SVG's embedded metadata. |
| `--sector-stamp` | Embed sector ra/dec/distance in metadata (default off). |
| `--record` | After a successful poster, store seed, palette, flags, and sha256 (off by default, no SVG bytes). |
| `sector SEED [--neighbors N] [--html FILE]` | Text table of ra, dec, distance and child seed with an optional HTML chart. |
| `zine SEED --out FILE [--palette] [--neighbors N] [--print]` | HTML zine with an inline cover poster. |
| `catalogue [--html FILE]` | Print recent catalogue rows, or write the HTML page and print the path. |
| `serve` routes | `/`, `/render.svg` (`only`, `without`, `wallpaper`, `print`), `/compare.html`, `/song.wav`, `/sector.html`, `/zine.html`, `/catalogue.html`. |
| `--title` / `--no-title` | Override or hide the poster title. |
| `--list-palettes` / `--list-layers` | Discoverability. |
| `batch BASE --count N --out DIR` | Seed family `BASE#0`…`BASE#N-1` + index + manifest. |
| `diff SEED_A SEED_B [--json]` | Compare World knobs / features between two seeds. |
| `compare SEED_A SEED_B --html FILE` | Two posters + a World-diff table. |
| `serve [--port 8765]` | Legacy explorer on 127.0.0.1 only (`/`, `/render.svg`, `/compare.html`, `/song.wav`, `/sector.html`, `/zine.html`, `/catalogue.html`). Records each `/render.svg`. |
| `pack SEED… --out ZIP` | Zip of SVGs + `manifest.json` (also `--seed-list` / `--pack`). |
| `atlas --seed-list FILE --json FILE` | Catalogue with name, features, constellation, epigraph. |
| `palette-preview --out FILE` | SVG swatch strip of every palette. |

Eleven palettes ship with the engine. Use `starweave --list-palettes`
to see their names and moods. The special token `auto` resolves a seed to
a palette. For exact reproduction, consult the [recipe guide](recipes.md).

## Examples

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

# Legacy explorer with a persistent local catalogue.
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

# Export the original explorer client.
# Opened as file:// it is a hint page; `starweave serve` wires it to /render.svg.
starweave --explorer --out web/explorer.html

# Hear the seed: deterministic WAV from the same World.
starweave "the long quiet between stars" --sonify --seconds 12 --out song.wav

# Terminal star-art (denser ramp; width via --ascii-width or --cols).
starweave "the long quiet between stars" --ascii --ascii-width 90

# Select or drop layers (wormhole, satellite, blackhole, …).
starweave "singularity" --without comets,grid
starweave "minimal" --only background,stars,wormhole,title

# Recover an older poster or replay a versioned recipe.
starweave --reproduce poster.svg --out again.svg
```

## Storage

Studio saves recipes to browser local storage when you press **Save**.
Its library is specific to the browser profile, host and port. Download
a recipe or an SVG before clearing site data.

The separate CLI catalogue stores metadata in SQLite at
`~/.starweave/catalogue.sqlite` or the path in `STARWEAVE_DB`. Each
`--record` stores the seed, palette, four feature flags, timestamp and
file digest. The older `serve` command records every `GET /render.svg`.
Catalogue links pass the seed and palette to that endpoint. They omit
layout and other render settings. Keep the SVG for replay.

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
