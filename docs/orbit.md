# Orbit

Build a planet from a seed, choose a route and share it as a single interactive
HTML file. The default world, [Aurelia](../examples/aurelia.json), has a
12-second flight with three views.

## Make a flight in Studio

Run `starweave studio --open` and choose **Orbit**. With the default port,
you can [open Orbit directly](http://127.0.0.1:8741/#orbit).

1. Enter a **Planet seed** and press Enter. **Use Studio seed** copies the
   current poster's seed. Choose a biome, then adjust the water and clouds.
   Selecting a biome in Studio applies its own water and cloud presets.
2. Drag the globe to rotate. Scroll or pinch to zoom. With the globe focused,
   the arrow keys rotate, **+** and **−** zoom and **Space** toggles playback.
   Click the surface map to centre the camera on a location.
3. Choose **Add view** to save the current coordinates and zoom as a waypoint.
   Drag views into order or use a view's menu to rename, move or remove it.
4. Open **Flight settings** to set the soundtrack and time between views.
   Press **Play flight** to travel through the views and back to the first.
   The return leg counts towards the duration.

Choose **Map** to inspect the flight path. Switch between **Surface**,
**Height**, **Moisture** and **Lights**. Hover to sample the map or focus it
and use the arrow keys to move one degree at a time. Hold Shift for ten degrees.
Height is an elevation percentile weighted by surface area. Moisture and
night light readings are relative intensities. Water covers any lights
below the water level.

Studio keeps a draft in this browser. Choose **Export → Planet JSON** for a
copy you can reopen with **Open**. **Copy planet link** includes the seed,
camera, settings and named route in the URL. A localhost link needs Studio
running at that address. To share across machines, send the HTML file or copy
a link from a [hosted Studio](static-site.md).

## Create an offline globe

From a checkout with Starweave installed, try these commands.

```sh
starweave orbit
starweave orbit "Cinder" --biome volcanic --sea 25 --out cinder.html
starweave orbit --project examples/aurelia.json --check
starweave orbit --project examples/aurelia.json --out aurelia.html
```

Open the resulting HTML file in a browser with JavaScript enabled. The player
includes the terrain generator, renderers and score. It runs without Python
or a network connection. The CLI defaults to `planet.html`. Give it a seed
or `--project FILE`. Both accept `--biome` and `--sea` overrides. The CLI
changes only the supplied fields, so a biome override preserves the water and
cloud settings. Use `--check` to print the duration without writing a file.

## Choose an export

| Studio export | What the file contains |
| --- | --- |
| Interactive globe | Standalone HTML with free navigation, named views and flight playback |
| Flight video | The full route at 1280 × 720 and 24 fps in WebM, with stereo sound unless the score is silent |
| Planet portrait | A 3840 × 2160 widescreen PNG of the current camera view |
| 3D model | A static GLB mesh with raised terrain, normals and an embedded surface texture. Rings, atmosphere, clouds, lighting and camera animation are separate viewer effects |
| Surface map | A 1024 × 512 PNG of the surface colours before lighting |
| Height map | A 1024 × 512 grayscale PNG of relative elevation, with higher ground in lighter shades |
| Planet JSON | Editable settings and route for Studio, the CLI or the API |

For [WebM export](video.md), use HTTPS or localhost with a compatible
WebCodecs encoder. If Opus is unavailable, try **Silent** in Flight settings.
Muting playback only changes the preview. WebGL 2 and the software renderer
share terrain and camera coordinates. Shading and frame rate vary by device.

## Project format

The [Orbit API](api.md#orbit-projects) and CLI accept a UTF-8 JSON object up
to 16 KiB. Omit any top-level field to use its default. Unknown and duplicate
fields are rejected.

| Field | Default | Accepted values |
| --- | --- | --- |
| `version` | 1 | Integer 1 |
| `seed` | `Aurelia` | 1–64 printable characters, with some non-whitespace |
| `biome` | `ocean` | `ocean`, `forest`, `desert`, `ice`, `volcanic` |
| `sea`, `clouds`, `atmosphere` | 55, 48, 65 | Integers from 0 to 100 |
| `light` | −48 | Sun angle in whole degrees from −180 to 180. Negative angles light the globe from the left |
| `tilt` | −18 | Whole degrees from −45 to 45. Positive rotates clockwise |
| `rings` | `true` | Boolean |
| `view` | 20° E, 18° N, 1× | Opening camera |
| `waypoints` | [Aurelia's route](../examples/aurelia.json) | 2–8 named cameras in flight order |
| `seconds` | 4 | Integer from 2 to 6 per leg. Total duration is `seconds × waypoint count`, up to 48 seconds |
| `score` | `ambient` | `ambient`, `pulse`, `silent` |

A camera requires `lon` (−180 to 180, east positive) and `lat` (−90 to 90,
north positive) in degrees. Optional `zoom` ranges from 0.5 to 4 and defaults
to 1. All three accept fractions. Each waypoint also needs a nonblank
`name` of up to 32 printable characters. Playback starts at the first
waypoint even if the opening camera is elsewhere.

Python callers can [validate and compile](../src/starweave/orbit.py) a
project in memory. This six-second route crosses the date line twice.

```python
from starweave import normalize_orbit, render_orbit

project = normalize_orbit({
    "seed": "Passage",
    "seconds": 3,
    "waypoints": [
        {"name": "Rise", "lon": 160, "lat": 15},
        {"name": "Set", "lon": -155, "lat": -25, "zoom": 1.8},
    ],
})
html = render_orbit(project)
```

See [Orbit rendering](architecture.md#orbit-rendering) for the terrain,
projection and flight interpolation algorithms.
