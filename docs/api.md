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

Returns the engine `version`, `layers` grouped by style in paint order, and
a `palettes` array. Every palette includes its `name`, `mood`, and hex color
arrays named `frontier`, `background`, `nebula`, `stars`, `planets` and `accent`.
The special `auto` selection resolves to a named palette for each seed.

### POST /api/render

Send a flat UTF-8 JSON object with `Content-Type: application/json`.
Only `seed` is required. Defaults below apply to this endpoint.

| Field | Default | Accepted values |
| --- | --- | --- |
| `seed` | required | 1–256 characters, including some non-whitespace |
| `style` | `frontier` | `classic` or `frontier` |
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

### GET /api/stats

Returns aggregate counters since the process started. Render and audio
requests share a 32 MiB least-recently-used cache. The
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

## Limits and failures

Send a single `Content-Length` header and at most 16 KiB of UTF-8 JSON.
Clients such as Python's `urlopen` supply the length automatically. The
server accepts up to 16 connections, with a 10-second idle timeout. Four
distinct jobs may run at once. Duplicate requests can wait up to 15 seconds
for the first result. These limits apply to Studio only.

Errors return JSON with a human-readable `error` string. Invalid recipes
or duplicate JSON keys return 400, a mismatched host or origin returns 403,
oversized bodies return 413 and unsupported media types return 415.
A 503 means the job limit was reached or a shared result took too long.
Back off before retrying and keep concurrent render requests at four or fewer.
