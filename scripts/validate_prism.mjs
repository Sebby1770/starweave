// Reproduce the measurements from the browser's own presets and CSV
// importer. Send every serialized report to the independent Python fit.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { prismEngine as engine } from '../src/starweave/static/prism-engine.js'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const { spectra } = JSON.parse(read('../src/starweave/static/prism-data.json'))
const expected = {
  'wasp-39-prism': [1086.64, 253.37, 445.05, -164.59],
  'wasp-39-g395h': [1014.2, 179.76, null, -76.32],
  'hip-67522-g395h': [1281.86, 80.61, null, -165.61],
  'lhs-475-g395h': [-17.07, null, null, -3.22],
}
const reports = []
console.log('Spectrum | Region | Bins | Linear (ppm) | Error (ppm) | Flat (ppm) | Error (ppm)')
console.log('--- | --- | ---: | ---: | ---: | ---: | ---:')
assert.deepEqual(spectra.map((s) => s.id).sort(), Object.keys(expected).sort())
for (const source of spectra) {
  const csv = engine.parse(read('./data/prism/' + source.id + '.csv'))
  assert.deepEqual(csv.rows, source.rows)
  const contrasts = []
  for (const [label, , windows] of engine.bands) {
    if (!engine.supported(source, windows)) {
      contrasts.push(null)
      continue
    }
    const line = [source.id, label]
    for (const continuum of ['linear', 'flat']) {
      const report = engine.analyze(source, windows, continuum)
      const local = engine.analyze(csv, windows, continuum)
      assert.deepEqual(local.result, report.result)
      assert.equal(Object.hasOwn(report, 'rows'), false)
      assert.equal(local.source, 'local')
      assert.deepEqual(local.rows, csv.rows)
      reports.push(report, local)
      const { counts, excess, error } = report.result
      if (continuum === 'linear') {
        line.push(counts.join('/'))
        contrasts.push(Number(excess.toFixed(2)))
      }
      line.push(excess.toFixed(2), error.toFixed(2))
    }
    console.log(line.join(' | '))
  }
  assert.deepEqual(contrasts, expected[source.id])
}
assert.equal(reports.length, 48)
const verify = `
import sys
from starweave.prism import check_prism
for line in sys.stdin.buffer:
    check_prism(line)
`
// CI passes the interpreter with the installed wheel. For a standalone
// checkout use the source tree regardless of the caller's working directory.
execFileSync(process.env.VERIFY_PYTHON || 'python3', ['-c', verify], {
  input: reports.map((r) => JSON.stringify(r)).join('\n'),
  env: process.env.VERIFY_PYTHON
    ? process.env
    : { ...process.env, PYTHONPATH: fileURLToPath(new URL('../src', import.meta.url)) },
})
console.log('Python verified all ' + reports.length + ' archive and CSV reports.')
