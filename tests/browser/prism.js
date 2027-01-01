// Exercise the installed wheel, the disconnected static site and the exact
// download. The measurement reports go back through the Python entry point.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
const site = process.env.STUDIO_STATIC
const python = process.env.VERIFY_PYTHON || 'python3'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const temp = await mkdtemp(join(tmpdir(), 'starweave-prism-'))
const studio = new URL('#voyager?view=prism', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
const file = (name) => fileURLToPath(new URL('../../' + name, import.meta.url))
async function exercise(url, portable = false) {
  const context = await browser.newContext({
    offline: portable,
    viewport: { width: 1440, height: 900 },
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== url.origin) errors.push(r.url())
  })
  const get = (id) => page.locator('#' + id)
  const click = (id) => get(id).click()
  const text = (id) => get(id).innerText()
  const button = (name) => get('vyContent').getByRole('button', { name, exact: true })
  const dismiss = () => click('vyClose')
  const band = (name) => get('prBands').getByRole('button', { name }).click()
  const put = async (name, buffer) =>
    get('prFile').setInputFiles({
      name,
      buffer,
      mimeType: name.endsWith('json') ? 'application/json' : 'text/csv',
    })
  async function download(name) {
    const [d] = await Promise.all([
      page.waitForEvent('download', { timeout: 100000 }),
      button(name).click(),
    ])
    return readFile(await d.path())
  }
  async function save(name) {
    await click('vyExport')
    return download(name)
  }
  async function report(source) {
    const data = await save('Prism report JSON')
    const path = join(temp, 'result.json')
    await writeFile(path, data)
    const verdict = execFileSync(python, ['-m', 'starweave', 'voyager', '--verify-prism', path], {
      encoding: 'utf8',
    })
    assert.match(verdict, /Consistent Prism report/)
    assert.equal(JSON.parse(data).source, source)
    return data
  }
  async function fits(width) {
    await page.setViewportSize({ width, height: 820 })
    const overflow = await page.evaluate(() =>
      [
        'html',
        '.vyWorkspace',
        '.vyModes',
        '.vyToolbar',
        '#prMenu',
        '#prSide',
        '#prDeck',
        '#prKey',
        '#vyContent',
      ].filter((s) => {
        const el = document.querySelector(s)
        return el && el.scrollWidth > el.clientWidth + 1
      }),
    )
    assert.deepEqual(overflow, [], 'Overflow at ' + width + ' in ' + overflow)
  }
  try {
    if (site) {
      const responses = ['voyager-data.json', 'doppler-data.json', 'prism-data.json'].map((name) =>
        page.waitForResponse((r) => r.url().endsWith('/' + name)),
      )
      await page.goto(new URL('./', url).href)
      for (const r of await Promise.all(responses)) await r.finished()
      await page.locator('#voyager:enabled').waitFor()
      await context.setOffline(true)
      await click('voyager')
      await click('vyPrismTab')
    } else {
      await page.goto(url.href)
      if (portable) await click('vyPrismTab')
    }
    await get('prName').waitFor()
    assert.equal(await text('prName'), 'WASP-39 b')
    assert.equal(await text('prValue'), '+1,086.6')
    assert.match(await text('prError'), /58\.9 ppm/)
    assert.equal(await get('prBands').locator('button').count(), 4)
    await get('prPlot').press('Home')
    assert.match(await text('prWave'), /^0.5315/)
    await get('prPlot').press('ArrowRight')
    assert.equal(await text('prSample'), '2 / 207')
    await click('prPlay')
    await page.waitForFunction(
      () => document.querySelector('#prPlot').getAttribute('aria-valuenow') > 3,
    )
    await click('prPlay')
    assert.match(await text('prPlay'), /Resume/)
    await click('prSound')
    await page.locator('#prSound[aria-pressed=true]').waitFor()
    await click('prRows')
    await get('vyContent').locator('tbody button').first().click()
    await click('prSound')
    await click('prOverlay')
    assert.match(await text('prBand'), /G395H/)
    for (const w of [320, 350, 375, 401, 530, 680, 861, 1024, 1190, 1440]) await fits(w)
    await band(/Sulfur/)
    assert.match(await text('prValue'), /253\.4/)
    await click('prNoise')
    const stats = page.locator('.prResults')
    assert.match(await stats.innerText(), /365 \/ 4,096/)
    await button('Correlated').click()
    assert.doesNotMatch(await stats.innerText(), /365 \/ 4,096/)
    const noise = await download('Noise trials CSV')
    assert.equal(noise.toString().trim().split('\n').length, 4097)
    await band(/Water vapor/)
    assert.equal(await get('prOverlay').isVisible(), false)
    await click('prReset')
    await click('prEdit')
    const start = page.getByLabel('Band start')
    await start.fill('4.56')
    assert.ok(await button('Apply windows').isDisabled())
    const placement = page.getByLabel('Window placement')
    await placement.fill('0')
    assert.ok(await button('Apply windows').isEnabled())
    await button('Restore original windows').click()
    await start.fill('4.25')
    await button('Apply windows').click()
    assert.equal(await get('prZoom').getAttribute('aria-pressed'), 'true')
    await click('prFlat')
    const raw = await report('wasp-39-prism')
    assert.equal(JSON.parse(raw).windows[2], 4.25)
    assert.equal(JSON.parse(raw).baseline, 'flat')
    if (!portable) {
      await click('vyExport')
      await button('Share this selection').click()
      const link = await page.getByLabel('Shareable URL').inputValue()
      assert.equal(
        new URLSearchParams(link.split('?').at(-1)).get('bands'),
        '3.75,3.96,4.25,4.46,4.55,4.75',
      )
      await dismiss()
      await click('prReset')
      await page.goto(link)
      await page.locator('#prFlat[aria-pressed=true]').waitFor()
      assert.deepEqual(await report('wasp-39-prism'), raw)
    }
    await click('prReset')
    await click('prCompare')
    assert.equal(await page.locator('.prCompareRow').count(), 4)
    await page.locator('.prCompareRow').filter({ hasText: 'LHS 475 b' }).click()
    assert.equal(await text('prValue'), '-17.1')
    await click('prMap')
    assert.equal(await text('vyName'), 'LHS 475 b')
    await click('vyAtmosphere')
    assert.equal(await text('prName'), 'LHS 475 b')
    await get('prTarget').selectOption('hip-67522-g395h')
    assert.equal(await text('prValue'), '+1,281.9')
    await get('prTarget').selectOption('wasp-39-g395h')
    assert.equal(await text('prValue'), '+1,014.2')
    await click('prCompare')
    const csv = await download('Comparison CSV')
    assert.match(csv.toString(), /lhs-475-g395h/)
    const data = await save('Spectrum CSV')
    await put('spectrum.csv', data)
    await get('prName').filter({ hasText: 'Local CSV' }).waitFor()
    assert.equal(await text('prValue'), '+1,014.2')
    const local = await report('local')
    assert.equal(JSON.parse(local).rows.length, 344)
    await click('vyExport')
    assert.equal(await button('Share this selection').count(), 0)
    await dismiss()
    await put('bad.csv', Buffer.from('bad,data\n'))
    await get('vyTitle').filter({ hasText: 'Cannot open' }).waitFor()
    await dismiss()
    const bad = JSON.parse(local)
    bad.result.error = 0
    await put('bad.json', Buffer.from(JSON.stringify(bad)))
    await get('vyContent').filter({ hasText: 'does not match' }).waitFor()
    await dismiss()
    assert.equal(await text('prValue'), '+1,014.2')
    await put('saved.json', raw)
    await button('View spectrum').click()
    assert.deepEqual(await report('wasp-39-prism'), raw)
    await put('local.json', local)
    await button('View spectrum').click()
    assert.deepEqual(await report('local'), local)
    if (portable) {
      const image = await save('Spectrum PNG · 1920 × 1080')
      assert.equal(image.readUInt32BE(16), 1920)
      assert.equal(image.readUInt32BE(20), 1080)
      const wav = await save('Spectrum WAV · 16 seconds')
      assert.equal(wav.length, 44 + 16 * 48000 * 4)
      assert.equal(wav.readUInt16LE(22), 2)
      if (await page.evaluate(() => !!globalThis.VideoEncoder)) {
        await click('vyExport')
        await button('Spectrum WebM · with sound').click()
        await button('Cancel').click()
        await get('vyDialog').waitFor({ state: 'hidden' })
      }
    }
    await click('vyDopplerTab')
    await get('dpName').waitFor()
    await click('vyMapTab')
    await get('vySky').waitFor()
    assert.deepEqual(errors, [])
    console.log('Prism verified', portable ? 'Voyager.zip' : site ? 'offline site' : 'Studio')
  } finally {
    await context.close()
  }
}
try {
  await exercise(studio)
  if (!site) {
    execFileSync(python, ['-m', 'zipfile', '-e', file('examples/voyager.zip'), temp])
    await exercise(pathToFileURL(join(temp, 'Voyager.html')), true)
    const page = await browser.newPage()
    await page.route('**/prism-data.json', (r) => r.abort())
    await page.goto(studio.href)
    await page.locator('#prMissing').waitFor()
    await page.locator('#prFile').setInputFiles(file('scripts/data/prism/wasp-39-prism.csv'))
    await page.locator('#prName').filter({ hasText: 'Local CSV' }).waitFor()
    await page.locator('#vyMapTab').click()
    await page.locator('#vySky').waitFor()
  }
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
