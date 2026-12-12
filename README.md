# Starweave

Turn a phrase into a space landscape, a vector poster and a soundtrack.
Edit the scene in a browser, export an SVG, then use Python to reconstruct
the file from the instructions embedded in it.

[Run Studio](#run-studio) · [Example SVG](examples/vesper-ridge.svg) · [Architecture](docs/architecture.md) · [Benchmarks](docs/performance.md) · [CLI](docs/cli.md) · [HTTP API](docs/api.md)

![Starweave Studio showing Vesper Ridge, a ringed planet above a mountain valley, with palette, layer and canvas controls](docs/studio.png)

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

## Try a scene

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
that reflects the sky. Both support eleven palettes.

```sh
starweave "Midnight Compiler" --palette auto --animate --out classic.svg
starweave "Emberfall" --style frontier --palette ember --no-title --out eclipse.svg
starweave batch "Deep Field" --style frontier --count 12 --out series
starweave pack "Low Tide" "Nightfall" --style frontier --out collection.zip
starweave "Low Tide" --sonify --seconds 12 --out melody.wav
```

See the [command guide](docs/cli.md) for print sizes, seed families,
contact sheets, morph frames, ASCII art, zines, charts and the SQLite catalogue.

## Engineering notes

| Question | Implementation |
| --- | --- |
| How do edits stay local to a layer? | [Named random streams](src/starweave/world.py) derive independent generators from the same world hash. |
| Which half of a ring goes behind the planet? | [Frontier](src/starweave/frontier.py) splits inclined orbits into two arcs and paints the disk between them. |
| What happens when two tabs request the same poster? | A [byte-bounded LRU](src/starweave/render_cache.py) lets concurrent callers wait on one in-flight result. |
| Can the browser and Python generate identical files? | The [offline comparison test](tests/browser/site.js) hashes both styles across all palettes and checks each against native Python. |
| How fast is it? | A [30-sample run](docs/performance.md) on an M4 Pro measured a 6.74 ms median cache miss for the opening scene, including SVG generation and encoding. This excludes HTTP and browser painting. |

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
```

[CI](.github/workflows/ci.yml) tests Python 3.10–3.14 and drives a clean
wheel through Chromium. The [manual static build](.github/workflows/site.yml)
also tests the browser worker offline before the optional Pages deployment.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [Inter font license](src/starweave/static/Inter-LICENSE.txt)
