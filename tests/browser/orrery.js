// Browser checks for a packaged Studio server and for the offline static site.
// The self-contained HTML gets a fresh context without network or editor state.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { dynamics } from '../../src/starweave/static/orrery-math.js'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:8741/'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const viewport = { width: 1440, height: 900 }
const context = await browser.newContext({ viewport })
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
context.on('request', (request) => {
  if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin)
    errors.push('Unexpected request: ' + request.url())
})
const get = (id) => page.locator('#' + id)
const ready = () => page.locator('#systemPage[aria-busy="false"]').waitFor()
async function change(id) {
  await get(id).click()
  await ready()
}
async function download(title) {
  await get('systemExport').click()
  const action = page.getByRole('dialog').getByRole('button', { name: new RegExp('^' + title) })
  await action.waitFor()
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()])
  return file
}
async function bytes(title) {
  return readFile(await (await download(title)).path())
}
async function upload(buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), get('systemOpen').click()])
  await chooser.setFiles({ name: 'system.json', mimeType: 'application/json', buffer })
}

// Compare changes on one machine. Canvas pixel values may differ across GPUs.
async function frame(canvas) {
  return canvas.evaluate(async (source) => {
    const copy = document.createElement('canvas')
    copy.width = 240
    copy.height = 100
    const ctx = copy.getContext('2d')
    ctx.drawImage(source, 0, 0, 240, 100)
    const pixels = ctx.getImageData(0, 0, 240, 100).data
    if (!pixels.some((v, i) => i % 4 !== 3 && v > 100)) throw new Error('Blank ' + source.id)
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)))
  })
}

async function checkMotion(tab) {
  const map = tab.locator('#systemMap')
  await tab.locator('#systemMode').click()
  await tab.locator('#timeTravel').press('Home')
  const initial = await frame(map)
  await tab.locator('#timeRate').selectOption('20')
  await tab.getByRole('button', { name: 'Play simulation' }).click()
  await tab.waitForFunction(() => parseFloat(document.querySelector('#dayDisplay').textContent) > 1)
  await tab.getByRole('button', { name: 'Pause simulation' }).click()
  assert.notDeepEqual(await frame(map), initial)
  // Narrow viewers expose rewind through the timeline.
  const rewind = tab.locator('#rewindSystem')
  if (await rewind.isVisible()) await rewind.click()
  else await tab.locator('#timeTravel').press('Home')
  assert.equal(Number(await tab.locator('#dayDisplay').innerText()), 0)
}

async function checkTransit(tab, project) {
  const body = project.planets[project.selected]
  const crossing = dynamics.event(project, body, project.day)
  assert.ok(crossing.transits)
  await tab.locator('#transitMode').click()
  const chart = tab.locator('#lightCurve')
  const signal = tab.locator('#signal')
  const midpoint = async () =>
    Number((await tab.locator('#readings dd').first().innerText()).replace('Day ', ''))
  assert.ok(Math.abs((await midpoint()) - crossing.mid) < 0.001)
  assert.equal(await signal.innerText(), '−' + (crossing.depth * 1e6).toFixed(2) + ' ppm')
  const center = await frame(chart)
  await chart.click({ position: { x: 55, y: 25 } })
  assert.equal(await signal.innerText(), '0.00 ppm')
  assert.ok(parseFloat(await tab.locator('#dayDisplay').innerText()) < 0)
  assert.notDeepEqual(await frame(chart), center)
  await tab.getByRole('button', { name: 'Play transit' }).click()
  await tab.waitForFunction(() => document.querySelector('#timeTravel').valueAsNumber > 0.05)
  await tab.getByRole('button', { name: 'Pause transit' }).click()
  await tab.locator('#nextPass').click()
  const next = crossing.mid + dynamics.period(project, body)
  assert.ok(Math.abs((await midpoint()) - next) < 0.001)
  await tab.locator('#measureMode').click()
  await tab.locator('#fluxNoise').selectOption('25')
  assert.match(await tab.locator('#fitResult').innerText(), /Fitted radius/)
  const [file] = await Promise.all([tab.waitForEvent('download'), tab.locator('#samples').click()])
  const text = (await readFile(await file.path(), 'utf8')).trim().split('\n')
  assert.equal(text.length, 502)
  assert.equal(text[0], 'day,separation_star_radii,observed_flux,noise_ppm,model_flux')
  assert.equal(Number(text[251].split(',')[3]), 25)
  assert.notEqual(text[251].split(',')[2], text[251].split(',')[4])
  await tab.locator('#measureMode').click()
  return next
}

async function checkViewer(file, project) {
  const folder = await mkdtemp(join(tmpdir(), 'starweave-orrery-'))
  const path = join(folder, 'system.html')
  const offline = await browser.newContext({ offline: true, viewport: { width: 390, height: 844 } })
  const viewer = await offline.newPage()
  viewer.on('pageerror', (error) => errors.push(error.message))
  offline.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push('Viewer used HTTP: ' + request.url())
  })
  try {
    await file.saveAs(path)
    await viewer.goto(pathToFileURL(path).href)
    assert.equal(await viewer.locator('#systemTitle').innerText(), project.seed)
    assert.equal(
      await viewer.locator('#bodyName').innerText(),
      project.planets[project.selected].name,
    )
    assert.deepEqual(
      await viewer.locator('#worldRows span').allTextContents(),
      project.planets.map((p) => p.name),
    )
    assert.equal(await viewer.locator('#editWorld').count(), 0)
    await checkMotion(viewer)
    await checkTransit(viewer, project)
    assert.ok(await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  } finally {
    await offline.close()
    await rm(folder, { recursive: true, force: true })
  }
}

// The displayed event, numerical download and planet position should agree.
function checkCurve(csv, project, mid) {
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  assert.equal(header, 'day,hours_from_mid,x_star_radii,z_star_radii,relative_flux,drop_ppm')
  assert.equal(rows.length, 501)
  const body = project.planets[project.selected]
  let previous = -Infinity
  for (const [i, line] of rows.entries()) {
    const [day, offset, x, z, flux, ppm] = line.split(',').map(Number)
    assert.ok(day > previous)
    previous = day
    assert.ok(Math.abs((day - mid) * 24 - offset) < 1e-7)
    if (i === 250) assert.equal(offset, 0)
    if (i === 0 || i === 500) assert.equal(flux, 1)
    const sample = dynamics.transit(project, body, day)
    assert.ok(Math.abs(x - sample.x) < 1e-8 && Math.abs(z - sample.z) < 1e-8)
    assert.ok(Math.abs(flux - sample.flux) < 1e-10)
    assert.ok(Math.abs(ppm - (1 - flux) * 1e6) < 2e-6)
  }
}

try {
  await page.goto(new URL('#orrery', url).href)
  await ready()
  if (process.env.STUDIO_STATIC) await context.setOffline(true)
  assert.equal(await get('systemTitle').innerText(), 'Solara')
  const original = await get('bodyName').innerText()
  const map = get('systemMap')
  await checkMotion(page)
  const initialMap = await frame(map)
  await map.press('ArrowRight')
  assert.notEqual(await get('bodyName').innerText(), original)
  await map.press('ArrowLeft')
  assert.equal(await get('bodyName').innerText(), original)

  const before = await frame(map)
  assert.deepEqual(before, initialMap, 'Inspecting another planet should preserve the original frame')
  await get('skyPlus').click()
  assert.equal(await get('skyZoom').innerText(), '125%')
  assert.notDeepEqual(await frame(map), before)
  await get('skyHome').click()
  assert.equal(await get('skyZoom').innerText(), '100%')
  for (const id of ['labelMode', 'pathMode', 'distanceMode']) {
    const pressed = await get(id).getAttribute('aria-pressed')
    await get(id).click()
    assert.equal(await get(id).getAttribute('aria-pressed'), String(pressed !== 'true'))
    await get(id).click()
  }

  await get('starSettings').click()
  await get('systemSeed').fill('Southern Cross')
  await change('generateSystem')
  assert.equal(await get('systemTitle').innerText(), 'Southern Cross')
  await change('systemUndo')
  assert.equal(await get('systemTitle').innerText(), 'Solara')

  const rows = page.locator('#worldRows button')
  const count = await rows.count()
  await get('addPlanet').click()
  await get('worldName').fill(original)
  await change('worldSave')
  await get('systemError')
    .filter({ hasText: /unique/i })
    .waitFor()
  await get('worldName').fill('Umbra')
  await change('worldSave')
  assert.equal(await rows.count(), count + 1)
  assert.equal(await get('bodyName').innerText(), 'Umbra')
  await get('editWorld').click()
  await change('worldRemove')
  assert.equal(await rows.count(), count)
  await page.getByRole('button', { name: 'Select ' + original, exact: true }).click()

  const name = 'Io & Étoile'
  await get('editWorld').click()
  await get('worldName').fill(name)
  await get('worldAxis').fill('0.63')
  await get('worldBiome').selectOption('forest')
  await get('worldRings').uncheck()
  await change('worldSave')
  assert.equal(await get('bodyName').innerText(), name)
  await change('systemUndo')
  assert.equal(await get('bodyName').innerText(), original)
  await change('systemRedo')
  assert.equal(await get('bodyName').innerText(), name)
  const json = await bytes('System JSON')
  const project = JSON.parse(json)
  const body = project.planets[project.selected]
  assert.equal(body.name, name)
  assert.equal(body.axis, 0.63)
  assert.equal(body.biome, 'forest')
  assert.equal(body.rings, false)
  assert.equal(project.day, 0)

  const portrait = await bytes('System portrait')
  assert.equal(portrait.subarray(1, 4).toString(), 'PNG')
  assert.deepEqual([portrait.readUInt32BE(16), portrait.readUInt32BE(20)], [3840, 2160])
  const mid = await checkTransit(page, project)
  checkCurve((await bytes('Light curve CSV')).toString(), project, mid)
  const miss = project.planets.find((p) => !dynamics.event(project, p, 0).transits)
  await page.getByRole('button', { name: 'Select ' + miss.name, exact: true }).click()
  assert.match(await get('eventLabel').innerText(), /No transit/)
  assert.equal(await get('signal').innerText(), '0.00 ppm')

  // Bad input must leave the active project usable. Restore the valid export
  // after changing the selection and epoch, then compare the complete model.
  await get('systemMode').click()
  await upload(Buffer.from('{"planets":[]}'))
  await get('toast')
    .filter({ hasText: /planet/i })
    .waitFor()
  assert.equal(await get('bodyName').innerText(), miss.name)
  await upload(json)
  await get('bodyName').filter({ hasText: name }).waitFor()
  await ready()
  assert.deepEqual(JSON.parse(await bytes('System JSON')), project)
  await checkViewer(await download('Interactive system'), project)

  await get('visitPlanet').click()
  await page.locator('#orbitPage[aria-busy="false"]').waitFor()
  assert.equal(await get('globeTitle').innerText(), name)
  assert.equal(await get('planetSubtitle').innerText(), 'Forest world')
  assert.equal(await get('planetRings').isChecked(), body.rings)
  await get('orrery').click()
  await ready()
  assert.deepEqual(JSON.parse(await bytes('System JSON')), project)
  assert.deepEqual(errors, [])
  console.log(
    'Orrery passed',
    process.env.STUDIO_STATIC ? 'offline static' : 'wheel',
    'and standalone HTML',
  )
} catch (error) {
  console.error(
    errors,
    await get('toast')
      .textContent({ timeout: 1000 })
      .catch(() => ''),
  )
  throw error
} finally {
  await browser.close()
}
