// A reproducible sensitivity experiment. Use the browser's standard settings.
// Compare periods with the input catalog only after both searches finish.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dynamics } from '../src/starweave/static/orrery-math.js'
import { voyagerCatalog } from '../src/starweave/static/voyager-catalog.js'
import { resonanceModel } from '../src/starweave/static/resonance-model.js'
import { createSurveySearch } from '../src/starweave/static/survey-search.js'
import { surveySamples } from '../src/starweave/static/survey-samples.js'

const url = new URL('../src/starweave/static/voyager-data.json', import.meta.url)
const catalog = voyagerCatalog(JSON.parse(readFileSync(url, 'utf8')))
const system = resonanceModel(catalog.hosts.get('TRAPPIST-1'), dynamics)
const { masked } = surveySamples(dynamics)
const { scan } = createSurveySearch()

function search({ time, flux }) {
  const first = scan(time, flux).best
  if (!first.detected) return [first]
  const next = masked({ time, flux }, first)
  return [first, scan(next.time, next.flux).best]
}

function compare({ period, detected }) {
  if (!detected) return 'below threshold'
  const error = (w) => Math.abs(period / w.period - 1)
  const nearest = system.worlds.slice().sort((a, b) => error(a) - error(b))[0]
  const label = error(nearest) < 0.01 ? nearest.label : 'unmatched'
  return period.toFixed(5) + ' (' + label + ')'
}

console.log('Days | Noise (ppm) | Samples | First period (d) | After masking (d)')
console.log('---: | ---: | ---: | ---: | ---:')
for (const span of [10, 20, 40, 80]) {
  for (const noise of [200, 3000, 10000]) {
    const input = system.curve({ span, noise })
    const [first, second] = search(input)
    if (span === 40 && noise === 200) {
      assert.ok(first.detected && second?.detected)
      assert.ok(Math.abs(first.period - system.worlds[0].period) < 0.0002)
      assert.ok(Math.abs(second.period - system.worlds[1].period) < 0.0002)
    }
    console.log(
      [span, noise, input.time.length, compare(first), second ? compare(second) : '—'].join(' | '),
    )
  }
}
