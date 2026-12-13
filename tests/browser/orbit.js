// Exercise the installed package or the static site at its actual deployment URL.
// The latter has to support a full editing session disconnected after launch.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:8741/'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
})
const errors = []
context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)))
const page = await context.newPage()
context.on('request', (req) => {
  if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(url).origin)
    errors.push('Unexpected request: ' + req.url())
})
const get = (id) => page.locator('#' + id)
const click = (id) => get(id).click()
const text = (id) => get(id).innerText()
const ready = () => page.locator('#orbitPage[aria-busy="false"]').waitFor()
async function edit(id) {
  await click(id)
  await ready()
}
async function changeSeed(value) {
  await get('worldSeed').fill(value)
  await get('worldSeed').press('Enter')
  await ready()
  assert.equal(await text('globeTitle'), value)
}

// Compare the same renderer within a session, without machine-specific fixtures.
async function frame(canvas) {
  return canvas.evaluate(async (source) => {
    const copy = document.createElement('canvas')
    copy.width = 160
    copy.height = 100
    const ctx = copy.getContext('2d')
    ctx.drawImage(source, 0, 0, 160, 100)
    const pixels = ctx.getImageData(0, 0, 160, 100).data
    if (!pixels.some((v, i) => i % 4 !== 3 && v > 80)) throw new Error('Blank planet')
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)))
  })
}

async function download(title) {
  await click('planetExport')
  const action = page.getByRole('dialog').getByRole('button', { name: new RegExp('^' + title) })
  await action.waitFor()
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: title === 'Flight video' ? 240000 : 30000 }),
    action.click(),
  ])
  return file
}
async function bytes(title) {
  return readFile(await (await download(title)).path())
}
async function upload(buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('planetOpen')])
  await chooser.setFiles({ name: 'planet.json', mimeType: 'application/json', buffer })
}

async function checkImages() {
  const portrait = await bytes('Planet portrait')
  const surface = await bytes('Surface map')
  const height = await bytes('Height map')
  for (const png of [portrait, surface, height]) {
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.deepEqual(
      [png.readUInt32BE(16), png.readUInt32BE(20)],
      png === portrait ? [3840, 2160] : [1024, 512],
    )
  }
  assert.notDeepEqual(surface, height)
  const glb = await bytes('3D model')
  assert.equal(glb.toString('ascii', 0, 4), 'glTF')
  assert.equal(glb.readUInt32LE(4), 2)
  assert.equal(glb.readUInt32LE(8), glb.length)
  const end = 20 + glb.readUInt32LE(12)
  const model = JSON.parse(glb.toString('utf8', 20, end))
  const { byteOffset, byteLength } = model.bufferViews[model.images[0].bufferView]
  const start = end + 8 + byteOffset
  assert.deepEqual(
    glb.subarray(start, start + byteLength),
    surface,
    'GLB should embed the exported surface texture',
  )
}

async function checkVideo() {
  const supported = await page.evaluate(async () => {
    const { canEncode } = await import('./video.js')
    return canEncode({ width: 1280, height: 720, fps: 24, sound: true })
  })
  if (!supported) return 'WebM unavailable'
  const file = await download('Flight video')
  const movie = await readFile(await file.path())
  assert.equal(movie.readUInt32BE(0), 0x1a45dfa3)
  assert.ok(movie.includes('V_VP9') || movie.includes('V_VP8'))
  assert.ok(movie.includes('A_OPUS'))
  const metadata = await page.evaluate(
    (src) =>
      new Promise((resolve, reject) => {
        const video = document.createElement('video')
        video.onerror = () => reject(new Error(video.error.message))
        video.onloadedmetadata = () =>
          resolve([video.videoWidth, video.videoHeight, video.duration])
        video.preload = 'metadata'
        video.src = src
      }),
    file.url(),
  )
  assert.deepEqual(metadata, [1280, 720, 4])
  return '4s WebM'
}

async function checkPlayer(file, project) {
  const folder = await mkdtemp(join(tmpdir(), 'starweave-orbit-'))
  const path = join(folder, 'planet.html')
  const player = await context.newPage()
  player.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push('Player used HTTP: ' + request.url())
  })
  try {
    await file.saveAs(path)
    await context.setOffline(true)
    await player.goto(pathToFileURL(path).href)
    await player.locator('#reset:enabled').waitFor()
    assert.equal(await player.locator('h1').innerText(), project.seed)
    assert.deepEqual(
      await player.locator('#stops button').allTextContents(),
      project.waypoints.map((point) => point.name),
    )
    const canvas = player.locator('main canvas')
    const first = await frame(canvas)
    await player.locator('#stops button').last().click()
    await player
      .locator('#stops button[aria-pressed=true]')
      .filter({ hasText: project.waypoints.at(-1).name })
      .waitFor()
    assert.notDeepEqual(await frame(canvas), first)
    await player.locator('#seek').press('Home')
    await player.locator('#play').click()
    await player.waitForFunction(() => document.querySelector('#seek').valueAsNumber > 0.05)
    await player.getByRole('button', { name: 'Pause' }).click()
    await player.locator('#seek').press('End')
    await player.getByRole('button', { name: 'Replay' }).waitFor()
    assert.equal(await player.locator('#clock').innerText(), '0:04 / 0:04')
  } finally {
    await player.close()
    // The local editor still needs loopback access after testing the file player.
    if (!process.env.STUDIO_STATIC) await context.setOffline(false)
    await rm(folder, { recursive: true, force: true })
  }
}

try {
  await page.goto(new URL('#orbit', url).href)
  await ready()
  if (process.env.STUDIO_STATIC) await context.setOffline(true)
  const renderer = await get('globeSurface').getAttribute('data-renderer')
  assert.ok(['webgl2', 'software'].includes(renderer))
  assert.equal(await text('globeTitle'), 'Aurelia')
  const globe = page.locator('#globeSurface canvas')
  const original = await frame(globe)
  const seed = 'Astra & Ω'
  await changeSeed(seed)
  const regenerated = await frame(globe)
  assert.notDeepEqual(regenerated, original)
  await page.getByRole('button', { name: 'Forest', exact: true }).click()
  await ready()
  assert.equal(await text('planetSubtitle'), 'Forest world')
  assert.ok(Math.abs(parseFloat(await text('waterCoverage')) - 32) < 1)
  assert.notDeepEqual(await frame(globe), regenerated)
  await get('sea').press('ArrowRight')
  await ready()
  assert.equal(await get('sea').inputValue(), '33')
  await edit('planetUndo')
  assert.equal(await get('sea').inputValue(), '32')
  await edit('planetRedo')
  assert.equal(await get('sea').inputValue(), '33')

  const start = await text('position')
  await click('orbitSpin')
  await page.locator('#orbitSpin[aria-pressed=true]').waitFor()
  await page.waitForFunction(
    (initial) => document.querySelector('#position').innerText !== initial,
    start,
  )
  await click('orbitSpin')
  await page.locator('#orbitSpin[aria-pressed=false]').waitFor()
  await click('planetIn')
  await get('planetScale').filter({ hasText: '120%' }).waitFor()
  await click('mapMode')
  const map = get('flatMap')
  await map.waitFor()
  const surface = await frame(map)
  for (const layer of ['height', 'moisture', 'lights']) {
    await page.locator('[data-layer="' + layer + '"]').click()
    assert.notDeepEqual(await frame(map), surface)
    assert.match(await text('mapSample'), /^\d+%$/)
  }
  await map.press('ArrowLeft')
  await page.locator('[data-layer="surface"]').click()
  assert.match(await text('mapSample'), /^(Land|Water)$/)
  const { width, height } = await map.boundingBox()
  await map.click({ position: { x: width / 4, y: height / 4 } })
  await get('position').filter({ hasText: /N .*W/ }).waitFor()
  await click('globeMode')
  await click('appendStop')
  assert.ok(Math.abs(Number(await get('lat').inputValue()) - 45) < 1)
  assert.ok(Math.abs(Number(await get('lon').inputValue()) + 90) < 1)
  assert.equal(await get('zoom').inputValue(), '1.2')
  await get('placeName').fill('Meridian')
  await edit('orbitSaveView')
  const menu = (i) => page.getByRole('button', { name: 'Edit view ' + i, exact: true }).click()
  const names = () => page.locator('#destinations b').allTextContents()
  await menu(4)
  await get('lat').fill('36')
  await get('lon').fill('-87')
  await edit('orbitSaveView')
  await menu(4)
  await edit('moveBack')
  assert.equal((await names())[2], 'Meridian')
  for (const i of [4, 2]) {
    await menu(i)
    await edit('removeStop')
  }
  assert.deepEqual(await names(), ['First light', 'Meridian'])
  await click('tripOptions')
  await get('tripDuration').selectOption('2')
  await get('tripScore').selectOption('pulse')
  await get('flightOptions').getByRole('button', { name: 'Apply settings' }).click()
  await ready()
  assert.equal(await text('routeSummary'), '2 views · 4s')
  await click('flightMute')
  await get('flightPlay').click()
  await page.waitForFunction(() => document.querySelector('#routeSeek').valueAsNumber > 0.05)
  await page.getByRole('button', { name: 'Pause flight' }).click()
  await page.getByRole('button', { name: 'Unmute flight' }).click()
  await get('routeSeek').press('End')
  await get('flightTime').filter({ hasText: '0:04' }).waitFor()

  const json = await bytes('Planet JSON')
  const project = JSON.parse(json)
  assert.equal(project.seed, seed)
  assert.equal(project.biome, 'forest')
  assert.equal(project.sea, 33)
  assert.equal(project.score, 'pulse')
  assert.deepEqual(project.waypoints[1], { name: 'Meridian', lat: 36, lon: -87, zoom: 1.2 })
  await changeSeed('Distant harbor')
  await upload(Buffer.from('{"waypoints":[]}'))
  await get('toast')
    .filter({ hasText: /waypoints/ })
    .waitFor()
  assert.equal(await text('globeTitle'), 'Distant harbor')
  await upload(json)
  await get('globeTitle').filter({ hasText: seed }).waitFor()
  assert.deepEqual(JSON.parse(await bytes('Planet JSON')), project)
  await checkImages()
  const video = await checkVideo()

  // A driver reset in mid-session should leave a usable globe and route.
  if (renderer === 'webgl2') {
    const lost = await globe.evaluate((canvas) => {
      const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
      extension?.loseContext()
      return Boolean(extension)
    })
    if (lost) await page.locator('#globeSurface[data-renderer="software"]').waitFor()
  }
  const first = await frame(globe)
  await page.getByRole('button', { name: 'Go to Meridian' }).click()
  await get('flightTime').filter({ hasText: '0:02' }).waitFor()
  assert.notDeepEqual(await frame(globe), first)
  await page.getByRole('button', { name: 'Go to First light' }).click()
  await get('flightTime').filter({ hasText: '0:00' }).waitFor()
  await checkPlayer(await download('Interactive globe'), project)

  // Incoming links open a snapshot. Opening it alone must not destroy a draft.
  const draft = () => page.evaluate(() => localStorage.getItem('starweave.orbit.v1'))
  const stored = await draft()
  const linked = { ...project, seed: 'Fire & Ice #2' }
  await page.evaluate((data) => {
    location.hash = 'orbit=' + encodeURIComponent(JSON.stringify(data))
  }, linked)
  await get('globeTitle').filter({ hasText: linked.seed }).waitFor()
  await ready()
  assert.equal(await draft(), stored)
  await edit('planetRings')
  assert.equal(new URL(page.url()).hash, '#orbit')
  assert.equal(JSON.parse(await draft()).seed, linked.seed)

  await page.setViewportSize({ width: 390, height: 844 })
  await click('mapMode')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('globeMode')
  await click('studio')
  await get('poster').waitFor()
  await click('orbit')
  await ready()
  assert.equal(await text('globeTitle'), linked.seed)
  assert.deepEqual(errors, [])
  console.log(
    'Orbit passed',
    process.env.STUDIO_STATIC ? 'offline static' : 'wheel',
    renderer,
    video,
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
