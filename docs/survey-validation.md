# Can an early fit predict later dips?

Survey fitted the first 65% of each Kepler light curve by elapsed time.
Across the remaining 35%, all eight predictions with enough observations
showed a drop of at least 9,397 parts per million (ppm), rounded to the
nearest ppm. Seven comparison windows placed half a cycle later or earlier
stayed within 53 ppm of their local baselines. One prediction and one
comparison fell in gaps.

Run the [same forecast as the browser](../src/starweave/static/survey-forecast.js)
from the checkout root with Node.js 22.22 or newer. The
[validation script](../scripts/validate_survey.mjs) uses the bundled
[Kepler Q1 samples](survey-data.md) and needs no packages or network.

```sh
node scripts/validate_survey.mjs
```

| Star | Training samples | Held out | Fitted period (days) | Fitted depth (ppm) | Covered predictions | Covered controls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Kepler-1 | 966 | 444 | 2.471028 | 11,317 | 5/5 | 4/5 |
| Kepler-6 | 969 | 436 | 3.234290 | 9,267 | 3/4 | 3/3 |

## Reading the measurements

The [search](survey-method.md) receives only the earlier times and fluxes
with the default settings. It fixes the period, centre time and box
duration before inspecting any later flux. For each predicted centre
in the holdout, it measures a drop in the original relative flux.
It uses an identical box shifted by half a period for controls.

- **Inside** includes samples up to half a fitted duration from the centre.
- **Left and right** cover distances from one to just under 2.5 durations
  on either side, capped at one quarter of the fitted period. Leaving a
  gap either side of the box limits contamination from a partial crossing.
- **Drop** equals one minus the inside mean divided by the pooled left and
  right mean. Negative values indicate brightening. A measurement needs
  two inside samples and four outside, with at least one on each side.
  The script prints every centre in BKJD and the three sample counts.
  For example, Kepler-1 at day 154.885724 has counts 3/3/4 and a drop
  of 10,483 ppm. At day 163.534322 the control has counts 0/0/0 and
  remains unscored.

The script requires at least three covered predictions and three covered
controls per star. Each covered prediction must fall between 50% and
150% of the training depth, and the absolute control drop must stay
below 10% of that depth. A second run replaces every later flux with
one. This must leave the fitted signal unchanged and give zero drops in
all covered windows.

## Interpretation

These checks exercise timing and data separation on two known deep signals.
The archive pipeline has already corrected the flux, and each supplied
series uses a single full-quarter median scale. That constant cancels in
the training normalisation and the local flux ratios, up to rounding.
The check is retrospective. It cannot establish survey-wide sensitivity,
a false-alarm rate or the planetary origin of a dip. Other systems may
show a genuine secondary eclipse in the control window.
