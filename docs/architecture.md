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
  API --> Cache[Response cache]
  Cache -->|miss| Recipe[Validated recipe]
  CLI[CLI or library] --> Recipe
  Recipe --> World[Seeded world]
  World --> Layers[Ordered layers]
  Layers --> SVG[SVG + recipe]
  SVG -->|replay| Recipe
  World --> Audio[WAV synthesizer]
```

The [HTTP adapter](../src/starweave/studio.py) serves the bundled application
and only listens on IPv4 loopback. The static build substitutes a
[worker transport](../scripts/site/transport.js) for HTTP. Both call
[StudioAPI](../src/starweave/studio_api.py). The editor receives the same
result in either case and displays generated SVGs as image blobs.

The native path starts quickly and needs a local Python process. Static
hosting pays for a roughly 13 MiB runtime and assets before compression.
One worker runs serially in each tab. Superseded preview requests can leave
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

## From inclined orbits to mountain passes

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

The engine emits paths, gradients, masks, noise filters and reusable symbols.
Each SVG is self-contained. The underlying vector geometry scales with the
canvas. A viewer can rasterize filter effects differently.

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
checks complete SVG digests across both styles and all eleven palettes.
This sample guards against regressions. Exact equality for every platform,
seed and future runtime remains an empirical question.

## Concurrent renders and memory

Studio normalizes incoming recipes before hashing the endpoint, parameters
and duration. Audio keys omit visual-only settings. The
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
