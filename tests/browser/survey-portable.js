// Check the exact public download in a disconnected browser with no server.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const python = process.env.VERIFY_PYTHON || 'python3'
const dir = await mkdtemp(join(tmpdir(), 'starweave-survey-'))
const archive = fileURLToPath(new URL('../../examples/survey.zip', import.meta.url))
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const context = await browser.newContext({ offline: true, viewport: { width: 360, height: 800 } })
const page = await context.newPage()
const errors = []
let workers = 0
page.on('worker', () => {
  workers++
})
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
context.on('request', (req) => {
  if (/^https?:/.test(req.url())) errors.push(req.url())
})
const get = (id) => page.locator('#sv' + id)
const ready = () => page.locator('#surveyPage[aria-busy="false"]').waitFor()
const action = (name) => get('Content').getByRole('button', { name: new RegExp('^' + name) })
const check = async () => {
  await ready()
  await get('Export').click()
  const [file] = await Promise.all([page.waitForEvent('download'), action('Analysis JSON').click()])
  const path = await file.path()
  const raw = await readFile(path, 'utf8')
  const out = execFileSync(python, ['-m', 'starweave', 'survey', '--verify', path], {
    encoding: 'utf8',
  })
  assert.match(out, /Consistent Survey fit/)
  assert.ok(out.includes(await get('Period').innerText()))
  return JSON.parse(raw)
}
try {
  execFileSync(python, ['-m', 'zipfile', '-e', archive, dir])
  await page.goto(pathToFileURL(join(dir, 'Survey.html')).href)
  const kepler = await check()
  assert.equal(kepler.target.kic, '11446443')
  assert.equal(workers, 1, 'Use the search worker even without a network connection')
  await get('Forecast').click()
  const rows = get('ForecastTable').locator('tbody tr')
  assert.equal(await rows.count(), 10)
  assert.equal(await rows.filter({ hasText: '—' }).count(), 1)
  assert.equal(await rows.filter({ hasText: '1.048%' }).count(), 1)
  await get('Close').click()
  const altered = structuredClone(kepler)
  altered.selected.depth += 0.01
  const changed = join(dir, 'changed.json')
  await writeFile(changed, JSON.stringify(altered))
  const invalid = spawnSync(python, ['-m', 'starweave', 'survey', '--verify', changed], {
    encoding: 'utf8',
  })
  assert.equal(invalid.status, 2)
  assert.match(invalid.stderr, /Inconsistent/)
  await get('Choose').click()
  await action('Two planets').click()
  await ready()
  await get('Mask').click()
  const twin = await check()
  assert.ok(Math.abs(twin.mask.period - 2.82) < 0.002)
  assert.ok(Math.abs(twin.selected.period - 5.19) < 0.005)
  await get('Choose').click()
  await action('Quiet star').click()
  assert.equal((await check()).selected.detected, false)

  const privateFile = join(dir, 'local.html')
  execFileSync(python, [
    '-m',
    'starweave',
    'survey',
    '--csv',
    join(dir, 'kepler.csv'),
    '--out',
    privateFile,
  ])
  await page.goto(pathToFileURL(privateFile).href)
  const blind = await check()
  assert.deepEqual(blind.selected, kepler.selected)
  assert.equal(blind.target.id, 'local')
  assert.equal(await get('Compare').isVisible(), false)
  assert.deepEqual(errors, [])
  console.log(
    'Offline Survey passed worker, prediction, CSV, Python consistency and altered-report checks.',
  )
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
