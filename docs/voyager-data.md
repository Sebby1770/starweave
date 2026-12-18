# The planets in Voyager

On 18 December 2026 UTC, we downloaded all 6,488 rows in the
[NASA Exoplanet Archive's Planetary Systems Composite Parameters table](https://doi.org/10.26133/NEA13)
(`pscomppars`). The [offline snapshot](../src/starweave/static/voyager-data.json)
stores one row per planet and 4,877 distinct host names. Voyager can place
**6,460 planets around 4,849 hosts**. The other 28 planets have sky coordinates
but no distance. They stay in the source file and drop out of the map,
filters, routes and exports.

For example, [TRAPPIST-1](https://exoplanetarchive.ipac.caltech.edu/overview/TRAPPIST-1)
has seven planets at one location. Selecting a different planet in that
system changes the planet's properties while keeping the same distance.
Host names matter. The archive groups Kepler-90 i with KOI-351 b through h
under the host name KOI-351.

## What's in a row

The JSON file has a format version, UTC retrieval date, ordered column
names and an array of rows. These are the [archive variables and units](https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html)
in file order. Counts include all 6,488 rows.

| Column | Meaning | Nulls |
| --- | --- | ---: |
| `pl_name`, `hostname` | Planet and host names | 0 each |
| `ra`, `dec` | Right ascension and declination in degrees | 0 each |
| `sy_dist` | System distance in parsecs | 28 |
| `disc_year`, `discoverymethod` | Year and discovery method | 0 each |
| `pl_orbper` | Period in days | 364 |
| `pl_rade` | Radius in Earth radii | 55 |
| `pl_bmasse` | Mass estimate or projected mass in Earth masses | 273 |
| `pl_bmassprov` | How the archive obtained the mass | 0 |
| `pl_orbsmax` | Semimajor axis in AU, sometimes projected separation for imaging or microlensing | 510 |
| `pl_eqt` | Equilibrium temperature in kelvin, sometimes effective temperature for imaging | 552 |
| `st_teff` | Stellar effective temperature in kelvin | 312 |
| `st_rad`, `st_mass` | Stellar radius and mass in solar units | 336, 12 |
| `pl_insol` | Incident flux relative to Earth | 605 |

Voyager uses 3.261563777 light-years per parsec. The `distance_ly` field in
exports is derived from `sy_dist`. The snapshot retains the precision of
the source CSV as floating-point numbers. Some small fluxes appear as
`0.0000` in the source. Treat these as below the displayed precision.

## Reading the numbers

The archive [combines published solutions and calculated values](https://exoplanetarchive.ipac.caltech.edu/docs/pscp_about.html).
For a single host, stellar parameters can differ across its planets.
Some radii are estimates from mass. Of the 6,215 populated mass entries,
3,037 come from a mass–radius relation (`M-R relationship`), 2,270 carry
the label `Mass`, 893 give a projected minimum (`Msini`) and 15 apply an
inclination correction (`Msin(i)/sin(i)`). The provenance label can survive
even when the mass itself is blank.

A null represents an empty archive cell or a one-sided limit. We checked
the archive's nine `lim` columns for the planetary and stellar quantities.
Values flagged `1` or `-1` account for 242 missing masses, six periods,
five radii, four separations, three planet temperatures and one stellar
temperature. This keeps bounds out of the point estimates.

The map shows where surveys have found planets. Survey coverage and
detection methods affect which planets appear. Counts by discovery year
use today's snapshot of those discoveries, so historical catalogues may
differ. This extract omits uncertainties, literature links and controversy
flags. Consult the [full archive](https://exoplanetarchive.ipac.caltech.edu/)
and original papers before drawing physical conclusions. Equilibrium
temperature alone cannot establish surface conditions or habitability.

## Verify or refresh the snapshot

From a checkout with Python 3.10 or later, check the installed data and
exercise the conversion offline.

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -p test_voyager_data.py
```

The [builder](../scripts/build_voyager_data.py) uses the archive's
[Table Access Protocol](https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html).
It requests the 17 columns above plus the nine limit flags as CSV, ordered
by planet name. It checks the header, names, value ranges, per-host
coordinates and row count before writing compact JSON in name order.

```sh
python3 scripts/build_voyager_data.py
git diff --exit-code -- src/starweave/static/voyager-data.json
```

This runs offline using the [compressed TAP response](../scripts/data/pscomppars.csv.gz).
The builder checks its decompressed SHA-256 before rebuilding the JSON.
To test a separate copy of the same response, pass `--csv path/to/archive.csv`.

| File | SHA-256 |
| --- | --- |
| Archive CSV | `804e216da0869a952abbbaf456893d621eb1ae3df1594f9f37c700caed21f151` |
| Voyager JSON | `88e902858d4f46cfef9f946d805baaf5b2305a4e8b88cbb6a4bd24f1cfe6d16c` |

To prepare an update, run `python3 scripts/build_voyager_data.py --refresh`.
This replaces the compressed CSV and JSON after checking an independent `count(*)` query.
Review the changes, then update the builder's date, count and CSV digest,
the tests' reference values, the documentation and the portable demo.
The table DOI identifies an evolving dataset. The checksums identify
these exact files.

## Credit

Voyager uses the [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html).
Caltech operates the archive for NASA under the Exoplanet Exploration
Program. See [Christiansen et al. (2025)](https://doi.org/10.3847/PSJ/ade3c2)
for the archive methods and cite original measurements when using
individual objects in published work.
