import assert from 'node:assert/strict'
import { dynamics } from '../../src/starweave/static/orrery-math.js'
import { createPhotometer } from '../../src/starweave/static/orrery-observe.js'
import { createPlot } from '../../src/starweave/static/orrery-plot.js'
import { readFileSync } from 'node:fs'

const meter = createPhotometer(dynamics.overlap)
const { passage } = createPlot({ dynamics })
const solara = JSON.parse(readFileSync(new URL('../../examples/solara.json', import.meta.url)))
const event = passage(solara)
const result = meter.measure(event, 150, 'test')
assert.deepEqual(result, meter.measure(event, 150, 'test'))
assert.notDeepEqual(result.samples, meter.measure(event, 150, 'other').samples)
assert.ok(result.detected)
const radius = (result.ratio * 695700) / 6371
assert.ok(Math.abs(radius - 2.4) < 0.08, radius)
assert.equal(meter.csv(result).trim().split('\n').length, 502)
const miss = meter.measure(passage({ ...solara, selected: 3 }), 25, 'test')
assert.equal(miss.detected, false)
assert.ok(miss.curve.every((x) => x === 0))
// Geometry alone must not trigger a detection. Use a constant baseline, then
// a central passage with analytically known depth (no limb intersections).
const points = Array.from({ length: 501 }, (_, i) => ({ distance: i < 100 ? 2 : 0.25, drop: 0 }))
assert.equal(meter.fit(points, 0.0001).detected, false)
for (const ratio of [0.001, 0.01, 0.05, 0.13, 0.29]) {
  const samples = points.map((s) => ({ ...s, drop: s.distance > 1 ? 0 : ratio ** 2 }))
  const estimate = meter.fit(samples, 1e-6)
  assert.equal(estimate.detected, true)
  assert.ok(Math.abs(estimate.ratio - ratio) < 1e-8)
}
// A grazing event can have a wide plateau of indistinguishable zero models.
const edge = Array.from({ length: 501 }, (_, i) => {
  const distance = Math.hypot(1.06, i / 250 - 1)
  return { distance, drop: dynamics.overlap(distance, 0.075) }
})
assert.ok(Math.abs(meter.fit(edge, 1e-5).ratio - 0.075) < 1e-8)
console.log('Photometry passed central, grazing, invisible and synthetic noisy light curves.')
