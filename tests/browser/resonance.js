// Same playback and recovery exercise in Studio, the offline site and Voyager.html.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const studio = new URL('#voyager?view=system', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
async function check(url, portable = false) {
  const ctx = await browser.newContext({
    offline: portable,
    viewport: { width: 1440, height: 900 },
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  ctx.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== url.origin) errors.push(r.url())
  })
  const get = (id) => page.locator('#' + id)
  const click = (id) => get(id).click()
  const text = (id) => get(id).innerText()
  const button = (name) => get('vyContent').getByRole('button', { name, exact: true })
  const download = async (name) => {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      button(name).click(),
    ])
    return readFile(await file.path())
  }
  const fits = async (width) => {
    await page.setViewportSize({ width, height: 810 })
    const issues = await page.evaluate(() =>
      ['html', '.vyWorkspace', '.vyToolbar', '#rsDeck', '#rsMenu', '#vyContent'].filter((s) => {
        const el = document.querySelector(s)
        return el.scrollWidth > el.clientWidth + 1
      }),
    )
    assert.deepEqual(issues, [], 'Horizontal scroll at ' + width + 'px in ' + issues)
  }
  try {
    if (process.env.STUDIO_STATIC) {
      const snapshot = page.waitForResponse((r) => r.url().endsWith('/voyager-data.json'))
      await page.goto(new URL('./', url).href)
      await (await snapshot).finished()
      await page.locator('#voyager:enabled').waitFor()
      await ctx.setOffline(true)
      await click('voyager')
      await click('vySystemTab')
    } else {
      await page.goto(url.href)
      if (portable) await click('vySystemTab')
    }
    await get('rsDeck').waitFor()
    assert.equal(await text('rsName'), 'TRAPPIST-1')
    assert.equal(await get('rsTracks').locator('.rsRow').count(), 7)
    assert.equal(await get('rsTracks').locator('.rsLane').first().locator('i').count(), 16)
    assert.equal(await get('rsSound').getAttribute('aria-pressed'), 'false')
    await click('rsSound')
    await page.waitForFunction(() => Number(document.getElementById('rsSeek').value) > 40)
    assert.equal(await get('rsSound').getAttribute('aria-pressed'), 'true')
    await click('rsPlay')
    assert.equal(await text('rsPlay'), 'Play')
    await click('rsSound')
    await get('rsSeek').fill('4000')
    assert.equal(await text('rsDay'), 'Day 6.0433')
    await click('rsStart')
    await click('rsRatio')
    assert.equal(await get('vyContent').locator('.rsPair svg').count(), 6)
    assert.doesNotMatch(await text('vyContent'), /<svg/)
    assert.match(await text('vyContent'), /1\.6031/)
    await get('vyContent').locator('.rsPair').first().click()
    assert.equal(await get('rsTracks').locator('.rsMuted').count(), 5)
    await click('rsPlay')
    await get('rsTracks').getByRole('button', { name: 'Inspect TRAPPIST-1 e' }).click()
    await click('rsSolo')
    assert.equal(await get('rsTracks').locator('.rsMuted').count(), 6)
    await get('rsScale').selectOption('physical')
    await get('rsSpeed').selectOption('2')
    await click('rsLabels')
    await get('rsSeek').fill('7000')
    await click('vyExport')
    const wav = await download('Stereo WAV · 20 seconds')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.length, 44 + 20 * 44100 * 4)
    assert.ok(wav.subarray(44).some((x) => x))
    await click('vyExport')
    const png = await download('System PNG')
    assert.equal(png.toString('ascii', 1, 4), 'PNG')
    if (portable) {
      const video = 'WebM with sound · 20 seconds'
      await click('vyExport')
      await button(video).click()
      await button('Cancel').click()
      await click('vyExport')
      const film = await download(video)
      assert.equal(film.readUInt32BE(0), 0x1a45dfa3)
      assert.ok(film.includes(Buffer.from('A_OPUS')))
      assert.ok(film.includes(Buffer.from('V_VP')))
      assert.equal(await get('rsSeek').inputValue(), '7000')
    }
    if (!portable) {
      await click('vyExport')
      await button('Share this selection').click()
      const share = new URL(await get('vyContent').getByLabel('Shareable URL').inputValue())
      assert.match(share.hash, /view=system/)
      await click('vyClose')
      await click('rsStart')
      await get('rsHost').selectOption('Kepler-90 i')
      assert.equal(await text('rsName'), 'KOI-351')
      await page.evaluate((hash) => (location.hash = hash), share.hash)
      await get('rsName').getByText('TRAPPIST-1', { exact: true }).waitFor()
      assert.equal(await get('rsSound').getAttribute('aria-pressed'), 'false')
      assert.equal(await get('rsSeek').inputValue(), '7000')
      assert.equal(await get('rsSpeed').inputValue(), '2')
      assert.equal(await get('rsScale').inputValue(), 'physical')
      assert.equal(await get('rsLabels').getAttribute('aria-pressed'), 'false')
      assert.equal(await get('rsTracks').locator('.rsMuted').count(), 6)
    }
    for (const width of [1172, 981, 861, 680, 390, 320]) {
      await fits(width)
      assert.ok(
        await page.locator('.rsControls').evaluate((el) => el.offsetHeight <= 38),
        'Wrapped controls at ' + width,
      )
    }
    await click('rsLaunch')
    await fits(320)
    await fits(1440)
    assert.match(await text('rsCount'), /^5,761 samples · 69 simulated crossings/)
    await button('Find period').click()
    await get('rsFits').locator('strong').waitFor()
    assert.match(await text('rsFits'), /1\.51086 d/)
    await button('Mask dip & search').click()
    await get('rsFits').locator('strong').nth(1).waitFor()
    assert.match(await text('rsFits'), /2\.42209 d/)
    assert.match(await text('rsCount'), /masked/)
    const csv = (await download('Save original CSV')).toString().trim().split('\n')
    assert.equal(csv.length, 5762)
    assert.equal(csv[0], 'time,flux')
    assert.equal(Number(csv.at(-1).split(',')[0]), 40)
    await button('Clear masks').click()
    assert.equal(await text('rsFits'), '')
    await get('rsSources').locator('input').first().uncheck()
    assert.match(await text('rsCount'), /42 simulated crossings/)
    await get('rsSpan').selectOption('20')
    await get('rsNoise').selectOption('500')
    assert.match(await text('rsCount'), /2,881 samples/)
    await button('Find period').click()
    await click('vyClose')
    await click('rsLaunch')
    assert.equal(await text('rsFits'), '')
    if (!portable) {
      await button('Open in Survey').click()
      await page.locator('#surveyPage[aria-busy=false]').waitFor()
      assert.equal(await text('svName'), 'TRAPPIST-1')
      assert.match((await text('svMission')).toLowerCase(), /simulation/)
      assert.match(await text('svSampleCount'), /5,761/)
      await click('voyager')
    } else await click('vyClose')
    await click('vyFind')
    const input = get('vyContent').getByRole('searchbox')
    await input.fill('1RXS J160929.1-210524 b')
    await input.press('Enter')
    await get('rsEmpty').waitFor()
    assert.match(await text('rsEmpty'), /No orbital period/)
    await get('rsHost').selectOption('TRAPPIST-1 e')
    await get('rsTracks').getByRole('button', { name: 'Mute TRAPPIST-1 c', exact: true }).click()
    assert.equal(await get('rsTracks').locator('.rsMuted').count(), 1)
    await get('rsSeek').fill('15990')
    await get('rsSpeed').selectOption('4')
    await click('rsPlay')
    await page.waitForFunction(() => Number(document.getElementById('rsSeek').value) < 15000)
    assert.match(await text('rsTicks'), /^24.17 d/)
    await click('rsPlay')
    await click('rsPlay')
    await click('vyMapTab')
    await click('vySystemTab')
    assert.equal(await text('rsPlay'), 'Play')
    await page.evaluate(
      () => (location.hash = '#voyager?view=system&planet=55+Cnc+e&day=Infinity&speed=12345'),
    )
    await get('rsName').getByText('55 Cnc', { exact: true }).waitFor()
    assert.equal(await get('rsSpeed').inputValue(), '1')
    assert.equal(await text('rsDay'), 'Day 0')
    assert.deepEqual(errors, [])
    console.log(
      'System verified',
      portable ? 'offline download' : process.env.STUDIO_STATIC ? 'offline static site' : 'Studio',
    )
  } finally {
    await ctx.close()
  }
}
const temporary = await mkdtemp(join(tmpdir(), 'starweave-system-'))
try {
  await check(studio)
  if (!process.env.STUDIO_STATIC) {
    const zip = fileURLToPath(new URL('../../examples/voyager.zip', import.meta.url))
    execFileSync(process.env.VERIFY_PYTHON || 'python3', ['-m', 'zipfile', '-e', zip, temporary])
    await check(pathToFileURL(join(temporary, 'Voyager.html')), true)
  }
} finally {
  await browser.close()
  await rm(temporary, { recursive: true, force: true })
}
