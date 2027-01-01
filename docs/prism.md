# How much extra light does WASP-39 b block?

[**Download Voyager**](../examples/voyager.zip?raw=1), unzip it and open
**Voyager.html → Prism**. If Studio is running, [open Prism directly](http://127.0.0.1:8741/#voyager?view=prism).
All four spectra and the analysis run offline.

![Prism with the WASP-39 b transmission spectrum, three highlighted windows and the excess transit depth](prism.png)

## Read the chart

When a planet passes in front of a star, some starlight filters through
the planet’s atmosphere. At wavelengths where the atmosphere absorbs
more strongly, the planet can appear larger. The vertical axis shows
how much light the planet blocks. A depth of 20,000 parts per million
(ppm) means 2% of the star’s light.

1. Drag across the spectrum or focus it and press the arrow keys.
   The top right shows the wavelength, depth and reported uncertainty
   for the selected bin. **Data** gives exact values in a table.
2. Choose **Scan** or turn on the speaker. The scan travels left to
   right in wavelength over 16 seconds. Deeper transits raise the
   pitch and thicken the illuminated rim. The illustration greatly
   exaggerates the change in apparent radius. Sound, terrain, colors
   and the alignment of the star are artistic choices.
3. Select **Carbon dioxide → Band**. The two purple windows define
   a local reference called the continuum. The dashed line predicts
   what the transit depth would be if that trend continued through the
   mint window. The average difference there is **+1,086.6 ± 58.9 ppm**.

The dots and error bars come from [published telescope observations](prism-data.md).
The gas labels identify wavelength regions to investigate. The interpretation
of the 4.3 µm feature as carbon dioxide comes from the observing teams’
[PRISM](https://doi.org/10.1038/s41586-022-05677-y) and
[G395H](https://doi.org/10.1038/s41586-022-05591-3) analyses.
A contrast alone cannot establish which gas is present or its abundance.

## Do two transits agree?

**Overlay** lines up two observations of WASP-39 b taken with different
NIRSpec modes. Prism subtracts a separate continuum from each spectrum
so the dashed line sits at zero. Each dot stays at its original wavelength.
Bars show the published bin errors, without the uncertainty of the
fitted line. The cursor and top-right readout follow the active spectrum
in its original units.

Choose **Compare spectra**. Using the same three windows, the two
measurements of WASP-39 b differ by 72 ppm. Select a row to inspect it.

| Target | NIRSpec mode | Left / band / right bins | Extra light blocked in ppm |
| --- | --- | ---: | ---: |
| WASP-39 b | PRISM | 10 / 13 / 8 | +1,086.64 ± 58.88 |
| WASP-39 b | G395H | 19 / 36 / 30 | +1,014.20 ± 47.56 |
| HIP 67522 b | G395H | 13 / 24 / 20 | +1,281.86 ± 68.66 |
| LHS 475 b | G395H | 3 / 6 / 5 | −17.07 ± 22.19 |

The LHS 475 b value is consistent with zero. Several atmospheric
scenarios could produce that result. See [the data notes](prism-data.md#reading-the-differences)
for the observational limits on each planet. Different star and planet
sizes also affect contrast, so the table cannot rank gas abundances.

## Try to break the measurement

- **Change the baseline.** On WASP-39 b with PRISM, switch from
  **Linear** to **Flat**. The contrast rises to 1,252.69 ppm. This
  change is larger than the formal error for either fit. Those errors
  assume a particular baseline model.
- **Move the windows.** Choose **Edit windows** and move the slider.
  It translates the three windows together and previews a new fit.
  You can also type any six increasing boundaries in micrometers.
  Each window must contain at least two bin centers. Choose **Apply
  windows** to keep the change. **Reset** restores the default analysis
  for this spectrum.
- **Change the question.** Choose **Sulfur dioxide → Test against noise**.
  The measured contrast of 253.37 ppm is about 2.88 times its formal
  error. Would noise alone produce a contrast this large in either direction?

![The simulated noise distributions for one band and for the largest contrast among 24 placements](prism-noise.png)

With the default linear fit on the PRISM spectrum, the same fixed seed
gives these counts out of 4,096 featureless spectra.

| Assumed noise | Fixed band | Largest absolute ratio across 24 placements |
| --- | ---: | ---: |
| Independent bins | 14 | 365 |
| Correlated neighbors | 93 | 1,052 |

Looking in more places gives noise more chances to imitate a feature.
Both tests use the same noise draws. The correlated case is a sensitivity
experiment. Its correlation of 0.6 is hypothetical. Neither experiment
accounts for every way someone might choose windows after seeing data.
These counts do not measure the probability of a molecule being present.
[How the simulation works](prism-method.md#what-the-noise-experiment-simulates)

## Take the analysis with you

**Open** accepts a saved Prism JSON report or a UTF-8 CSV up to 2 MiB.
Use 6 to 5,000 numeric rows with this exact header, increasing wavelengths
from 0.1 to 100 µm, depths from −100,000 to 1,000,000 ppm and positive
errors from 0.01 to 1,000,000 ppm. Use plain numbers without quotes
or grouping separators. Try [a complete example](../scripts/data/prism/wasp-39-prism.csv).

```csv
wavelength_um,depth_ppm,error_ppm
1,89.5,2
2,92.5,2
4,110.5,1
5,113.5,2
7,107.5,2
8,110.5,2
```

This synthetic table has a slope of 3 ppm/µm and a 12 ppm step. If no
preset fits the data, Prism initially partitions the rows into thirds.
Only bands with enough samples appear. A preset can span gaps.

- **Export → Prism report JSON** saves the source ID, six boundaries,
  continuum choice and result. For local data it also includes every
  measurement. **Open** recomputes the fit before displaying it. A
  [separate Python implementation](voyager-cli.md#measure-a-spectral-band)
  can check the same report offline.
- **Spectrum CSV** preserves the original measurements. The comparison
  and noise dialogs also offer their own CSV downloads.
- **Spectrum PNG** exports the current bin at 1920 × 1080. **WAV** and
  **WebM** scan the full spectrum in stereo. Video requires browser
  codec support. The live scan follows the displayed wavelength range.
- Studio links include the archived spectrum, measurement settings,
  chart and selected wavelength. Local observations stay in the browser.
  Anyone with your exported local report or a viewer built from a
  local CSV can read that data.
