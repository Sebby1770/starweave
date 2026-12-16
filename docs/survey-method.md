# How Survey searches for transits

Survey asks whether a star repeatedly gets fainter on a fixed schedule.
Only the times, fluxes and search settings enter the solver. A catalogue
period can be compared with the answer afterwards. Try the two
[Kepler light curves](survey-data.md), then repeat the experiment with
a simulated eclipsing pair or a star with no injected transits.

## From observations to a score

1. **Estimate the local brightness.** Split at gaps longer than five median
   sample intervals. In each segment, take a rolling median within half a
   day on either side of each sample, expanding the half-window to at least
   five median intervals. A Fenwick tree tracks the sorted ranks in the
   moving window in `O(n log n)` time. Turning off detrending uses a single
   median of the whole series. Divide each flux by its corresponding median.
2. **Fold the timestamps.** For each trial period, group samples by their
   fractional position in the orbit, relative to the first timestamp.
   This preserves irregular sampling and gaps. A dip recurring at the same
   phase should stack up. Duplicate the first phase bins at the end to
   include events crossing phase zero.
3. **Fit a repeating box.** Try different box positions and widths.
   For each, the least-squares levels are the mean flux inside the box
   and the mean outside it. Count only dips with at least three points
   inside and at least half the measurements outside. Prefix sums of
   counts and centred fluxes give a constant-time test per box.
   This implements an equal-weight variant of
   [box least squares (Kovács, Zucker & Mazeh, 2002)](https://www.aanda.org/articles/aa/pdf/2002/31/aa2422.pdf).
4. **Rank the results.** A deep dip gains more weight if it covers more
   measurements. For a total of `n` samples split into `nIn` and `nOut`,
   the reduction in squared error compared with a constant is
   `depth² × nIn × nOut / n`. Survey reports its square root divided by a
   robust estimate of scatter.

```text
depth = mean(outside) − mean(inside)
noise = max(10⁻⁹, 1.4826 × median(abs(flux − median(flux))))
score = depth × sqrt(nIn × nOut / n) / noise
```

The [median absolute deviation scale factor](https://docs.astropy.org/en/stable/api/astropy.stats.mad_std.html)
assumes Gaussian noise. The floor keeps a constant light curve finite.
Searching many periods, correlated noise and detrending all affect the
score. **A score of 8 has no calibrated false-alarm probability.**

## Search resolution and limits

The first pass uses a uniform frequency grid with 128 phase bins and
nine box lengths from 1 to 22 bins. The target grid spacing accumulates
at most one bin of phase drift between adjacent trials over the time
span. The grid uses at least 64 intervals and at most the smaller of
16,000 and `floor(60,000,000 / n)`. Large datasets and wide searches can
therefore miss narrow peaks. Tighten the period range to increase resolution.

Choose up to ten local maxima separated by at least 0.35 cycles of drift
over the time span. Refine each in two passes using frequency increments
of 1/5 and 1/25 of the initial step, 1,024 phase bins and 24 box lengths
from 4 to 176 bins. Include the refined scores in the periodogram.
The five strongest refined fits, or fewer if the range is narrow, become
the candidate list. Harmonics can appear alongside the true period.

## What counts as evidence

Survey flags a candidate when its score reaches 8 and at least three
cycles support it. Each supporting cycle must have at least two observed
in-box samples and a mean dip of at least one quarter of the fitted depth.
A single deep event can score highly while failing this repeat check.

- **Odd and even depths** use the fitted outside mean and the in-box
  samples from alternate cycles. Missing cycles retain their place in
  the sequence. If depths alternate, try twice the period.
- **Secondary depth** compares a box half a cycle later with samples outside
  both boxes. Inspect this after doubling the period of the eclipsing pair.
  See [Astropy's transit diagnostics](https://docs.astropy.org/en/stable/api/astropy.timeseries.BoxLeastSquares.html)
  for related tests.
- **Masking** excludes points within 0.8 fitted durations on either side of
  each primary centre, then repeats the search on the remaining samples.
  This can reveal weaker signals and can remove overlapping events.

Stellar variability, isolated outliers, eclipsing binaries and sparse
sampling can all produce misleading peaks. Rolling medians may absorb long
dips. The fitted duration describes a rectangular approximation, and the
epoch is a predicted centre. Further observations and a physical light
curve model are needed to interpret a candidate.

## JavaScript API

The [solver](../src/starweave/static/survey-search.js) has no runtime
dependencies. Run this example from the checkout root with Node.js.

```sh
node --input-type=module <<'JS'
import { createSurveySearch } from './src/starweave/static/survey-search.js'
import './src/starweave/static/survey-data.js'

const { time, flux } = globalThis.SurveyData[0]
const { scan, evaluate } = createSurveySearch()
const result = scan(time, flux, { minPeriod: 0.5, maxPeriod: 10, detrend: true })
console.log(result.best.period, result.best.nEvents)
console.log(evaluate(time, result.flux, 2 * result.best.period).secondaryDepth)
JS
```

- `scan(time, flux, options)` accepts 40–20,000 strictly increasing times
  in days and matching positive fluxes. Numerical guards limit absolute
  time to 100 million days and both input and normalised flux to the range
  `1e-50` to `1e50`. The example shows the defaults.
  Search periods range from 0.2 to 100 days, with the upper limit clipped
  to half the time span. Invalid inputs throw an error.
- The result contains `minPeriod`, `maxPeriod`, normalised `flux`, original-unit
  `trend`, `noise`, ascending `periods` and corresponding `scores`. The
  first entry in `peaks` is `best`, even for a quiet star.
- `evaluate(time, result.flux, period)` fits one fixed period using the
  fine phase grid. It returns the same candidate structure as each peak.
- Each candidate includes `period`, `epoch` and `duration` in days,
  `baseline`, fractional `depth`, `score`, `detected`, `nIn`, `nEvents`,
  `nSupporting`, `oddDepth`, `evenDepth` and `secondaryDepth`. Diagnostic
  depths can be negative for brightenings or null for missing coverage.
  The `events` array has one entry per sampled primary window, with a
  one-based `cycle`, centre `time`, sample `count` and mean `depth`.

Run `node tests/browser/survey-search.js` to check period recovery, the
box score against unbinned samples, missing events, phase wraparound,
detrending, the two-signal and binary examples, nulls and input bounds.
