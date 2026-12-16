# Survey

[Download the offline demo](../examples/survey.zip?raw=1) and open **Survey.html**.
In Studio, choose **Survey** or go to [the local workspace](http://127.0.0.1:8741/#survey).
Either route runs the same browser search. Both work without a GPU.

## Find a signal in Kepler data

![Survey showing Kepler-1 with a fitted box and a periodogram](survey.png)

1. Start on **Kepler-1**. Each blue point is a real measurement from
   [NASA Kepler Quarter 1](survey-data.md). **Timeline** shows the points in
   order. Pick a dip to isolate the closest predicted event. The arrows
   step through events with data.
2. Select **Folded**. Measurements from many cycles now share a horizontal
   axis centred on each predicted crossing. Click near the dip to move
   the illustrated planet, or use the playback slider and arrow keys.
   The vertical axis shows the change from the outside level in percent.
   The violet rectangle is the fitted box. The curved sides of the actual
   dip are a useful reminder of what a box leaves out.
3. Inspect the **Periodogram**. Click a peak, select a ranked row or type
   a trial period and choose **Fit**. A candidate at half the strongest
   period also scores well because its trial windows include real dips.
   Select **Odd / even** to compare alternating crossings.
4. Return to the strongest peak. The full series yields 2.47148 days,
   about 75 seconds longer than the [catalogue period](survey-data.md).
   The search has no access to the reference period.
5. Choose **Test predictions** to start a separate experiment. Survey
   refits the first 65% of the original time span with default settings.
   It compares later dips with measurements halfway between predicted
   crossings. The test ignores any mask, selected peak or custom settings.
   [Inspect the results and reproduce them from a terminal](survey-validation.md).

The animation illustrates a central crossing. It uses the measured box
depth to size the dark disk and the box width to set its crossing time.
The star's surface, path and colour are generated. Interpreting the square
root of fractional depth as a radius ratio assumes an opaque planet fully
inside a uniformly bright stellar disk, without extra light from nearby
stars. A box fit cannot recover the detailed geometry.

## Try to fool the search

Select the target name to switch between the two Kepler stars, your last
import and three reproducible experiments.

| Target | Experiment | Expected result |
| --- | --- | --- |
| Two planets | Select **Mask dip and search again**, then **Restore all samples**. | The 2.82-day signal gives way to a weaker 5.19-day signal. The mask excludes observations around predicted centres. |
| Eclipsing pair | Compare **Odd / even** and choose **2×**. | Alternating eclipses look like a 2.39-day period. The simulated orbit takes 4.78 days. |
| Quiet star | Inspect the highest peak. | The algorithm still ranks periods, but the strongest fit fails the detection rule. |

Each simulation has irregular sampling, observing gaps, a slow variation
and seeded Gaussian noise. The two-planet case adds two circular transit
signals with Orrery's disk overlap function. The eclipsing pair is an
illustrative pair of alternating dips. It omits stellar luminosity and
mutual orbital dynamics.

## Bring a light curve

Drop a UTF-8 CSV on the workspace or choose **Import CSV**. See
[kepler.csv](../examples/kepler.csv) for a complete example. Importing
it reruns the Kepler-1 experiment with all identity and reference data removed.

- Include an unquoted header with `time,flux` or `day,relative_flux`.
  Additional columns are ignored. Use decimal numbers, optionally with
  exponents. Use a dot for decimals and a comma for field separation.
- Supply 40 to 20,000 rows, up to 2 MiB. Times must strictly increase, in
  days, with absolute value at most 100 million. Flux must be positive,
  finite and in a common unit. Raw and normalised values must lie between
  10⁻⁵⁰ and 10⁵⁰. Remove invalid rows and flagged observations first.
- Start with over a day of data and several repeats. The default search
  spans 0.5–10 days and stops at half the available time span. Use
  **Search settings** for a narrower range or to disable trend removal.
  Fitting a single transit from Orrery provides no period information.
- Imports stay in memory and disappear on reload. The CLI can embed
  observations permanently in a portable viewer. Anyone with that file
  or an exported analysis JSON can read the original measurements.

## Reproduce an analysis

From the repository root with Python 3.10 or newer, build an offline viewer.

```sh
PYTHONPATH=src python3 -m starweave survey --out survey.html
PYTHONPATH=src python3 -m starweave survey --csv examples/kepler.csv --out blind.html
```

The period search starts when the HTML opens. Choose **Export → Analysis
JSON** to keep the original measurements, settings, mask, peak summaries
and selected fit. Run the independent Python check on a downloaded file.

```sh
PYTHONPATH=src python3 -m starweave survey --verify starweave-kepler-1.json
```

The [checker](../src/starweave/survey_check.py) recomputes the trend, mask
and box fits at each declared period, including the individual event counts
and depths for the selection. It accepts reports up to 8 MiB. A consistent
result establishes numerical agreement with the embedded data. It cannot
authenticate an observation, prove a peak is globally optimal, detect
omitted candidates or establish a discovery.

The **4K figure** combines the illustration with two plots. **Light curve
CSV** includes each retained sample, trend, normalised value and time
offset in days. **Events CSV** contains predicted centres, fractional
depths and counts. **Periodogram CSV** contains periods and scores. Only the
JSON preserves the original unmasked series after a second search.

[Read about the algorithm and its limits](survey-method.md) ·
[Rebuild the data from FITS](survey-data.md) ·
[Check the held-out predictions](survey-validation.md)
