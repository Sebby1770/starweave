# Gravity

What would happen to the other six planets if TRAPPIST-1 e started
3% faster? [Download Voyager](../examples/voyager.zip?raw=1), unzip it,
open **Voyager.html** and choose **Gravity → Experiments → A small push**.
You can also [open Gravity in a running Studio](http://127.0.0.1:8741/#voyager?view=gravity).

![TRAPPIST-1 e at day 7.3181 with the tracked planet and its baseline position highlighted above an orbital distance chart](gravity.png)

## Follow the change

1. Return to day zero with the button beside **Play**. The two versions
   of e start together. Its initial speed rises from 52.18 to 53.74 km/s
   in the experiment. The dashed path shows the original run.
2. Turn on the speaker. Each planet rings as it crosses the positive
   x-axis upwards relative to the star. Note timing comes from the
   experiment. At 1×, one second covers the innermost planet’s original
   period. Rotating the view leaves the score unchanged.
3. Select **Path separation** on the chart. **Largest gap** jumps to
   day 36.449, when e is **9.278 million km** from its baseline position.
   Move to the right edge of the chart. By day 48.346432, the gap has
   *shrunk* to **7.418 million km**. Each distance compares the planet’s
   positions at the same instant, using its own star as the origin.
4. Switch **Track** to d. The change still applies to e. The chart now
   shows how d responds to the changed gravitational forces.
5. Press **Reset** to run the same system twice without a change. The
   separation stays at zero.

Drag the sky or focus it and use the arrow keys. Zoom with **+** and
**−**, then press **Home** to reset the camera. Drag the time cursor or
use arrow keys on the chart to step through the 32 samples per inner
orbit. **Closest to** jumps to the smallest sampled distance between the
tracked planet and a sibling in the experiment. An even closer approach
can occur between samples.

## Four more experiments

| Preset | Change | What to look for |
| --- | --- | --- |
| Tug on a neighbor | Give TRAPPIST-1 c 30 times its mass | Track b and look at its orbital distance over 64 inner orbits. |
| Two giants | Multiply the mass of HD 82943 b by five | Switch to stellar speed to see the host move about the center of mass. |
| Close encounter | Give Kepler-36 b 40 times its mass | Both tracks stop near day 39.87 when the step becomes too large to resolve an approach. |
| An open orbit | Start 51 Peg b 44% faster | Watch the scale bar as the planet leaves its original orbit. It rings just once. |

Use **Find planet** to try another system. The [catalog](voyager-data.md)
provides usable stellar masses, planetary masses and periods for 5,834
planets around 4,390 stars. Some masses are estimates or minimum values.
**Model & data sources** lists the inputs. Missing companions are flagged.

The simulator gives every planet a circular starting velocity in one
plane and a fixed illustrative angle. It then applies your change to one
planet and integrates all mutual forces, including the moving star. Planet
art and sizes are illustrative. These runs cannot predict real encounters
or establish long-term stability. See the [equations, stopping rule and
convergence tests](gravity-method.md).

## Scan 81 combinations

In **A small push**, select **Scan**. The grid varies mass down the rows
and initial speed across columns. Choose a cell with the mouse or arrow
keys. **Replay selected** opens that run at its last sample. **Scan CSV**
saves the entire grid, including early stops.

![A 9 by 9 grid for TRAPPIST-1 e with the original mass and +3 percent speed selected and three stopped cases](gravity-scan.png)

Each cell gives the final gap as a percentage of the tracked planet’s
initial orbital radius. A value above 100% is possible when the two
positions lie on opposite sides of the star. Colors use a logarithmic
scale. **×** means the solver stopped early and left the final gap blank.

The scan caps the chosen duration at **16 inner orbits**. Here, 78 runs
reach day 24.173216 and three stop early. At 1× mass and +3% speed, the
gap at that time is 8,483,923 km. Compare it with the 32-orbit result
above to see why a single endpoint tells only part of the story.

## Save and verify a run

- **Export → Gravity snapshot JSON** saves the inputs, time and both
  sets of positions and velocities. **Load** checks the catalog and
  repeats the simulation before replacing your current experiment.
  Use the [sample snapshot](../examples/gravity.json) to jump to the end
  of the first experiment. In Studio, **Share this selection** also
  preserves the camera, tracked planet and chart. Links open paused
  with sound off.
- **Trajectory CSV** gives one row for each run at each sample. The raw
  coordinates use the center of mass. Orbital distance (AU), speed
  (km/s) and separation (km) use the star. Stellar speed (m/s) is the
  magnitude in the orbital plane. The chart and CSV give energy drift
  in parts per million. The sidebar gives the largest absolute fractional
  energy and angular momentum changes across both runs.
- **Orbit PNG** captures a 1920 × 1080 still. **Orbit WAV** saves the
  stereo bells. Browsers with compatible WebCodecs support can export
  **Orbit WebM** at 1280 × 720 and 30 fps. Movies and scores span the
  whole run in 8 to 48 seconds, independent of live playback speed.
  A run without crossings has a silent movie and no WAV.

From a checkout, build a standalone viewer and check the saved example
with an [independent Python integrator](gravity-verification.md).

```sh
PYTHONPATH=src python3 -m starweave voyager --view gravity --out gravity.html
PYTHONPATH=src python3 -m starweave voyager --verify-gravity examples/gravity.json
```

Python reconstructs both runs with fourth-order Runge–Kutta. For the
sample above, the maximum scaled difference from the browser's
symplectic solver is about 3.88 × 10⁻⁶, below the 3.2 × 10⁻⁵ tolerance.
