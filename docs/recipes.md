# Replaying a poster

A seed identifies a world. A **recipe** also fixes how to draw that world.
Studio SVG downloads, CLI posters, batch members and pack members carry
the recipe in their SVG metadata. Keep the original SVG if you want to
check the exact bytes later.

```sh
starweave "Glass inlet" --style frontier --theme ice --variant 4 \
  --title "Night crossing" --caption "The last ferry" --stamp \
  --without comets --minify --out inlet.svg

starweave verify inlet.svg
starweave --reproduce inlet.svg --out copy.svg
starweave verify inlet.svg copy.svg --json
```

| Command | What it checks |
| --- | --- |
| `starweave validate FILE…` | Parses the XML and checks the basic metadata fields. Useful for older posters. |
| `starweave verify FILE…` | Checks the recipe checksum and generator version, rerenders each poster and compares the complete UTF-8 file, including line endings. |
| `starweave --reproduce FILE --out COPY` | Rebuilds the poster from its recipe using the installed engine. Use a new output path to keep the original. |
| `starweave --recipe INPUT.json --out FILE` | Renders a new SVG from a standalone JSON recipe. |

Verification returns exit code 0 if every file matches and 1 if any file
fails. `--quiet` suppresses output. `--json` emits one array of objects with
`path`, `ok` and `error`, preserving input order.

## Editing recipes

For a new file, only `seed` is required. Save this as `inlet.json`.

```json
{
  "version": 1,
  "seed": "Glass inlet",
  "style": "frontier",
  "palette": "glacier",
  "width": 1920,
  "height": 1080,
  "variant": 4,
  "layers": ["background", "nebula", "stars", "planets", "horizon"],
  "show_title": false
}
```

```sh
starweave --recipe inlet.json --out landscape.svg
starweave --style frontier --list-layers
```

See the [API field table](api.md#post-apirender) for the schema.
The CLI and Python default to `classic`. Studio defaults to `frontier`.
A saved recipe records the resolved palette, even when the original used
`auto`. Set `theme` to `null` before changing a theme's palette. The layer
array gives the exact paint order, from back to front. Omit it to use the
style's full stack. Each name can appear once. Conditional layers paint
only when their feature is active.

Use Python to extract a recipe and make a new variant while preserving
the original. Reading and writing bytes keeps line endings intact.

```python
import json
from pathlib import Path
from starweave import recipe_from_svg, render_recipe, verify_svg

svg = Path("inlet.svg").read_bytes().decode("utf-8")
verify_svg(svg)  # Raises ValueError if the bytes differ.
recipe = recipe_from_svg(svg)
recipe["variant"] += 1
Path("variant.json").write_text(json.dumps(recipe, indent=2), encoding="utf-8")
Path("variant.svg").write_bytes(render_recipe(recipe).encode("utf-8"))
```

Edit the extracted JSON to change a poster. Editing the recipe in the SVG
itself invalidates its checksum. The metadata includes the original seed,
title and caption even if their text layers are hidden.

## Diagnosing a failed verification

* **Recipe checksum mismatch** means the stored instructions changed or
  their checksum is missing. Recover the original SVG or use a separate
  JSON recipe to create a new poster.
* **Generator mismatch** means the installed Starweave version differs
  from the file's generator. Use the original release for exact replay.
* **SVG differs from replay** means the recipe passed but the output
  differs. Compare the file with a freshly reproduced copy. Common causes
  include editor formatting, line ending conversion, or differences in
  Python and platform math functions. Viewer-specific font and animation
  behavior can also change how identical bytes look on screen.

Version 0.x and 1.x files carry fewer settings. `--reproduce` recovers the
available fields and fills in classic defaults. `verify` requires a
versioned recipe. Custom Python layers and themes, direct `render_scene`
calls, and blended morph frames require the original rendering code.

## Hashes and trust

`recipe_sha256` hashes the full recipe serialized as UTF-8 JSON with sorted
keys, compact separators and Unicode characters left intact. The API and
batch and ZIP manifests also expose `sha256` over each complete SVG. The
older short stamp and fingerprint identify only a subset of inputs.
ZIP entries use a fixed timestamp and permissions for repeatable builds
with the same compression implementation.

Verification checks reproducibility. Anyone can create a matching file
and recipe. Use a separately trusted digest or signature to establish
provenance. Validation alone does not establish that an arbitrary SVG is
safe to display.

## Replay limits

To bound the work triggered by a file, local replay accepts SVGs up to
16 MiB and JSON recipes or embedded metadata up to 128 KiB. It rejects XML
DTDs, duplicate JSON keys, unknown options and invalid XML characters.
Dimensions must be integers from 1 to 32,768. Each text field allows
4,096 characters. Star and planet counts range from 1 to 50,000 and 1 to
256 respectively. A variant's absolute value must fit in 63 bits.
Direct Python renders and CLI flags can exceed these replay limits.
The [interactive Studio limits](api.md#post-apirender) are lower.
