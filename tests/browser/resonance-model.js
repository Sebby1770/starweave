// Run with node tests/browser/resonance-model.js. No browser or network needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dynamics } from '../../src/starweave/static/orrery-math.js'
import { resonanceModel } from '../../src/starweave/static/resonance-model.js'
import { surveySamples } from '../../src/starweave/static/survey-samples.js'
import { createSurveySearch } from '../../src/starweave/static/survey-search.js'
import { voyagerCatalog } from '../../src/starweave/static/voyager-catalog.js'

function near(actual, expected, tolerance = 1e-11) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' expected near ' + expected)
}

const source = new URL('../../src/starweave/static/voyager-data.json', import.meta.url)
const db = voyagerCatalog(JSON.parse(readFileSync(source, 'utf8')))
const model = resonanceModel(db.hosts.get('TRAPPIST-1'), dynamics)
assert.equal(model.base, 1.510826)
assert.equal(model.starRadius, 0.1192)
assert.equal(model.starMass, 0.0898)
assert.deepEqual(model.eligible, [0, 1, 2, 3, 4, 5, 6])
assert.deepEqual(
  model.ratios.map((r) => [r.numerator, r.denominator]),
  [
    [8, 5],
    [5, 3],
    [3, 2],
    [3, 2],
    [4, 3],
    [3, 2],
  ],
)
near(model.ratios[0].ratio, 2.421937 / 1.510826)
near(model.ratios[0].error, 0.001909303255305)

const events = model.beats(-10, 40)
for (const [i, { day, index }] of events.entries()) {
  assert.ok(day >= -10 && day < 40 && (!i || day >= events[i - 1].day))
  const w = model.worlds[index]
  const cycle = w.phase + day / w.period
  near(cycle, Math.round(cycle))
  assert.deepEqual([...model.beats(-10, day), ...model.beats(day, 40)], events)
  assert.equal(model.beats(day, 40)[0].day, day)
}
assert.deepEqual(model.beats(1, 1), [])
assert.throws(() => model.beats(0, 100000), /shorter/)
assert.throws(() => model.beats(0, Number.MAX_VALUE), RangeError)
assert.throws(() => model.beats(10, 0), RangeError)
assert.throws(() => model.beats(NaN, 42), RangeError)

// Compare the direct analytic model with Orrery's orbit solver and numerical
// contact search, including the far-side conjunction where no light is lost.
const project = { mass: model.starMass, radius: model.starRadius }
for (const [index, w] of model.worlds.entries()) {
  const body = {
    axis: w.orbit,
    radius: w.radius,
    eccentricity: 0,
    periapsis: 0,
    inclination: 0,
    phase: 90 + 360 * w.phase,
  }
  near(dynamics.period(project, body), w.period)
  const transit = dynamics.event(project, body, 0)
  near(transit.mid, model.beats(0, 40).find((b) => b.index === index).day)
  near(transit.end - transit.start, w.duration)
  near(transit.depth, w.depth)
  const curve = model.curve({ indices: [index], noise: 0 })
  for (const [i, t] of curve.time.entries()) {
    near(curve.flux[i], dynamics.transit(project, body, t).flux)
  }
}

// Arrange two transits at day 1. Compare with the independent equal-radius
// lens formula at partial overlap and the single-disk limit at exact alignment.
const sun = { host: 'Sun', starMass: 1, starRadius: 1 }
const r = 0.1
const pair = (delta) =>
  resonanceModel(
    [
      { ...sun, name: 'Sun b', period: 1 / (2 - 0.86), radius: (r * 695700) / 6371 },
      { ...sun, name: 'Sun c', period: 1 / (1 - 0.28 + delta), radius: (r * 695700) / 6371 },
    ],
    dynamics,
  )
const atOne = (system, indices) => system.curve({ span: 2, noise: 0, indices }).flux[144]
near(atOne(pair(0)), 1 - r * r)
const delta = 0.0015
const partial = pair(delta)
const d = partial.worlds[1].orbit * (149597870.7 / 695700) * Math.sin(2 * Math.PI * delta)
const lens = 2 * r * r * Math.acos(d / (2 * r)) - (d * Math.sqrt(4 * r * r - d * d)) / 2
near(atOne(partial), 1 - 2 * r * r + lens / Math.PI)
const grazing = pair(0.032)
assert.ok(atOne(grazing, [1]) < 1 && atOne(grazing, [1]) > 1 - r * r)
near(atOne(grazing), atOne(grazing, [0]) + atOne(grazing, [1]) - 1)

const sample = model.curve()
assert.deepEqual(sample, model.curve())
assert.equal(sample.time.length, 5761)
assert.equal(sample.crossings, 69)
// Holding the host and cadence fixed makes toggling planets a controlled test.
const clear = model.curve({ noise: 0 })
const solo = model.curve({ indices: [0] })
const soloClear = model.curve({ indices: [0], noise: 0 })
let squares = 0
for (const [i, flux] of sample.flux.entries()) {
  const residual = flux - clear.flux[i]
  near(solo.flux[i] - soloClear.flux[i], residual)
  squares += residual ** 2
}
near(1e6 * Math.sqrt(squares / sample.flux.length), 200, 10)
assert.equal(sample.time[0], 0)
assert.equal(sample.time.at(-1), 40)
assert.equal(model.curve({ span: 365 }).time.length, 20000)
assert.deepEqual(model.curve({ indices: [1, 0, 1, 999] }), model.curve({ indices: [0, 1] }))
for (const args of [
  { indices: [] },
  { indices: '0' },
  { span: 1 },
  { span: Infinity },
  { noise: NaN },
  { noise: 10001 },
]) {
  assert.throws(() => model.curve(args), RangeError)
}

// Search using timestamps and flux alone. Suppress the strongest result with
// Survey's own mask and see whether the next period survives.
const { scan } = createSurveySearch()
const { masked } = surveySamples(dynamics)
const b = scan(sample.time, sample.flux).best
const remaining = masked(sample, b)
const c = scan(remaining.time, remaining.flux).best
assert.ok(b.detected && c.detected)
near(b.period, model.worlds[0].period, 0.0002)
near(c.period, model.worlds[1].period, 0.0002)
assert.deepEqual([b.nSupporting, c.nSupporting], [27, 16])

// Shared stellar values use the first positive measurement of each property
// separately. Missing periods sort last without changing the catalog order.
const input = [
  { ...sun, name: 'Sun d', period: NaN, radius: 1 },
  { ...sun, name: 'Sun c', period: 1.99, radius: 2, starRadius: 2 },
  { ...sun, name: 'Sun b', period: 1, radius: null, starMass: null },
]
const mixed = resonanceModel(input, dynamics)
assert.equal(input[0].name, 'Sun d')
assert.equal(mixed.starRadius, 1)
assert.equal(mixed.starMass, 1)
assert.deepEqual(
  mixed.worlds.map((w) => w.label),
  ['b', 'c', 'd'],
)
assert.equal(mixed.worlds[2].period, null)
assert.equal(mixed.worlds[2].orbit, null)
assert.deepEqual(mixed.eligible, [1])
assert.equal(mixed.beats(0, 2).length, 3)
near(mixed.ratios[0].error, -0.005)
assert.deepEqual(mixed.curve({ indices: [0, 1, 2] }), mixed.curve({ indices: [1] }))
const inside = resonanceModel([{ ...sun, name: 'Sun b', period: 0.01, radius: 1 }], dynamics)
assert.match(inside.worlds[0].reason, /intersects/)
assert.throws(() => resonanceModel([], dynamics), RangeError)
assert.throws(() => resonanceModel([input[0], { ...sun, host: 'X' }], dynamics), RangeError)
assert.throws(() => resonanceModel(Array(9).fill(input[0]), dynamics), RangeError)

let timed = 0,
  periodicSystems = 0,
  pairs = 0,
  usable = 0,
  usableSystems = 0,
  multiple = 0
const excluded = {}
for (const [host, planets] of db.hosts) {
  const system = resonanceModel(planets, dynamics)
  assert.equal(system.host, host)
  assert.equal(system.worlds.length, planets.length)
  assert.equal(new Set(system.worlds.map((w) => w.label)).size, planets.length)
  const periods = planets.map((p) => p.period).filter((p) => p > 0)
  assert.equal(system.base, periods.length ? Math.min(...periods) : null)
  assert.equal(system.ratios.length, Math.max(0, periods.length - 1))
  assert.ok(system.beats(0, 365).length <= 20000)
  timed += periods.length
  if (periods.length) periodicSystems++
  if (periods.length >= 2) pairs++
  for (const w of system.worlds) {
    if (!w.eligible) {
      assert.ok(w.reason)
      excluded[w.reason] = (excluded[w.reason] || 0) + 1
      continue
    }
    assert.ok(w.duration > 0 && w.duration < w.period / 2)
    assert.ok(w.depth > 0 && w.depth < 1)
    assert.ok(w.orbit > 0 && Number.isFinite(w.orbit))
  }
  if (!system.eligible.length) {
    assert.throws(() => system.curve(), /geometry/)
    continue
  }
  usable += system.eligible.length
  usableSystems++
  if (system.eligible.length >= 2) multiple++
  const { time, flux } = system.curve({ span: 2, noise: 0 })
  assert.equal(time.length, flux.length)
  assert.ok(time.every((t, i) => !i || t > time[i - 1]))
  assert.ok(flux.every((x) => x > 0 && x <= 1))
}
assert.deepEqual([timed, periodicSystems, pairs], [6102, 4510, 1058])
assert.deepEqual([usable, usableSystems, multiple], [6015, 4464, 1040])
assert.deepEqual(excluded, {
  'Missing orbital period': 358,
  'Missing planet radius': 44,
  'Missing stellar radius': 35,
  'Missing stellar mass': 4,
  'Planet must be smaller than the star': 4,
})
console.log(
  'Resonance verified across',
  db.hosts.size,
  'hosts. Survey recovered',
  b.period,
  c.period,
)
