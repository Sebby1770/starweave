// Run with node tests/browser/gravity-data.js. No DOM or browser required.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { gravityData } from '../../src/starweave/static/gravity-data.js'
import { simulateGravity } from '../../src/starweave/static/gravity-engine.js'
import { runGravity } from '../../src/starweave/static/gravity-runner.js'
import { resonanceModel } from '../../src/starweave/static/resonance-model.js'
import { voyagerCatalog } from '../../src/starweave/static/voyager-catalog.js'

const load = (file) => JSON.parse(readFileSync(new URL('../../' + file, import.meta.url), 'utf8'))
const db = voyagerCatalog(load('src/starweave/static/voyager-data.json'))
const data = gravityData(db, resonanceModel)
const catalog = (name) => data.catalog(db.byName.get(name))
const close = (a, b, tolerance = 1e-10) =>
  assert.ok(Math.abs(a - b) <= tolerance, a + ' expected near ' + b)
const AU = 149597870.7

// Missing masses leave gaps in the original System phase sequence.
const partial = catalog('HD 110067 d')
assert.deepEqual(partial.skipped, ['HD 110067 c', 'HD 110067 e', 'HD 110067 g'])
assert.deepEqual(
  partial.bodies.map((b) => b.phase),
  [0.86, 0.62, 0.95],
)
assert.equal(partial.target, 1)
assert.equal(catalog('HD 110067 c').target, -1)
assert.equal(catalog('1RXS J160929.1-210524 b').bodies.length, 0)
assert.equal(catalog('HD 89703 b').starMass, null)
assert.equal(catalog('TOI-700 d').bodies[3].provenance, 'M-R relationship')
assert.ok(data.valid({ massFactor: 0.1, kick: -30, laps: 160 }))
assert.ok(data.valid({ massFactor: 100, kick: 50, laps: 1 }))

// A mass-only experiment moves the barycentre. The starting gap in the two
// stars' frames is zero. The planet's speed is unchanged but the star's is not.
const heavy = { ...catalog('51 Peg b'), massFactor: 30, kick: 0, laps: 4 }
const single = simulateGravity(heavy)
const { series, near, peak } = data.traces(heavy, single, 0)
assert.equal(near, null)
assert.notEqual(single.baseline.state[0], single.experiment.state[0])
assert.equal(series.gap.experiment[0], 0)
assert.equal(series.gap.experiment[peak], Math.max(...series.gap.experiment))
assert.ok(series.gap.baseline.every((value) => value === 0))
const planet = heavy.bodies[0]
const axis = Math.cbrt((heavy.starMass + planet.mass / 332946) * (planet.period / 365.25) ** 2)
const speed = (((2 * Math.PI * axis) / planet.period) * AU) / 86400
for (const key of ['baseline', 'experiment']) {
  const m = (planet.mass / 332946) * (key === 'baseline' ? 1 : heavy.massFactor)
  close(series.radius[key][0], axis)
  close(series.speed[key][0], speed)
  close(series.wobble[key][0], (1000 * speed * m) / (heavy.starMass + m))
  close(series.energy[key].at(-1), single[key].energy.at(-1) * 1e6)
}

const report = load('examples/gravity.json')
const { input, planet: selected } = data.read(report)
assert.equal(selected.name, 'TRAPPIST-1 e')
const result = simulateGravity(input)
assert.ok(data.matches(input, result, report))
const traces = data.traces(input, result, input.target)
assert.equal(traces.peak, 772)
close(traces.series.gap.experiment.at(-1), 7417877.8674, 0.01)
assert.equal(traces.near.index, 2)
assert.equal(traces.near.sample, 165)
close(traces.near.distance, 1200996.4747, 0.01)
for (const [key, value] of [
  ['energy', traces.maxEnergy],
  ['angular', traces.maxAngular],
]) {
  const all = [...result.baseline[key], ...result.experiment[key]]
  assert.equal(value, Math.max(...all.map(Math.abs)))
}

function roundTrip(params, run, sample) {
  const record = JSON.parse(JSON.stringify(data.snapshot(params, run, sample)))
  const recovered = data.read(record).input
  assert.deepEqual(recovered, params)
  assert.ok(data.matches(recovered, simulateGravity(recovered), record))
  return record
}
roundTrip(input, result, 0)
roundTrip(input, result, traces.peak)
const skipped = { ...partial, massFactor: 1, kick: 3, laps: 1 }
roundTrip(skipped, simulateGravity(skipped), 32)

// Truncated runs stop at the same index on replay. A later sample might
// still fit the requested duration but must fail the recomputed bounds.
const encounter = { ...catalog('Kepler-36 b'), massFactor: 40, kick: 0, laps: 32 }
const stopped = simulateGravity(encounter)
assert.ok(stopped.stop)
const cut = data.traces(encounter, stopped, 1)
assert.equal(cut.series.radius.experiment.length, stopped.count)
assert.ok(cut.near.sample < stopped.count && cut.peak < stopped.count)
const last = roundTrip(encounter, stopped, stopped.count - 1)
last.sample++
last.day = last.sample * stopped.dt
assert.equal(data.matches(data.read(last).input, stopped, last), false)

// Separate structural validation from replay of apparently valid states.
for (const mutate of [
  (r) => r.version++,
  (r) => (r.day += 1e-5),
  (r) => (r.sample = -1),
  (r) => (r.sample += 0.5),
  (r) => (r.input.kick = 51),
  (r) => (r.input.laps = 0),
  (r) => (r.input.massFactor = '2'),
  (r) => (r.input.target = -1),
  (r) => (r.input.starMass *= 2),
  (r) => (r.input.host = 'Kepler-36'),
  (r) => r.input.bodies.pop(),
  (r) => r.input.bodies.reverse(),
  (r) => (r.input.bodies[0].mass += 0.01),
  (r) => (r.input.bodies[0].period += 0.01),
  (r) => (r.input.bodies[0].phase += 0.01),
  (r) => (r.input.bodies[0].name = 'TRAPPIST-1 x'),
  (r) => r.baseline.state.pop(),
  (r) => (r.experiment.state[0] = NaN),
  (r) => delete r.baseline,
  (r) => (r.extra = 0),
  (r) => (r.input.extra = 1),
  (r) => (r.input.bodies[0].extra = 2),
  (r) => (r.experiment.extra = 3),
]) {
  const changed = structuredClone(report)
  mutate(changed)
  assert.throws(() => data.read(changed), /Gravity snapshot/, mutate.toString())
}
for (const key of ['experiment', 'baseline']) {
  const changed = structuredClone(report)
  changed[key].state[0] += 0.001
  const replay = data.read(changed).input
  assert.equal(data.matches(replay, simulateGravity(replay), changed), false)
}

// Worker creation can fail in a local viewer. The fallback must settle
// asynchronously, deliver a solver error and allow cancellation before work.
const originalWorker = globalThis.Worker
try {
  globalThis.Worker = class {
    constructor() {
      throw new Error('Workers unavailable')
    }
  }
  let calls = 0
  const cancel = runGravity(
    () => calls++,
    heavy,
    () => calls++,
  )
  cancel()
  const done = new Promise((resolve) =>
    runGravity(simulateGravity, heavy, (message) => {
      calls++
      resolve(message)
    }),
  )
  assert.equal(calls, 0)
  assert.deepEqual(await done, { result: single })
  assert.equal(calls, 1)
  const failure = await new Promise((resolve) =>
    runGravity(simulateGravity, { ...heavy, laps: 0 }, resolve),
  )
  assert.match(failure.error, /laps/)

  // A late message from a retired worker cannot replace the current run.
  let worker
  globalThis.Worker = class {
    constructor() {
      worker = this
    }
    postMessage(request) {
      this.request = request
    }
    terminate() {
      this.terminated = true
    }
  }
  const messages = []
  const stop = runGravity(simulateGravity, heavy, (m) => messages.push(m))
  assert.equal(worker.request, heavy)
  stop()
  assert.equal(worker.terminated, true)
  worker.onmessage({ data: { result: single } })
  worker.onmessageerror()
  runGravity(simulateGravity, heavy, (m) => messages.push(m))
  worker.onerror({ preventDefault() {} })
  worker.onmessageerror()
  await delay(5)
  assert.deepEqual(messages, [{ result: single }])
} finally {
  if (originalWorker === undefined) delete globalThis.Worker
  else globalThis.Worker = originalWorker
}
console.log(
  'Gravity units, extrema, snapshot replay, malformed inputs and worker fallback verified.',
)

// On a circular isolated orbit the positive-axis crossing times follow
// directly from phase. Check the same score windows that live audio uses.
{
  const circle = { ...catalog('51 Peg b'), kick: 0, massFactor: 1, laps: 8 }
  const run = simulateGravity(circle)
  const notes = data.tones(circle, run)
  const { period, phase } = circle.bodies[0]
  const all = notes.beats(0, 8 * period)
  assert.equal(all.length, 8)
  all.forEach(({ day, index }, i) => {
    assert.equal(index, 0)
    close(day, (i + 1 - phase) * period, 1e-5)
  })
  const t = all[2].day
  assert.deepEqual([...notes.beats(0, t), ...notes.beats(t, 8 * period)], all)
  const escape = { ...circle, kick: 44 }
  assert.ok(data.tones(escape, simulateGravity(escape)).count < 2)
}
