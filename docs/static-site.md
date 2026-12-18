# Self-host the Studio

The optional static build runs the Python renderer in a browser worker.
The editor can live under a subpath such as `/starweave/` on any static host
that serves JavaScript modules and WebAssembly. All runtime files come from
that host. There is no API server to provision.

## Build and preview

From the repository root, run the following with Python 3.10 or newer.

```sh
python3 scripts/build_site.py
python3 scripts/preview_site.py
```

Visit [the local preview](http://127.0.0.1:8000/site/). Use HTTP or HTTPS because
the browser loads module workers. Upload the **contents** of `dist/site/`
as a unit, preserving the `runtime/` subdirectory. Configure the host to
serve `.mjs` and `.js` as JavaScript and `.wasm` as `application/wasm`.

The first build downloads the [Pyodide 314.0.8 core package](https://www.npmjs.com/package/pyodide/v/314.0.8)
and license texts. It verifies the npm archive's pinned SHA-512 digest
and SHA-256 digests for the licenses. Files stay in `build/site-cache/`.
Run `python3 scripts/build_site.py --offline` to rebuild solely from that
cache. Copy the cache as well as the source tree to build on an air-gapped
machine. Integrity checks also apply to cached files.

## Optional GitHub Pages deployment

The [site workflow](../.github/workflows/site.yml) runs only on manual
dispatch. It defaults to a build with a downloadable Pages artifact.
Pushing commits does not publish a site.

To publish, select **GitHub Actions** as the repository's Pages source,
then open **Actions → Build Studio for GitHub Pages → Run workflow**.
Choose the intended revision and enable **Publish**. Check the deployment
URL reported by the `github-pages` environment. GitHub describes the
permissions and environment in its [Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## What runs in the browser

1. The build copies Studio assets and replaces only the HTTP transport.
   A deterministic ZIP contains the package's Python sources and portable player assets, with fixed
   timestamps and sorted paths.
2. The [module worker](../scripts/site/renderer.js) loads the
   [self-hosted Pyodide runtime](https://pyodide.org/en/stable/usage/downloading-and-deploying.html)
   and unpacks the Python code into its in-memory filesystem.
3. The same [Python API](../src/starweave/studio_api.py) handles recipes,
   rendering, WAV synthesis, caching and validation in both modes. The worker
   passes user input to a fixed Python function as JSON text. The editor sees
   the same response shape as the [HTTP API](api.md).
4. API requests run serially in one Python worker per tab. Cancelling a
   waiting preview removes it from the queue. Cancelling a running preview
   discards its result while the calculation completes.

[Orbit](orbit.md) uses a separate [JavaScript worker](../src/starweave/static/fields-worker.js)
to generate terrain. If the worker cannot start, the editor runs the same
generator on the main thread. Open [the local Orbit preview](http://127.0.0.1:8000/site/#orbit),
change a seed and export **Interactive globe**. The downloaded HTML contains
both renderers and can run offline without the site's Python runtime.

[Orrery](orrery.md) generates systems, compiles HTML and exports CSV in the
Python worker. Browser JavaScript calculates positions and light curves
during playback. In [the local Orrery preview](http://127.0.0.1:8000/site/#orrery),
choose **Export → Interactive system**. The saved file contains its own
simulation and chart code and works without the host or Pyodide.

[Voyager](voyager.md) loads its local snapshot while the static renderer
starts. Once the editor and `voyager-data.json` have loaded, disconnect
and select Voyager. Try opening the map, filtering and playing a route.
The [browser test](../tests/browser/voyager.js) uses that sequence.
The downloadable HTML file also works from a cold start offline.

The packaged site is about 14.6 MiB before HTTP compression, mostly the Python
runtime. Cold startup and audio synthesis can take longer on mobile devices.
Enable Brotli or gzip on the host. Each tab maintains its own Python heap
plus up to 32 MiB of cached responses. After initialization, rendering works
without external network access. Reloading a tab still requires the host
or a browser cache containing every asset. The static build installs no
service worker and does not create a server-side catalogue.

To inspect the build, check the Network panel in a fresh browser profile.
Requests for runtime files and `starweave.zip` should stay on your own origin.
Switch the browser offline, change the seed, then generate an SVG and play
audio. For exact replay across environments, compare output hashes on the
same engine version and runtime. Platform math libraries can differ at the
last decimal place.

## Check browser and native parity

CI and the manual workflow test the static editor in Chromium. Once assets are
loaded it takes the browser offline and compares the SHA-256 of 44 generated
SVGs against native Python, one for each palette and style. It also exercises
the library, timeline, audio, film exports and offline player. To reproduce this locally,
leave the preview running at port 8000 and use a second terminal with Node 22.

```sh
export PYTHONPATH="$PWD/src"
cd tests/browser
npm ci
npx playwright install chromium
STUDIO_URL=http://127.0.0.1:8000/site/ STUDIO_STATIC=1 VERIFY_PYTHON=python3 npm test
STUDIO_URL=http://127.0.0.1:8000/site/ STUDIO_STATIC=1 VERIFY_PYTHON=python3 npm run test:voyager
```

From the same directory, run the [Orbit](../tests/browser/orbit.js) and
[Orrery](../tests/browser/orrery.js) checks. They exercise offline editing
and open the exported HTML files from disk. The Orrery check also compares
the exported CSV samples with the browser simulation.

```sh
STUDIO_URL=http://127.0.0.1:8000/site/ STUDIO_STATIC=1 node orbit.js
STUDIO_URL=http://127.0.0.1:8000/site/ STUDIO_STATIC=1 node orrery.js
```

The SVG sample exposed divergent paths in Classic's De Jong attractor.
Rounding differences in platform sine and cosine routines compound over
thousands of iterations. That layer now uses the same range reduction and
polynomial on both targets. Some older attractor posters can therefore
look different when recreated with this engine. Passing the sample is
evidence for those inputs only.

## Runtime notices

The output includes Starweave's MIT license, the font license, and
`THIRD-PARTY.txt` with runtime licenses and links to their versioned sources.
When upgrading Pyodide, check its [worker setup](https://pyodide.org/en/stable/usage/webworker.html),
runtime filenames, upstream checksums and CPython/Emscripten versions before
updating the pins in the build script.
