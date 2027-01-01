# Starweave

**Explore exoplanets with real telescope data, then build worlds of your own.**
Starweave is an offline astronomy studio written in Python and JavaScript.
It turns observations into interactive experiments, orbital simulations,
sound and short films.

[**Download Voyager**](examples/voyager.zip?raw=1) · [Run Studio](#run-studio) · [Guided experiments](docs/experiments.md) · [Architecture](docs/architecture.md) · [CLI](docs/cli.md) · [API](docs/api.md)

![Starweave Prism scanning the JWST spectrum of WASP-39 b. The cursor tracks each measured transit depth as the planet’s illuminated rim changes.](docs/prism.webp)

## Can two transits reveal the same atmospheric feature?

Unzip [Voyager](examples/voyager.zip?raw=1), open **Voyager.html** and
choose **Prism**. No installation or network connection is needed.

1. Turn on the speaker to scan WASP-39 b. Higher notes mean the planet
   blocked more light. The dots are [James Webb Space Telescope measurements](docs/prism-data.md).
   The sound and planet are illustrations.
2. Choose **Overlay**. Two observations rise near 4.3 µm, where
   [the observing teams identified carbon dioxide](docs/prism-data.md#reading-the-differences).
   Prism measures an additional **1,087 ± 59** and **1,014 ± 48** parts
   per million of starlight blocked relative to each local baseline.
3. Select **Sulfur dioxide → Test against noise**. In 4,096 featureless
   simulations, 14 match the observed contrast at the chosen band.
   Searching 24 positions raises the count to 365.

The error bars assume a fixed baseline model and independent measurements.
The experiment measures contrast. Identifying a gas requires more evidence.
[Try the other planets](docs/prism.md) · [Inspect the math](docs/prism-method.md) · [Verify a report](docs/voyager-cli.md#measure-a-spectral-band)

## Choose an experiment

| Question | Where to start |
| --- | --- |
| Can 41 measurements predict a star’s motion? | [Doppler](docs/doppler.md) finds a 4.23-day orbit in Keck data. Hold back the last 11 velocities and compare forecast errors. |
| What if one planet starts 3% faster? | [Gravity](docs/gravity.md) runs two interacting planetary systems side by side. Check a trajectory with an independent Python integrator. |
| Can you hear an orbital resonance? | [System](docs/resonance.md) plays TRAPPIST-1 and simulates transits. Mask one signal and search for the next. |
| How far would a trip between stars take you? | [Voyager](docs/voyager.md) maps 6,460 exoplanets around 4,849 stars. Plan a route and optimize its length. |
| Can you recover a period from starlight? | [Survey](examples/survey.zip?raw=1) searches Kepler light curves. [Check the predictions](docs/survey-validation.md) against later observations. |
| How big is a planet crossing its star? | [Orrery](examples/solara.zip?raw=1) simulates a transit and fits a planet radius. [Change the viewing angle](docs/orrery.md). |

## Create a world

![Afterglow, a short film generated from four procedural scenes with moving waves, clouds and traffic](docs/afterglow.webp)

In [Studio](#run-studio), design a landscape and save its [replayable SVG recipe](docs/recipes.md).
[Orbit](docs/orbit.md) builds a globe with terrain and a flight path.
[Cinema](docs/experiments.md#make-a-film) turns scenes into a scored WebM
or a standalone HTML player. Try the [Aurelia flight](examples/aurelia.zip?raw=1)
or the [Afterglow project](examples/afterglow.json).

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

Open [Prism](http://127.0.0.1:8741/#voyager?view=prism) in the running
editor. Or run these from a checkout to make a single-file viewer and
check a saved measurement.

```sh
PYTHONPATH=src python3 -m starweave voyager --view prism --out prism.html
PYTHONPATH=src python3 -m starweave voyager --verify-prism examples/prism.json
```

[More projects and examples](docs/experiments.md) · [Use the Python engine](docs/experiments.md#use-the-engine)

## Engineering notes

| Question | Implementation |
| --- | --- |
| How do we simulate overlapping spectral measurements? | [Prism](src/starweave/static/prism-trials.js) projects the band estimators onto a shared orthonormal basis. [Tests](tests/browser/prism-engine.js) compare the result to a dense covariance calculation. [Replay 48 fits](scripts/validate_prism.mjs) in Python. |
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
VERIFY_PYTHON=python npm run test:prism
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
