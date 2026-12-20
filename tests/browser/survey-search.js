// Run with node tests/browser/survey-search.js. No network or DOM needed.
import assert from 'node:assert/strict'
import { createSurveySearch } from '../../src/starweave/static/survey-search.js'
import { surveySamples } from '../../src/starweave/static/survey-samples.js'
import { dynamics } from '../../src/starweave/static/orrery-math.js'
import '../../src/starweave/static/survey-data.js'

const { scan, evaluate } = createSurveySearch()
const { simulate, masked } = surveySamples(dynamics)
function near(value, target, error) {
  assert.ok(
    Number.isFinite(value) && Math.abs(value - target) < error,
    'Expected ' + value + ' to be within ' + error + ' of ' + target,
  )
}

// Independent residual calculation, including a window straddling phase zero.
function checkFit(time, result) {
  const { peaks, best, periods, scores, flux, noise } = result
  assert.equal(peaks[0], best)
  assert.ok(periods.every((p, i) => !i || p > periods[i - 1]))
  assert.ok(scores.every(Number.isFinite))
  assert.equal(periods.length, scores.length)
  near(Math.max(...scores), best.score, 1e-8)
  for (const [i, fit] of peaks.entries()) {
    assert.deepEqual(fit, evaluate(time, flux, fit.period))
    assert.equal(scores[periods.indexOf(fit.period)], fit.score)
    if (i) assert.ok(fit.score <= peaks[i - 1].score)
    const inside = [],
      outside = []
    for (let j = 0; j < time.length; j++) {
      const cycles = (time[j] - fit.epoch) / fit.period
      const offset = (cycles - Math.round(cycles)) * fit.period
      const primary = offset >= -fit.duration / 2 && offset < fit.duration / 2
      if (primary) inside.push(flux[j])
      else outside.push(flux[j])
    }
    assert.equal(fit.nIn, inside.length)
    assert.equal(
      fit.events.reduce((sum, e) => sum + e.count, 0),
      inside.length,
    )
    const mean = (a) => a.reduce((x, y) => x + y) / a.length
    near(fit.baseline, mean(outside), 1e-10)
    near(fit.depth, mean(outside) - mean(inside), 1e-10)
    const weight = Math.sqrt((inside.length * outside.length) / flux.length)
    near(fit.score, (fit.depth * weight) / noise, 1e-7)
  }
}

// A blind scan of both actual Kepler series. Reference metadata enters
// only after each search, as an external check on the measured periods.
assert.equal(globalThis.SurveyData.length, 2)
for (const source of globalThis.SurveyData) {
  const { time, flux } = source
  const result = scan(time, flux)
  assert.ok(result.best.detected && result.best.nSupporting >= 8)
  near(result.best.period, source.referencePeriod, 0.002)
  near(scan(time, flux, { detrend: false }).best.period, source.referencePeriod, 0.002)
  checkFit(time, result)
}

// Challenge the phase wraparound, multiplicative scaling, irregular sampling,
// a lost event and nonzero start time with a synthetic rectangular transit.
const time = Array.from({ length: 2400 }, (_, i) => 2457000 + (i + Math.sin(i) * 0.05) / 80).filter(
  (t) => Math.abs(t - 2457011.945) > 0.5,
)
const flux = time.map((t) => {
  const cycles = (t - time[0]) / 2.389
  const dip = Math.abs(cycles - Math.round(cycles)) * 2.389 < 0.06
  return 9000 * (1 - (dip ? 0.004 : 0) + 0.0003 * Math.sin(400 * t))
})
const wrapped = scan(time, flux, { minPeriod: 2, maxPeriod: 3, detrend: false })
checkFit(time, wrapped)
near(wrapped.best.period, 2.389, 0.001)
near(wrapped.best.epoch, time[0], 0.01)
near(wrapped.best.depth, 0.004, 0.0003)
near(wrapped.best.duration, 0.12, 0.02)
assert.ok(wrapped.best.detected)
assert.equal(wrapped.best.events[0].cycle, 1)
assert.ok(!wrapped.best.events.some((event) => event.cycle === 6))
assert.equal(wrapped.best.events[5].cycle, 7)
assert.deepEqual(wrapped, scan(time, flux, { minPeriod: 2, maxPeriod: 3, detrend: false }))

// Cross-check the sliding rank tree against a direct median in two segments
// separated by a gap shorter than the smoothing window but >5 cadences.
const t = Array.from({ length: 700 }, (_, i) => i * 0.01 + (i < 300 ? 0 : 0.1))
const f = t.map((x, i) => (i < 300 ? 2 : 7) + Math.sin(x) * 0.01)
const detrended = scan(t, f)
assert.equal(detrended.maxPeriod, t.at(-1) / 2)
for (let i = 0; i < t.length; i++) {
  const values = f
    .filter((_, j) => Math.abs(t[i] - t[j]) <= 0.5 && i < 300 === j < 300)
    .sort((a, b) => a - b)
  const median = (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2
  assert.equal(detrended.trend[i], median)
  assert.equal(detrended.flux[i], f[i] / median)
}

const twin = simulate('twin')
const primary = scan(twin.time, twin.flux).best
near(primary.period, 2.82, 0.002)
const rest = masked(twin, primary)
const secondary = scan(rest.time, rest.flux).best
near(secondary.period, 5.19, 0.005)
assert.ok(primary.detected && secondary.detected)

const binary = simulate('binary')
const folded = scan(binary.time, binary.flux)
near(folded.best.period, 2.39, 0.003)
assert.ok(folded.best.oddDepth - folded.best.evenDepth > 0.004)
const doubled = evaluate(binary.time, folded.flux, 2 * folded.best.period)
near(doubled.oddDepth, doubled.evenDepth, 0.001)
near(doubled.secondaryDepth, 0.01, 0.001)

const quiet = simulate('quiet')
assert.equal(scan(quiet.time, quiet.flux).best.detected, false)
const flat = Array(t.length).fill(1)
const zero = scan(t, flat)
assert.equal(zero.best.detected, false)
assert.equal(zero.best.score, 0)
assert.ok(zero.scores.every((x) => x === 0))
// A deep solitary dimming can score highly but fails the repeat criterion.
const single = scan(
  t,
  t.map((x) => (x > 2 && x < 2.1 ? 0.8 : 1)),
).best
assert.ok(single.score > 8 && single.nSupporting < 3 && !single.detected)

const many = Array.from({ length: 20000 }, (_, i) => i * 0.01)
const limited = scan(
  many,
  many.map((x) => (x % 3.456 < 0.12 ? 0.99 : 1)),
)
assert.ok(limited.periods.length <= 3011)
near(limited.best.period, 3.456, 0.003)
assert.ok(limited.best.detected)
for (const n of [39, 20001]) assert.throws(() => scan(Array(n), Array(n)), /40/)
assert.equal(scan(Float64Array.from(t), Float64Array.from(flat)).best.detected, false)
assert.throws(() => scan(t, f, { detrend: 'false' }), /detrending/)
assert.throws(() => scan(t.slice(1), f), /matching/)
assert.throws(
  () =>
    scan(
      t.map(() => 0),
      f,
    ),
  /increasing/,
)
assert.throws(
  () =>
    scan(
      t.map(() => Infinity),
      f,
    ),
  /finite/,
)
assert.throws(
  () =>
    scan(
      t,
      f.map(() => 0),
    ),
  /positive/,
)
assert.throws(
  () =>
    scan(
      t,
      f.map(() => NaN),
    ),
  /finite/,
)
assert.throws(() => scan(t, f, { minPeriod: 5 }), /span/)
assert.throws(() => scan(t, f, { maxPeriod: 200 }), /limits/)
assert.throws(() => scan(t, f, { minPeriod: 1, maxPeriod: 1 }), /limits/)
assert.throws(() => scan(t, f, { minPeriod: NaN }), /limits/)
assert.throws(() => evaluate(t, f, 0), /period/)
assert.throws(() => evaluate(t, f, 6), /period/)
console.log(
  'Survey recovered both Kepler periods, two injected planets and an eclipsing pair. Null and size checks passed.',
)

// The shared runner must deliver asynchronously and allow cancellation even
// when a standalone viewer has no Worker support.
const { runSurveySearch } = await import('../../src/starweave/static/survey-runner.js')
const input = { time: [0, 1], flux: [1, 1], referencePeriod: 7 }
const settings = { minPeriod: 0.5, maxPeriod: 10 }
const local = () => ({ scan: (...args) => args })
let calls = 0
const discarded = runSurveySearch(local, input, settings, () => calls++)
discarded.terminate()
const completed = new Promise((resolve) => {
  runSurveySearch(local, input, settings, (message) => {
    calls++
    resolve(message)
  })
})
assert.equal(calls, 0)
assert.deepEqual(await completed, { result: [input.time, input.flux, settings] })
assert.equal(calls, 1)
const failure = await new Promise((resolve) => {
  runSurveySearch(createSurveySearch, input, settings, resolve)
})
assert.match(failure.error, /40 and 20,000/)
