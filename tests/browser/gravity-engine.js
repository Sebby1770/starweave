// Run with node tests/browser/gravity-engine.js. No network or browser needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gravityData } from '../../src/starweave/static/gravity-data.js'
import { simulateGravity } from '../../src/starweave/static/gravity-engine.js'
import { resonanceModel } from '../../src/starweave/static/resonance-model.js'
import { voyagerCatalog } from '../../src/starweave/static/voyager-catalog.js'

const source = new URL('../../src/starweave/static/voyager-data.json', import.meta.url)
const db = voyagerCatalog(JSON.parse(readFileSync(source, 'utf8')))
const { catalog } = gravityData(db, resonanceModel)
const fixture = (name, massFactor, kick, laps) => ({
  ...catalog(db.byName.get(name)),
  massFactor,
  kick,
  laps,
})
const max = (values) => Math.max(...values.map(Math.abs))
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' expected near ' + expected)
const earth = { name: 'Earth', period: 365.25, mass: 1, phase: 0 }
const earthRun = { starMass: 1, bodies: [earth], massFactor: 1, target: 0, kick: 0, laps: 8 }

for (const invalid of [
  { starMass: 0 },
  { starMass: Infinity },
  { target: 1 },
  { target: 0.5 },
  { massFactor: 0 },
  { massFactor: 101 },
  { kick: 51 },
  { kick: -31 },
  { kick: NaN },
  { laps: 0 },
  { laps: 161 },
  { laps: 1.5 },
  { bodies: [] },
  { bodies: Array(9).fill(earth) },
  { bodies: [null] },
  { bodies: [{ ...earth, period: null }] },
  { bodies: [{ ...earth, mass: -1 }] },
  { bodies: [{ ...earth, phase: NaN }] },
])
  assert.throws(() => simulateGravity({ ...earthRun, ...invalid }), RangeError)

// An independent analytic solution. With a signed eccentricity this same
// expression covers starts at both periapsis and apoapsis.
for (const [kick, steps] of [
  [-30, 4096],
  [-15, 2048],
  [-10, 1024],
  [0, 512],
  [3, 512],
  [20, 512],
]) {
  const s = simulateGravity({ ...earthRun, kick })
  assert.equal(s.stepsPerLap, steps)
  assert.equal(s.stop, null)
  assert.equal(s.count, 257)
  const ecc = (1 + kick / 100) ** 2 - 1
  const a = Math.cbrt(1 + 1 / 332946) / (1 - ecc)
  const n = ((2 * Math.PI) / earth.period) * (1 - ecc) ** 1.5
  const q = s.experiment.state
  for (let i = 0; i < s.count; i++) {
    const mean = i * s.dt * n
    let E = mean
    for (let j = 0; j < 10; j++) E += (mean - E + ecc * Math.sin(E)) / (1 - ecc * Math.cos(E))
    const x = a * (Math.cos(E) - ecc)
    const y = a * Math.sqrt(1 - ecc ** 2) * Math.sin(E)
    const k = 8 * i
    assert.ok(Math.hypot(q[k + 4] - q[k] - x, q[k + 5] - q[k + 1] - y) < 1.2e-6)
  }
  assert.ok(max(s.experiment.angular) < 1e-11)
  assert.ok(max(s.experiment.energy) < 1e-8)
}

// Double the integration rate without changing Earth's orbit appreciably:
// a negligible inner tracer sets the fastest period. A fourth-order method
// should reduce position error by a factor of about 16 at each refinement.
const errors = [1, 2, 4].map((factor) => {
  const bodies =
    factor === 1
      ? [earth]
      : [earth, { name: 'Tracer', period: earth.period / factor, mass: 1e-11, phase: 0.2 }]
  const s = simulateGravity({ ...earthRun, bodies, laps: factor * 8 })
  const q = s.baseline.state
  const k = q.length - 4 * (bodies.length + 1)
  return Math.hypot(q[k + 4] - q[k] - s.radii[0], q[k + 5] - q[k + 1])
})
near(errors[0] / errors[1], 16, 0.1)
near(errors[1] / errors[2], 16, 0.1)

// A parabolic kick has almost zero energy. The diagnostic must stay finite.
const parabolic = simulateGravity({ ...earthRun, kick: 100 * (Math.SQRT2 - 1) })
assert.ok(parabolic.experiment.energy.every(Number.isFinite))
const unchanged = simulateGravity(fixture('TRAPPIST-1 e', 1, 0, 32))
assert.deepEqual(unchanged.baseline, unchanged.experiment)

function distance(s, target) {
  const stride = s.baseline.state.length / s.count
  const star = (s.count - 1) * stride,
    planet = star + 4 * (target + 1)
  const delta = (q, k) => q[planet + k] - q[star + k]
  const gap = (k) => delta(s.experiment.state, k) - delta(s.baseline.state, k)
  return Math.hypot(gap(0), gap(1)) / s.radii[target]
}
const input = fixture('TRAPPIST-1 e', 1, 3, 32)
const original = structuredClone(input)
const timed = performance.now()
const demo = simulateGravity(input)
const duration = performance.now() - timed
assert.deepEqual(input, original)
assert.deepEqual(simulateGravity(input), demo)
assert.deepEqual(demo.baseline, unchanged.baseline)
assert.ok(max(demo.experiment.energy) < 2e-11)
assert.ok(max(demo.experiment.angular) < 1e-12)
near(distance(demo, input.target), 1.69454, 1e-5)

// Check the full trajectories for center-of-mass and momentum conservation
// after changing the target mass. A neighbor must actually feel the change.
const heavy = fixture('TRAPPIST-1 c', 30, 0, 64)
const altered = simulateGravity(heavy)
const masses = [
  heavy.starMass,
  ...heavy.bodies.map((p, i) => (p.mass / 332946) * (i === heavy.target ? 30 : 1)),
]
const q = altered.experiment.state
for (let k = 0; k < q.length; k += 4 * masses.length) {
  for (let c = 0; c < 4; c++) {
    const moment = masses.reduce((sum, m, i) => sum + m * q[k + 4 * i + c], 0)
    near(moment, 0, 1e-14)
  }
}
near(distance(altered, heavy.target), 0.61245, 1e-5)
assert.ok(distance(altered, 0) > 1e-3)
for (const [name, massFactor, kick, laps, expected] of [
  ['GJ 876 b', 1, 3, 32, 0.624],
  ['HD 82943 b', 5, 0, 32, 0.942],
  ['51 Peg b', 1, 44, 6, 20.89],
]) {
  const c = fixture(name, massFactor, kick, laps)
  const s = simulateGravity(c)
  assert.equal(s.stop, null)
  near(distance(s, c.target), expected, 0.001)
}

// Neither trajectory may contain an unpaired, non-finite or padded sample.
const overlap = simulateGravity({ ...earthRun, bodies: [earth, { ...earth, name: 'Twin' }] })
assert.equal(overlap.stop.day, 0)
assert.equal(overlap.count, 1)
const close = simulateGravity(fixture('Kepler-36 b', 40, 0, 32))
assert.equal(close.count, 93)
near(close.stop.day, 40.06082373, 1e-7)
assert.match(close.stop.reason, /Experiment.*Kepler-36 b.*Kepler-36 c/)
for (const s of [overlap, close]) {
  for (const { state, energy, angular } of [s.baseline, s.experiment]) {
    assert.equal(state.length, 12 * s.count)
    assert.equal(energy.length, s.count)
    assert.equal(angular.length, s.count)
    assert.ok([state, energy, angular].every((series) => series.every(Number.isFinite)))
  }
}

// Exercise every usable system, including hosts with missing measurements.
let hosts = 0,
  multiple = 0,
  planets = 0,
  partial = 0,
  peak = 0
for (const siblings of db.hosts.values()) {
  const c = catalog(siblings[0])
  if (!c.starMass || !c.bodies.length) continue
  hosts++
  planets += c.bodies.length
  if (c.bodies.length > 1) multiple++
  if (c.skipped.length) partial++
  const s = simulateGravity({ ...c, target: 0, massFactor: 1, kick: 3, laps: 1 })
  assert.equal(s.stop, null, c.host)
  assert.equal(s.count, 33)
  assert.ok(s.experiment.state.every(Number.isFinite), c.host)
  peak = Math.max(peak, max(s.experiment.energy))
}
assert.deepEqual([hosts, multiple, planets, partial], [4390, 1001, 5834, 80])
assert.ok(peak < 3e-9)
console.log(
  'Gravity verified',
  hosts,
  'systems and',
  planets,
  'planets. TRAPPIST-1 32 laps',
  duration.toFixed(1),
  'ms. Circular errors (AU)',
  errors.map((e) => e.toExponential(3)),
)
