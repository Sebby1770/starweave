# Hear a planetary system

[Download Voyager](../examples/voyager.zip?raw=1) and open **Voyager.html**.
Choose **System** above the map. If Studio is already running, jump to
[TRAPPIST-1](http://127.0.0.1:8741/#voyager?view=system&planet=TRAPPIST-1+e).

![Seven color-coded orbits and the corresponding tracks in Voyager](resonance.png)

## Follow one planet

1. Turn on **Sound**. Each bell rings when its planet passes the dotted
   line in front of the star. The catalog periods set the rhythm. Pitch
   and stereo position help distinguish the planets.
2. Choose **Solo e**. The turquoise track repeats every 6.101 simulated
   days. Each lap of the innermost planet takes one second at the default
   speed, so you will hear e about every four seconds.
3. Select **All tracks**. Drag the playhead or use the arrow keys on the
   slider to move through 16 laps. Playback continues into the next 16
   without resetting the orbits.
4. Open **Period ratios** and choose **b + c**. The player restarts with
   just those two voices. Count eight notes from b for roughly five from c.
   The ratio is close to 8/5. By itself that observation cannot establish
   gravitational resonance.

Select **Relative** for proportional orbital distances or **Spread** to
separate close orbits. Sizes, colors and starting phases are illustrative.
The model uses circular orbits and omits interactions between planets.

Use **Find planet** to explore beyond the featured stars. The System view
includes siblings outside the current map filters. Planets missing periods
stay in the catalog. A star with no periods has no playable tracks.

## Recover a rhythm from starlight

A planet passing in front of a star can dim its light. How many rhythms
survive when we combine seven signals and add noise?

1. Choose **TRAPPIST-1 → Simulate transits**. Keep all seven planets,
   40 days and 200 ppm of noise. This creates 5,761 synthetic samples
   from day zero. Audio mutes do not change the data.
2. Select **Find period**. Survey searches the times and brightnesses
   without receiving planet names or expected periods. Its strongest
   result is about 1.51086 days, close to planet b.
3. Choose **Mask dip & search**. The next search skips 147 samples
   near the fitted dips. It finds a second signal near 2.42209 days,
   close to planet c. Gray points show what the search skipped.
4. Clear the masks, switch off b and rerun. Then increase the noise.
   At a fixed observation length the generator reuses the same noise
   pattern, so you can change one variable at a time.

![A simulated light curve after the first mask with two recovered periods](resonance-search.png)

The experiment assumes every selected planet transits a uniform star
edge-on. The search covers periods from 0.5 to 10 days, limited to half
the observed span. Repeats at multiples of a period, noise and too few
crossings can all complicate the result. The 1% comparison appears only
after a candidate passes Survey's detection threshold. See the
[method and validation](resonance-method.md) for the assumptions and tests.

In Studio, **Open in Survey** sends the original samples to the full
[Survey workspace](survey.md). There you can fold the curve, change the
search interval or compare odd and even dips. The generated source stays
separate from imported CSVs. For real observations, choose a Kepler target.

## Keep the result

| Action | What it saves |
| --- | --- |
| **Export → System PNG** | The current orbits with the star name, simulated day and spacing mode. |
| **Export → Stereo WAV** | The next 20 seconds at 44.1 kHz, using the selected speed and unmuted tracks. Available if at least one note falls in the window. |
| **Export → WebM** | A 20-second movie at 1280 × 720 and 30 fps. Track lights follow the same clock as the stereo score. Requires a browser with compatible WebCodecs encoders. |
| **Simulate transits → Save original CSV** | The full unmasked series in days and relative brightness. Open it in [standalone Survey](../examples/survey.zip?raw=1) or analyze it in Python. |
| **Export → Share this selection** | In a hosted viewer, a link preserving the planet, view, filters, route, day, speed, spacing, labels and mutes. Links open paused with sound off. |

To make a single file that opens on this instrument, run
`starweave voyager --view system --planet "TRAPPIST-1 e" --out system.html`.
The file includes the [catalog](voyager-data.md), simulation and search.
