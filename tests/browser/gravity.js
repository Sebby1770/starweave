// One experiment, replayed in the installed viewer, offline site and ZIP.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const temp = await mkdtemp(join(tmpdir(), 'starweave-gravity-'))
const python = process.env.VERIFY_PYTHON || 'python3'
const site = process.env.STUDIO_STATIC
const studio = new URL('#voyager?view=gravity', process.env.STUDIO_URL || 'http://127.0.0.1:8741/')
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
  const click = (id) => get(id).click()
  const value = (id) => get(id).inputValue()
  const text = (id) => get(id).innerText()
  const ready = () => page.locator('#vyGravityView[aria-busy=false]').waitFor()
  const button = (name) => get('vyContent').getByRole('button', { name, exact: true })
  async function download(name) {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      button(name).click(),
    ])
    return readFile(await file.path())
  }
  async function change(id, n) {
    await get(id).selectOption(String(n))
    await ready()
  }
  async function lookup(name) {
    await click('vyFind')
    const find = get('vyContent').getByRole('searchbox')
    await find.fill(name)
    await find.press('Enter')
    await get('vyDialog').waitFor({ state: 'hidden' })
    await ready()
  }
  async function fits(width) {
    await page.setViewportSize({ width, height: 820 })
    const overflow = await page.evaluate(() =>
      ['html', '.vyWorkspace', '.vyToolbar', '#gvDeck', '#gvSide', '#vyContent', '#gvGrid'].filter(
        (s) => {
          const el = document.querySelector(s)
          return el && el.scrollWidth > el.clientWidth + 1
        },
      ),
    )
    assert.deepEqual(overflow, [], 'Horizontal overflow at ' + width + ' in ' + overflow)
  }
  try {
    if (site) {
      const snapshot = page.waitForResponse((r) => r.url().endsWith('/voyager-data.json'))
      await page.goto(new URL('./', url).href)
      await (await snapshot).finished()
      await page.locator('#voyager:enabled').waitFor()
      await context.setOffline(true)
      await click('voyager')
      await click('vyGravityTab')
    } else {
      await page.goto(url.href)
      if (portable) await click('vyGravityTab')
    }
    await ready()
    assert.equal(await text('gvName'), 'TRAPPIST-1')
    assert.equal(await get('gvTarget').locator('option').count(), 7)
    assert.equal(await value('gvKick'), '3')
    assert.equal(await value('gvMass'), '1')
    await get('gvSeek').fill('1024')
    assert.match(await text('gvGap'), /7\.418M km/)
    await click('vyExport')
    const raw = await download('Gravity snapshot JSON')
    const snapshot = JSON.parse(raw)
    assert.equal(snapshot.sample, 1024)
    assert.equal(snapshot.input.target, 3)
    if (portable) {
      const report = join(temp, 'snapshot.json')
      const { writeFile } = await import('node:fs/promises')
      await writeFile(report, raw)
      const verdict = execFileSync(
        python,
        ['-m', 'starweave', 'voyager', '--verify-gravity', report],
        { encoding: 'utf8' },
      )
      assert.match(verdict, /Consistent Gravity snapshot/)
      await click('vyExport')
      const still = await download('Orbit PNG · 1920 × 1080')
      assert.deepEqual([still.readUInt32BE(16), still.readUInt32BE(20)], [1920, 1080])
      await click('vyExport')
      const wav = await download('Orbit WAV · 16 seconds')
      assert.equal(wav.length, 44 + 16 * 44100 * 4)
      assert.ok(wav.subarray(44).some((v) => v))
      await click('vyExport')
      const clip = await download('Orbit WebM · with sound')
      assert.ok(clip.includes(Buffer.from('A_OPUS')))
      assert.equal(clip.readUInt32BE(0), 0x1a45dfa3)
      assert.ok(clip.includes(Buffer.from('V_VP')))
    }
    await click('vyExport')
    const csv = (await download('Trajectory CSV · TRAPPIST-1 e')).toString().trim().split('\n')
    assert.equal(csv.length, 2051)
    assert.equal(csv.at(-1).split(',')[2], 'experiment')
    assert.equal(csv.at(-1).split(',')[0], String(snapshot.day))
    await click('gvStart')
    assert.equal(await text('gvGap'), '0 km')
    await click('gvSound')
    await page.waitForFunction(() => Number(document.getElementById('gvSeek').value) > 2)
    await click('gvPlay')
    assert.equal(await get('gvSound').getAttribute('aria-pressed'), 'true')
    await click('gvSound')
    await click('gvPeak')
    assert.equal(await value('gvSeek'), '772')
    await click('gvNear')
    assert.notEqual(await value('gvSeek'), '772')
    await click('gvIn')
    assert.equal(await text('gvZoom'), '1.25×')
    await get('gvSky').press('Home')
    assert.equal(await text('gvZoom'), '1×')
    await click('gvGhost')
    assert.ok(await get('gvReference').isHidden())
    await click('gvGhost')
    await click('gvReset')
    await ready()
    assert.equal(await text('gvGap'), '0 km')
    await change('gvExample', 1)
    assert.equal(await value('gvFocus'), '0')
    assert.equal(await value('gvTarget'), '1')
    assert.equal(await value('gvMass'), '30')
    for (const k of ['radius', 'speed', 'gap', 'energy', 'wobble']) {
      await change('gvMetric', k)
      assert.doesNotMatch(await text('gvTest'), /NaN|Infinity/)
    }
    await change('gvExample', 3)
    await get('gvStop').waitFor()
    assert.match(await text('gvStop'), /Kepler-36/)
    assert.equal(await get('gvSeek').getAttribute('max'), '92')
    const upload = (buffer) =>
      get('gvFile').setInputFiles({ name: 'model.json', mimeType: 'application/json', buffer })
    snapshot.experiment.state[1] += 0.01
    await upload(Buffer.from(JSON.stringify(snapshot)))
    await get('vyDialog').waitFor()
    assert.match(await text('vyTitle'), /Snapshot unavailable/)
    await click('vyClose')
    assert.equal(await text('gvName'), 'Kepler-36')
    await upload(raw)
    await get('gvName').getByText('TRAPPIST-1', { exact: true }).waitFor()
    assert.equal(await value('gvSeek'), '1024')
    assert.equal(await get('gvStop').isVisible(), false)
    await click('gvSweep')
    await button('Scan CSV').waitFor()
    await click('vyClose')
    await click('gvSweep')
    await page.locator('#gvChoices .bordered:enabled').waitFor()
    const cells = get('gvGrid').locator('button')
    assert.equal(await cells.count(), 81)
    assert.equal(await cells.nth(59).getAttribute('aria-pressed'), 'true')
    const batch = (await download('Scan CSV')).toString().trim().split('\n')
    assert.equal(batch.length, 82)
    assert.equal(batch[59].split(',')[7], '0')
    assert.ok(batch.some((line) => line.includes('stopped,,,')))
    await fits(320)
    await cells.nth(58).click()
    await cells.nth(58).press('ArrowRight')
    assert.equal(await cells.nth(59).getAttribute('aria-pressed'), 'true')
    await button('Replay selected').click()
    await ready()
    assert.equal(await value('gvKick'), '3')
    assert.equal(await value('gvLaps'), '16')
    assert.equal(await value('gvSeek'), '512')
    for (const width of [320, 375, 760, 861, 981, 1172, 1440]) await fits(width)
    await lookup('HD 110067 c')
    await get('gvEmpty').waitFor()
    assert.equal(await value('gvTarget'), '-1')
    await change('gvTarget', 0)
    assert.ok(await get('gvNotice').isVisible())
    await change('gvExample', 4)
    // The open orbit's only crossing precedes the preset's starting frame.
    const initial = Number(await value('gvSeek'))
    await change('gvSpeed', 0.25)
    await click('gvSound')
    await page.waitForFunction(() => {
      const sample = Number(document.getElementById('gvSeek').value)
      return sample > 1 && sample < 20
    })
    await click('gvPlay')
    assert.ok(Number(await value('gvSeek')) < initial)
    await click('gvSound')
    await change('gvSpeed', 1)
    await get('gvKick').fill('-30')
    await get('gvKick').press('Enter')
    await ready()
    assert.equal(await text('gvSteps'), '4096')
    if (!portable) {
      await click('vyExport')
      await button('Share this selection').click()
      const link = new URL(await get('vyContent').getByLabel('Shareable URL').inputValue())
      assert.match(link.hash, /view=gravity/)
      await click('vyClose')
      await change('gvExample', 0)
      await page.evaluate((hash) => (location.hash = hash), link.hash)
      await get('gvName').getByText('51 Peg', { exact: true }).waitFor()
      await ready()
      assert.equal(await value('gvKick'), '-30')
    }
    await click('gvPlay')
    await click('vySystemTab')
    await get('rsDeck').waitFor()
    await click('vyMapTab')
    await click('vyGravityTab')
    await ready()
    assert.equal(await text('gvPlay'), 'Play')
    assert.deepEqual(issues, [])
    console.log(
      'Gravity verified',
      portable ? 'offline download' : site ? 'offline site' : 'Studio',
    )
  } finally {
    await context.close()
  }
}
try {
  await check(studio)
  if (!site) {
    const zip = fileURLToPath(new URL('../../examples/voyager.zip', import.meta.url))
    execFileSync(python, ['-m', 'zipfile', '-e', zip, temp])
    await check(pathToFileURL(join(temp, 'Voyager.html')), true)
  }
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
