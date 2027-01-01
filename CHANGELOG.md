# Changelog

All notable changes to Starweave are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and this project adheres to
[Semantic Versioning](https://semver.org/).

## [2.0.0] — Unreleased

### Added

- [Prism](docs/prism.md) brings 837 JWST measurements to Voyager. Compare
  atmospheric features across four spectra, adjust the continuum, test a
  contrast against simulated noise and export charts, data and scored films.
- `starweave voyager --view prism` builds an offline viewer. Use
  `--spectrum` or `--spectrum-csv` with `--bands` to generate a report.
  Reopen it in Prism or check it with `--verify-prism`.
- [Doppler](docs/doppler.md) fits orbits to 250 archived Keck measurements.
  Compare forecasts, isolate a second signal, import local CSV data and
  export charts, videos, audio, predictions and independently checkable fits.
- `starweave voyager --view doppler` builds the offline viewer.
  `--rv-csv` and `--star-mass` embed local observations. Check a saved
  fit with `starweave voyager --verify-doppler REPORT.json`.
- [Gravity](docs/gravity.md) compares two N-body simulations in Voyager.
  Change a planet’s mass or starting speed, track its neighbors and scan
  81 combinations. Save trajectories, stills, stereo audio, movies or
  replayable snapshots. Open it with `starweave voyager --view gravity`.
- `starweave voyager --verify-gravity REPORT.json` checks both saved
  states with an independent Python integrator.
- Voyager’s System view turns catalog periods into animated orbits and
  stereo music. Compare adjacent period ratios, solo planets and export
  a captioned PNG, stereo WAV or synchronized WebM. Start the offline
  player with `starweave voyager --view system`.
- Simulate noisy multi-planet transits and recover periods using Survey.
  Mask successive candidates, export the original samples or send them
  to the full Survey workspace in Studio.
- Voyager maps 6,460 planets around 4,849 hosts from a pinned NASA
  Exoplanet Archive snapshot. Explore a 3D star map, discovery timeline,
  sortable catalog and population plots. Compare radii, plan routes
  through up to eight stars and open Kepler observations in Survey.
- `starweave voyager` produces portable HTML, CSV and JSON. The Python
  API exposes `query_voyager` and `render_voyager`. The original compressed
  archive response and offline rebuild tests accompany the snapshot.
- Survey searches two NASA Kepler Q1 light curves, three simulations and
  imported CSVs for periodic dips. Inspect individual events, odd and even
  transits, alternative peaks and predictions on held-out samples.
- Export a 4K figure, analysis JSON, light curve, event list or periodogram.
  `starweave survey` builds a self-contained viewer. `--verify` rechecks the
  browser's declared fits independently in Python.
- Orrery generates systems of two to eight planets, animates independent
  Kepler orbits, and lets you open any planet in Orbit. Export a 4K image,
  WebM video, standalone HTML viewer, JSON project or CSV light curve.
- Transit mode predicts contact times, displays the light lost during a
  passage and fits planet radius from noisy synthetic observations.
- `starweave orrery` and the Python API generate portable systems and
  sample ideal transit curves using the same model as the browser.
- Orbit generates five planet biomes from a seed. Inspect elevation, moisture
  and lights on a map, then arrange up to eight views into a scored flight.
  Export a standalone globe, WebM, a 4K portrait, a textured GLB, surface
  and height maps or an editable JSON project.
- `starweave orbit` validates and compiles an offline globe. The editor and
  portable viewer share a WebGL 2 renderer with a software fallback.
- Cinema assembles up to eight poster recipes on a timeline with camera
  motion, cross dissolves, fades, text, a stereo score and waveform seeking.
  Export WebM, offline HTML, project JSON, a frame PNG or a stereo WAV.
- `starweave film` validates a shot list or builds an offline HTML player.
- `--style tidal` and `--style metropolis` add moonlit oceans and harbour
  cities. Cinema animates water reflections, trains and aircraft.
- `starweave studio` launches a local editor with a layer stack, undo and redo,
  saved designs, split comparison, audio playback and SVG, PNG, JSON and WAV export.
- `--style frontier` adds inclined rings, atmospheric skies, eclipses,
  procedurally etched mountain ridges, forests and reflected river light.
- Built-in SVG renders embed versioned recipes. `--recipe`, `--reproduce`
  and `verify` support editing, replay and byte comparisons.
- The local JSON API bounds request sizes and caches responses by byte size.
  Concurrent identical requests share the same render.
- A static build runs the renderer in a WebAssembly worker. The optional
  Pages workflow compares offline browser results against native Python.
- Added wheel and browser tests, a benchmark and an example design.

### Changed

- Recipe metadata changes SVG bytes. Older files can recover recorded settings
  through `--reproduce`, with defaults for missing fields. Exact verification
  requires a versioned recipe and matching renderer.
- Animated SVG identifiers now start with a letter. The Classic attractor uses
  fixed-order arithmetic to prevent cross-runtime divergence. Some legacy
  attractor paths can change. The original three raw scene fixtures remain pinned.
- ZIP members now have stable timestamps and permissions. Batch and pack
  manifests include full SVG digests. Metadata validation now rejects DTDs,
  duplicate keys, invalid types and excessive resource use.

## [1.1.0] — 2026-10-20

A local catalogue of renders. The database stores metadata only — not SVG
bytes. Still pure stdlib. Pinned posters stay byte-stable aside from the
generator string.

### Added
- **Catalogue** — sqlite file at `~/.starweave/catalogue.sqlite`, or whatever
  path `STARWEAVE_DB` names. Table `skies` holds id, created (ISO-8601 UTC),
  seed, palette, the lensing / occultation / volume / spectral flags, and the
  sha256 of the SVG. The SVG itself is not stored.
- **`record_render` / `recent` / `catalogue_html`** — record one render, list
  newest first, and write a self-contained HTML page (no network assets).
  Each row links to `/render.svg?seed=…&palette=…` so the existing generator
  can reprint it. The page does not embed SVG.
- **`--record`** — after a successful poster render, append one catalogue row.
  Off by default, so ordinary CLI renders do not open the database.
- **`starweave catalogue`** — print recent rows (id, seed, palette, sha256).
  `starweave catalogue --html out.html` writes `catalogue_html` and prints
  the path.
- **Studio** — `starweave serve` records each `GET /render.svg` (`run_studio`
  passes `record=True`). `StudioServer` itself defaults `record` to false so
  other callers do not write a database. `GET /catalogue.html` lists recent
  rows. Still bound to `127.0.0.1` only.

### Stability
- Default full SVGs change only the generator string (`starweave 1.1.0`).
  Feature odds are unchanged. With lensing / occultation / volume / spectral
  forced off, the pinned posters still match the 0.8.0 hashes once that
  string is normalized back to `starweave 0.8.0`.

### Changed
- Version **1.1.0**

## [1.0.0] — 2026-10-19

Sky coordinates, a printable zine, four new feature layers, and studio routes
for audio and charts. Still pure stdlib. Pinned posters stay byte-stable.

### Added
- **`noise.value_noise`** — deterministic value noise in 0..1. Does not draw
  from the caller's RNG, so a layer can sample a coherent field.
- **`sector_of` / `neighbors`** — RA (hours), dec (degrees), and distance are
  a SHA-256 of the seed string only. Palette does not move coordinates.
  `starweave sector SEED [--neighbors N] [--html chart.html]` prints a text
  table and can write a self-contained chart with inline SVG thumbnails.
- **`starweave zine SEED --out zine.html`** — cover poster, epigraph, myth,
  sector table, and neighbour names. `--palette`, `--neighbors`, and `--print`
  are honoured (`--print` sets the cover size).
- **Layers** (flags appended to `_FEATURE_ODDS`, own streams): `lensing`
  (0.30), `occultation` (0.28), `volume` (0.40), `spectral` (0.33). Lensing is
  a decorative ring from its own stream, not a warp of the starfield. Spectral
  is a separate overlay; the stars layer is unchanged when the flag is off.
- **Studio routes** (still bound to `127.0.0.1` only): `GET /song.wav`,
  `GET /sector.html`, `GET /zine.html`. `GET /render.svg` also accepts
  `only`, `without`, `wallpaper`, and `print`.
- **Explorer** — layer checkboxes (`without`), wallpaper select, a sector
  strip, and an audio element aimed at `/song.wav?seed=`. `file://` stays a
  hint to run `starweave serve`.
- **`--sector-stamp`** — embeds sector ra/dec/distance in SVG metadata.
  Default off, so the three pinned posters do not gain a sector field.
  `--reproduce` round-trips a stamp when the file has one, and still accepts
  old SVGs that lack it.

### Stability
- `tests/golden_posters.json` pins SHA-256 of three full SVGs from 0.8.0
  (`Sebby's launch` / aurora, `late night code` / auto, `deep field` /
  synthwave). With the new flags forced off, the only byte change is the
  generator string (`starweave 1.0.0`). Feature odds stay append-only.

### Changed
- Version **1.0.0**

## [0.8.0] — 2026-08-18

Local studio server, poster packs, seed atlas, landscape prints, and an
optional content-hash fingerprint — still pure stdlib.

### Added
- **`starweave serve [--port 8765]`** — stdlib `http.server` bound to
  `127.0.0.1` only. `GET /` is the explorer, `GET /render.svg?seed=…` returns a
  real `render_poster(...)` SVG, `GET /compare.html?a=…&b=…` is the existing
  compare page.
- **Landscape print presets** — `--print a4-landscape`, `letter-landscape`,
  and the same suffix on every portrait preset (swaps width/height).
- **Fingerprint glyph** — 8×8 mark from the content hash on stream
  `"fingerprint"`. Drawn only with `--stamp` or `--fingerprint` so default
  posters stay hash-stable.
- **`starweave pack`** — zip one SVG per seed plus `manifest.json` (seed,
  hash, palette, size). Also `--seed-list FILE --pack out.zip`.
- **`starweave atlas --seed-list FILE --json atlas.json`** — catalogue of
  world name, features, constellation name (when present), and epigraph.
- Explorer: when opened via `serve`, the preview `<img>` and download hit
  `/render.svg`. As `file://`, the page stays a static hint (`run starweave serve`).

### Changed
- Version **0.8.0**

## [0.7.0] — 2026-08-18

Print sizes, named constellations, captions / epigraphs, and HTML compare —
still pure stdlib.

### Added
- **Print size presets** (`a4`, `a3`, `letter`, `tabloid`, `poster-18x24`) via
  `--print a4`. Millimetres or inches convert to pixels at `--dpi` 96 (default)
  or 300. Wallpaper presets are unchanged.
- **`constellation` layer** — 5–9 connected stars plus a catalogue name on its
  own `"constellation"` stream; World feature flag at ~35% odds (appended so
  older feature rolls stay stable).
- **`--caption`** — optional line under the title. When omitted, a
  deterministic 6–10 word epigraph is composed from `epigraph.py` on stream
  `"epigraph"`.
- **`starweave compare "seed a" "seed b" --html out.html`** — two posters plus
  a `diff_worlds` table.
- Explorer: print-size select, epigraph chip, download SVG, copy-seed link
  with a `?print=` query hint.

### Changed
- Version **0.7.0**

## [0.6.0] — 2026-07-21

Pulsars, dust lanes, theme packs, multi-seed lists, SVG minify, validate,
Okabe–Ito / colorblind palette, and morph frame export — still pure stdlib.

### Added
- **pulsar** / **dust_lane** layers with independent RNG streams
- **Theme packs** (`noir`, `biolume`, `ember`, `ice`) via `--theme`
- **`--seed-list`** multi-seed batch into a directory
- **`--minify`** lightweight SVG whitespace collapse
- **`starweave validate`** reproducibility metadata check
- **colorblind / okabe-ito** palette
- **`--out-dir`** with `--morph` writes `frame_00.svg` …
- Wallpaper, seed-list, and theme CLI tests

### Changed
- Version **0.6.0**

## [0.5.0] — 2026-07-19

Wormholes, satellites, wallpaper sizes, seed-space diff, batch manifests, and
hash stamps — still pure standard-library Python with zero runtime dependencies.

### Added

**New layers**

- `wormhole` — concentric distorted rings funneling into a dark throat; own RNG
  stream (`wormhole`), feature flag with ~24% odds.
- `satellite` — tiny craft / station with solar panels near a host planet when
  the `satellite` feature is on and planets are present; stream `satellite`.
- `stamp` — optional corner micro-label (only when `--stamp` is set).

**Wallpaper mode**

- `--wallpaper 1920x1080` or presets `desktop` / `1080p` / `1440p` / `4k` set
  width and height (overrides `--width` / `--height`).

**Seed diff**

- `starweave diff "seed a" "seed b"` prints which World knobs, reading stats,
  and features differ (text by default; `--json` for machine-readable output).

**Batch manifest**

- `starweave batch` writes `manifest.json` alongside `index.html`, listing each
  member's seed, path, palette, and world name. Disable with `--no-manifest`.

**Hash stamp**

- Every SVG embeds a short content hash of seed + params in `<metadata>`
  (`stamp` field).
- `--stamp` draws that hash as a corner micro-label.

**Seed from file**

- `--seed-file PATH` reads the seed phrase from a file (first non-empty,
  non-`#` line). Cannot be combined with a positional seed.

**Tests**

- Wormhole determinism and stream independence; wallpaper size parsing and CLI;
  diff text/JSON; batch manifest shape; stamp metadata + label; seed-file.

### Changed

- Version bump to **0.5.0**.
- `--quiet` also suppresses the final “Wrote …” status line on single renders
  (galleries/batch already used it for progress).

## [0.4.0] — 2026-07-19

Black holes, seed families, world dumps, and palette previews — still pure
standard-library Python with zero runtime dependencies.

### Added

**New layers**

- `blackhole` — event-horizon silhouette, tilted accretion disk, photon-ring
  glow; own RNG stream (`blackhole`), feature flag with ~22% odds.
- `supernova` — remnant shells and filament arcs around a bright core; stream
  `supernova`.
- `nebula_clusters` — tighter packs of overlapping cloudlets on top of the base
  nebula wash; stream `nebula_clusters`. New features are appended to the
  feature table so older feature rolls stay stable.

**Seed family / batch CLI**

- `starweave batch "base" --count 12 --out family/` writes 12 variants with
  seeds `base#0` … `base#11`, plus an optional `index.html` contact page.
- Terminal progress (dots + percent on stderr) for batch and galleries.

**World dump & palettes**

- `--dump-world FILE` exports World knobs / features / name / myth as JSON
  without rendering (or alongside `--out`).
- `starweave palette-preview --out palettes.svg` — swatch-strip SVG of every
  built-in palette; `--list-palettes` still lists names and moods.

**ASCII**

- Denser default character ramp for terminal star-art.
- `--ascii-width N` (alongside existing `--cols`).

**Tests**

- Composability: blackhole / supernova / nebula_clusters present or absent does
  not change other named stream outputs.
- Batch writes N files; dump-world JSON keys; palette-preview non-empty;
  blackhole determinism; reproduce hardening.

### Changed

- Version bump to **0.4.0**.
- Gallery rendering reports progress on stderr (disable with `--quiet`).

## [0.3.0] — 2026-06-21

The release that turns a one-shot poster script into a generative engine and a
multi-medium toolkit. A seed phrase now expands into a deterministic *World*
that a stack of composable layers paints — and that same world can be animated,
morphed, sonified, explored in the browser, or printed as terminal art.

### Added

**Engine**

- A `seed → World → Layer` pipeline (`world.py`, `layers.py`, `scene.py`,
  `svg.py`). Each seed derives a mood, intensity knobs, feature flags, and a
  catalogue name, plus a factory of independent named RNG streams, so layers
  can be added or removed without disturbing one another.
- An `SvgDoc` builder with per-document unique id prefixes (so many posters can
  inline on one page), CSS-animation support, and embedded reproducibility
  metadata.

**New layers**

- Galaxy (logarithmic spiral), aurora band, perspective grid, comets, cratered
  moon, foreground horizon.
- `filament` — a branching structure **grown by an L-system** rather than placed.
- `attractor` — a **De Jong strange attractor**: a chaotic map iterated
  thousands of times, its four parameters drawn from the seed, settling into a
  luminous deterministic swirl.

**Generativity**

- **Semantic seeding** — the phrase's letter statistics steer the art:
  vowel-rich phrases render brighter, consonant-heavy ones more turbulent,
  longer words denser.
- **Seed-space morph** (`--morph SEED_B`) — interpolate between two seeds; the
  structure is held while palette and mood flow from one to the other.
- **Constellation myths** (`--myth`) — each named constellation gets a short,
  deterministic origin legend.
- 10 colour palettes (up from 4) plus `--palette auto`, `--variant`, and
  `--only`/`--without` layer selection.

**New media**

- **Animated SVG** (`--animate`) — self-contained twinkle / drift / orbit.
- **Sonification** (`--sonify`) — the same world scored as a deterministic WAV
  (scale from mood, tempo from turbulence, melody from a stream); pure stdlib.
- **ASCII rendering** (`--ascii`) — the world as terminal star-art.
- **HTML galleries** — `--gallery N` (variants) and `--gallery-palettes`.

**Web**

- A self-contained, dependency-free **web explorer** (`--explorer`, prebuilt at
  `web/explorer.html`): type a phrase, watch it generate, drag the morph slider,
  shuffle, **play the tune** (Web Audio), and save the SVG.

**Reproducibility**

- Every SVG embeds its generation parameters, and `--reproduce FILE` regenerates
  a poster byte-for-byte from them — a poster is fully recoverable from itself.
- A `py.typed` marker so downstream type checkers see the package's type hints.

**Quality**

- Unit tests covering determinism, well-formed XML across every palette/variant,
  animation, metadata round-trip, layer selection, morph, semantics, myths,
  sonification, ASCII, the attractor, and the explorer.
- GitHub Actions CI on Python 3.10–3.13 with a CLI smoke test.

### Changed

- Rebuilt from a single 255-line file into a documented package. `render_poster`
  keeps its original signature and output contract — the original tests still
  pass unchanged.

### Fixed

- Dropped a deprecated `License ::` classifier that broke `pip install` on
  modern setuptools (PEP 639).

## [0.1.0]

- The original single-file generator: one static SVG poster from a seed phrase,
  four palettes, a fixed set of layers.
