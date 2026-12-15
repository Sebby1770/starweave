# Studio HTTP API

Run `starweave studio --open` to start the bundled editor and API at
`http://127.0.0.1:8741/`. Pick a different port with `--port 9000`, or
let the operating system choose one with `--port 0`. The command prints
the actual URL. Stop it with Ctrl+C.

Studio binds to IPv4 loopback. Requests must use the matching
`127.0.0.1` or `localhost` host and port. Browser requests must come
from the same origin. Keep this development service local. It has no
authentication or TLS. The server keeps responses in memory and writes
no catalogue or request log. Other local processes can access the API.

The older `starweave serve` command has separate routes and persistence
behavior. Examples below use `studio`.

## Render, inspect and replay

This example requires only Python and a running Studio. It verifies the
file digest before writing the poster, then checks that the embedded
recipe yields identical bytes.

```python
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen

base = "http://127.0.0.1:8741"

def post(path, data):
    request = Request(
        base + path,
        json.dumps(data).encode("utf-8"),
        {"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=30) as response:
        return response.read()

poster = json.loads(post("/api/render", {
    "seed": "Coral estuary",
    "palette": "glacier",
    "width": 1920,
    "height": 1080,
    "show_title": False,
}))
raw = poster["svg"].encode("utf-8")
assert hashlib.sha256(raw).hexdigest() == poster["sha256"]
Path("estuary.svg").write_bytes(raw)

recipe = poster["metadata"]["recipe"]
again = json.loads(post("/api/render", recipe))
assert again["svg"] == poster["svg"]
Path("estuary.wav").write_bytes(post("/api/audio", {**recipe, "seconds": 8}))
```

### GET /api/catalog

Returns the engine `version`, `layers` grouped by style in paint order,
film `formats` mapped to `[width, height]`, default `orbit` and `system` projects and
a `palettes` array. Every palette includes its `name`, `mood` and hex color
arrays named `frontier`, `tidal`, `metropolis`, `background`, `nebula`, `stars`,
`planets` and `accent`. The special `auto` selection resolves to a named palette
for each seed.

### POST /api/render

Send a flat UTF-8 JSON object with `Content-Type: application/json`.
Only `seed` is required. Defaults below apply to this endpoint.

| Field | Default | Accepted values |
| --- | --- | --- |
| `seed` | required | 1–256 characters, including some non-whitespace |
| `style` | `frontier` | `classic`, `frontier`, `tidal` or `metropolis` |
| `palette` | `aurora` | Catalog name, `auto` or `okabe-ito` |
| `theme` | `null` | `noir`, `ice`, `ember`, `biolume` or `null`. A theme overrides the palette |
| `variant` | 0 | Integer from −2,147,483,647 to 2,147,483,647 |
| `width`, `height` | 1440, 900 | Integers from 128 to 8192 |
| `stars`, `planets` | 300, 4 | Integers from 1 to 5000 and 1 to 24 respectively |
| `layers` | All layers for the style | Ordered array of unique names from the catalog |
| `title`, `caption` | `null` | XML text up to 256 characters or `null` |
| `show_title` | `true` | Boolean |
| `animate`, `stamp`, `minify`, `fingerprint`, `sector_stamp` | `false` | Booleans |
| `version` | 1 | Recipe schema version, integer 1 |

Each style decides which layers and options affect the drawing. An empty
`layers` array creates an empty canvas. The response contains three fields.

* `svg` contains the complete SVG string. Save its UTF-8 bytes without
  converting newlines if you need byte-for-byte replay.
* `metadata` includes the generated world, normalized `recipe` and
  `recipe_sha256` checksum of the render inputs. The recipe records the
  resolved palette and actual layer order. See [recipes](recipes.md).
* `sha256` is the hexadecimal SHA-256 digest of the complete SVG file.

### POST /api/audio

Accepts the same request fields plus an optional integer `seconds` from
1 to 30 (default 12). Returns `audio/wav` with mono 16-bit PCM at 44.1 kHz.
Only seed, effective palette, theme, variant and duration affect the music.

## Cinema projects

Each shot pairs a poster recipe with camera motion and an outgoing transition.
This eight-second project moves from the moonlit sea into a city.

```json
{
  "version": 1,
  "title": "Night crossing",
  "format": "wide",
  "score": "pulse",
  "shots": [
    {
      "recipe": {"style": "tidal", "seed": "Halcyon", "palette": "glacier", "show_title": false},
      "motion": "push", "transition": "dissolve", "seconds": 4
    },
    {
      "recipe": {"style": "metropolis", "seed": "Neon Tide", "palette": "synthwave", "show_title": false},
      "motion": "left", "transition": "fade", "seconds": 4
    }
  ]
}
```

Save this as `night.json` or try [Afterglow](../examples/afterglow.json).
The CLI validates up to 128 KiB of UTF-8 JSON. Use `--check` to skip rendering.
The second command writes a standalone player, defaulting to `film.html` if
you omit `--out`.

```sh
starweave film night.json --check
starweave film night.json --out night.html
```

| Project field | Default | Accepted values |
| --- | --- | --- |
| `version` | 1 | Integer 1 |
| `title` | `Untitled film` | Nonblank XML text up to 80 characters |
| `format` | `wide` | `wide` (1280 × 720), `portrait` (720 × 1280) or `square` (960 × 960) |
| `score` | `ambient` | `ambient`, `pulse` or `silent` |
| `shots` | required | Ordered array of 1–8 shots, at most 48 seconds total |

| Shot field | Default | Accepted values |
| --- | --- | --- |
| `recipe` | required | [Poster fields](#post-apirender) with the same limits. Omitted `style` defaults to `classic` in Cinema |
| `seconds` | 4 | Integer from 2 to 8 |
| `motion` | `push` | `push`, `pull`, `left`, `right` or `still` |
| `transition` | `dissolve` | `dissolve`, `fade` or `cut` |
| `label` | Empty string | XML text up to 64 characters, displayed over the shot |

Transitions leave the total duration unchanged. Use `fade` on the last shot
to end in darkness. The [timeline](architecture.md#cinema-timeline) controls
motion, so rendering uses film dimensions and sets `animate` and `minify`
to `false`. The project retains the original poster settings.

### POST /api/project

Send the project JSON directly. Returns the normalized project with defaults,
resolved palettes and ordered layer lists. This validates every shot without
drawing any artwork. Unknown fields are rejected.

### POST /api/planes

Send exactly `format` and `recipe`, for example
`{"format":"portrait","recipe":{"seed":"Halcyon","style":"tidal"}}`.
Returns a JSON array of up to six `{depth, svg}` objects in paint order.
Composite them in that order. Higher depths move more under the camera,
and negative depths stay fixed on screen.

### POST /api/film

Send the same project as `/api/project`. Save the UTF-8 `text/html` response
as an HTML file and open it in a browser for offline playback. With the
`post` helper above, you can validate, inspect the first shot and build the
player in three calls.

```python
source = json.loads(Path("night.json").read_text(encoding="utf-8"))
project = json.loads(post("/api/project", source))
planes = json.loads(post("/api/planes", {
    "format": project["format"],
    "recipe": project["shots"][0]["recipe"],
}))
print([plane["depth"] for plane in planes])
Path("night.html").write_bytes(post("/api/film", project))
```

For an encoded movie, use [WebM export](video.md) in Studio.

## Orbit projects

Both endpoints accept the same [Orbit project](orbit.md#project-format)
as a UTF-8 JSON object up to 16 KiB. Both bypass the response cache.

### POST /api/orbit

Returns the validated JSON project with defaults filled in. Send `{}` for
Aurelia and its three waypoints.

### POST /api/globe

Returns a standalone interactive player as UTF-8 `text/html`. The browser
generates the planet when you open the saved file. Use the `post` helper
above to keep both an editable project and a player.

```python
planet = json.loads(post("/api/orbit", {"seed": "Cinder", "biome": "volcanic", "sea": 25}))
Path("cinder.json").write_text(json.dumps(planet, indent=2), encoding="utf-8")
Path("cinder.html").write_bytes(post("/api/globe", planet))
```

## Orrery projects

All three endpoints accept the same [system JSON](orrery.md#project-format)
up to 16 KiB and bypass the response cache. Use the `post` helper above
to save Solara and inspect the third planet's next pass.

```python
system = json.loads(post("/api/system", {"seed": "Solara", "selected": 2, "day": 0}))
Path("solara.json").write_text(json.dumps(system, indent=2), encoding="utf-8")
Path("solara.html").write_bytes(post("/api/orrery", system))
Path("aurelia.csv").write_bytes(post("/api/curve", system))
```

### POST /api/system

Returns the validated project as JSON. Send `{}` for Solara, or provide a
`seed` to generate a star and six planets. A supplied `planets` array replaces
the entire list. `selected` indexes that array from zero.

### POST /api/orrery

Returns a UTF-8 `text/html` document with the system, simulation and transit
charts embedded. Save it as an HTML file for offline viewing.

### POST /api/curve

Returns UTF-8 `text/csv` for the selected planet's next inferior conjunction
at or after `day`. The 501 evenly spaced samples include closest approach in
the middle row. The time window scales with projected speed and star size.
A planet that misses the star produces a flat curve. This endpoint always
returns the ideal signal. For noisy observations and fitted flux, use
[Measure → Samples CSV](orrery.md#estimate-a-radius-from-noisy-data).

| Column | Meaning |
| --- | --- |
| `day` | Absolute simulation day |
| `hours_from_mid` | Hours relative to closest approach, negative before it |
| `x_star_radii`, `z_star_radii` | Projected centre of the planet relative to the star in stellar radii |
| `relative_flux` | Fraction of the star's unobscured light received, with 1 at full brightness |
| `drop_ppm` | Light lost in parts per million, `1,000,000 × (1 − relative_flux)` before rounding |

## Cache and request limits

### GET /api/stats

Returns aggregate counters since the process started. The `render`, `audio`,
`planes` and `film` endpoints share a 32 MiB least-recently-used cache. The
`X-Starweave-Cache` response header reports `miss`, `hit`, or `coalesced`.
A miss starts a computation. Concurrent requests for the same normalized
input share that one computation. A failed result is never cached.

| Field | Meaning |
| --- | --- |
| `misses` | New computations, including failures |
| `hits` | Responses returned directly from cache |
| `coalesced` | Requests that joined work already in progress |
| `evictions` | Entries removed to make space |
| `entries` | Responses currently retained |
| `bytes`, `max_bytes` | Size and budget of cached response bodies, excluding object overhead |
| `in_flight` | Distinct computations currently running |

### Limits and failures

Send a single `Content-Length` header. The UTF-8 JSON body limit is 128 KiB
for `/api/project` and `/api/film`, and 16 KiB for other POST requests.
Clients such as Python's `urlopen` supply the length automatically. The
server accepts up to 16 connections, with a 10-second idle timeout. Four
distinct jobs may run at once. Duplicate requests can wait up to 15 seconds
for the first result. These limits apply to Studio only.

Errors return JSON with a human-readable `error` string. Invalid recipes
or duplicate JSON keys return 400, a mismatched host or origin returns 403,
oversized bodies return 413 and unsupported media types return 415.
A 503 means the job limit was reached or a shared result took too long.
Back off before retrying and keep concurrent render requests at four or fewer.
