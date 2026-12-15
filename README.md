# Starweave

**Design a star system, then try to detect its planets.** Generate worlds
from a seed, run their orbits forward and watch a planet pass in front of
its star. Add noise to the light curve and estimate how large the planet is.
Explore the terrain in 3D or turn a sequence of illustrated skies into a film.

[**Download the interactive system**](examples/solara.zip?raw=1) · [Run Studio](#run-studio) · [Orrery guide](docs/orrery.md) · [Orbit](#build-a-planet) · [Cinema](#make-a-film) · [Architecture](docs/architecture.md) · [CLI](docs/cli.md) · [HTTP API](docs/api.md)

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
the specified radii and distances. All signals are simulated.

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

Open [Orrery](http://127.0.0.1:8741/#orrery) in the running editor, or
generate the offline viewer and ideal light curve directly from a checkout.

```sh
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
npm run test:orrery
# Additional container and timing checks require ffmpeg and ffprobe.
npm run test:video
```

After changing a module embedded in either portable viewer, regenerate
the README downloads from the repository root with
`PYTHONPATH=src python3 scripts/build_orbit_demo.py`. The tests compare the
archived players with the installed renderers.

[CI](.github/workflows/ci.yml) tests Python 3.10–3.14 and drives a clean
wheel through Chromium. The [manual static build](.github/workflows/site.yml)
also tests the browser worker offline before the optional Pages deployment.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [Inter font license](src/starweave/static/Inter-LICENSE.txt)
