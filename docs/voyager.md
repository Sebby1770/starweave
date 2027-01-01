# Voyager

[Download Voyager](../examples/voyager.zip?raw=1), unzip it and open **Voyager.html**.
The map, all measurements and the typeface are inside that file. You can
also use [Voyager in Studio](http://127.0.0.1:8741/#voyager) to continue
a search in Survey or make a fictional world in Orbit.

## Measure an atmospheric feature

Choose [Prism](prism.md) to explore four JWST transmission spectra.
Select **Overlay** to compare two WASP-39 b transits or **Compare
spectra** to repeat a measurement on HIP 67522 b and LHS 475 b.
Select any of the three planets on the map and choose **Explore in Prism**
to open its spectrum.

## Measure an orbit

Choose [Doppler](doppler.md) to fit real stellar velocities. Start with
51 Peg and select **Test predictions**. Switch to GJ 876 and choose
**Compare fits** to see how a second signal changes the forecast. You
can also select 51 Peg b, GJ 876 b or HD 3651 b on the map and choose
**Measure in Doppler**.

## Compare seven planets

![Voyager with TRAPPIST-1 e selected on a map of 329 nearby host stars](voyager.png)

The view opens on TRAPPIST-1 e. Its host is about 40.54 light-years from
the Sun. The seven letter buttons select planets around that star, ordered
by orbital period. Choose **Compare** to see them beside Earth. Disk
diameters use the catalog radii. The large portrait is a seeded illustration.
The colors, oceans, clouds and terrain are imaginary.

Drag to rotate, scroll or pinch to zoom, and select any star to inspect a
planet. The map also accepts arrow keys, **+**, **−** and **Home**.
**Catalog** gives a keyboard-accessible list. Select a column to sort,
then select a planet to locate it on the map. The arrows beside a portrait
step through the current selection in order of distance.

- **Find planet** or **/** searches all mapped planets and their hosts.
  Try `Proxima Centauri b`, `Kepler-1` or `Kepler-90`. Search accepts some
  common alternative names. It widens the filters to reveal a match.
- The counter distinguishes planets from host stars. Positions come from
  right ascension, declination and distance. The rings are circles in the
  equatorial plane. A star can appear inside a ring even if it lies farther
  away in three dimensions. Color indicates approximate host temperature.
  Gray means the catalog lacks that value. The diffuse background is decorative.
- The timeline shows cumulative discoveries through the selected year.
  Each bar counts just that year's additions inside the current distance,
  discovery method and radius filters. Move back to 1995 within 100
  light-years. The only match is 51 Peg b. Press **Play** to see the
  other nearby discoveries appear.

## Listen to orbits

Select **System** to [play the planets](resonance.md). Each track marks
when its planet reaches the front of its illustrative circular orbit.
Choose **Simulate transits** to test whether the same periods can be
recovered from a noisy synthetic light curve. You can export the unmasked
samples as CSV, save a still, hear the mix as a WAV or make a WebM clip.

## Change an orbit

Choose [Gravity](gravity.md) to vary the mass or initial speed of one
planet and measure another planet’s response. **Experiments → Tug on a
neighbor** changes TRAPPIST-1 c and tracks b. Compare the two paths,
scan 81 combinations, or save a snapshot to [verify in Python](gravity-verification.md).
The simulator uses the masses and periods in the catalog and illustrative
starting positions. Some planets lack the measurements it needs.

## Plan a trip

Open **Route → Near the Sun** on a fresh map. The five-stop sample starts
at the Sun and covers 215.65 light-years. **Optimize** visits the same
five stars in 147.42 light-years. Both paths end at LHS 1140 in this
example, though the algorithm may choose a different last stop.

| Optimized destination | Leg in light-years | Total in light-years |
| --- | ---: | ---: |
| 55 Cnc e | 41.05 | 41.05 |
| Proxima Cen b | 42.85 | 83.89 |
| GJ 876 d | 16.00 | 99.89 |
| TRAPPIST-1 e | 25.65 | 125.54 |
| LHS 1140 b | 21.88 | 147.42 |

**Show route** frames all stops. **Play tour** turns and zooms the camera
toward each destination. The tour uses fixed star positions, straight
segments and equal viewing time at each stop. It ignores star motion,
spacecraft dynamics and travel time. See the [routing algorithm](architecture.md#voyager)
for details.

Choose **Clear route**, then **Add stop** on any planet. Pick up to eight
different stars. A second planet at a star already on the route can replace
its representative planet. Use the arrows in **Route** to reorder stops.
**Compare** includes your stops alongside the selected planet and its siblings,
up to nine distinct planets plus Earth. Filters can hide a route, but its
stops stay on the list until removed.

## Explore discovery methods

![A period–radius diagram of 6,055 planets with Kepler-6 b selected](population.png)

Set **All distances**, open **Plot** and choose **Radius**. Both axes
are logarithmic. Of 6,460 mapped planets, 6,055 have positive values for
both period and radius. Select any point to see its details. Switch between
**Transit** and **Radial Velocity**. What happens to the cluster of short
periods near the upper left?

Read the [snapshot notes](voyager-data.md) before interpreting patterns.
Survey coverage, detection techniques and derived values all influence the
plot. Some radii come from mass estimates and vice versa. The mass axis
includes minimum masses. Direct imaging can supply effective temperatures
and projected separations. A dash means there is no usable positive value.
The archive rounds some small fluxes to zero. One-sided limits are excluded.

## Go from a point to an observation

In Studio, open [Kepler-6 b on the plot](http://127.0.0.1:8741/#voyager?within=27724&planet=Kepler-6+b&view=plot).
Choose **Test in Survey**. The search receives the star's Quarter 1
brightness samples without the catalog period. Compare the recovered period
to the displayed reference. Repeat with TrES-2 b, also called Kepler-1 b.
These are the two [observed light curves](survey-data.md) bundled with
Starweave. Survey uses Kepler-specific reference values that can differ
slightly from the composite catalog.

**Imagine in Orbit** uses the planet name as a seed. The editor chooses a
starting palette based on reported temperature. Both this world and the
Voyager portrait are artistic interpretations. They use different renderers.

## Take the data with you

**Export** saves the map or plot canvas as PNG, the filtered planets as CSV,
or the route as a CSV in visit order. The filtered CSV includes planets with
missing plot values. It uses distance order regardless of table sorting.
In a hosted viewer **Share this selection** copies a URL containing the
filters, view, planet and route. A local Studio link requires a running
server at that address. Opening a file from disk keeps the data and controls
offline and omits server-dependent actions. Reloading resets unsaved edits.

[Run a query in Python or the CLI](voyager-cli.md) ·
[Rebuild the NASA snapshot offline](voyager-data.md#verify-or-refresh-the-snapshot)
