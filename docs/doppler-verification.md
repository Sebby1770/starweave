# Refit a Doppler report in Python

The [example report](../examples/doppler.json) contains a prediction
experiment on 51 Peg. The browser used the first 30 of 41 measurements
to search for a circular orbit between 2 and 100 days. It found a period
of 4.2307809 days. Across the last 11 observations the weighted prediction
error was **3.43 m/s**. Using the training mean as a constant prediction
gave **39.07 m/s** on the same rows.

To check the report with a second implementation, run this command from
a source checkout using Python 3.10 or newer.

```sh
PYTHONPATH=src python3 -m starweave voyager --verify-doppler examples/doppler.json
```

After installation, use `starweave voyager --verify-doppler report.json`
with a JSON report from Voyager's Doppler view. The program runs offline,
prints a consistency summary and exits with status 2 for an invalid report.
The maximum velocity difference compares the two implementations. The
prediction error measures how closely the model follows the observations.
Those numbers answer different questions.

## What the check establishes

The [Python verifier](../src/starweave/doppler_check.py) takes the saved
period, eccentricity and initial mean anomaly as given. It checks the
other orbital parameters, mass, relative semimajor axis and error scores
at that geometry. The [browser search](../src/starweave/static/doppler-engine.js)
can explore many possible periods and orbit shapes. A successful check
leaves open whether another choice fits better. It cannot establish a
planet's existence or authenticate a local data file.

1. For each elapsed day `t`, calculate mean anomaly
   `M = phase + 2π t / period` and reduce it to one turn. Solve
   `E − e sin(E) = M` by halving the interval from `M − e` to `M + e`
   54 times. The browser solves this equation with Newton iteration.
2. Compute true anomaly `ν` with the half-angle formula. Fit the following
   velocity model to the training rows with weights `1 / error²`.
   Python uses a weighted QR decomposition, first removing the constant
   column and then orthogonalizing the sine column against the cosine.
   The browser solves a two-by-two system after centering.

   ```text
   v = offset + A (cos ν + e) + B sin ν
   A = amplitude × cos omega
   B = −amplitude × sin omega
   ```

3. Check the intercept and both coefficients, then calculate weighted
   root mean square errors. For a holdout, evaluate the model and the
   training mean separately on the unused rows. For a second fit,
   subtract the first prediction from every velocity, including held-out
   rows, and repeat the checks on the residuals. These fits are sequential.
4. Use the reported minimum companion mass to reconstruct the orbit
   assuming an edge-on view. With angular frequency `n` in radians per
   second, `a³ = (GM★ + GMp) / n²`. The star's velocity semiamplitude is
   `n a GMp / ((GM★ + GMp) √(1 − e²))`. This reverses the browser's
   calculation of the mass from the velocity. Both use nominal solar and
   Jovian gravitational parameters of 1.3271244 × 10²⁰ and 1.2668653 × 10¹⁷
   m³/s² and 149,597,870,700 meters per AU.

Each velocity check allows an absolute difference of 10⁻⁶ m/s or a
relative difference of 10⁻⁸, whichever is larger. The relative tolerance
for the axis is 10⁻⁹. These are numerical tolerances. Long time spans,
extreme weights or poor phase coverage can make a result sensitive to
rounding. Keep the full exported precision.

## Version 1 format

The checker accepts a UTF-8 JSON object up to 2 MiB. Extra, duplicate and
missing fields are rejected.

- `version` is 1. For `source` values `51-peg`, `gj-876` or `hd-3651`,
  `observations` is null. The checker uses the [bundled series](doppler-data.md).
- For `source` equal to `local`, `observations` contains `starMass` in
  solar masses and equal-length arrays `time`, `rv` and `error`.
  The 12 to 5,000 times start at zero and increase in elapsed days.
  Velocities and positive uncertainties are in m/s. **The report contains
  your numerical data.** Review it before sharing.
- `trainCount` is the number of measurements used for fitting, either the
  full count or the first 75% rounded down.
- `models` holds one or two entries. Each has `period` in days,
  `amplitude` and `offset` in m/s, `eccentricity`, `omega` and `phase`
  in radians for the angles, `mass` in Jupiter masses and `axis` in AU.
  Circular models put the full angle in `phase` and set `omega` to zero.
  The weighted scores `rms`, `testRms` and `nullRms` are in m/s.
  The latter two are null when all rows were used for fitting.

The [tests](../tests/test_doppler_check.py) include an analytic eccentric
orbit, a two-component holdout fit on GJ 876 and deliberate changes to
each model field.
