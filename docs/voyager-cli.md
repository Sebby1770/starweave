# Voyager from the command line

Create an offline map or query the [bundled NASA Exoplanet Archive snapshot](voyager-data.md)
using Python 3.10 or later. From a checkout, run these in the repository root.

```sh
PYTHONPATH=src python3 -m starweave voyager --out voyager.html
PYTHONPATH=src python3 -m starweave voyager --view gravity --out gravity.html
PYTHONPATH=src python3 -m starweave voyager --verify-gravity examples/gravity.json
PYTHONPATH=src python3 -m starweave voyager --view system --planet "TRAPPIST-1 e" --out system.html
PYTHONPATH=src python3 -m starweave voyager --planet "TRAPPIST-1 e" --within 100 --out nearby.html
PYTHONPATH=src python3 -m starweave voyager --within 100 --method Transit --size small --out small.csv
PYTHONPATH=src python3 -m starweave voyager --within 100 --year 1995 --out early.json
```

After [installation](../README.md#run-studio), use `starweave voyager` in
place of `PYTHONPATH=src python3 -m starweave voyager`.

## Measure a spectral band

```sh
starweave voyager --view prism --planet "WASP-39 b" --out prism.html
starweave voyager --spectrum wasp-39-g395h --continuum flat --out g395h.html
starweave voyager --spectrum-csv scripts/data/prism/lhs-475-g395h.csv --out local.html
starweave voyager --spectrum wasp-39-prism --bands 3.75 3.96 4.22 4.46 4.55 4.75 --out report.json
starweave voyager --verify-prism report.json
```

For HTML, choose a planet with a spectrum, a specific archived observation
or a local [spectrum CSV](prism.md#take-the-analysis-with-you). A planet
name opens the first matching observation. The available IDs are
`wasp-39-prism`, `wasp-39-g395h`, `hip-67522-g395h` and `lhs-475-g395h`.
Prism has its own observations. Catalog distance, method, year and size
filters do not apply.

For JSON, supply either `--spectrum` or `--spectrum-csv` with `--bands`.
The six numbers are consecutive pairs of inclusive boundaries in µm
for the left reference, the band and the right reference. The continuum
defaults to `linear`. The same options can initialize an HTML viewer.
The verifier accepts only the report path. It prints the three counts,
excess depth and formal uncertainty and exits with status 2 for a mismatch.

```python
from starweave.prism import analyze_spectrum, get_spectrum
from starweave.voyager import render_voyager

windows = [3.75, 3.96, 4.22, 4.46, 4.55, 4.75]
report = analyze_spectrum(get_spectrum("wasp-39-prism"), windows)
html = render_voyager(view="prism", spectrum="wasp-39-prism", bands=windows)
```

Local reports and viewers contain all the uploaded observations. See the
[calculation and verification limits](prism-method.md) before sharing.

## Fit stellar velocities

```sh
starweave voyager --view doppler --planet "51 Peg b" --out doppler.html
starweave voyager --verify-doppler examples/doppler.json
starweave voyager --rv-csv scripts/data/hd-3651.csv --star-mass 0.799 --out local.html
```

The built-in targets are 51 Peg b, HD 3651 b and GJ 876 b. The
[verifier](doppler-verification.md) accepts a Doppler report alone.
Use `--rv-csv` with `--star-mass` in solar masses to embed a local
[velocity table](doppler.md#explore-and-export) in an HTML viewer.
Anyone with that HTML file can read the measurements. The Python
equivalent is `render_voyager(view="doppler", rv_csv=text, star_mass=0.799)`.

## Explore or extract

- **HTML** contains the full snapshot, viewer and font in a single file.
  Open it in a browser, change the filters and select other planets offline.
  With no arguments, the command writes `voyager.html` and the map starts
  within 100 light-years. Specifying a filter without `--within` opens the
  full distance range. Use `--view system` to open the
  [orbital player and transit simulation](resonance.md) or `--view gravity`
  to [run a gravitational experiment](gravity.md). Use `--view doppler`
  for [stellar velocities](doppler.md) or `--view prism` for [spectra](prism.md). The other choices
  are `map` (default), `plot` and `list`. The Python equivalent is
  `render_voyager(view="system", planet="TRAPPIST-1 e")`. Only HTML
  accepts a view. The player includes siblings outside the map filters.
- **Catalog CSV** and **catalog JSON** include only matching planets with positions, sorted
  by increasing distance and then planet name. Without filters, these
  formats include every mappable planet. CSV has one header row. JSON
  includes the snapshot `date`, schema `version`, `columns` and an array
  of `rows` in that column order. Missing values are empty CSV cells or
  JSON `null`.
- **Gravity verification** uses `--verify-gravity FILE.json`. Use a Gravity
  snapshot saved by the viewer. A catalog query has a different JSON
  format. The [verifier](gravity-verification.md) recomputes the two
  states locally and returns status 2 on failure.
- Both tables retain the [source fields](voyager-data.md) and add
  `distance_ly`, the host distance in parsecs (`sy_dist`) multiplied by
  3.261563777. Extra digits from unit conversion carry no additional
  measurement precision.

Combine any of the following flags. All filters must match.

| Flag | Meaning |
| --- | --- |
| `--planet "51 Peg b"` | Select this planet in HTML or extract this row in a table. Use the exact, case-sensitive archive name. |
| `--within 100` | At most this many light-years from the Sun. Comparisons use unrounded distances. |
| `--year 2017` | Discoveries through 2017, inclusive. Choose a year between the earliest and latest in the snapshot. |
| `--method "Radial Velocity"` | Match a discovery method, ignoring case. |
| `--size small` | Radius up to 1.25 Earth radii. `medium` spans above 1.25 through 4, and `large` spans above 4. Size filters exclude unknown radii. |

A filter combination with no matches produces an empty table. The HTML
viewer needs at least one planet. An unknown, unmappable or filtered-out
`--planet` gives an error before the command writes an output file.

## Compare discovery years in Python

How many planets in this snapshot lie within 100 light-years and have a
discovery year at or before each cutoff? A system can have several planets.
Count distinct hosts separately.

```python
from starweave.voyager import query_voyager

for year in (1995, 2005, 2015, 2025):
    table = query_voyager(within=100, year=year)
    host = table["columns"].index("hostname")
    rows = table["rows"]
    print(year, len(rows), len({row[host] for row in rows}))
```

| Through | Planets | Hosts |
| ---: | ---: | ---: |
| 1995 | 1 | 1 |
| 2005 | 61 | 47 |
| 2015 | 188 | 126 |
| 2025 | 514 | 313 |

The calculation uses the current snapshot's distances and classifications
for all four cutoffs. Historical editions of the archive may differ.

`starweave.voyager.render_voyager` accepts the same keyword arguments
as `query_voyager` and returns a portable HTML string. To rebuild the
download from a checkout, run
`PYTHONPATH=src python3 scripts/build_voyager_demo.py`.
