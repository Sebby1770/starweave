// Detect runtime drift across the rendering styles, including the chaotic
// attractor cases on verdant and gilded. Run after the browser goes offline.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'

export async function checkParity(page, python) {
  const samples = await page.evaluate(async () => {
    const { request } = await import('./transport.js')
    const { palettes } = await (await request('/api/catalog')).json()
    const results = []
    for (const style of ['classic', 'frontier', 'tidal', 'metropolis']) {
      for (const [variant, { name: palette }] of palettes.entries()) {
        const params = {
          seed: 'A bright new world',
          variant,
          palette,
          style,
          stars: 200,
          animate: variant % 2 === 0,
        }
        const response = await request('/api/render', params)
        if (!response.ok) throw new Error(await response.text())
        const { svg } = await response.json()
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(svg))
        const hash = [...new Uint8Array(digest)]
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
        results.push({ params, hash })
      }
    }
    return results
  })
  assert.ok(samples.length > 0)
  const expected = JSON.parse(
    execFileSync(
      python,
      [
        '-c',
        `
import hashlib, json, sys
from starweave import render_poster
print(json.dumps([
    hashlib.sha256(render_poster(**params).encode()).hexdigest()
    for params in json.load(sys.stdin)
]))
`,
      ],
      { input: JSON.stringify(samples.map((sample) => sample.params)), encoding: 'utf8' },
    ),
  )
  for (const [i, { params, hash }] of samples.entries()) {
    assert.equal(hash, expected[i], 'WebAssembly output diverged for ' + JSON.stringify(params))
  }
  console.log(`Matched ${samples.length} offline SVG digests against native Python`)
}
