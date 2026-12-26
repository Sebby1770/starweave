# The measurements in Doppler

These 250 radial velocity measurements come from the HIRES spectrograph
on the Keck I telescope. Each row records the observation time, a velocity
along the line of sight and the reported velocity uncertainty. The archive
provides velocities derived from spectra. The spectrum in Starweave is an
illustration of the effect of motion on spectral lines.

| Star | Archive table | Measurements | Span in days | Catalog comparison |
| --- | --- | ---: | ---: | --- |
| 51 Peg (HD 217014) | [Howard & Fulton, series 004](https://exoplanetarchive.ipac.caltech.edu/data/ExoData/0113/0113357/data/UID_0113357_RVC_004.tbl) | 41 | 2,920.87371 | 51 Peg b, 4.2307966 d |
| GJ 876 | [Rivera et al., series 004](https://exoplanetarchive.ipac.caltech.edu/data/ExoData/0113/0113020/data/UID_0113020_RVC_004.tbl) | 155 | 2,767.615 | GJ 876 b, 61.1166 d |
| HD 3651 | [Howard & Fulton, series 008](https://exoplanetarchive.ipac.caltech.edu/data/ExoData/0003/0003093/data/UID_0003093_RVC_008.tbl) | 54 | 3,401.8886 | HD 3651 b, 62.25 d |

The 51 Peg and HD 3651 series use post-upgrade HIRES data from
[Howard & Fulton (2016)](https://doi.org/10.1088/1538-3873/128/969/114401).
Each star uses a single published series so the fit needs only one velocity
offset. GJ 876 is particularly instructive. [Rivera et al. (2005)](https://arxiv.org/abs/astro-ph/0510508)
modeled the gravitational interactions among its planets. A simple fit to
the largest signal leaves substantial structure in the residuals. A peak
in those residuals alone cannot establish the presence of another planet.

## What goes into the search

- The [archived time series](https://exoplanetarchive.ipac.caltech.edu/docs/rv.html)
  label the times as heliocentric Julian dates (HJD). Starweave subtracts
  the first HJD of each series in decimal arithmetic to obtain elapsed
  days. Add the stored `epoch` to a `time` entry to reconstruct its HJD.
- Velocities and uncertainties retain their published numerical values in
  m/s. All rows, gaps and uncertainties are preserved. The velocity zero
  point belongs to the series. It does not measure the absolute speed of
  the star through space.
- The [Voyager snapshot](../docs/voyager-data.md) supplies the host names, stellar
  masses in solar units and comparison periods in days. The mass enters
  the physical interpretation of the fit. The catalog period provides an
  independent comparison with the search result.

## Reproduce the data

The [builder](../scripts/build_doppler_data.py) verifies the checksums of
three numerical extracts, [51 Peg](../scripts/data/51-peg.csv),
[GJ 876](../scripts/data/gj-876.csv) and [HD 3651](../scripts/data/hd-3651.csv).
They contain the archive's three columns in their original order and decimal
precision. Only the table headers and column separators have changed. Use **CSV**
to import one yourself. The `time,rv,error` columns contain HJD, m/s and
m/s, respectively. Enter 1.07, 0.32 or 0.799 solar masses for 51 Peg,
GJ 876 or HD 3651. Reading absolute dates into the browser before
subtraction can introduce tiny differences from the precomputed series.

Run these commands offline from a checkout using Python 3.10 or newer.

```sh
python3 scripts/build_doppler_data.py
PYTHONPATH=src python3 -m unittest discover -s tests -p test_doppler_data.py
git diff --exit-code -- src/starweave/static/doppler-data.json
```

With network access, `python3 scripts/build_doppler_data.py --verify-upstream`
also downloads the three linked IPAC tables. It checks each full file's
SHA-256 digest and compares every numerical field with the local CSV before
writing JSON. Review any changed table, including its units and time
reference, before updating the pins.

## Credit

The [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html)
is operated by Caltech for NASA under the Exoplanet Exploration Program.
See [Christiansen et al. (2025)](https://doi.org/10.3847/PSJ/ade3c2) for the
archive and cite the original observing teams above when publishing a
result. Starweave's MIT license applies to its software. The numerical
extracts retain their original scientific attribution.
