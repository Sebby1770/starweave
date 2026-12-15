# Orrery

Build a planetary system, follow a planet around its star and measure how
much light it blocks as it passes in front. Run `starweave studio --open`
and choose **Orrery**, or [open it directly](http://127.0.0.1:8741/#orrery)
on the default port.

## Turn a near miss into a transit

1. Start with [Solara](../examples/solara.json). If Studio opens a saved
   draft, download **System JSON** first. Choose **System settings**, enter
   `Solara` and choose **Generate new system from seed**.
2. Select **Aurelia** and switch to **Transit**. At closest approach it blocks
   about 483 parts per million (ppm) of the star's light. Drag the light curve
   to see the planet enter and leave the stellar disk. **Next pass** advances
   to the following conjunction.
3. Select **Saffron**. Its orbit is tilted 0.58° from edge-on and the planet
   misses the star. The light curve stays flat.
4. Choose **Edit planet**, change **Tilt from edge-on** to `0` and choose
   **Save planet**. Saffron now crosses the centre. Its 2.8 Earth radii produce
   a depth of 657.49 ppm. **Undo** restores the original orbit.

**Impact** is the smallest projected distance between the two centres in
units of the star's radius. A transit occurs when the impact is less than
`1 + planet radius / stellar radius`, with both radii in the same units.
**Duration** runs from first to last contact. The chart shows a dip below
zero. Depth and the CSV column `drop_ppm` report the positive amount lost.

## Estimate a radius from noisy data

With Solara at day zero, select **Cinder** and choose **Transit → Measure**.
At 25 ppm noise, the fitted planet radius is close to the actual 0.85 Earth
radii. Raise the noise to 650 ppm and the same passage yields **No clear
detection**.

Orrery adds repeatable Gaussian noise to 501 simulated observations.
Choose a standard deviation of 25, 150, 650 or 1,500 ppm. A least-squares
fit varies the planet radius while holding the orbit, stellar radius and baseline
brightness fixed. Detection requires a χ² improvement of at least 25 over
a flat light curve. This simulation threshold has no calibrated statistical
significance.

**Samples CSV** includes the observations and fitted flux. With no detection,
the model stays at 1. **Export → Light curve CSV** always gives the ideal
signal.

## Explore and edit

In **System**, click a planet or its label, or focus the map and use the
left and right arrow keys. Press **Space** to play or pause. The speed menu
sets simulated days per second. The slider spans one orbit of the selected
planet. Drag to change perspective, scroll or pinch to zoom and Shift-drag
to pan. Dragging also pans when zoomed in.

**Diagram** spreads the orbits apart for legibility. Switch to **Linear AU**
for proportional orbital distances. Both views enlarge the bodies. Moving
the camera leaves the transit observer fixed.

Use **Add planet** and **Edit planet** to change the system. Under
**System settings**, **Save settings** keeps the planets.
**Generate new system from seed** replaces them and resets the clock.
**Explore in Orbit** opens the planet in [Orbit](orbit.md) using its name
as the terrain seed, with its biome and ring setting.

## Save and share

Studio keeps a local draft in this browser. **Copy system link** puts the
project, including the selected planet and day, in the URL fragment. Anyone
with the link can read it. A localhost link needs Studio running at that
address. Use **Export** to take the project to another device.

| Export | Contents |
| --- | --- |
| Interactive system | One offline HTML file with playback, navigation and transit charts. Open it in a browser with JavaScript enabled |
| System JSON | Editable star, planets, selection and day. Reopen with **Open** |
| Light curve CSV | 501 samples around the selected planet's next foreground passage |
| System portrait | 3840 × 2160 PNG of the current system or transit view |
| Simulation video | Silent 10-second WebM at 1280 × 720 and 24 fps. Covers one orbit of the selected planet in System or one passage in Transit |

Video requires a [compatible WebCodecs encoder](video.md) on localhost or
HTTPS. Keep the JSON to resume editing. Camera position and chart cursor
are local viewing controls.

## Command line and Python

From a checkout with Starweave installed, compare the third and fourth
planets, save a curve and publish a new system.

```sh
starweave orrery --project examples/solara.json --planet 3 --check
starweave orrery --project examples/solara.json --planet 4 --check
starweave orrery --project examples/solara.json --planet 3 --day 0 --out aurelia.csv
starweave orrery "Southern Cross" --out southern.json
starweave orrery --project southern.json --out southern.html
```

The CLI counts planets from **1**. JSON and Python count from **0**.
The following samples the same passage as the third command.

```python
from starweave import normalize_system
from starweave.orrery import event, transit

system = normalize_system({"seed": "Solara", "selected": 2, "day": 0})
planet = system["planets"][system["selected"]]
passage = event(system, planet, system["day"])
sample = transit(system, planet, passage["mid"])
print(passage["mid"], sample["flux"], passage["depth"] * 1e6)
```

`event` returns the next closest approach on the observer's side at or
after the requested day. For a miss, `transits` is false, `start` and `end`
are `None`, and `depth` is zero. Use `period(system, planet)` for orbital
days and `state(system, planet, day)` for 3D position and distance in AU,
velocity and speed in km/s. See the [Studio API](api.md#orrery-projects)
for the CSV columns and HTTP requests.

## Project format

The CLI and Studio accept up to 16 KiB of UTF-8 JSON. Omit any top-level
field to use its default. A seed alone generates six planets. `Solara` uses
the built-in example. A complete planet list preserves edits and order.
Use numbers for numeric fields. Unknown fields and duplicate JSON keys
are rejected.

| System field | Meaning and range |
| --- | --- |
| `version` | Integer 1 |
| `seed` | 1–40 printable characters, including some non-whitespace. Default `Solara` |
| `mass`, `radius` | Stellar mass in solar masses and radius in solar radii, each 0.5–2 |
| `star` | Colour, one of `gold`, `red`, `white`, `blue` |
| `day` | Simulation day from −1,000,000 to 1,000,000. Fractions allowed. Default 0 |
| `selected` | Zero-based integer index. Defaults to the third planet or the second in a two-planet system |
| `planets` | Array of 2–8 planets. Each needs all the fields below |

| Planet field | Meaning and range |
| --- | --- |
| `name` | 1–22 printable characters with some non-whitespace. Names must be unique ignoring case and surrounding spaces |
| `biome` | `ocean`, `forest`, `desert`, `ice` or `volcanic` |
| `rings` | Boolean |
| `radius` | 0.2–16 Earth radii |
| `axis` | Semi-major axis in astronomical units (AU), 0.05–10 |
| `eccentricity` | 0–0.5, with 0 a circle |
| `periapsis` | Direction of closest approach to the star, 0–360° from +X in the orbital plane |
| `phase` | Mean anomaly at day zero, 0–360°. It advances uniformly even on an ellipse |
| `inclination` | Tilt from edge-on about the X axis, −10° to 10° |

## Model limits

The [orbital model](architecture.md#orrery-dynamics) treats each planet as
a test particle around a fixed star. Edited orbits may cross. The simulation
ignores collisions and gravitational interactions between planets. The light
curve models one opaque planet against a uniformly bright stellar disk.
Rings, atmospheric effects, limb darkening and simultaneous transits do
not contribute to the signal.
