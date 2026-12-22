# Check a Gravity snapshot in Python

In Voyager, open **Gravity**, pause at a point on the timeline and choose
**Export → Gravity snapshot JSON**. Run the following command in the
directory containing the download.

```sh
starweave voyager --verify-gravity gravity-snapshot.json
```

To try it from a source checkout, use the [included snapshot](../examples/gravity.json).

```sh
PYTHONPATH=src python3 -m starweave voyager --verify-gravity examples/gravity.json
```

This example increases TRAPPIST-1 e's initial tangential speed by 3%.
It compares both systems after 32 orbits of the innermost planet, or
48.346432 simulated days. The command reads the file and prints a result.

```text
Consistent Gravity snapshot · TRAPPIST-1 · day 48.346432 · both states checked with RK4 · maximum scaled error 3.88e-06 (limit 3.2e-05)
```

## What the check measures

The [viewer](../src/starweave/static/gravity-engine.js) advances the star
and planets with a fourth-order symplectic integrator. The
[Python checker](../src/starweave/gravity_check.py) reconstructs the
initial conditions using the bundled [catalog](voyager-data.md) and
independently advances the same equations with classical fourth-order
Runge–Kutta (RK4). It uses the [same time-step rule](gravity-method.md)
for both runs. Each RK4 step evaluates the pairwise accelerations four
times, checking the dynamical and crossing times at every stage.

For each planet, the checker measures the distance between the reported
and recomputed positions relative to the host star. It divides this
difference by the planet's original circular radius. The velocity check
uses the original circular speed in the same way. The checker also
compares the star's motion about the center of mass. For the star,
each scale is the sum of the planets' mass-weighted scales divided by
the total system mass, using each run's own masses.

The reported error is the largest of these dimensionless differences
across both runs. The acceptance threshold is `1e-10 + 1e-6 × elapsed laps`.
It allows a small initial rounding difference and growing phase error.
It is an engineering tolerance for comparing two solvers. The
[tests](../tests/test_gravity_check.py) also compare Python with an
analytic two-body solution for 51 Peg b, including a run with twice its
mass and a 30% reduction in starting speed.

## Reproduce the five experiments

Choose each preset, move to the final available sample, export a fresh
snapshot and run the check above. The following measurements use the
bundled catalog. Small rounding differences are possible.

| Planet changed | Speed change | Mass factor | Elapsed days | Maximum scaled error |
| --- | ---: | ---: | ---: | ---: |
| TRAPPIST-1 e | +3% | 1 | 48.346432 | 3.88 × 10⁻⁶ |
| TRAPPIST-1 c | 0% | 30 | 96.692864 | 7.49 × 10⁻⁶ |
| HD 82943 b | 0% | 5 | 7,042.496 | 6.25 × 10⁻⁶ |
| Kepler-36 b | 0% | 40 | 39.871219 | 9.57 × 10⁻⁷ |
| 51 Peg b | +44% | 1 | 25.38478 | 7.64 × 10⁻⁷ |

The Kepler-36 run ends early at sample 92. The two solvers agree on that
last retained state. What happens during the subsequent close approach
remains unresolved.

## Interpreting the result

- **Consistent** means both state vectors agree within tolerance at this
  sample. Earlier and later states, long-term stability and the accuracy
  of the underlying catalog measurements remain separate questions.
  The simulated starting phases are illustrative.
- **Catalog or format error** means the file is incomplete, malformed or
  incompatible with the installed snapshot. Use the same Starweave
  version that exported the report.
- **Close encounter** means the independent solver could not resolve
  the motion with its fixed time step.
- **Disagreement** can reflect altered data or numerical divergence over
  long runs and close approaches. Export an earlier sample and compare
  again. The command exits with status 2 on failure.

## Snapshot format

A version 1 report is a UTF-8 JSON object of at most 64 KiB. It contains
`version`, `input`, `sample`, `day`, `baseline` and `experiment`.
The checker rejects duplicate, missing or extra fields.

- `input` contains the host name `host`, stellar mass `starMass` in
  solar units, ordered `bodies` and experiment settings. The names,
  masses, periods, order and phases must match the installed release.
  Each planet has exactly `name`, `mass` in Earth masses, `period`
  in days and `phase` in cycles.
- `target` is a zero-based index into `input.bodies`. The multiplier
  `massFactor` ranges from 0.1 to 100. The tangential speed change
  `kick` ranges from −30 to +50 percent. The requested duration `laps`
  is an integer from 1 to 160.
- `sample` counts intervals from zero. Each interval is 1/32 of the
  shortest included period. `day` is the corresponding elapsed time.
- `baseline.state` and `experiment.state` hold flat arrays of
  `[x, y, vx, vy]` for the star followed by every included planet.
  Each system uses its own center of mass as origin. Positions are in
  AU and velocities in AU per day.
