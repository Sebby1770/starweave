# The measurements in Prism

Prism contains **837 measurements** of the fraction of starlight blocked by a
transiting planet. Each row represents a wavelength bin. A depth of 21,000
parts per million (ppm) means the transit blocks 2.1% of the star's light in
that bin. At wavelengths where the atmosphere absorbs more strongly, the
planet can appear larger.

The James Webb Space Telescope's Near Infrared Spectrograph (NIRSpec)
observed all three planets. The four published spectra come from the
[NASA Exoplanet Archive Atmospheric Spectroscopy Table](https://doi.org/10.26133/NEA36).
Each CSV below contains one complete spectrum in the archive's original order.

| Planet and mode | Bins | Bin centers (µm) | Publication |
| --- | ---: | ---: | --- |
| [WASP-39 b · PRISM](../scripts/data/prism/wasp-39-prism.csv) | 207 | 0.53146–5.34413 | [Rustamkulov et al. (2023)](https://doi.org/10.1038/s41586-022-05677-y) |
| [WASP-39 b · G395H](../scripts/data/prism/wasp-39-g395h.csv) | 344 | 2.76293–5.16907 | [Alderson et al. (2023)](https://doi.org/10.1038/s41586-022-05591-3) |
| [HIP 67522 b · G395H](../scripts/data/prism/hip-67522-g395h.csv) | 230 | 2.75010–5.17190 | [Thao et al. (2024)](https://doi.org/10.3847/1538-3881/ad81d7) |
| [LHS 475 b · G395H](../scripts/data/prism/lhs-475-g395h.csv) | 56 | 2.82871–5.14361 | [Lustig-Yaeger et al. (2023)](https://doi.org/10.1038/s41550-023-02064-z) |

## Reading the differences

**WASP-39 b.** Two separate transits show a broad rise near 4.3 µm.
The [PRISM study](https://doi.org/10.1038/s41586-022-05677-y) and
[G395H study](https://doi.org/10.1038/s41586-022-05591-3) attribute this
feature to carbon dioxide. The narrower feature near 4.1 µm has a sulfur
dioxide contribution. Moving a baseline window over that feature can
change the apparent strength of the neighboring band. Keep the two
spectra separate. Their resolutions, observing dates and reductions
differ. [Carter et al. (2024)](https://doi.org/10.1038/s41550-024-02292-x)
discuss systematic offsets, including saturation at shorter PRISM
wavelengths and the effect of limb darkening.

**HIP 67522 b.** The 4.3 µm feature stands out against a much shallower
transit. [Thao et al.](https://arxiv.org/html/2409.16355v1) report strong
water and carbon dioxide absorption on this young, low-density planet.
Prism uses their first reduction (section 5.2), which models two starspot
crossings. The observation ended before the planet left the stellar disk.
The authors found that plausible spot temperatures could not explain the
carbon dioxide feature, and that their treatment of stellar variability
may have made their error bars conservative (sections 9–10).

**LHS 475 b.** A smaller Earth-sized planet presents a useful comparison.
Prism uses the low-resolution FIREFLy reduction. The
[observing team](https://doi.org/10.1038/s41550-023-02064-z) found a
spectrum consistent with a flat line. High clouds, a thin atmosphere and
a nearly bare planet could all produce weak features. A small contrast in
one band cannot distinguish these scenarios.

Prism measures a difference between selected bins and a local baseline.
Overlapping molecular bands, correlated errors, stellar activity and
the chosen windows can all influence that number. The publications use
physical atmospheric models to interpret the spectra. A band contrast
alone cannot identify a gas or measure its abundance.

## From archive tables to CSV

The [archive's column definitions](https://exoplanetarchive.ipac.caltech.edu/docs/atmospheres/atmospheres_columns.html)
describe the source fields. Starweave uses the
[reported transit depths](https://exoplanetarchive.ipac.caltech.edu/docs/atmospheres/atmospheres_calc.html)
and checks the units and uncertainty symmetry before converting them.

| CSV column | Source | Conversion |
| --- | --- | --- |
| `wavelength_um` | `CENTRALWAVELNG` | Keep the bin center in micrometers |
| `depth_ppm` | `PL_TRANDEP` | Multiply percent by 10,000 |
| `error_ppm` | `PL_TRANDEPERR1` | Multiply percent by 10,000 after checking that `PL_TRANDEPERR2` is its negative |

For example, the first WASP-39 b PRISM bin at 0.53146 µm has a depth
of 2.12656 ± 0.01996%, or 21,265.6 ± 199.6 ppm. The converter preserves
the decimal precision of the archive tables. It leaves the sampling
unchanged, including gaps between G395H detectors near 3.8 µm. Prism
selects bins by their centers. The bundled files omit bin widths, which
are unavailable for some of these spectra.

## Reproduce the snapshot

Run these commands from the repository root with Python 3.10 or later.
They need no network access.

```sh
python3 scripts/build_prism_data.py
PYTHONPATH=src python3 -m unittest discover -s tests -p test_prism_data.py
git diff --exit-code -- src/starweave/static/prism-data.json
```

To check all four original IPAC tables over HTTPS, run
`python3 scripts/build_prism_data.py --verify-upstream`. The
[builder](../scripts/build_prism_data.py) stores the archive's
`spec_path` and SHA-256 digests of each table and CSV. It obtains a fresh
archive download directory, verifies each table, converts its rows and
compares every field with the pinned CSV before writing JSON. Review
changes to units, reductions and uncertainties before updating any digest.

For a manual check, follow the archive's
[download instructions](https://exoplanetarchive.ipac.caltech.edu/docs/atmospheres/atmospheres_work.html).
Select the publication and mode from the table above and match the
filename below. The Alderson file header cites the 2022 preprint. The
archive metadata and the citation above use the 2023 journal publication.

| Spectrum | Archive filename |
| --- | --- |
| WASP-39 b PRISM | `WASP_39_b_3.11466_5087_1.tbl` |
| WASP-39 b G395H | `WASP_39_b_3.11466_5077_1.tbl` |
| HIP 67522 b G395H | `HIP_67522_b_3.12561_5512_1.tbl` |
| LHS 475 b G395H | `LHS_475_b_3.13814_5239_4.tbl` |

## Credit

This work uses the [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html),
operated by Caltech for NASA under the Exoplanet Exploration Program.
Credit the original observing teams listed above and the archive
([Christiansen et al. 2025](https://doi.org/10.3847/PSJ/ade3c2),
[service DOI](https://doi.org/10.26133/NEA36)) when publishing a result.
Starweave's MIT license covers the software. The measurements retain
their original scientific attribution.
