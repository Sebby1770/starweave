// Replay the same velocity analysis in Studio, an offline site and the ZIP.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const temp = await mkdtemp(join(tmpdir(), 'starweave-doppler-'))
const python = process.env.VERIFY_PYTHON || 'python3'
const site = process.env.STUDIO_STATIC
const studio = new URL('#voyager?view=doppler', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
async function check(url, portable = false) {
  const context = await browser.newContext({
    offline: portable,
    viewport: { width: 1440, height: 900 },
  })
  const page = await context.newPage()
  const issues = []
  page.on('pageerror', (e) => {
    console.error(e)
    issues.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text())
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== url.origin) issues.push(r.url())
  })
  const get = (id) => page.locator('#' + id)
  const text = (id) => get(id).innerText()
  const click = (id) => get(id).click()
  const pressed = async (id) => (await get(id).getAttribute('aria-pressed')) === 'true'
  const button = (name) => get('vyContent').getByRole('button', { name, exact: true })
  const ready = () => page.locator('#vyDopplerView[aria-busy=false]').waitFor()
  const period = async (expected) =>
    assert.ok(
      Math.abs(parseFloat(await text('dpPeriod')) - expected) < 1e-4,
      await text('dpPeriod'),
    )
  async function target(id) {
    await get('dpTarget').selectOption(id)
    await ready()
    assert.equal(await get('dpTarget').inputValue(), id)
  }
  async function solve(id) {
    await click(id)
    await ready()
  }
  async function download(name) {
    await click('vyExport')
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      button(name).click(),
    ])
    return readFile(await file.path())
  }
  async function verify(source, count) {
    const raw = await download('Doppler report JSON')
    const report = JSON.parse(raw)
    assert.equal(report.source, source)
    assert.equal(report.models.length, count)
    const path = join(temp, 'doppler.json')
    await writeFile(path, raw)
    const verdict = execFileSync(python, ['-m', 'starweave', 'voyager', '--verify-doppler', path], {
      encoding: 'utf8',
    })
    assert.match(verdict, /Consistent Doppler report/)
    return report
  }
  async function fits(width) {
    await page.setViewportSize({ width, height: 820 })
    const overflow = await page.evaluate(() =>
      [
        'html',
        '.vyWorkspace',
        '.vyToolbar',
        '.vyModes',
        '#dpMenu',
        '#dpDeck',
        '#dpTabs',
        '#dpSide',
        '#vyContent',
      ].filter((s) => {
        const el = document.querySelector(s)
        return el && el.scrollWidth > el.clientWidth + 1
      }),
    )
    assert.deepEqual(overflow, [], 'Horizontal overflow at ' + width + ' in ' + overflow)
  }
  try {
    if (site) {
      const observations = ['voyager-data.json', 'doppler-data.json'].map((name) =>
        page.waitForResponse((r) => r.url().endsWith('/' + name)),
      )
      await page.goto(new URL('./', url).href)
      for (const response of await Promise.all(observations)) await response.finished()
      await page.locator('#voyager:enabled').waitFor()
      await context.setOffline(true)
      await click('voyager')
      await click('vyDopplerTab')
    } else {
      await page.goto(url.href)
      if (portable) await click('vyDopplerTab')
    }
    await ready()
    assert.equal(await text('dpName'), '51 Peg')
    assert.match(await text('dpSource'), /41 velocities/)
    await period(4.23077)
    assert.match(await text('dpK'), /55\.89/)
    assert.match(await text('dpMass'), /0\.4654/)
    assert.equal(await get('dpPeaks').locator('button').count(), 3)

    await get('dpSeek').fill('500')
    assert.equal(await text('dpShift'), 'Approaching')
    await get('dpSeek').fill('0')
    assert.equal(await text('dpShift'), 'Moving away')
    await click('dpSound')
    await page.waitForFunction(() => Number(document.getElementById('dpSeek').value) > 2)
    await click('dpPlay')
    assert.ok(await pressed('dpSound'))
    await click('dpSound')
    assert.equal(await pressed('dpSound'), false)
    await click('dpTimeline')
    await get('dpChart').press('Escape')
    await get('dpChart').press('ArrowRight')
    await get('dpTip').waitFor()
    assert.match(await text('dpTip'), /Observation 1\b/)
    await get('dpChart').press('Enter')
    assert.ok(await pressed('dpFolded'))
    assert.equal(await get('dpSeek').inputValue(), '0')
    await click('dpExpand')
    assert.ok(await pressed('dpPower'))
    const peaks = get('dpPeaks').locator('button')
    await peaks.nth(1).click()
    await ready()
    await period(4.21213)
    await peaks.nth(0).click()
    await ready()
    await period(4.23077)
    await click('dpRange')
    await get('vyContent').getByLabel('Shortest period in days').fill('4')
    await get('vyContent').getByLabel('Longest period in days').fill('5')
    await button('Search').click()
    await ready()
    await period(4.23077)
    await click('dpTrial')
    const trial = get('vyContent').getByLabel('Period in days')
    await trial.fill('7')
    await button('Fit period').click()
    await get('vyContent').getByRole('alert').waitFor()
    await trial.fill('4.4')
    await trial.press('Enter')
    await ready()
    await period(4.4)
    await solve('dpReset')
    await solve('dpHoldout')
    assert.match(await text('dpForecast'), /30.*11.*3\.43.*39\.1/)
    if (portable) {
      const report = await verify('51-peg', 1)
      assert.equal(report.trainCount, 30)
      const rows = (await download('Velocities CSV')).toString().trim().split('\n')
      assert.equal(rows.length, 42)
      assert.equal(rows[0], 'time,rv,error,prediction,residual,subset')
      assert.equal(rows.filter((s) => s.endsWith(',test')).length, 11)
      for (const row of rows.slice(1)) {
        const [, rv, , prediction, residual] = row.split(',').map(Number)
        assert.ok(Math.abs(rv - prediction - residual) < 1e-9)
      }
      const still = await download('Orbit PNG · 1920 × 1080')
      assert.deepEqual([still.readUInt32BE(16), still.readUInt32BE(20)], [1920, 1080])
      const wav = await download('Orbit WAV · 12 seconds')
      assert.equal(wav.length, 44 + 12 * 48000 * 4)
      assert.equal(wav.readUInt16LE(22), 2)
      assert.ok(wav.subarray(44).some((x) => x))
      const movie = await download('Orbit WebM · with sound')
      assert.equal(movie.readUInt32BE(0), 0x1a45dfa3)
      assert.ok(movie.includes(Buffer.from('V_VP')))
      assert.ok(movie.includes(Buffer.from('A_OPUS')))
    }

    await target('hd-3651')
    await solve('dpHoldout')
    assert.match(await text('dpForecast'), /6\.42/)
    await solve('dpEllipse')
    await period(62.46479)
    assert.match(await text('dpForecast'), /2\.45/)
    assert.equal(await text('dpE'), '0.761')
    for (const width of [320, 375, 760, 861, 981, 1172, 1440]) await fits(width)
    await click('dpResiduals')
    await get('dpSeek').fill('359')
    if (!portable) {
      await click('vyExport')
      await button('Share this selection').click()
      const link = new URL(await get('vyContent').getByLabel('Shareable URL').inputValue())
      assert.match(link.hash, /view=doppler/)
      await click('vyClose')
      await target('51-peg')
      await page.evaluate((hash) => (location.hash = hash), link.hash)
      await get('dpName').getByText('HD 3651', { exact: true }).waitFor()
      await ready()
      assert.ok(await pressed('dpEllipse'))
      assert.ok(await pressed('dpHoldout'))
      assert.ok(await pressed('dpResiduals'))
      assert.equal(await get('dpSeek').inputValue(), '359')
      await period(62.46479)
    }
    await target('gj-876')
    await period(60.95238)
    await click('dpDuel')
    await button('Predictions CSV').waitFor()
    await fits(320)
    const models = get('dpScores').locator('button')
    assert.equal(await models.count(), 4)
    assert.equal(await models.last().getAttribute('aria-pressed'), 'true')
    assert.match(await text('dpVerdict'), /30\.16 m\/s/)
    await models.nth(2).click()
    assert.match(await text('dpCaption'), /Eccentric/)
    const [prediction] = await Promise.all([
      page.waitForEvent('download'),
      button('Predictions CSV').click(),
    ])
    const predictions = (await readFile(await prediction.path(), 'utf8')).trim().split('\n')
    assert.equal(predictions.length, 40)
    assert.equal(predictions[0], 'time,rv,error,constant,circular,eccentric,two_signals')
    await button('Open fit').click()
    await ready()
    assert.ok(await pressed('dpHoldout'))
    assert.ok(await pressed('dpEllipse'))
    await solve('dpReset')
    await fits(1440)
    await solve('dpRemove')
    await period(30.20305)
    assert.match(await text('dpCompare'), /60\.952/)
    if (portable) await verify('gj-876', 2)
    await solve('dpRemove')
    await period(60.95238)
    await click('dpSound')
    await page.locator('#dpSound[aria-pressed=true]').waitFor()
    await click('dpMap')
    assert.equal(await text('vyName'), 'GJ 876 b')
    await solve('vyMeasure')
    assert.equal(await text('dpName'), 'GJ 876')
    assert.equal(await text('dpPlay'), 'Play')
    assert.equal(await pressed('dpSound'), false)

    // Import a known signal and check the local data never enters a share link.
    const upload = async (csv) => {
      await get('vyContent')
        .locator('input[type=file]')
        .setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
      await button('Open & fit').click()
    }
    await click('dpImport')
    await upload('time,rv,error\n0,1,0.25')
    await get('vyContent').getByRole('alert').waitFor()
    assert.equal(await text('dpName'), 'GJ 876')
    const csv = Array.from({ length: 64 }, (_, i) => {
      const t = i + 0.3 * Math.cos(i * i)
      return [t, 31 + 5 * Math.sin((2 * Math.PI * t) / 8.75), 0.2].join(',')
    })
    await upload(['time,rv,error', ...csv].join('\n'))
    await get('vyDialog').waitFor({ state: 'hidden' })
    await ready()
    await period(8.75)
    assert.equal(await get('dpTarget').inputValue(), 'local')
    assert.ok(await get('dpMap').isHidden())
    await click('vyExport')
    assert.equal(await button('Share this selection').count(), 0)
    await click('vyClose')
    if (portable) await verify('local', 1)
    await click('vyGravityTab')
    await get('gvDeck').waitFor()
    await solve('vyDopplerTab')
    assert.deepEqual(issues, [])
    console.log(
      'Doppler verified',
      portable ? 'offline download' : site ? 'offline static build' : 'Studio',
    )
  } finally {
    await context.close()
  }
}
try {
  await check(studio)
  if (!site) {
    // If the optional velocity table fails to load, navigation and local
    // analysis must remain available in the rest of Voyager.
    const page = await browser.newPage()
    await page.route('**/doppler-data.json', (route) => route.abort())
    await page.goto(studio.href)
    await page
      .locator('#dpBusy')
      .filter({ hasText: 'archived velocities' })
      .waitFor({ timeout: 7000 })
    await page.locator('#vyMapTab').click()
    await page.locator('#vySky').waitFor()
    await page.locator('#vyDopplerTab').click()
    await page.locator('#dpImport').click()
    await page
      .locator('#vyContent input[type=file]')
      .setInputFiles(fileURLToPath(new URL('../../scripts/data/51-peg.csv', import.meta.url)))
    await page.getByRole('button', { name: 'Open & fit' }).click()
    await page.locator('#dpPeriod').filter({ hasText: '4.2307' }).waitFor()
    await page.close()
    const zip = fileURLToPath(new URL('../../examples/voyager.zip', import.meta.url))
    execFileSync(python, ['-m', 'zipfile', '-e', zip, temp])
    await check(pathToFileURL(join(temp, 'Voyager.html')), true)
  }
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
