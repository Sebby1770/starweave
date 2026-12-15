// Run with node tests/browser/orrery-math.js. Uses the checkout's Python
// package unless VERIFY_PYTHON selects an interpreter with the wheel installed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dynamics } from '../../src/starweave/static/orrery-math.js'

const { period, state, transit, event } = dynamics
const tau = 2 * Math.PI
const AU = 149597870.7
const sunAU = 695700 / AU
const year = 365.25
const earthSpeed = (tau * AU) / (year * 86400)
const sun = { mass: 1, radius: 1 }
const earth = { radius: 1, axis: 1, eccentricity: 0, periapsis: 0, phase: 0, inclination: 0 }

function near(value, target, tolerance = 1e-11) {
  assert.ok(
    Number.isFinite(value) && Math.abs(value - target) <= tolerance,
    value + ' expected near ' + target,
  )
}

// A circular orbit has an analytic transit and a matching alignment on
// the far side of the star, where there should be no loss of light.
assert.equal(period(sun, earth), year)
assert.equal(period({ mass: 2 }, { axis: 2 }), 2 * year)
const first = event(sun, earth, 0)
const ratio = 6371 / 695700
const half = (Math.asin(sunAU * (1 + ratio)) * year) / tau
near(first.mid, year / 4)
near(first.start, year / 4 - half)
near(first.end, year / 4 + half)
near(first.depth, ratio ** 2)
assert.equal(first.impact, 0)
const behind = transit(sun, earth, -year / 4)
near(behind.x, 0)
assert.equal(behind.front, false)
assert.equal(behind.flux, 1)
for (const periapsis of [0, 360]) {
  const alias = { ...earth, phase: 90, periapsis }
  for (const day of [-2 * year, 0, year, 22 * year]) {
    assert.equal(event(sun, alias, day).mid, day)
    near(event(sun, alias, day + 1e-8).mid, day + year)
  }
}

// E = π/2 has a known mean anomaly M = E - e. This distinguishes phase
// specified as mean anomaly from true anomaly or eccentric anomaly.
const ellipse = { ...earth, eccentricity: 0.5, phase: ((Math.PI / 2 - 0.5) * 360) / tau }
const point = state(sun, ellipse, 0)
near(point.x, -0.5)
near(point.y, Math.sqrt(0.75))
near(point.vx, -earthSpeed)
near(point.vy, 0)
const tilted = { ...ellipse, phase: 0, periapsis: 90, inclination: -10 }
const periapsis = state(sun, tilted, 0)
near(periapsis.y, 0.5 * Math.cos(tau / 36))
near(periapsis.z, -0.5 * Math.sin(tau / 36))
near(periapsis.vx, -Math.sqrt(3) * earthSpeed)
near(state(sun, tilted, year / 2).speed, earthSpeed / Math.sqrt(3))

// Tune the circular inclination to sweep the limb. The largest allowed
// planet against the smallest star makes partial overlap easy to measure.
const dwarf = { mass: 0.5, radius: 0.5 }
const giant = { ...earth, radius: 16, axis: 0.05, phase: 90 }
const r = (16 * 6371) / (0.5 * 695700)
const limb = 1 + r
const orbitalRadius = giant.axis / (sunAU * dwarf.radius)
let last = Infinity
for (const impact of [1 - r, 1 - r / 2, 1, 1 + r / 2, limb - 1e-10, limb, limb + 1e-10]) {
  const body = { ...giant, inclination: (Math.asin(impact / orbitalRadius) * 360) / tau }
  const result = event(dwarf, body, 0)
  near(result.impact, impact)
  assert.equal(result.transits, impact < limb)
  assert.ok(result.depth <= last)
  last = result.depth
  if (impact === 1 - r) near(result.depth, r * r)
  if (impact === 1) {
    // Independent circle intersection area for one center on the other's rim.
    const area =
      Math.acos(1 - (r * r) / 2) + r * r * Math.acos(r / 2) - (r * Math.sqrt(4 - r * r)) / 2
    near(result.depth, area / Math.PI)
  }
  if (result.transits) {
    assert.ok(result.depth > 0)
    const angle = Math.asin(
      Math.sqrt((limb ** 2 - impact ** 2) / (orbitalRadius ** 2 - impact ** 2)),
    )
    near(result.end - result.start, (2 * angle * period(dwarf, body)) / tau, 1e-10)
  }
}

// Closest approach is shifted from x=0. Ingress and egress are asymmetric.
const bright = { mass: 2, radius: 2 }
const fast = { ...giant, phase: 25, periapsis: 34, eccentricity: 0.5, inclination: 10 }
const dt = 1e-6
const before = state(bright, fast, -dt)
const after = state(bright, fast, dt)
const current = state(bright, fast, 0)
for (const axis of ['x', 'y', 'z']) {
  const derivative = ((after[axis] - before[axis]) * AU) / (2 * dt * 86400)
  near(current['v' + axis], derivative, 1e-7)
}
const passage = event(bright, fast, 0)
assert.ok(Math.abs(transit(bright, fast, passage.mid).x) > 0.03)
assert.ok(Math.abs(passage.mid - passage.start - (passage.end - passage.mid)) > 0.0003)

function checkOrbit(star, body, day) {
  const days = period(star, body)
  const { x, y, z, vx, vy, vz, distance, speed } = state(star, body, day)
  near(distance, Math.hypot(x, y, z))
  near(speed, Math.hypot(vx, vy, vz))
  // Vis-viva and angular momentum must hold at all phases and rotations.
  near(speed, earthSpeed * Math.sqrt(star.mass * (2 / distance - 1 / body.axis)))
  const angular = Math.hypot(y * vz - z * vy, z * vx - x * vz, x * vy - y * vx)
  near(angular, earthSpeed * Math.sqrt(star.mass * body.axis * (1 - body.eccentricity ** 2)))

  const result = event(star, body, day)
  const { mid, impact, start, end, depth, transits } = result
  assert.ok(mid >= day && mid < day + days)
  assert.equal(event(star, body, mid).mid, mid)
  near(event(star, body, mid + 1e-7).mid, mid + days, 1e-9)
  const closest = state(star, body, mid)
  near(closest.x * closest.vx + closest.z * closest.vz, 0, 1e-8)
  const view = transit(star, body, mid)
  assert.equal(view.front, true)
  near(impact, Math.hypot(view.x, view.z), 1e-8)
  near(depth, 1 - view.flux)
  assert.equal(transits, impact < 1 + view.ratio)
  if (transits) {
    assert.ok(start < mid && mid < end && depth > 0)
    for (const t of [start, end]) {
      const edge = transit(star, body, t)
      assert.equal(edge.front, true)
      near(Math.hypot(edge.x, edge.z), 1 + view.ratio, 1e-8)
    }
  } else {
    assert.equal(start, null)
    assert.equal(end, null)
    assert.equal(depth, 0)
  }
}

const cases = [
  [sun, earth, 0],
  [bright, fast, 0],
  [sun, tilted, -year / 2],
  [bright, fast, 1_000_000],
  [dwarf, { ...fast, inclination: 0 }, -1_000_000],
  [dwarf, { ...giant, inclination: (Math.asin(1 / orbitalRadius) * 360) / tau }, 0],
]
for (const star of [dwarf, bright]) {
  for (const axis of [0.05, 0.47, 10]) {
    for (const inclination of [-10, -0.01, 0, 0.15, 10]) {
      for (const periapsis of [0, 87, 270, 358]) {
        const body = {
          ...earth,
          axis,
          radius: axis === 10 ? 0.2 : 16,
          phase: 18,
          periapsis,
          inclination,
          eccentricity: 0.5,
        }
        cases.push([star, body, inclination < 0 ? -12345.5 : 8765.25])
      }
    }
  }
}
for (const args of cases) checkOrbit(...args)

// The interactive clock and CLI should agree without sharing implementation.
// Batch the test vectors so a complete comparison needs one Python process.
const python = process.env.VERIFY_PYTHON
const reference = JSON.parse(
  execFileSync(
    python || 'python3',
    [
      '-c',
      `
import json, sys
from starweave import orrery

print(json.dumps([
    [orrery.period(star, body), orrery.state(star, body, day),
     orrery.transit(star, body, day), orrery.event(star, body, day)]
    for star, body, day in json.load(sys.stdin)
]))
`,
    ],
    {
      input: JSON.stringify(cases),
      encoding: 'utf8',
      env: python
        ? process.env
        : { ...process.env, PYTHONPATH: fileURLToPath(new URL('../../src/', import.meta.url)) },
    },
  ),
)
for (const [i, args] of cases.entries()) {
  const [days, ...expected] = reference[i]
  near(period(...args), days, 1e-10)
  for (const [j, compute] of [state, transit, event].entries()) {
    const actual = compute(...args)
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected[j]).sort())
    for (const [key, value] of Object.entries(expected[j])) {
      if (typeof value === 'number')
        near(actual[key], value, ['flux', 'depth'].includes(key) ? 1e-12 : 1e-8)
      else assert.equal(actual[key], value)
    }
  }
}
console.log(
  'Orrery passed analytic, grazing, and Python parity checks for ' + cases.length + ' orbits.',
)
