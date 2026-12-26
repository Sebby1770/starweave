# How Doppler recovers an orbit

The [browser solver](../src/starweave/static/doppler-engine.js) receives
observation times, velocities and uncertainties. It also receives stellar
mass to interpret the result. The catalog period stays outside the solver.
On 41 [Keck measurements of 51 Peg](doppler-data.md), a circular fit
finds a period of **4.23077 days** and a velocity semi-amplitude of
**55.89 m/s**.

## Find a period

A constant radial velocity is the simplest model. To test a circular
orbit of frequency `f` cycles per day, fit three coefficients.

```text
velocity(t) = offset + A cos(2π f t) + B sin(2π f t)
weight(i)   = 1 / uncertainty(i)²
power       = 1 − weighted squared error of fit / weighted squared error of constant
```

The constant is the weighted mean of the training velocities. At each
frequency we subtract the weighted means of the cosine, sine and velocity
columns, solve the two remaining normal equations, then recover the
intercept. This lets the offset move with the fit, even when the telescope
sampled only part of an orbit. The procedure follows the
[generalized Lomb–Scargle method of Zechmeister & Kürster (2009)](https://arxiv.org/abs/0901.2573).

Power measures the fraction of weighted variance explained within the
training data. A high value can also arise from noise, stellar activity or
a sampling alias. The score has no calibrated false-alarm probability.

- The default range is 2–100 days. Trial periods can span 0.5–5,000 days.
  With training span `T` days, the grid targets a uniform frequency step
  of at most `1/(8T)`. Both endpoints are included.
- The number of intervals is at least 128 and at most the smaller of
  160,000 and `floor(48,000,000 / training count)`. The cap bounds work
  on long time series. A capped scan may miss narrow peaks. Reducing the
  search range improves resolution.
- The solver rotates each sine and cosine pair through a fixed angle per
  step, refreshing the trigonometric values every 128 steps. The grid
  work scales with the product of observation count and grid size.
- Nearly singular fits can imply arbitrarily large amplitudes. The
  solver skips a trial if the centered, weight-normalized two-column
  Gram matrix has trace at most 10⁻¹² or determinant at most 10⁻¹² times
  the squared trace. A fixed period with this problem produces an error.
- Up to 12 local maxima enter a golden-section search within one grid
  step either side. We keep up to five refined peaks separated by at
  least half a cycle of accumulated phase over the training span. The
  peak list and periodogram always use the circular model.

## Fit an eccentric orbit

For period `P`, eccentricity `e` and phase `φ`, compute the mean anomaly
`M = 2πt/P + φ`. Newton iteration solves Kepler’s equation
`E − e sin E = M`. The eccentric anomaly `E` gives the true anomaly `ν`
and the radial velocity of the star.

```text
cos ν = (cos E − e) / (1 − e cos E)
sin ν = √(1 − e²) sin E / (1 − e cos E)
velocity = offset + K [cos(ν + ω) + e cos ω]
```

At fixed `P`, `e` and `φ`, the last expression is linear in the offset,
`A = K cos ω` and `B = −K sin ω`. We use the same weighted solve with
columns `cos ν + e` and `sin ν`. This leaves only the geometry for the
nonlinear search.

The solver starts at the strongest circular peak, probes five
eccentricities and 16 or 32 phases per eccentricity, then runs up to
four Nelder–Mead searches of 150 iterations each. Internally, time is
centered on the training interval and the coordinates are
`e cos M` and `e sin M` at that midpoint. This keeps nearly circular
orbits well behaved. Automatic refinement allows frequency changes of up
to 0.4 cycles over the training span within the selected range. Choosing
a period manually fixes it. Both modes restrict eccentricity to 0–0.85
and keep the circular solution if it fits better.

The result is a local optimum candidate. Very eccentric orbits, a short
baseline, sparse coverage near closest approach, other planets or a
stronger alias can all bias the result. An eccentric fit can absorb the
signal of a different planet. Searching residuals subtracts the first
fit and runs a second search in sequence. A joint fit with mutual
gravitational forces would be needed to model a strongly interacting
system such as GJ 876 in detail.

## Test predictions

Holdout mode uses only the earliest `floor(0.75 × observation count)`
rows for the grid, peak ranking and fit. It predicts the remaining rows
without updating the model. Both the orbit and the constant training
mean are scored on those same later measurements. Weighted RMS equals
the square root of the weighted mean of squared errors in m/s. For a
residual search, the second model predicts the error left by the first.

| Series | Training / test rows | Constant RMS | Circular RMS | Eccentric RMS |
| --- | ---: | ---: | ---: | ---: |
| 51 Peg | 30 / 11 | 39.07 | 3.43 | 3.43 |
| HD 3651 | 40 / 14 | 6.91 | 6.42 | 2.45 |
| GJ 876 | 116 / 39 | 145.06 | 55.54 | 72.59 |

These are single-component test errors with the default search range.
HD 3651 benefits from the extra parameters. On GJ 876, the eccentric
fit reduces training RMS from 58.28 to 51.71 m/s while test error rises.
Choosing a period or tuning parameters after viewing the test rows
weakens this check. The fit uses the published errors directly and
assumes a single instrumental offset. It includes no stellar jitter,
correlated noise, activity regression or long-term drift.

## From speed to minimum mass

The orbit display takes positive y towards the observer. When the planet
moves towards us, the star moves away and its radial velocity increases.
We assume an edge-on orbit to infer the minimum companion mass from the
[radial velocity semi-amplitude](https://exoplanetarchive.ipac.caltech.edu/docs/poet_calculations.html).
With `q` the companion-to-star mass ratio, `μ` the star’s gravitational
parameter and `P` now in seconds, solve the following by bisection.

```text
q³ / (1 + q)² = K³ (1 − e²)^(3/2) P / (2π μ)
relative semimajor axis = [μ (1 + q) (P / 2π)²]^(1/3)
```

The calculation retains the companion mass. An unknown inclination
leaves larger masses possible. The axis also assumes the minimum mass.
We use [IAU 2015 Resolution B3](https://www.iau.org/common/Uploaded%20files/IAUGA2015-Resolution-B3-recommended-nominal-conversion.pdf)
nominal solar and Jupiter mass parameters of 1.3271244 × 10²⁰ and
1.2668653 × 10¹⁷ m³/s², 86,400 seconds per day and 149,597,870,700 m per AU.

Run `node tests/browser/doppler-engine.js` from a checkout. The
[tests](../tests/browser/doppler-engine.js) compare grid values against
weighted QR, inject 21 orbits using bisection, differentiate the displayed
positions to recover the radial velocity and change the withheld
measurements to verify that the training result remains fixed.
