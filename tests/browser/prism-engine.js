// Numeric checks run without a browser, HTTP server or external packages.
import assert from 'node:assert/strict'
import { prismEngine as engine } from '../../src/starweave/static/prism-engine.js'
import { prismTrials } from '../../src/starweave/static/prism-trials.js'

const close = (actual, expected, tolerance = 1e-10) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    actual + ' expected ' + expected + ' ± ' + tolerance,
  )
const header = 'wavelength_um,depth_ppm,error_ppm\n'
const six = '1,89.5,2\n2,92.5,2\n4,110.5,1\n5,113.5,2\n7,107.5,2\n8,110.5,2\n'
const sample = engine.parse('\ufeff' + header + six)
const bounds = engine.split(sample.rows)
assert.deepEqual(bounds, [1, 2, 4, 5, 7, 8])
// Known slope 3 and step 12 ppm. Unequal uncertainties shift the
// effective band wavelength from 4.5 µm to 4.2 µm.
const linear = engine.analyze(sample, bounds)
const flat = engine.analyze(sample, bounds, 'flat')
assert.deepEqual(linear.result.counts, [2, 2, 2])
close(linear.result.level, 100)
close(linear.result.slope, 3)
close(linear.result.excess, 12)
close(linear.result.error ** 2, 1.8 + 0.3 ** 2 / 9.25)
close(flat.result.slope, 0)
close(flat.result.excess, 11.1)
close(flat.result.error ** 2, 1.8)
for (const [x, i] of [
  [0, 0],
  [2.9, 1],
  [4, 2],
  [7.1, 4],
  [12, 5],
]) {
  assert.equal(engine.nearest(sample.rows, x), i)
}
for (const w of [
  [],
  [1, 2, 2, 5, 7, 8],
  [1, 2, 4.1, 5, 7, 8],
  [1, 2, 4, 5, 7, NaN],
  [0.01, 2, 4, 5, 7, 8],
  [1, 2, 4, 5, 7, 101],
  [1, 2, 4, 5, 7, '8'],
]) {
  assert.equal(engine.supported(sample, w), false)
  assert.throws(() => engine.analyze(sample, w))
}
assert.throws(() => engine.analyze(sample, bounds, 'quadratic'))
for (const value of ['1'.repeat(100000) + 'x', '"1"', '1e999', '=2+2', 'NaN', '1_0']) {
  assert.throws(() => engine.parse(header + six.replace('89.5', value)))
}
assert.throws(() => engine.parse(header + six + ' '.repeat(2 ** 21)), /2 MiB/)
const full = header + Array.from({ length: 5000 }, (_, i) => 1 + i / 100 + ',3,1').join('\n')
const max = engine.parse(full)
close(engine.analyze(max, engine.split(max.rows)).result.excess, 0)
assert.throws(() => engine.parse(full + '\n60,3,1'), /5,000/)

// Simulate a known feature with gaps between the three windows. Each
// perturbation below changes a single bin by its own quoted uncertainty.
const spectrum = {
  id: 'local',
  rows: Array.from({ length: 24 }, (_, i) => [
    i + 1,
    20 - 0.02 * (i + 1) + (i >= 8 && i <= 11 ? 1 : 0),
    0.5 + (i % 7) / 4,
  ]),
}
const windows = [4, 7, 9, 12, 14, 17]
const model = engine.analyze(spectrum, windows)
close(model.result.level, 19.79)
close(model.result.slope, -0.02)
close(model.result.excess, 1)

function sensitivities({ windows, z }, baseline) {
  const fit = engine.fit(spectrum, windows, baseline)
  return spectrum.rows.map((row, i) => {
    const perturbed = structuredClone(spectrum)
    perturbed.rows[i][1] += row[2]
    const result = engine.analyze(perturbed, windows, baseline).result
    const delta = result.excess / result.error - z
    close(fit.coefficient(row), delta)
    return delta
  })
}

// Compare the compressed simulation to the dense covariance matrix
// C[i,j] = rho^|i-j|. Include unused bins when counting index distances.
// For each pair of placements u,v, require u C v' = dot(project(u),project(v)).
function checkCovariance({ tests, rho }, baseline) {
  const vectors = tests.map((t) => sensitivities(t, baseline))
  for (let a = 0; a < tests.length; a++) {
    const p = tests[a].projection
    for (let b = a; b < tests.length; b++) {
      const q = tests[b].projection
      let expected = 0
      for (const [i, x] of vectors[a].entries()) {
        for (const [j, y] of vectors[b].entries()) expected += x * y * rho ** Math.abs(i - j)
      }
      close(
        p.reduce((s, x, i) => s + x * q[i], 0),
        expected,
      )
      if (!rho && a === b) close(expected, 1)
    }
  }
}

for (const [baseline, rho, hits, maxHits] of [
  ['linear', 0, 564, 2554],
  ['linear', 0.6, 1081, 3152],
  ['flat', 0, 304, 1769],
  ['flat', 0.6, 789, 2632],
]) {
  const report = engine.analyze(spectrum, windows, baseline)
  const trials = prismTrials(engine, spectrum, report, rho)
  const { fixed, scan, threshold, tests, n } = trials
  close(threshold, Math.abs(report.result.excess / report.result.error))
  assert.deepEqual(tests[0].windows, windows)
  assert.equal(n, 4096)
  assert.equal(tests.length, 14)
  const placements = tests.map((t) =>
    spectrum.rows.map((r) => engine.inside(r[0], t.windows)).join(','),
  )
  assert.equal(new Set(placements).size, tests.length)
  checkCovariance(trials, baseline)
  // The fixed window is also the first member of every scan. The
  // pointwise maximum must be at least as large for the same noise draw.
  for (const series of [fixed, scan]) {
    assert.equal(series.values.length, n)
    assert.equal(series.hits, series.values.filter((x) => x >= threshold).length)
  }
  for (let i = 0; i < n; i++) assert.ok(0 <= fixed.values[i] && fixed.values[i] <= scan.values[i])
  assert.equal(fixed.hits, hits)
  assert.equal(scan.hits, maxHits)
}

// With no room to move the windows, both null distributions coincide.
const one = prismTrials(engine, sample, linear)
assert.equal(one.tests.length, 1)
assert.deepEqual(one.fixed, one.scan)
for (const rho of [-0.1, 1, NaN, Infinity])
  assert.throws(() => prismTrials(engine, sample, linear, rho))
console.log(
  'Prism verified weighted contrasts, error propagation, scan maxima and correlated noise against dense covariance matrices.',
)

const stringify = JSON.stringify
assert.deepEqual(engine.replay(stringify(linear), []).report, linear)
const source = { ...sample, id: 'test-archive' }
const archived = engine.analyze(source, bounds)
assert.deepEqual(engine.replay(stringify(archived), [source]).report, archived)
for (const invalid of [
  { ...linear, rows: [[1, 2, '3'], ...linear.rows.slice(1)] },
  { ...linear, result: { ...linear.result, error: 1 } },
  { ...linear, result: { ...linear.result, counts: [3, 3, 3] } },
  { ...linear, source: 'missing' },
  { ...linear, windows: [1, 2, 3, 4, 5, 6] },
  { ...archived, rows: linear.rows },
  { ...archived, baseline: 'exponential' },
])
  assert.throws(() => engine.replay(stringify(invalid), [source]))
