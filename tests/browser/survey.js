// Exercise Survey in the installed editor and in the offline WebAssembly site.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = new URL('#survey', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
context.on('request', (req) => {
  if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== url.origin)
    errors.push('Unexpected request: ' + req.url())
})

const get = (id) => page.locator('#sv' + id)
const text = (id) => get(id).textContent()
const click = (id) => get(id).click()
const ready = () => page.locator('#surveyPage[aria-busy="false"]').waitFor()
const action = (title) => get('Content').getByRole('button', { name: new RegExp('^' + title) })
async function period(expected) {
  await ready()
  const actual = Number(await text('Period'))
  assert.ok(Math.abs(actual - expected) < 0.003, actual + ' expected near ' + expected)
}
async function choose(name) {
  await click('Choose')
  await action(name).click()
  await ready()
  assert.equal(await text('Name'), name)
}
async function download(name) {
  await click('Export')
  const [file] = await Promise.all([page.waitForEvent('download'), action(name).click()])
  return readFile(await file.path())
}
async function csv(name) {
  const rows = (await download(name)).toString().trim().split('\n')
  return rows.slice(1).map((row) => row.split(',').map(Number))
}
async function upload(name, buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Import')])
  await chooser.setFiles({ name, buffer, mimeType: 'text/csv' })
}

try {
  await page.goto(url.href)
  await period(2.470613377)
  if (process.env.STUDIO_STATIC) await context.setOffline(true)
  assert.equal(await text('Name'), 'Kepler-1')
  assert.equal(await text('Status'), 'Periodic dip')
  assert.equal(await text('Events'), '14')
  await click('Source')
  const sources = await get('Content')
    .locator('a')
    .evaluateAll((links) => links.map((link) => link.hostname))
  assert.deepEqual(sources.sort(), ['archive.stsci.edu', 'exoplanetarchive.ipac.caltech.edu'])
  await click('Close')

  await choose('Kepler-6')
  await period(3.234699282)
  await click('Spectrum')
  assert.ok(Number(await text('Period')) > 4)
  await get('Trial').fill('3.2')
  await click('Inspect')
  await period(3.2)
  const peaks = get('Peaks').locator('button')
  await peaks.nth(1).click()
  assert.equal(await peaks.nth(1).getAttribute('aria-pressed'), 'true')
  await peaks.first().click()
  await period(3.234699282)
  await click('TimeSeries')
  await click('Curve')
  assert.equal(await get('Single').getAttribute('aria-pressed'), 'true')
  const which = await text('Which')
  await click('Next')
  assert.notEqual(await text('Which'), which)
  await click('Prev')
  assert.equal(await text('Which'), which)
  await click('Fold')
  await get('Scrub').press('Home')
  assert.ok(parseFloat(await text('Time')) < 0)
  await click('Center')
  assert.equal(parseFloat(await text('Time')), 0)
  await click('Play')
  await page.waitForFunction(() => document.querySelector('#svScrub').valueAsNumber < 0)
  await click('Play')

  // Invalid search settings leave the current analysis available.
  await click('Configure')
  await get('Min').fill('12')
  await get('Settings').getByRole('button', { name: 'Run search' }).click()
  await get('Problem').waitFor()
  await click('Defaults')
  await get('Min').fill('3')
  await get('Max').fill('4')
  await get('Trend').uncheck()
  await get('Settings').getByRole('button', { name: 'Run search' }).click()
  await period(3.234699282)
  assert.deepEqual(JSON.parse(await download('Analysis JSON')).settings, {
    minPeriod: 3,
    maxPeriod: 4,
    detrend: false,
  })

  await choose('Two planets')
  await period(2.82)
  const unmasked = await text('SampleCount')
  await click('Mask')
  await period(5.19)
  assert.notEqual(await text('SampleCount'), unmasked)
  assert.ok(await get('Masked').isVisible())
  await click('Mask')
  await period(2.82)
  assert.equal(await text('SampleCount'), unmasked)
  await choose('Eclipsing pair')
  await period(2.39)
  await click('Split')
  const [odd, even] = (await text('Odd')).split('/').map(parseFloat)
  assert.ok(odd - even > 0.4)
  await click('Double')
  await period(4.78)
  assert.ok(parseFloat(await text('Secondary')) > 0.8)
  await choose('Quiet star')
  assert.equal(await text('Status'), 'No clear detection')
  assert.ok(await get('Mask').isDisabled())
  assert.ok(await get('Play').isDisabled())

  // A rejected CSV must not replace the active dataset. Render an imported
  // filename as text everywhere, including the target picker.
  await upload('short.csv', Buffer.from('time,flux\n1,1\n'))
  await get('Content').filter({ hasText: /40/ }).waitFor()
  await click('Close')
  assert.equal(await text('Name'), 'Quiet star')
  const example = await readFile(new URL('../../examples/kepler.csv', import.meta.url))
  const label = '<img data-survey>star'
  await upload(label + '.csv', example)
  await get('Name').filter({ hasText: label }).waitFor()
  await period(2.470613377)
  assert.equal(await text('Name'), label)
  assert.ok(await get('Compare').isHidden())
  await click('Choose')
  assert.equal(await page.locator('img[data-survey]').count(), 0)
  assert.ok((await text('Content')).includes(label))
  await click('Close')

  const report = JSON.parse(await download('Analysis JSON'))
  const { time, flux } = report.observations
  assert.equal(report.target.name, label)
  assert.equal(report.selected.period.toFixed(5), await text('Period'))
  const curve = await csv('Light curve CSV')
  assert.equal(curve.length, 1410)
  for (const [i, [t, f, trend, normalized, offset]] of curve.entries()) {
    assert.equal(t, time[i])
    assert.equal(f, flux[i])
    assert.equal(normalized, f / trend)
    assert.ok(Math.abs(offset) <= report.selected.period / 2)
  }
  assert.deepEqual(
    await csv('Events CSV'),
    report.selected.events.map((e) => [e.cycle, e.time, e.depth, e.count]),
  )
  const spectrum = await csv('Periodogram CSV')
  assert.equal(spectrum.length, report.trialCount)
  assert.equal(Math.max(...spectrum.map((row) => row[1])), report.selected.score)
  const image = await download('4K figure')
  assert.equal(image.subarray(1, 4).toString(), 'PNG')
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [3840, 2160])

  await page.locator('#studio').click()
  assert.ok(await page.locator('#surveyPage').isHidden())
  await page.getByRole('button', { name: 'Survey', exact: true }).click()
  await ready()
  assert.equal(await text('Name'), label)
  await page.setViewportSize({ width: 390, height: 844 })
  await choose('Kepler-1')
  await period(2.470613377)
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Mobile overflow',
  )
  for (const width of [320, 375, 768, 1024, 1241, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Survey overflow at ' + width,
    )
    if (width === 320) {
      await page.locator('#studio').click()
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Studio overflow at ' + width,
      )
      await page.locator('#survey').click()
      await ready()
    }
  }
  assert.deepEqual(errors, [])
  console.log('Survey passed', process.env.STUDIO_STATIC ? 'offline static' : 'wheel')
} catch (error) {
  console.error(
    errors,
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(0, 1200)),
  )
  throw error
} finally {
  await browser.close()
}
