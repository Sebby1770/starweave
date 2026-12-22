# What happens if a planet starts 3% faster?

Choose TRAPPIST-1 e in Voyager’s **Gravity** view. Give it **+3%**
tangential speed, leave its mass unchanged, and follow the system for
**32 laps** of the fastest planet. After 48.346432 simulated days, the
two versions of e are about **7.42 million km apart** relative to their
respective stars. Both started at the same star-relative position.

The [engine](../src/starweave/static/gravity-engine.js) integrates the
moving star and every included planet twice. The baseline keeps the
initial conditions. The experiment changes the selected planet’s mass
and speed. All bodies respond to the changed forces. The positions are
illustrative, and the result describes this particular model.

## Initial conditions

[Voyager’s snapshot](voyager-data.md) contains **5,834 planets around
4,390 stars** with the period, planet mass and stellar mass needed here.
Of those stars, 1,001 have at least two usable planets. In 80 systems
some siblings lack required data. Masses can be estimates or lower
limits. The model uses one stellar mass per system, taking the first
positive value in period order.

The [System player](resonance-method.md) supplies fixed starting phases.
Every planet starts in the same plane and travels in the same direction.
We use days, astronomical units (AU) and solar masses, with one solar
mass equal to 332,946 Earth masses by convention. The model sets
`G = 4π² / 365.25²`. For a star of mass M, original planet mass m, period
P and phase φ, the starting circular two-body orbit follows
[Kepler’s third law](https://science.nasa.gov/solar-system/orbits-and-keplers-laws/).

```text
r = ((M + m) (P / 365.25)²)^(1/3)
θ = 2πφ
position = r (cos θ, sin θ)
velocity = (2πr / P) (−sin θ, cos θ)
```

The experiment multiplies m **after** computing the initial orbit. A speed
change of k percent multiplies the velocity by `1 + k / 100`. Each run
subtracts its own mass-weighted mean position and velocity from the full
system, including the star. This puts its centre of mass at rest at the
origin. The starting velocities are circular for isolated pairs. Other
planets can disturb them immediately.

## How one step works

Every pair contributes one gravitational force, applied in opposite
directions to the two bodies. For displacement vector d from body i to j,
body i gains acceleration `G mⱼ d / |d|³`. There is no force softening.
With up to nine bodies including the star this costs at most 36 pair
calculations per force evaluation.

A velocity-Verlet step of length s adds half a velocity change from
the current acceleration, moves each body by its updated velocity times
s, recomputes acceleration, and adds the second half of the velocity
change. A [fourth-order Yoshida composition](https://doi.org/10.1016/0375-9601%2890%2990092-3)
combines three such steps of lengths `wh`, `(1 − 2w)h`, `wh`, where
`w = 1 / (2 − ∛2)`. The middle step runs backwards. Each step reuses
the preceding force evaluation.

A lap lasts the shortest original period P₀. Both runs use the same
fixed step h, normally P₀ / 512, and record 32 samples per lap plus
the initial sample. An inward swing can need finer resolution. Estimate
the target’s closest-pass angular speed in its isolated two-body orbit
using its modified speed v and mass m′. For `u = r v² / (G (M + m′))`
below one, the starting point is the farthest point. The estimated ratio
of closest-pass angular speed to the original fastest mean motion is

```text
R = (1 + k / 100) ((2 − u) / u)² P₀ / P
```

For this inward swing, double the steps per lap while R exceeds
`1.2 × stepsPerLap / 512`, up to 4,096. Choose the step once before
either integration. The 20% margin and the cap are numerical choices.

## When a run stops

Every force evaluation checks that the step resolves both the pair’s
gravitational timescale and the time to cross its separation. For distance
d and relative speed v, including the intermediate velocities during a
step, we require both

```text
h √(G (mᵢ + mⱼ) / d³) ≤ 0.1
h v / d ≤ 0.1
```

If either run fails, both traces end at the last complete shared sample.
The engine records the end of the attempted step in `stop.day`. In the **Kepler-36 b**
experiment with **40× mass**, **0% speed change**, and **32 laps**, this
happens around day 40.061. The final retained sample is day 39.871.
These thresholds indicate insufficient resolution. They cannot establish
that a collision occurred. With an unsafe initial state only the starting
sample is retained and conservation changes have no elapsed interval.

Point masses can also move far away without triggering a stop. For
**51 Peg b** at **+44%** and **six laps**, the simulated planet reaches
about 20 times its original orbital radius. The model excludes physical
radii, tidal forces, relativistic effects and unlisted companions. A short
run cannot establish the long-term stability of an observed system.

## Reading a trajectory

The exported coordinates and velocities are barycentric. Orbital radius,
speed and the gap between the two paths are star-relative. The gap is
the distance between the two star-relative position vectors for the
same planet at the same time. Stellar speed is the magnitude of the
star’s barycentric velocity in the orbital plane. A telescope’s radial
velocity measurement would also depend on the line of sight.

For each run the engine monitors total kinetic plus pairwise potential
energy E and total angular momentum L perpendicular to the plane.
The signed changes are `(E − E₀) / |E₀|` and `(L − L₀) / |L₀|`. The
denominators have floors of 10⁻¹² times initial kinetic energy and
10⁻¹² times the sum of initial absolute angular contributions,
respectively. Near a parabolic orbit the initial energy can approach zero,
making relative error hard to interpret. The CSV reports energy change
in parts per million and angular momentum change as a fraction.

## Reproduce the checks

Run `node tests/browser/gravity-engine.js` from the checkout. The
[tests](../tests/browser/gravity-engine.js) compare an eight-year
Sun–Earth fixture with analytic positions, check conservation of centre
of mass and momentum, exercise close encounters, and complete one lap
for every usable host. Small energy drift alone does not guarantee
accurate positions.

A negligible tracer with a shorter period halves the step while keeping
the duration fixed. After eight years, the circular orbit’s position error
falls by about 16× per halving, consistent with fourth-order convergence.

| Steps per Earth orbit | Final position error (AU) |
| ---: | ---: |
| 512 | 1.056 × 10⁻⁶ |
| 1,024 | 6.598 × 10⁻⁸ |
| 2,048 | 4.123 × 10⁻⁹ |

The TRAPPIST-1 e experiment above took a median **16.6 ms** for 32 laps
and **80.9 ms** for 160 laps on an Apple M4 Pro with Node 24.14.1.
These are nine warm executions per setting, covering the two integrations
and sampled diagnostics. Worker startup, rendering and file export are
outside the measurement.
