# Find an orbit in a star’s motion

[Download Voyager](../examples/voyager.zip?raw=1), unzip it and open
**Voyager.html → Doppler**. In a running Studio you can also
[open 51 Peg directly](http://127.0.0.1:8741/#voyager?view=doppler&target=51-peg).
The viewer and all 250 Keck measurements work offline.

![Doppler showing the fitted orbit of 51 Peg b with 41 measured stellar velocities, the search peaks and the simulated spectrum](doppler.png)

## Recover 51 Peg b

1. Choose **Timeline**. The telescope sampled the star 41 times over
   almost eight years. The vertical axis shows velocity along our line
   of sight after subtracting a fitted offset. Hover over a dot to see
   its value and reported uncertainty.
2. Choose **Period search**. The tall peak near 4.23 days is the
   strongest circular fit between 2 and 100 days. The solver receives
   times, velocities, uncertainties and a stellar mass. It uses the mass
   only to interpret the fitted orbit. The catalog period stays out
   of the search.
3. Select **Folded orbit**. This puts every reading at its position
   within a single cycle. The curve passes close to most points. Click
   the second peak beneath the periodogram to try a slightly shorter
   period. Watch the scatter increase. **Reset** restores the first fit.
4. Turn on the speaker. The [Doppler shift](https://science.nasa.gov/solar-system/skywatching/night-sky-network/may2025-night-sky-notes/)
   moves the star’s spectral lines toward blue as it approaches. The
   pitch rises with the blueshift and falls toward red. The slider moves
   the orbit, synthetic absorption lines and chart cursor together.
5. Click **Test predictions**. The solver starts over with the earliest
   30 measurements and predicts the final 11. The orange points show
   how well that prediction worked.

The full circular fit gives **4.230772 days** and a **55.89 m/s**
semi-amplitude. The [catalog value](voyager-data.md) is 4.2307966 days.
The close agreement is specific to this star, sample and model. Extra
digits help reproduce the search. They do not express statistical precision.

The velocities are [archived observations](doppler-data.md). The star,
planet, orbital tilt, sizes, spectrum and sound are illustrations.
Stellar motion and spectral shifts are exaggerated. The minimum mass
assumes an edge-on orbit. The inclination remains unknown from this fit.

## Compare forecasts on the same observations

**Compare fits** repeats the search using the earliest 75% of the data,
rounded down. It ignores trial periods and fits each model to exactly
the same rows. Shorter bars indicate lower weighted root mean square
error in meters per second. Select a row to inspect the later measurements
and predictions in time order. Each observation occupies one column
regardless of the gap before it. Save **Predictions CSV** for exact times.

| Star | Train / test | Constant | Circular | Eccentric | Two circular signals |
| --- | ---: | ---: | ---: | ---: | ---: |
| 51 Peg | 30 / 11 | 39.07 | 3.43 | 3.43 | 4.84 |
| HD 3651 | 40 / 14 | 6.91 | 6.42 | 2.45 | 5.84 |
| GJ 876 | 116 / 39 | 145.06 | 55.54 | 72.59 | 30.16 |

![Four fits on GJ 876. The second signal reduces prediction error, while adding eccentricity to the first signal increases it.](doppler-compare.png)

- **HD 3651** rewards a different orbit shape. With all 54 velocities,
  choose **Eccentric**. The fitted eccentricity rises to about 0.763.
  Watch the planet speed through the narrow bend in the velocity curve.
- **GJ 876** illustrates overfitting. The eccentric model reduces the
  training error from 58.28 to 51.71 m/s, yet its test error increases.
  Try **Circular → Subtract & search again** using all the data. A
  30.20-day signal remains after removing a 60.95-day signal.
- **51 Peg** shows that subtracting a second signal can hurt prediction.
  Comparing models on one test set is exploratory. To evaluate the
  model you choose independently, collect new observations.

The two-signal model fits one orbit, subtracts its prediction and searches
the residuals. The comparison combines both predictions in the original
velocity frame. **Open fit** shows the second orbit in isolation. Its
sidebar compares that orbit to a constant fitted to the residuals.
Stellar activity, sampling patterns and harmonics can also produce peaks.
A residual peak alone cannot establish the presence of another planet.

## Explore and export

- Use the **2 – 100 d** control to change the search bounds. **Try
  period** locks a period while the other parameters are fitted. The
  periodogram always scans circular orbits. The mint marker shows
  the active model’s explained variance, including any eccentric refinement.
- Hover over a chart or focus it and use the left and right arrows.
  **Enter** on a measurement jumps to its phase. On the periodogram it
  fits the highlighted period. **Escape** dismisses the readout.
- **CSV** opens local data with columns `time,rv,error` in days, m/s
  and m/s. Provide 12 to 5,000 strictly time-ordered rows from one
  instrument, positive uncertainties and the host mass in solar units.
  The file limit is 2 MiB. Try [51 Peg](../scripts/data/51-peg.csv)
  with 1.07 solar masses. An [offline CLI viewer](voyager-cli.md) can
  also carry your measurements inside the HTML.
- **Export** saves a 1920 × 1080 PNG, a stereo WAV or a 12-second
  1280 × 720 WebM with sound in browsers supporting the required codecs.
  Each movie spans one orbit of the displayed signal at 30 frames per
  second. **Velocities CSV** includes combined predictions, residuals
  and the split assignment. **Periodogram CSV** contains the circular grid.
- Studio links can reproduce an archive fit. Local measurements stay
  out of links. **Doppler report JSON** includes the numeric observations
  for a local CSV, so treat the report and any embedded viewer as copies
  of your data.

## Reproduce the results

From a source checkout with Python 3.10+ and Node 22+, run the sample
check or reproduce the table and independently check all 48 combinations
of source, input format, model, split and signal count.

```sh
PYTHONPATH=src python3 -m starweave voyager --verify-doppler examples/doppler.json
PYTHONPATH=src node scripts/validate_doppler.mjs
```

The [Python checker](doppler-verification.md) solves Kepler’s equation
by bisection and refits the linear coefficients with weighted QR at the
reported geometry. It checks numerical consistency. Finding the strongest
period and estimating the orbit shape belong to the [browser search](doppler-method.md).
