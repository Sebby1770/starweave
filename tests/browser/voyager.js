// Check identical user flows in the installed editor, offline static build
// and the exact file a visitor gets by downloading examples/voyager.zip.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const studio = new URL('#voyager', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
async function check(url, portable) {
  const ctx = await browser.newContext({
    offline: portable,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url)
  })
  ctx.on('requestfailed', (r) => console.error(r.url().slice(0, 140), r.failure()))
  ctx.on('request', (req) => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== url.origin)
      errors.push(req.url())
  })
  const get = (id) => page.locator('#vy' + id)
  const text = (id) => get(id).textContent()
  const click = (id) => get(id).click()
  const modal = (name) => get('Content').getByRole('button', { name, exact: true })
  const lookup = async (name) => {
    await click('Find')
    const input = get('Content').getByRole('searchbox')
    await input.fill(name)
    await input.press('Enter')
    await get('Dialog').waitFor({ state: 'hidden', timeout: 3500 })
  }
  async function download(name) {
    await click('Export')
    const [file] = await Promise.all([page.waitForEvent('download'), modal(name).click()])
    return readFile(await file.path())
  }
  async function fits(width) {
    await page.setViewportSize({ width, height: 800 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.equal(overflow, 0, 'overflow at ' + width)
  }
  try {
    if (process.env.STUDIO_STATIC) {
      const snapshot = page.waitForResponse((r) => r.url().endsWith('/voyager-data.json'))
      await page.goto(new URL('./', url).href)
      await (await snapshot).finished()
      await page.locator('#voyager:enabled').waitFor()
      await ctx.setOffline(true)
      await page.locator('#voyager').click()
    } else await page.goto(url.href)
    await get('Name').waitFor()
    assert.equal(await text('Name'), 'TRAPPIST-1 e')
    assert.equal(await text('Total'), '543 planets')
    assert.equal(await text('Systems'), '329 systems · within 100 ly')
    assert.equal(await get('Family').getByRole('button').count(), 7)
    await get('Family').getByRole('button', { name: 'TRAPPIST-1 b' }).click()
    assert.equal(await text('Name'), 'TRAPPIST-1 b')
    await click('Add')
    await click('Compare')
    assert.ok((await text('Content')).includes('Earth'))
    const comparison = get('Content').getByRole('region', { name: 'Planet comparison' })
    assert.equal(await comparison.locator('tr').first().locator('th').count(), 9)
    assert.ok(await comparison.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await fits(375)
    assert.ok(await comparison.evaluate((el) => el.scrollWidth > el.clientWidth))
    await fits(1440)
    await click('Close')
    await get('Sky').press('+')
    await page.waitForFunction(() => document.querySelector('#vyZoom').textContent === '1.4×')
    await click('Spin')
    await click('ListTab')
    assert.equal(await get('Spin').getAttribute('aria-pressed'), 'false')
    assert.equal(await get('Rows').locator('tr').count(), 50)
    await click('NextPage')
    assert.match(await text('Page'), /^51–100/)
    await get('Columns').getByRole('button', { name: 'Year' }).click()
    await get('Rows').getByRole('button').first().click()
    assert.equal(await text('Name'), '51 Peg b')
    await get('Method').selectOption('Transit')
    assert.equal(await text('Total'), '110 planets')
    const csv = await download('Filtered CSV · 110 planets')
    assert.equal(csv.toString().trim().split('\n').length, 111)
    await click('Clear')
    await get('Year').press('Home')
    assert.equal(await text('Through'), '1992')
    assert.equal(await text('Total'), '0 planets')
    await click('Play')
    await page.waitForFunction(() => document.querySelector('#vyThrough').textContent !== '1992')
    await click('Play')
    await get('Year').press('End')
    await get('Range').selectOption({ label: 'All distances' })
    await click('PlotTab')
    assert.equal(await text('Plotted'), '6,055 of 6,460 planets · log scales')
    await get('Metric').selectOption('mass')
    assert.match(await text('Plotted'), /of 6,460 planets/)
    const png = await download('Plot PNG')
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    await click('MapTab')
    await click('Clear')
    await click('Add') // replace the TRAPPIST-1 stop
    assert.equal(await text('Count'), '1')
    await lookup('Proxima Centauri b')
    assert.equal(await text('Name'), 'Proxima Cen b')
    await click('Add')
    await click('Route')
    await modal('Optimize').click()
    assert.match(await text('Content'), /Saved /)
    await modal('Play tour').click()
    assert.equal(await text('Name'), 'Proxima Cen b')
    await click('Journey')
    const route = (await download('Route CSV · ordered stops')).toString().trim().split('\n')
    assert.equal(route.length, 3)
    assert.match(route[1], /^"Proxima Cen b"/)
    if (!portable) {
      await click('Export')
      await modal('Share this selection').click()
      const link = await get('Content').getByRole('textbox').inputValue()
      assert.deepEqual(new URLSearchParams(link.split('?')[1]).getAll('stop'), [
        'Proxima Cen b',
        'TRAPPIST-1 e',
      ])
      await page.evaluate(() => (location.hash = 'voyager?within=25'))
      await get('Dialog').waitFor({ state: 'hidden', timeout: 3500 })
      assert.equal(await text('Total'), '85 planets')
      await page.evaluate((hash) => (location.hash = hash), new URL(link).hash)
      await page.waitForFunction(() => document.querySelector('#vyCount').textContent === '2')
    }
    for (const width of [320, 375, 390, 560, 768, 870, 975, 1024, 1110, 1280, 1440])
      await fits(width)
    await lookup('Kepler-1')
    assert.equal(await text('Name'), 'TrES-2 b')
    assert.equal(await get('Survey').isVisible(), !portable)
    if (!portable) {
      await lookup('Kepler-6 b')
      await click('Survey')
      await page.locator('#surveyPage[aria-busy="false"]').waitFor()
      assert.equal(await page.locator('#svName').textContent(), 'Kepler-6')
      await page.locator('#voyager').click()
      assert.equal(await text('Name'), 'Kepler-6 b')
      await click('Visit')
      await page.locator('#orbitPage[aria-busy="false"]').waitFor()
      assert.equal(await page.locator('#worldSeed').inputValue(), 'Kepler-6 b')
      await page.locator('#voyager').click()
      await click('Help')
      await page.evaluate(() => (location.hash = 'survey'))
      await page.locator('#surveyPage').waitFor({ state: 'visible' })
      assert.equal(await get('Dialog').isVisible(), false)
      await page.locator('#studio').click()
      assert.match(await page.title(), /Starweave Studio/)
    }
    assert.deepEqual(errors, [])
    console.log(
      'Voyager verified',
      portable ? 'offline download' : process.env.STUDIO_STATIC ? 'offline static build' : 'Studio',
    )
  } finally {
    await ctx.close()
  }
}
const temp = await mkdtemp(join(tmpdir(), 'starweave-voyager-'))
try {
  await check(studio, false)
  if (!process.env.STUDIO_STATIC) {
    const zip = fileURLToPath(new URL('../../examples/voyager.zip', import.meta.url))
    execFileSync(process.env.VERIFY_PYTHON || 'python3', ['-m', 'zipfile', '-e', zip, temp])
    await check(pathToFileURL(join(temp, 'Voyager.html')), true)
  }
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
