# The observations in Survey

Starweave ships two 33.47-day light curves from NASA's Kepler mission. Both
are **Quarter 1 long-cadence observations**, processed in Data Release 25.
Each point represents about 29.4 minutes. The dips, gaps and scatter come
from the archived observations. No transits were added.

| Target | Kepler Input Catalog | Samples kept | Reference period in days |
| --- | --- | ---: | ---: |
| [TrES-2 b, also called Kepler-1 b](https://exoplanetarchive.ipac.caltech.edu/overview/KIC%2011446443) | 11446443 | 1,410 | 2.470613377 |
| [Kepler-6 b](https://exoplanetarchive.ipac.caltech.edu/overview/Kepler-6) | 10874614 | 1,405 | 3.234699282 |

The periods come from the **Kepler Object of Interest** sections of the
linked NASA Exoplanet Archive records, entries K00001.01 and K00017.01 in
the [Q1–Q17 DR25 supplemental table](https://doi.org/10.26133/NEA5). These
values let you check the result of a search. A single quarter has a much
shorter baseline than the catalog, so expect some disagreement. Recovering
a dip at a known period is an exercise in signal detection. Other phenomena,
including eclipsing binary stars, can also produce periodic dips.

## From spacecraft measurements to CSV

The two files in the [MAST Q1 collection](https://doi.org/10.17909/T9R30G)
are [KIC 11446443 FITS](https://archive.stsci.edu/pub/kepler/lightcurves/0114/011446443/kplr011446443-2009166043257_llc.fits)
and [KIC 10874614 FITS](https://archive.stsci.edu/pub/kepler/lightcurves/0108/010874614/kplr010874614-2009166043257_llc.fits).
Each contains 1,639 rows in the `LIGHTCURVE` binary table. The
[MAST Kepler Archive Manual](https://archive.stsci.edu/missions-and-data/kepler/documents)
describes the columns and quality flags.

1. Take `TIME` in BKJD (barycentric Julian date in TDB minus 2,454,833 days)
   and `PDCSAP_FLUX` in electrons per second. Kepler's pipeline has already
   corrected this flux for instrumental trends.
2. Keep only rows with `SAP_QUALITY == 0`, finite time and finite positive
   flux. This conservative choice excludes 229 and 234 rows, respectively.
   Leave gaps in place and keep the original cadence times.
3. Divide flux by the median of the retained values for each star. A
   relative flux of 0.99 means the star appears 1% dimmer than that median.
4. Round times and relative fluxes to eight decimal places. The
   [example CSV](../examples/kepler.csv) contains the first target's same
   paired numbers, without the comparison period. The two columns omit
   uncertainties and quality flags. Use the original FITS files to study
   those quantities.

## Reproduce the samples

From a checkout, run the standard-library
[extraction script](../scripts/build_survey_data.py) with Python 3.10 or newer.

```sh
python3 scripts/build_survey_data.py
git diff --exit-code -- examples/kepler.csv src/starweave/static/survey-data.js
```

The script fetches files over HTTPS. If Python cannot verify the server
certificate on macOS, it can retry with the system curl and Keychain trust
store. Both paths verify the file digests.

To reproduce the files offline, save the two linked FITS files with their original filenames in
one folder and run `python3 scripts/build_survey_data.py --fits-dir path/to/folder`.
The script verifies both SHA-256 digests before writing either output.
The binary layout is specific to those two products. A checksum failure
requires checking the upstream data release and table layout.

## Credit and reuse

The Kepler mission collected these observations with support from NASA's
Science Mission Directorate. The Space Telescope Science Institute (STScI)
hosts them at the Mikulski Archive for Space Telescopes (MAST). These public
mission products fall under the [MAST data use policy](https://archive.stsci.edu/publishing/data-use)
for public-domain data (CC0). See [Kepler acknowledgements](https://archive.stsci.edu/publishing/mission-acknowledgements)
when publishing work based on the observations.

The California Institute of Technology operates the
[NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html)
under contract with NASA through its Exoplanet Exploration Program. The
archive supplies the target identifications and comparison periods.
Starweave's MIT license covers its software.
