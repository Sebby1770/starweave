// Predict unseen transit windows with the same solver as the browser.
import assert from 'node:assert/strict'
import { createSurveySearch } from '../src/starweave/static/survey-search.js'
import { surveyForecast } from '../src/starweave/static/survey-forecast.js'
import '../src/starweave/static/survey-data.js'

const solver = createSurveySearch()
const coverage = []
assert.equal(globalThis.SurveyData.length, 2)
for (const { name, time, flux } of globalThis.SurveyData) {
  const { nTrain, nHold, best, windows } = surveyForecast(time, flux, solver)
  assert.ok(best.detected, name + ' needs a repeating signal in the training span')
  const { period, depth } = best
  // Changing every held-out flux must not change the fitted signal.
  const flat = surveyForecast(time, flux.slice().fill(1, nTrain), solver)
  assert.deepEqual(flat.best, best)
  assert.ok(flat.windows.every(({ drop }) => drop === null || drop === 0))
  console.log(
    '\n%s  training %d  held out %d  period %s d  depth %d ppm',
    name,
    nTrain,
    nHold,
    period.toFixed(6),
    Math.round(depth * 1e6),
  )
  console.log('window   center BKJD   L/in/R   drop (ppm)')

  const positives = []
  const controls = []
  for (const { center, control, left, inside, right, drop } of windows) {
    const counts = [left, inside, right].join('/')
    const label = control ? 'control' : 'transit'
    const ppm = drop === null ? 'uncovered' : Math.round(drop * 1e6)
    console.log(label, center.toFixed(6), counts.padStart(8), ppm)
    if (drop !== null) {
      const group = control ? controls : positives
      group.push(drop)
    }
  }

  // Regression checks for these two deep signals, not detection criteria.
  coverage.push([positives.length, controls.length, windows.length])
  assert.ok(positives.length >= 3 && controls.length >= 3, name + ' lacks coverage')
  assert.ok(
    positives.every((d) => d > 0.5 * depth && d < 1.5 * depth),
    name + ' missed a dip',
  )
  assert.ok(
    controls.every((d) => Math.abs(d) < 0.1 * depth),
    name + ' failed a control',
  )
}

// Keep the two data gaps visible. One hides a control and one hides a transit.
assert.deepEqual(coverage, [
  [5, 4, 10],
  [3, 3, 7],
])
