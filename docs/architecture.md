# How Starweave replays a sky

A useful test for this project is to design a poster in the browser, disconnect
the network and reproduce that SVG from a terminal. A one-byte change should
be visible to the verifier, even if the artwork looks unchanged.

## One renderer, two execution environments

```mermaid
flowchart LR
  UI[Studio] -->|localhost| HTTP[HTTP adapter]
  UI -->|static site| Worker[Web Worker + Pyodide]
  HTTP --> API[StudioAPI]
  Worker --> API
  API -->|normalized inputs| Cache[Response cache]
  Cache -->|miss| Recipe[Render recipe]
  CLI[CLI or library] --> Recipe
  Recipe --> World[Seeded world]
  World --> Layers[Ordered layers]
  Layers --> SVG[SVG + recipe]
  SVG -->|replay| Recipe
  Film[Cinema project] -->|shot| Recipe
  Layers --> Planes[SVG depth planes]
  Planes --> Timeline[Canvas timeline]
  Timeline --> Player[Studio or portable HTML]
  Timeline --> WebM[WebM encoder]
  World --> Audio[WAV synthesizer]
  API --> Orbit[Orbit project]
  CLI --> Orbit
  Orbit --> Field[Spherical terrain]
  Field --> Globe[WebGL 2 or software globe]
  Globe --> WebM
  CLI --> System[Orrery project]
  API --> System
  System -->|Python| Curve[Light curve CSV]
  System -->|JavaScript| Chart[Orbit diagram and transit chart]
  Chart --> WebM
  Archive[Archive CSV] --> Snapshot[Verified JSON]
  Snapshot --> Voyager[Voyager map and route planner]
  Webb[JWST spectra] --> Prism[Weighted band contrast]
  Prism -->|spectral bins| Comparison
  Prism -->|shared noise| Trials[Correlated noise simulation]
  Prism -->|JSON report| PrismCheck[Python contrast check]
  Keck[Keck velocity tables] --> Doppler[Weighted velocity search]
  Doppler -->|timed predictions| Comparison
  Doppler -->|JSON report| QR[Independent Python refit]
  Voyager -->|periods and masses| Gravity[Pairwise gravity worker]
  Gravity -->|sampled trajectories| Comparison[Charts, audio and film]
  Gravity -->|JSON snapshot| GravityCheck[Python RK4 check]
  Voyager -->|Kepler target ID| BLS
  Voyager -->|seed and palette| Orbit
  CLI --> Survey[Portable Survey]
  Data[Kepler Q1 or CSV] --> Survey
  Data --> UI
  UI --> BLS[Transit search worker]
  Survey --> BLS
  BLS --> Fit[Analysis JSON]
  Fit --> Check[Python fit checker]
```

The [HTTP adapter](../src/starweave/studio.py) serves the bundled application
and only listens on IPv4 loopback. The static build substitutes a
[worker transport](../scripts/site/transport.js) for HTTP. Both call
[StudioAPI](../src/starweave/studio_api.py). The editor receives the same
result in either case and displays generated SVGs as image blobs.

The native path starts quickly and needs a local Python process. Static
hosting pays for a roughly 13.5 MiB runtime and assets before compression.
The Python worker runs serially in each tab. Superseded previews can leave
the queue before execution. A running Python calculation finishes even
when the UI has already discarded the result. See the [build and offline
checks](static-site.md).

## A seed, a recipe and a file

| Boundary | What it identifies | What can change independently |
| --- | --- | --- |
| World | Seed text, resolved palette and variant | Dimensions, title, layer visibility and paint order |
| Recipe | All built-in drawing options, ordered layers and recipe schema version | Renderer implementation and runtime |
| File | SHA-256 of the complete UTF-8 SVG | How a viewer rasterizes fonts, filters and animation |

[World.from_seed](../src/starweave/world.py) derives the root bytes with
SHA-256. Each name such as `frontier.rings`, `terrain/river` or `music`
derives another digest and initializes an independent pseudo-random stream.
A new sample in the river cannot perturb the score. Palette is part of
the root, so swapping palettes can move planets as well as recolor them.
Classic also has cooperating layers. For example, constellations can use
points left in the document by the star field. Stream isolation does not
remove those explicit dependencies.

[Recipes](recipes.md) preserve the settings needed to draw the world.
Verification parses bounded XML, checks the JSON recipe checksum and
generator version, regenerates the document and compares all bytes. A
modified drawing with an intact recipe fails that last step. Studio's SVG
import checks the regenerated file against the supplied text and displays
only the fresh result. Hand-authored Python layers have no portable
serialization contract.

## Drawing planets, landscapes and cities

[Frontier](../src/starweave/frontier.py) uses a sky 1,000 units tall and a
planet with local radius 100. A projected circular ring of radius `r` has
semiaxes `r` and `r × opening`. Splitting the ellipse at the two ends of its
major axis yields a rear arc and a front arc. Painting the planet between
those passes produces occlusion without a depth buffer. The latitude bands
use the same tilt. At latitude height `y`, a band has radius
`sqrt(100² − y²)` before projection.

[Terrain](../src/starweave/terrain.py) starts six profiles with a shared
valley. Recursive midpoint displacement adds smaller perturbations on
each pass. Local slopes select highlights on the rock faces, then clipped
paths keep the highlights below the ridge. The river widens toward the
viewer and reuses the sky palette for its reflections.

[Tidal](../src/starweave/tidal.py) draws the aurora as translucent rays
along a folded curve. Rays overlap where the curve doubles back, making
the folds brighter. The sky, moon and sea each sample `tidal.orbit` to
align the moonlight on the water. Reflections widen toward the viewer.

[Metropolis](../src/starweave/metropolis.py) uses one seeded vanishing
point for the banded sun, railway bridge and harbour. The moon and tower
layers sample the same landmark positions so the moons can avoid the
tallest spires before those spires have been drawn.

The engine emits paths, gradients, masks, noise filters and reusable symbols.
Each SVG is self-contained. The underlying vector geometry scales with the
canvas. A viewer can rasterize filter effects differently.

## Cinema timeline

The [film compiler](../src/starweave/film.py) validates the entire
[project](api.md#cinema-projects) before drawing. It recomposes each recipe
at the film dimensions and disables SVG animation. The portable HTML player
embeds one copy of each distinct drawing, so a push and a pull over the same
scene share their artwork.

1. **Draw once.** The [scene builder](../src/starweave/scene.py) records
   which SVG elements each layer contributed. Slicing that document into
   planes preserves shared gradient IDs and layer dependencies. Classic
   keeps its sky together so screen blends work.
2. **Preserve paint order.** Adjacent layers at equal depth share a plane.
   If a custom order creates more than six planes, the compiler merges
   neighbouring planes with the smallest depth difference until six remain.
   The browser rasterizes the planes once. A camera move scales nearby
   scenery more than the sky and leaves negative-depth overlays fixed.
3. **Sample by time.** The [timeline](../src/starweave/static/timeline.js)
   computes camera position and particles directly from the playhead.
   A dissolve starts the next camera 0.9 seconds early and blends the
   two complete scenes. This avoids counting the background twice at
   translucent edges. A fade darkens the last 0.52 seconds of a shot
   and brings up the next shot over the same interval.

The Tidal sea groups wave facets by distance from the horizon. The player
projects each group along a small ellipse and adjusts the brightness of
reflected light. Metropolis marks each vehicle with its velocity and bounds.
The player extracts compact sprites so a moving train follows its bridge.
Both animations sample time directly and can run backwards during a seek.
A still shot disables these motion passes.

With sound enabled, playback follows the Web Audio clock. Seeking starts
a new source at the requested offset in the synthesized 48 kHz stereo
score. Silent playback uses `performance.now()`. [WebM export](video.md)
uses the same painter and score, sampling at `frame index / fps` even
when rendering takes longer than a frame.

## Orbit rendering

[Orbit](orbit.md) draws the globe in the browser. Python validates the
project and packages a portable player. The editor and player share the
same generator, camera and renderers.

* **Terrain.** The [generator](../src/starweave/static/planet-fields.js)
  samples 3D noise on a sphere and packs height, moisture, cloud density
  and settlement lights into one 1024 × 512 RGBA texture. A row's weight
  is proportional to the cosine of its latitude. Ranking heights by this
  area makes `sea: 55` submerge roughly 55% of the planet. Changing the
  water level reuses the same terrain.
* **Projection.** The [WebGL 2 shader](../src/starweave/static/planet-gl.js)
  intersects parallel camera rays with a unit sphere and an equatorial
  ring plane. Tracing a ray from the surface towards the sun locates the
  ring shadow. The [software renderer](../src/starweave/static/planet-cpu.js)
  samples the same fields on a fresh canvas if WebGL 2 is unavailable.
* **Motion.** The [flight controller](../src/starweave/static/planet-flight.js)
  follows great circles between views and interpolates zoom in logarithmic
  space. For antipodal points it chooses the arc that starts due east.
  The camera returns to its first waypoint after the final leg. Cloud
  positions advance with elapsed time, so the last frame can differ from
  the first even at the same coordinates.

## Orrery dynamics

[Orrery](orrery.md) keeps the star fixed and solves each orbit independently.
The [Python generator](../src/starweave/orrery.py) derives separate random
streams for the star, names and each planet. A full project stores the orbital
elements explicitly, so an edited system can reopen without regenerating it.

The Python model and [browser model](../src/starweave/static/orrery-math.js)
both evaluate a requested day directly. For semi-major axis `a` in AU and
stellar mass `M` in solar masses, the period is `365.25 × √(a³ / M)` days.
They reduce elapsed time modulo that period, advance the mean anomaly from
the initial phase and solve Kepler's equation with Newton's method. They
differentiate the orbit for velocity, then rotate both vectors by periapsis
and inclination. One AU is 149,597,870.7 km. The solar and Earth radii used
here are 695,700 km and 6,371 km.

The observer looks from +Y onto the XZ plane, with +Z up. The solver
minimizes projected separation on the near side. An inclined eccentric orbit
can reach this minimum away from `x = 0`. When the disks overlap, bisection
finds first and last contact independently. Two circular segments give the
blocked area. A small-angle series preserves accuracy during grazing contact.
The [CSV exporter](../src/starweave/observatory.py) and
[chart](../src/starweave/static/orrery-plot.js) sample the same time window.

The optional [measurement panel](../src/starweave/static/orrery-observe.js)
adds seeded Gaussian noise to the ideal light curve. It fits the planet-to-star
radius ratio by minimizing the sum of squared residuals weighted by inverse
variance. A grid search locates a promising interval before refinement.
This matters for grazing passes, where a range of small radii can all predict
the same flat signal. See [the Cinder example](orrery.md#estimate-a-radius-from-noisy-data).

Run the [numerical checks](../tests/browser/orrery-math.js) from the
repository root with Node 22 and `python3` available.

```sh
node tests/browser/orrery-math.js
node tests/browser/photometry.js
```

The checks cover analytic circular and elliptical cases, grazing passages
and misses. They compare period, state, flux and event predictions against
Python across 126 orbits, including epochs one million days from zero.
The [photometry checks](../tests/browser/photometry.js) recover known
radius ratios and check that a flat curve yields no detection.
The [Python tests](../tests/test_orrery.py) check conservation of
energy and angular momentum and compare velocities with finite differences.

## A one-bit difference that moved thousands of points

Two of the first 22 cross-runtime samples produced different digests.
Both contained the Classic De Jong attractor. Its next coordinate depends
on trigonometric functions of the previous coordinate. A tiny difference
between native and WebAssembly math libraries grew over successive iterations
until the paths visibly diverged.

The [attractor](../src/starweave/layers.py) now reduces its bounded angles
and evaluates a degree-19 sine polynomial in a fixed order. Cosine uses a
phase shift. The extra Python arithmetic is confined to the sensitive map.
A [unit test](../tests/test_studio_site.py) samples the domain against
`math.sin` and pins a previously divergent trajectory. The [browser test](../tests/browser/site.js)
checks complete SVG digests across all four styles and eleven palettes.
This sample guards against regressions. Exact equality for every platform,
seed and future runtime remains an empirical question.

## Concurrent renders and memory

Studio normalizes recipes and film projects before hashing the endpoint
and render inputs. Audio keys include duration and omit visual-only settings.
Project validation bypasses the cache. The
[response cache](../src/starweave/render_cache.py) maintains an ordered
dictionary of completed immutable bytes and a map of unfinished futures.

* A hit moves the entry to the most recently used position.
* The first caller for a missing key installs a future and renders outside
  the lock. A concurrent caller for that key waits on the same future.
* Success resolves all waiters and evicts the oldest responses until the
  new bytes fit. An oversized response is delivered without caching it.
* Failure wakes the waiters and removes the future so another request can retry.

The default budget is 32 MiB of completed payloads and four distinct
computations in flight. Python object overhead and transient render memory
are outside that budget. Locking protects bookkeeping. CPU-bound work
still competes for interpreter time. The [cache tests](../tests/test_render_cache.py)
exercise contention, failed producers, limits and eviction. The
[benchmark](performance.md) separates cold generation from repeated lookup.

## Searching observations in Survey

The [browser worker](../src/starweave/static/survey-runner.js) runs separately
from the rendering engine. A new scan terminates an older job. Only times,
fluxes and options enter the worker. The application supplies trusted
function definitions through a blob URL and sends the inputs by structured
clone. On browsers without worker support it can compute the same result
on the main thread. Imported CSVs never pass through the local HTTP API.

[The CLI](../src/starweave/survey.py) bundles an allowlist of local modules
and a hash of the executable script. CSV observations are encoded in a
separate inert JSON element. An exported HTML viewer carries its inputs.
The offline browser test uses a fresh, disconnected context to check a
second search after masking a dip, then sends its JSON to an independent
[Python implementation](../src/starweave/survey_check.py). The browser
estimates the periods and Python checks the fits at those periods. See
[the algorithm](survey-method.md) and [forecast test](survey-validation.md).


## Voyager

The [builder](../scripts/build_voyager_data.py) validates a checksum-pinned
CSV and collapses one-sided limits to null. The [data guide](voyager-data.md)
records the fields, provenance and counts. The Python query and JavaScript
filter independently apply the same thresholds. A [cross-runtime check](../tests/browser/voyager-catalog.js)
parses the full browser CSV with Python and compares all 6,460 mapped rows.

The [map](../src/starweave/static/voyager-map.js) converts right ascension
α, declination δ and distance d into a position in light-years relative
to the Sun. Its Cartesian components are d cos δ cos α, d cos δ sin α
and d sin δ. Rotation and perspective affect only the display. Each star
is drawn once even when many of its planets pass the filters. Selection
and grouping use the archive's exact identifiers.

The [route solver](../src/starweave/static/voyager-catalog.js) uses Euclidean
distances between these positions. Let D(S, j) be the length of the shortest
path from the Sun that visits exactly the stops in S and finishes at j.
For one stop use its distance from the Sun. For a larger set, minimize
D(S minus j, i) + distance(i, j) over the other members i of S.
Store the winning predecessor and reconstruct the path from the cheapest
final stop. There is no return leg. At eight stops this takes at most
1,024 reachable states, compared with 40,320 possible orders. The tests
enumerate all orders for an independent check.

The [System view](resonance.md) shares a [period model](../src/starweave/static/resonance-model.js)
between the orbit renderer, audio sequencer and synthetic photometry.
Each score event has an absolute simulated day. The live instrument
schedules ahead on the audio clock. A [movie](../src/starweave/static/resonance-film.js)
recreates the same instants from integer frame numbers and synthesizes
a separate stereo track at 48 kHz. Export time is independent of playback
speed on the host machine.

The [transit experiment](resonance-method.md) integrates the union of
overlapping silhouettes before adding seeded noise. Only numeric arrays
and settings cross the [search worker](../src/starweave/static/survey-runner.js)
boundary. Changing inputs or closing the dialog cancels the active job.
The same solver runs locally if worker creation fails.

[Prism](prism.md) loads four [published spectra](prism-data.md) with
the Voyager catalog. The [estimator](../src/starweave/static/prism-engine.js)
retains the original wavelength sampling. A cached chart and procedurally
shaded disk share one wavelength cursor with the stereo score and video
export. A [noise simulation](prism-method.md) preserves dependence between
overlapping measurements. The [Python reader](../src/starweave/prism.py)
independently computes the reported contrast from archive or local rows.

The [Doppler viewer](doppler.md) uses a [separate data bundle](doppler-data.md).
A cancellable worker receives numeric velocities, uncertainties, times,
stellar mass and search settings. The [solver](doppler-method.md) centers
its time basis on the training interval and searches a uniform frequency
grid. Its orbit evaluator supplies the chart, motion, audio and exported
film. Each forecast comparison uses the same chronological split. Python
checks the saved geometry and scores with a [weighted QR refit](doppler-verification.md).

The [Gravity view](gravity.md) starts with the same illustrative phases
as System. A [worker](../src/starweave/static/gravity-runner.js) runs
the baseline and experiment with a [fourth-order symplectic solver](gravity-method.md).
It transfers typed arrays of state and conservation diagnostics. Camera
changes, seeking and tracking a different planet reuse those arrays.
For a scan, the worker advances one case at a time and the viewer keeps
only its summary. A new experiment cancels unfinished work.

The [data adapter](../src/starweave/static/gravity-data.js) derives
star-relative measurements from barycentric state. It interpolates
crossings with cubic Hermite polynomials using position and velocity,
then passes the event times to the same audio engine as System. An
exported JSON snapshot carries just one sample. The browser replays it
before loading, while [Python](gravity-verification.md) checks the
sample with an independent integrator.

The [single-file compiler](../src/starweave/voyager.py) embeds the snapshot
and initial filters as inert JSON. It includes the same local rendering
modules and font as Studio. A content security policy pins the executable
script by hash. Static hosting preloads the snapshot while the Python
worker starts. Local Studio requests it on first use. In both environments
the map and route planner run in JavaScript without a network query.
