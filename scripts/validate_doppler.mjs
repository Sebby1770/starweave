// Use the same numeric payload and result serialization as the viewer.
// Node exercises the worker fallback. Python reconstructs every model using
// a different solver and the observations named by the report.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dopplerEngine } from '../src/starweave/static/doppler-engine.js'
import { dopplerTools } from '../src/starweave/static/doppler-tools.js'

const tools = dopplerTools(dopplerEngine)
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const archive = JSON.parse(read('../src/starweave/static/doppler-data.json'))
const reports = []

function fit(source, options) {
  return new Promise((resolve, reject) => {
    tools.run(source, options, ({ result, error }) => {
      if (error) reject(new Error(error))
      else resolve({ ...result, source, options })
    })
  })
}

let cancelled = false
tools.run(archive[0], {}, () => {
  cancelled = true
})()
console.log('Star | Train | Test | Constant | Circular | Eccentric | Two circular signals (m/s)')
console.log('--- | ---: | ---: | ---: | ---: | ---: | ---:')
for (const target of archive) {
  const csv = read('./data/' + target.id + '.csv')
  const imported = tools.parse(csv, target.starMass, target.name)
  const scores = []
  for (const source of [target, imported]) {
    const row = []
    for (const holdout of [false, true]) {
      for (const eccentric of [false, true]) {
        for (const second of [false, true]) {
          const entry = await fit(source, { holdout, eccentric, second })
          const { model, first } = entry
          reports.push(tools.report(entry))
          assert.equal(
            model.trainCount,
            holdout ? Math.floor(0.75 * source.time.length) : source.time.length,
          )
          if (holdout) {
            if (!eccentric && !second) row.push(model.nullRms)
            if (!second) row.push(model.testRms)
            else if (!eccentric) row.push(model.testRms)
          }
          // Re-score the CSV's combined predictions in the original frame.
          const rows = tools
            .table(entry)
            .trim()
            .split('\n')
            .slice(1)
            .map((line) => line.split(','))
          const test = rows.filter((r) => r[5] === 'test')
          if (holdout) {
            const weight = test.reduce((sum, r) => sum + 1 / r[2] ** 2, 0)
            const variance = test.reduce((sum, r) => sum + ((r[1] - r[3]) / r[2]) ** 2, 0) / weight
            assert.ok(Math.abs(Math.sqrt(variance) - model.testRms) < 1e-7)
          } else assert.equal(test.length, 0)
          if (second) assert.equal(first.trainCount, model.trainCount)
        }
      }
    }
    scores.push(row.map((x) => x.toFixed(2)))
  }
  assert.deepEqual(scores[0], scores[1])
  const n = Math.floor(0.75 * target.time.length)
  const [constant, circular, two, eccentric] = scores[0]
  console.log(
    [target.name, n, target.time.length - n, constant, circular, eccentric, two].join(' | '),
  )
}
assert.equal(cancelled, false)
assert.equal(reports.length, 48)
const validate = `
import json, sys
from starweave.doppler_check import check_doppler
for line in sys.stdin.buffer:
    check_doppler(line)
`
execFileSync(process.env.VERIFY_PYTHON || 'python3', ['-c', validate], {
  input: reports.map((r) => JSON.stringify(r)).join('\n'),
})
console.log('Python verified all ' + reports.length + ' archive and CSV reports.')
