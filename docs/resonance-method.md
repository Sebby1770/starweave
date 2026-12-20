# From orbital periods to a light curve

How much of TRAPPIST-1's rhythm could you recover from brightness alone?
In [Voyager](voyager.md), open the **System** view for TRAPPIST-1 e and
choose **Simulate transits**. Include all seven planets for **40 days at
200 parts per million (ppm) of noise**. The model generates 5,761 samples
and 69 transit centres. Run [Survey](survey-method.md) on the timestamps
and fluxes, mask its strongest candidate, then search again.

| Search | Closest planet | Injected period (days) | Recovered period (days) | Supporting cycles |
| --- | --- | ---: | ---: | ---: |
| All samples | TRAPPIST-1 b | 1.510826 | 1.510859 | 27 |
| First candidate masked | TRAPPIST-1 c | 2.421937 | 2.422086 | 16 |

Only the search settings and two numeric series reach the solver. The
catalogue supplies the injected periods for comparison afterwards. Masking
can also erase portions of other transits, and long periods may produce too
few dips for Survey to flag a candidate. These results describe a **synthetic
experiment**. The simulation cannot predict when a real transit will occur.

## Which planets can play?

The [model](../src/starweave/static/resonance-model.js) groups planets by
host using [Voyager's offline snapshot](voyager-data.md). Of 6,460 mapped
planets, 6,102 have a positive period. There are 4,510 hosts with at least
one period and 1,058 with at least two. Planets with missing periods remain
listed at the end of the system.

For a period `P` in days and starting phase `φ` in cycles, a planet crosses
the front of the star at `t = (k − φ) P` for integer `k`. Day zero and the
starting phases are illustrative. The display, audio and light curve share
these times. Consecutive playback windows include their start and exclude
their end, so a boundary crossing sounds once. One request can return up
to 20,000 crossings. The [instrument](../src/starweave/static/resonance-audio.js)
assigns pitches from a D major pentatonic scale in period order. Orbital
period controls how often a note repeats.

For adjacent periods, divide the longer by the shorter to obtain `q`.
Try fractions `n/d` with `1 ≤ d ≤ 8` and `d ≤ n ≤ 12`. Choose the smallest
absolute value of the signed fractional error `q / (n/d) − 1`, preferring
the smaller denominator in a tie. For TRAPPIST-1 c and b, the ratio is
about 1.603055, or 0.191% above 8/5. This comparison always has a closest
fraction, even for widely separated periods. The **Period ratios** panel
shows fractions only for absolute errors up to 3%. Proximity alone cannot
establish dynamical resonance. The simulation omits planet–planet gravity.

## Which planets can dim the star?

Use the [archive's units](https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html)
and choose one stellar mass, radius and temperature per host. Each property
takes its first positive value in increasing period order because published
values sometimes differ between planets. Temperature is optional. Following
[Kepler's third law](https://science.nasa.gov/solar-system/orbits-and-keplers-laws/),
the model neglects planet mass and derives a circular orbital radius in AU
as `a = (M★ (P / 365.25)²)^(1/3)`, with stellar mass in solar units. This
keeps each orbit consistent with its period and the shared star.

An eligible planet needs a period, stellar mass and both radii. Its disk
must be smaller than the star and the orbit must clear the stellar surface.
That leaves **6,015 planets around 4,464 hosts**, including 1,040 hosts
with at least two eligible planets. The model assumes that all selected
orbits are edge-on, including for planets discovered by other methods.

Let `A` be the orbital radius and `r` the planet radius, both in stellar
radii. As in [Orrery](orrery.md), one AU is 149,597,870.7 km, the solar
radius is 695,700 km and Earth's radius is 6,371 km. For an opaque planet
crossing the centre of a uniformly bright star, geometry gives

```text
projected position      x = A sin(2π(t / P + φ))
first-to-last contact   duration = (P / π) asin((1 + r) / A)
maximum fractional loss depth = r²
```

Only front-side crossings block light. A single transit uses Orrery's
circle overlap calculation. During simultaneous transits, all projected
centres lie on one diameter. Split it at the disk edges and arc intersections.
Within each interval, integrate the tallest planetary arc clipped to the
star, including its reflection below the diameter. Dividing the covered
area by π gives the fractional loss. Shared areas count once.

## Sampling and repeatability

The model accepts 2 to 365 days, samples both endpoints and divides the
span into `min(19999, ceil(144 × days))` equal intervals. This gives a
10-minute cadence for a 40-day run. Longer runs can reach the 20,000-point
limit and miss short events. The crossing count uses centre times in
`[0, span)`, independent of whether any samples caught a dip.

The star has a baseline flux of one. The noise setting (0 to 10,000 ppm)
specifies the standard deviation of additive Gaussian noise. A generator
seeded by host name and a Box–Muller transform reproduce the same noise
when toggling planets at fixed cadence. The minimum flux is 10⁻¹².
There is no limb darkening, exposure averaging, stellar variability or
instrument model.

Run `node tests/browser/resonance-model.js` from the checkout to reproduce
the table. The [checks](../tests/browser/resonance-model.js) also exercise
every mapped host, compare contact times with Orrery and verify overlapping
disks against the area of a circular lens.

## How many observations do we need?

Run `node scripts/validate_resonance.mjs` to repeat this experiment with
the same seven planets at four observing spans and three noise levels.
The script makes one blind search. If the strongest candidate passes the
threshold, it masks that candidate and searches the remaining samples.
The letter in parentheses identifies the closest simulated input within
1% of the fitted period.

Days | Noise (ppm) | Samples | First period (d) | After masking (d)
---: | ---: | ---: | ---: | ---:
10 | 200 | 1441 | 1.51065 (b) | 2.42241 (c)
10 | 3000 | 1441 | 2.42204 (c) | 1.51065 (b)
10 | 10000 | 1441 | below threshold | —
20 | 200 | 2881 | 1.51086 (b) | 2.42204 (c)
20 | 3000 | 2881 | 1.51068 (b) | 2.42204 (c)
20 | 10000 | 2881 | below threshold | —
40 | 200 | 5761 | 1.51086 (b) | 2.42209 (c)
40 | 3000 | 5761 | 1.51082 (b) | 2.42195 (c)
40 | 10000 | 5761 | below threshold | —
80 | 200 | 11521 | 1.51085 (b) | 2.42193 (c)
80 | 3000 | 11521 | 1.51082 (b) | 2.42202 (c)
80 | 10000 | 11521 | 1.51072 (b) | 2.42168 (c)

At 10 days the first two candidates swap order when noise rises from 200
to 3,000 ppm. At 10,000 ppm the first three spans fall below the threshold
and the 80-day span recovers both signals. This run uses a single seeded
noise sequence and fixed phases. It illustrates the value of observing
more crossings. Estimating a detection probability would require many
independent trials.
