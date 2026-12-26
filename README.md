# Starweave

**Can 41 measurements of a star reveal a planet?**

[**Download Voyager**](examples/voyager.zip?raw=1) · [Try Doppler](docs/doppler.md) · [Run Studio](#run-studio) · [Search Kepler data](#recover-a-planets-period) · [Architecture](docs/architecture.md) · [CLI](docs/cli.md) · [HTTP API](docs/api.md)

![Starweave Doppler animating one fitted orbit of 51 Peg b above its measured stellar velocities](docs/doppler.webp)

Unzip the download, open **Voyager.html** and choose **Doppler**.
Press the speaker to hear the pitch rise as 51 Peg approaches and fall
as it recedes. The dots are [Keck telescope measurements](docs/doppler-data.md).
The orbit and spectrum illustrate the fit.

Starweave recovers a **4.23077-day orbit** without using the catalog
period. Choose **Test predictions** to hide the last 11 measurements
and repeat the search. The orbit predicts those velocities with a
weighted error of **3.43 m/s**, compared with **39.07 m/s** for a
constant velocity.

Try **GJ 876 → Compare fits**. A more eccentric orbit follows the early
observations more closely but misses the later ones by a wider margin.
A second signal cuts the prediction error nearly in half compared with
one circular orbit.

[Explore three stars](docs/doppler.md) · [Read the algorithm](docs/doppler-method.md) · [Verify the fit in Python](docs/doppler-verification.md)

## Change a planet’s orbit

What happens if one planet in a seven-planet system starts 3% faster?

![Starweave Gravity comparing two trajectories of TRAPPIST-1 e above a live distance chart](docs/gravity.png)

Choose **Gravity** in Voyager.
Press **Play** to follow TRAPPIST-1 e. The dashed line shows its
original path. The solid line shows what happens when it starts 3%
faster. After 48.35 simulated days the two positions are **7.42 million km
apart**. Switch **Track** to a neighboring planet to measure the effect
on its orbit.

Try **Scan** to compare 81 combinations of mass and speed. Play a run
with sound, save the trajectories or export a film. The simulation works
offline for **5,834 planets around 4,390 stars** with catalog masses and
periods. Starting angles are illustrative.

[Explore five experiments](docs/gravity.md) · [Inspect the physics](docs/gravity-method.md) · [Check a result with a second solver](docs/gravity-verification.md)

## Listen to TRAPPIST-1

Choose **System** and turn on sound. Each planet rings once per orbit,
timed by its catalog period.
Select **Solo e** to hear one planet or choose **Period ratios** to play
a pair. Save a stereo WAV or a 20-second WebM. The viewer works offline.

Try **Simulate transits → Find period → Mask dip & search**. Given only
the 5,761 simulated brightness samples and their times, the search recovers
periods of **1.51086 and 2.42209 days** for TRAPPIST-1 b and c. The
[experiment](docs/resonance.md) uses illustrative phases and idealized
orbits. [Survey](#recover-a-planets-period) also includes two real Kepler
observations.

Explore **6,460 exoplanets around 4,849 stars** on a 3D map. These are the
planets with positions and distances in the 6,488-row
[NASA Exoplanet Archive snapshot](docs/voyager-data.md). Portraits are
fictional. Of the mapped planets, 6,102 have periods you can play.

## Start near the Sun

![Voyager centered on the Sun with the discovery timeline](docs/voyager.png)

Choose **Star map** to return to the neighborhood around the Sun.

1. **Compare** the seven TRAPPIST-1 planets with Earth. Drag the map
   to change your viewpoint or select a star to explore its planets.
2. **Play** the discovery timeline. Within 100 light-years, the catalog
   grows from one planet in 1995 to 543 in the December 2026 snapshot.
   Switch to **Plot** to compare detection methods.
3. Open **Route → Near the Sun → Optimize**. The shortest path through
   the five selected systems measures 147.42 light-years, down from
   215.65. Play the tour or export the ordered stops as CSV.
4. In [Studio](#run-studio), search for **Kepler-6 b** in Voyager.
   Choose **Test in Survey** to measure its orbital period from the
   archived brightness readings.

[Voyager walkthrough](docs/voyager.md) · [Query the catalog in Python](docs/voyager-cli.md) · [Rebuild the snapshot](docs/voyager-data.md#verify-or-refresh-the-snapshot)

## Recover a planet's period

[**Download Survey**](examples/survey.zip?raw=1) · [Test the predictions](docs/survey-validation.md)

![Starweave Survey showing the Kepler-1 observations, a transit fit and the period search](docs/survey.png)

Unzip the download and open **Survey.html** in a browser. It works offline
without installing anything. Choose **Timeline** to see 33 days of
measurements. Switch to **Folded** to line up the dips. The search
receives only times, brightness and search settings.

| NASA Kepler target | Observations | Best period | Archive period | Difference |
| --- | ---: | ---: | ---: | ---: |
| [Kepler-1](https://exoplanetarchive.ipac.caltech.edu/overview/KIC%2011446443) | 1,410 | 2.47148 d | 2.47061 d | 75 seconds |
| [Kepler-6](https://exoplanetarchive.ipac.caltech.edu/overview/Kepler-6) | 1,405 | 3.23407 d | 3.23470 d | 54 seconds |

**Test predictions** fits the first 65% of each observation window and
checks the remaining data. Eight of nine predicted crossings had enough
measurements. All eight showed dips. [See every window and the controls](docs/survey-validation.md)
or reproduce the experiment with `node scripts/validate_survey.mjs`.
These are two known transiting systems. A periodic dip alone cannot
confirm a planet.

Select the target name and try **Two planets**. Mask the strongest dip
to reveal a second period. Or use **Eclipsing pair** to see how a search
can pick half the orbital period. Import your own CSV, export a 4K figure
or check a browser fit independently in Python.

[Survey guide](docs/survey.md) · [Search algorithm](docs/survey-method.md) · [Observations and credits](docs/survey-data.md) · [Example CSV](examples/kepler.csv)

## Design a planetary system

[Download Orrery](examples/solara.zip?raw=1) · [Orrery guide](docs/orrery.md) · [Orbit](#build-a-planet) · [Cinema](#make-a-film)

![Starweave Orrery displaying Solara's six planets and the orbit of Aurelia](docs/orrery.png)

Unzip the demo and open **Solara.html** in a browser. It runs offline and
needs no installation. Press **Play**, pick a planet and try **Transit**.
The [editable project](examples/solara.json) is in the archive.

## Measure a planet

Choose **Aurelia → Transit → Measure**. Each blue point is a synthetic
observation. The violet line shows the best fit for a planet crossing a
uniformly bright star. In this example, the simulated planet has a radius
of 2.4 Earth radii. The fit recovers 2.41 using a known orbit and 501 noisy
brightness measurements.

![Aurelia crossing its star above a graph of 501 synthetic brightness measurements with a fitted model](docs/transit.png)

- Switch to **Cinder**. Increase the noise from 25 to 650 parts per million.
  The smaller planet becomes hard to distinguish from a flat signal.
- Select **Saffron**. Its path misses the star. In the editor, set its tilt
  to zero and watch the transit appear.
- Export the observations as CSV, save an interactive HTML file or record
  the passage as a WebM video. The [Orrery guide](docs/orrery.md) explains
  the assumptions and numerical limits.

The simulation uses independent two-body orbits. Planet sizes and spacing
in the diagram are exaggerated for legibility. The transit calculation uses
the specified radii and distances. All signals in Orrery are simulated.

## Run Studio

From the repository root with Python 3.10 or later, run this on macOS or Linux.

```sh
PYTHONPATH=src python3 -m starweave studio --open
```

Or install the package in a virtual environment to get the `starweave` command.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
starweave studio --open
```

On Windows, use `py -m venv .venv` and `.venv\Scripts\Activate.ps1` in PowerShell.
Studio runs at [127.0.0.1:8741](http://127.0.0.1:8741/). The local renderer uses
only the Python standard library. All fonts and interface assets ship in the
wheel. For static hosting, [build the WebAssembly edition](docs/static-site.md)
to run the same Python code in a browser worker.

Open [Voyager](http://127.0.0.1:8741/#voyager), [Survey](http://127.0.0.1:8741/#survey) or [Orrery](http://127.0.0.1:8741/#orrery)
in the running editor. You can also generate portable HTML files and a
simulated light curve directly from a checkout.

```sh
PYTHONPATH=src python3 -m starweave voyager --view doppler --out doppler.html
PYTHONPATH=src python3 -m starweave voyager --verify-doppler examples/doppler.json
PYTHONPATH=src python3 -m starweave voyager --view gravity --out gravity.html
PYTHONPATH=src python3 -m starweave voyager --verify-gravity examples/gravity.json
PYTHONPATH=src python3 -m starweave voyager --view system --planet "TRAPPIST-1 e" --out system.html
PYTHONPATH=src python3 -m starweave voyager --within 100 --method Transit --out nearby.csv
PYTHONPATH=src python3 -m starweave survey --out survey.html
PYTHONPATH=src python3 -m starweave survey --csv examples/kepler.csv --out blind.html
PYTHONPATH=src python3 -m starweave orrery --project examples/solara.json --out solara.html
PYTHONPATH=src python3 -m starweave orrery --project examples/solara.json --planet 3 --out curve.csv
```

## Build a planet

![Starweave Orbit showing Aurelia, its surface map and a three-stop flight](docs/orbit.png)

Choose **Explore in Orbit** to open the selected world, or try the
[standalone planet demo](examples/aurelia.zip?raw=1). Unzip the archive and
open **Aurelia.html** for a 12-second tour with a stereo score.

Open [Orbit](http://127.0.0.1:8741/#orbit) in the running editor. Try
**Volcanic**, switch to **Map → Lights** to find settlements, then click a
location. Return to **Globe**, change the sun angle and choose **Add view**.
The route follows great circles between the views and returns to the start.

![Aurelia turning from daylight into night along the sample flight path](docs/orbit.webp)

Export an interactive HTML globe, a WebM flight, a 4K PNG, a textured GLB,
surface and height maps, or JSON. See the [Orbit guide](docs/orbit.md) for
format details. To generate the self-contained player directly from Python,
run one of these commands in the checkout.

```sh
PYTHONPATH=src python3 -m starweave orbit --project examples/aurelia.json --out aurelia.html
PYTHONPATH=src python3 -m starweave orbit "Cinder" --biome volcanic --sea 20 --out cinder.html
```

## Make a film

![Starweave Cinema editing Neon Tide, a sunset city with an elevated train, a four-shot timeline and stereo waveform](docs/cinema.png)

Select **Cinema** and press **Play**. The 16-second example opens on Vesper
Ridge, crosses the ocean at Halcyon, follows a train through Neon Tide and
ends under an eclipse. This silent preview comes from the [Afterglow project](examples/afterglow.json).

![Afterglow, four procedurally drawn worlds with moving water and traffic](docs/afterglow.webp)

1. Select a shot. Change its camera move, duration, transition or on-screen text.
   Drag it to another position or use the arrows beside the shot number.
2. Choose **Edit in Studio** to change the original scene, then **Update shot**
   to bring the result back. **New film** starts with the current Studio poster.
3. Try **Pulse** for a faster score. Click the waveform to seek. Use the arrow
   keys to step a frame and Shift plus an arrow to move by one second.
4. Choose **Export film** for a [WebM video](docs/video.md), an offline HTML
   player, a still PNG, the stereo WAV or an editable project. Video encoding
   needs a browser with WebCodecs on HTTPS or localhost.

Cinema keeps one draft in browser storage. Save a JSON project before starting
a new cut. Each film can have up to eight shots and 48 seconds of footage.
Choose landscape, portrait or square to recompose the scenes at that aspect ratio.

To share a film without an installed editor, build a player with Python,
then open the resulting HTML file in a browser. The player contains its
artwork and synthesizer, including the seed phrases and labels in the project.

```sh
PYTHONPATH=src python3 -m starweave film examples/afterglow.json --check
PYTHONPATH=src python3 -m starweave film examples/afterglow.json --out afterglow.html
```

See the [project schema](docs/api.md#cinema-projects) to write a shot list
by hand or generate one from another program.

## Try a scene

![Starweave Studio showing Vesper Ridge with palette, layer and canvas controls](docs/studio.png)

1. Start with **Vesper Ridge** and press **Save**. Change the palette to **Synthwave**.
2. Open **Library** and select **Compare** on the original. Drag the divider to inspect the two skies.
3. End the comparison. In **Layers**, hide the planets. Watch the mountains and star field stay put.
4. Turn on **Animate** for moving meteors or **Listen** to hear a 12-second score derived from the world.
5. Export an SVG and open it through **Library → Import**. Studio replays the recipe and checks the result before loading it.

![Dragging the comparison divider between Aurora and Synthwave](docs/comparison.png)

The library stores recipes in this browser. Download an SVG or JSON file
to move a design between devices. Both files and Studio links include your
seed phrase, even when the title is hidden. PNG exports are still images.
WAV exports contain the score.

## Reproduce the opening scene

The [input recipe](examples/vesper-ridge.json) is a short JSON file. Each
built-in poster embeds the complete resolved recipe, including the ordered
layers, dimensions, variant and optional text.

```sh
starweave --recipe examples/vesper-ridge.json --out ridge.svg
starweave verify ridge.svg
starweave --reproduce ridge.svg --out copy.svg
cmp ridge.svg copy.svg
```

Try changing a fill color in the SVG. The XML can remain valid while
`starweave verify` reports the difference and exits with status 1.
[How replay works](docs/recipes.md) covers version changes, custom layers
and recovery of older posters. Verification establishes repeatability.
It cannot prove authorship.

## Use the engine

```python
from pathlib import Path
from starweave import recipe_from_svg, render_recipe, verify_svg

original = Path("examples/vesper-ridge.svg").read_bytes().decode("utf-8")
verify_svg(original)
recipe = recipe_from_svg(original)
recipe.update(palette="glacier", variant=7, animate=True)
Path("ice.svg").write_bytes(render_recipe(recipe).encode("utf-8"))
```

The CLI defaults to the original **Classic** star charts. **Frontier** adds
projected ring systems, eclipses, six layers of alpine terrain and a river
that reflects the sky. **Tidal** generates auroras, cratered moons, rock stacks
and wave reflections. **Metropolis** draws a harbour, skyscrapers and rail and
air traffic. All four styles support eleven palettes.

```sh
starweave "Midnight Compiler" --palette auto --animate --out classic.svg
starweave "Emberfall" --style frontier --palette ember --no-title --out eclipse.svg
starweave "Halcyon" --style tidal --palette glacier --no-title --out sea.svg
starweave "Neon Tide" --style metropolis --palette synthwave --animate --out city.svg
starweave batch "Deep Field" --style frontier --count 12 --out series
starweave pack "Low Tide" "Nightfall" --style frontier --out collection.zip
starweave "Low Tide" --sonify --seconds 12 --out melody.wav
```

See the [command guide](docs/cli.md) for print sizes, seed families,
contact sheets, morph frames, ASCII art, zines, charts and the SQLite catalogue.

## Engineering notes

| Question | Implementation |
| --- | --- |
| Which orbit predicts future velocities? | A [weighted frequency scan](docs/doppler-method.md) and Keplerian refinement use the first 75% of each time series. [Reproduce the comparison](scripts/validate_doppler.mjs) and check 48 reports with independent Python fits. |
| Do two independent solvers agree? | A [symplectic integrator](src/starweave/static/gravity-engine.js) advances every pair of bodies in the browser. [Python](src/starweave/gravity_check.py) reconstructs both runs with Runge–Kutta and [compares their positions and velocities](docs/gravity-verification.md). |
| Can a search recover a known signal? | The [transit model](docs/resonance-method.md) integrates overlapping planet silhouettes. [Tests](tests/browser/resonance-model.js) cover every host and recover two injected periods through the same search used on telescope data. |
| How does Voyager route between stars? | [Subset dynamic programming](src/starweave/static/voyager-catalog.js) solves an open path from the Sun. [Tests](tests/browser/voyager-catalog.js) compare the result with exhaustive search and cross-check every mapped CSV row against Python. |
| How does Survey search unevenly spaced observations? | A [worker](src/starweave/static/survey-search.js) tracks the rolling median with a Fenwick tree, scans a uniform frequency grid and refines distinct peaks. [Tests](tests/browser/survey-search.js) cover gaps, multiple signals, harmonics and null cases. |
| Can another implementation check the fit? | The [Python verifier](src/starweave/survey_check.py) rebuilds the rolling median with a segment tree and refits the declared periods. [Offline tests](tests/browser/survey-portable.js) also check rejection of an altered depth. |
| How do two runtimes agree about a transit? | The [Python model](src/starweave/orrery.py) and [browser solver](src/starweave/static/orrery-math.js) compute position, velocity, disk overlap and contact times. [Parity checks](tests/browser/orrery-math.js) compare 126 orbits. |
| How is radius inferred? | A [least-squares search](src/starweave/static/orrery-observe.js) receives brightness and projected separation. It compares the fitted model with a flat signal. [Tests](tests/browser/photometry.js) include grazing and invisible planets. |
| How does terrain wrap at the date line? | The [terrain generator](src/starweave/static/planet-fields.js) samples noise on a sphere and weights elevation by surface area. The [GLB exporter](src/starweave/static/orbit-mesh.js) splits texture coordinates across the seam while sharing normals. |
| How do the map and globe agree? | The [flight controller](src/starweave/static/planet-flight.js) inverts the orthographic projection for picking. [Tests](tests/browser/flight.js) project and recover 2,825 positions. |
| How do edits stay local to a layer? | [Named random streams](src/starweave/world.py) derive independent generators from the same world hash. |
| Which half of a ring goes behind the planet? | [Frontier](src/starweave/frontier.py) splits inclined orbits into two arcs and paints the disk between them. |
| How does a seek reproduce the same movement? | The [timeline](src/starweave/static/timeline.js) computes each frame from absolute time. The player and encoder share the same camera, projected waves and vehicle paths. |
| How does video stay in sync? | The [WebM writer](src/starweave/static/video.js) schedules frames by index, encodes stereo Opus packets and builds a seek table. [Tests](tests/browser/video.js) decode frame numbers and count audio samples. |
| What happens when two tabs request the same poster? | A [byte-bounded LRU](src/starweave/render_cache.py) lets concurrent callers wait on one in-flight result. |
| Can the browser and Python generate identical files? | The [offline comparison test](tests/browser/site.js) hashes all four styles across eleven palettes and checks each against native Python. |
| How fast is it? | A [30-sample run](docs/performance.md) on an M4 Pro measured a 4.977 ms median cache miss for the opening scene, including SVG generation and encoding. This excludes HTTP and browser painting. |

## Development

```sh
python -m unittest discover -s tests -v
python scripts/benchmark.py
```

With Studio running, the optional browser checks use Node 22 and Chromium.

```sh
cd tests/browser
npm ci
npx playwright install chromium
VERIFY_PYTHON=python npm test
npm run test:planet
npm run test:orbit
npm run test:dynamics
npm run test:search
npm run test:survey
VERIFY_PYTHON=python npm run test:voyager
VERIFY_PYTHON=python npm run test:resonance
VERIFY_PYTHON=python npm run test:gravity
VERIFY_PYTHON=python npm run test:doppler
VERIFY_PYTHON=python npm run test:portable
npm run test:orrery
# Additional container and timing checks require ffmpeg and ffprobe.
npm run test:video
```

After changing a portable viewer, regenerate its download from the
repository root with `PYTHONPATH=src python3 scripts/build_voyager_demo.py`,
`PYTHONPATH=src python3 scripts/build_survey_demo.py`
or `PYTHONPATH=src python3 scripts/build_orbit_demo.py`. The tests
compare the archived players with the installed renderers.

[CI](.github/workflows/ci.yml) tests Python 3.10–3.14 and drives a clean
wheel through Chromium. The [manual static build](.github/workflows/site.yml)
also tests the browser worker offline before the optional Pages deployment.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [Inter font license](src/starweave/static/Inter-LICENSE.txt)
