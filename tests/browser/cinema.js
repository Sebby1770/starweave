// Run from smoke.js in the same browser and Studio session. The static build
// stays offline through editing, playback, imports and all film downloads.
import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Read a copy to avoid changing how the player's canvas is accelerated.
async function frameDigest(page) {
  return page.locator('canvas').evaluate(async (canvas) => {
    const { width, height } = canvas
    const copy = document.createElement('canvas')
    copy.width = width
    copy.height = height
    const ctx = copy.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(canvas, 0, 0)
    const pixels = ctx.getImageData(0, 0, width, height).data
    if (!pixels.some((v) => v > 40 && v < 255)) throw new Error('Blank frame')
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)))
  })
}

function checkScore(wav) {
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.subarray(8, 12).toString(), 'WAVE')
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt32LE(24), 48000)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.length, 44 + 4 * 48000 * 4)
  let left = 0,
    right = 0,
    difference = 0
  for (let i = 44; i < wav.length; i += 4) {
    const a = wav.readInt16LE(i)
    const b = wav.readInt16LE(i + 2)
    left += a * a
    right += b * b
    difference += (a - b) ** 2
  }
  assert.ok(left && right && difference, 'The stereo export needs two audible, distinct channels')
}

async function checkScreening(context, file, project) {
  // Download paths have no extension. Preserve .html so Chromium treats this
  // as a standalone file, with no Studio origin or server to fall back to.
  const dir = await mkdtemp(join(tmpdir(), 'starweave-screening-'))
  const path = join(dir, 'screening.html')
  const screen = await context.newPage()
  const errors = []
  screen.on('pageerror', (error) => errors.push(error.message))
  screen.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push(request.url())
  })
  try {
    await file.saveAs(path)
    await context.setOffline(true)
    await screen.goto(pathToFileURL(path).href)
    await screen.waitForSelector('#start:enabled')
    assert.equal(await screen.locator('header strong').innerText(), project.title)
    assert.equal(await screen.locator('#position').getAttribute('max'), '4')
    const first = await frameDigest(screen)
    const button = (name) => screen.getByRole('button', { name, exact: true })
    await button('Play').click()
    await screen.waitForFunction(() => document.querySelector('#position').valueAsNumber > 0.1)
    await button('Pause').click()
    await button('Mute').click()
    await button('Unmute').click()
    await screen.locator('#position').press('End')
    assert.notDeepEqual(await frameDigest(screen), first)
    await button('Replay').click()
    await screen.waitForFunction(() => document.querySelector('#position').valueAsNumber < 4)
    await button('Pause').click()
    await screen.locator('#position').press('Home')
    assert.deepEqual(await frameDigest(screen), first, 'Seeking back should reproduce every pixel')
    assert.deepEqual(errors, [])
  } finally {
    await screen.close()
    await context.setOffline(Boolean(process.env.STUDIO_STATIC))
    await rm(dir, { recursive: true, force: true })
  }
}

export async function checkCinema(page) {
  const context = page.context()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const settled = () => page.locator('#cinemaPage[aria-busy="false"]').waitFor()
  const clips = () => page.locator('#clips span').allTextContents()
  const scene = () => page.locator('#sceneName').innerText()
  const change = async (selector, value) => {
    await page.selectOption(selector, value)
    await settled()
  }
  const click = async (name) => {
    await button(name).click()
    await settled()
  }
  const download = async (title) => {
    await button('Export film').click()
    const action = page.getByRole('dialog').getByRole('button', { name: new RegExp('^' + title) })
    const timeout = title.includes('WebM') ? 120000 : 15000
    try {
      const [file] = await Promise.all([page.waitForEvent('download', { timeout }), action.click()])
      assert.equal(await file.failure(), null)
      return file
    } catch (cause) {
      const message = await page.locator('#toast').textContent()
      throw new Error(`Failed to export ${title}. Last Studio message was "${message}"`, { cause })
    }
  }
  const bytes = async (title) => readFile(await (await download(title)).path())
  const open = async (data) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      button('Open film').click(),
    ])
    await chooser.setFiles({ name: 'edit.json', mimeType: 'application/json', buffer: data })
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  const seed = await page.locator('h1').innerText()
  await click('Cinema')
  const initial = await clips()
  assert.deepEqual(initial, ['Vesper Ridge', 'Halcyon', 'Neon Tide', 'Emberfall'])
  assert.equal(await page.locator('#seekFilm').getAttribute('max'), '16')
  assert.equal(await page.locator('#filmName').innerText(), 'Afterglow')
  await button('Play film').click()
  await page.waitForFunction(() => document.querySelector('#seekFilm').valueAsNumber > 0.1)
  await button('Pause film').click()
  await button('Mute preview').click()
  await button('Unmute preview').click()
  await button('Next shot').click()
  assert.equal(await scene(), initial[1])
  await button('Previous shot').click()
  assert.equal(await scene(), initial[0])
  await page.locator('#clips button').nth(2).click()
  await click('Move shot earlier')
  assert.deepEqual(await clips(), [initial[0], initial[2], initial[1], initial[3]])
  await click('Undo film edit')
  assert.deepEqual(await clips(), initial)
  await click('Redo film edit')
  assert.equal(await scene(), initial[2])
  await click('Duplicate shot')
  assert.equal((await clips()).length, 5)
  await click('Remove shot')
  assert.equal((await clips()).length, 4)

  // Build a short two-scene film and exercise both sides of the poster editor.
  const title = 'East <shore> & dusk'
  const label = 'Light </script> λ'
  await button('New film').click()
  await page.getByLabel('Film name').fill(title)
  await click('Start with Studio poster')
  assert.deepEqual(await clips(), [seed])
  assert.ok(await button('Remove shot').isDisabled())
  await click('Shorten shot')
  await click('Shorten shot')
  assert.ok(await button('Shorten shot').isDisabled())
  await change('#motion', 'left')
  await change('#transition', 'fade')
  await page.locator('#shotLabel').fill(label)
  // The same click must commit the label on blur and open the picker.
  await button('Add shot').click()
  await page.locator('#inspire').getByRole('button', { name: 'Halcyon' }).click()
  await settled()
  await click('Shorten shot')
  await click('Shorten shot')
  await change('#motion', 'still')
  await change('#transition', 'cut')
  await button('Edit in Studio').click()
  await page.waitForSelector('#updateShot:enabled')
  const second = 'Glass shore'
  await page.getByLabel('Seed phrase').fill(second)
  await page.getByRole('heading', { name: second, exact: true }).waitFor()
  await click('Update shot')
  assert.deepEqual(await clips(), [seed, second])
  await change('#score', 'silent')
  assert.ok(await page.locator('#wave').isHidden())
  assert.ok(await button('Mute preview').isDisabled())
  await button('Export film').click()
  await page.getByRole('dialog').waitFor()
  assert.equal(await page.getByRole('button', { name: /^Soundtrack WAV/ }).count(), 0)
  await page.keyboard.press('Escape')
  await change('#score', 'pulse')
  assert.ok(await page.locator('#wave').isVisible())
  assert.ok(await button('Mute preview').isEnabled())
  await change('#format', 'portrait')
  assert.equal(await page.locator('#seekFilm').getAttribute('max'), '4')

  const json = await bytes('Project JSON')
  const project = JSON.parse(json)
  assert.equal(project.title, title)
  assert.equal(project.format, 'portrait')
  assert.equal(project.score, 'pulse')
  assert.deepEqual(
    project.shots.map((s) => [s.recipe.seed, s.seconds, s.motion, s.transition, s.label]),
    [
      [seed, 2, 'left', 'fade', label],
      [second, 2, 'still', 'cut', ''],
    ],
  )
  const png = await bytes('Current frame')
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [720, 1280])
  checkScore(await bytes('Soundtrack WAV'))
  const encoded = []
  for (const [label, width, height] of [
    ['WebM video', 720, 1280],
    ['High resolution WebM', 1080, 1920],
  ]) {
    const supported = await page.evaluate(
      async (options) => {
        const { canEncode } = await import('./video.js')
        return canEncode(options)
      },
      { width, height, fps: 24, sound: true },
    )
    if (!supported) continue
    const file = await download(label)
    const movie = await readFile(await file.path())
    assert.equal(movie.readUInt32BE(0), 0x1a45dfa3)
    assert.ok(movie.includes('V_VP9') || movie.includes('V_VP8'))
    assert.ok(movie.includes('A_OPUS'))
    const metadata = await page.evaluate(
      (url) =>
        new Promise((resolve, reject) => {
          const video = document.createElement('video')
          video.preload = 'metadata'
          video.onerror = () => reject(new Error(video.error.message))
          video.onloadedmetadata = () =>
            resolve([video.videoWidth, video.videoHeight, video.duration])
          video.src = url
        }),
      file.url(),
    )
    assert.deepEqual(metadata, [width, height, 4])
    encoded.push(width + '×' + height)
    await page.locator('#encoding').waitFor({ state: 'hidden' })
  }
  await checkScreening(context, await download('HTML player'), project)

  // Invalid files must leave the current cut intact. A valid import should
  // replace an edit and survive a fresh page load via the local draft.
  await open(Buffer.from('{"shots":[],"shots":[{"recipe":{"seed":"Ambiguous"}}]}'))
  await page
    .locator('#toast')
    .filter({ hasText: /unique fields/ })
    .waitFor()
  assert.deepEqual(JSON.parse(await bytes('Project JSON')), project)
  await open(Buffer.from(JSON.stringify({ ...project, shots: [] })))
  await page
    .locator('#toast')
    .filter({ hasText: /1 to 8 shots/ })
    .waitFor()
  assert.deepEqual(JSON.parse(await bytes('Project JSON')), project)
  await change('#format', 'square')
  await open(json)
  await page.waitForFunction(() => document.querySelector('#format').value === 'portrait')
  await settled()
  assert.deepEqual(JSON.parse(await bytes('Project JSON')), project)
  await page.setViewportSize({ width: 390, height: 844 })
  async function reopen() {
    if (process.env.STUDIO_STATIC) await context.setOffline(false)
    try {
      await page.reload()
      await page.waitForSelector('#cinema:enabled')
    } finally {
      if (process.env.STUDIO_STATIC) await context.setOffline(true)
    }
  }
  await reopen()
  await click('Cinema')
  assert.equal(await page.locator('#filmName').innerText(), title)
  assert.deepEqual(await clips(), [seed, second])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('Next shot').click()
  assert.equal(await scene(), second)
  await click('Move shot earlier')
  assert.deepEqual(await clips(), [second, seed])
  await button('Studio').click()
  await page.waitForSelector('#poster')
  // A corrupt draft must remain available for recovery, even across retries.
  const broken = '{"version":999,"title":"Recover me"}'
  await page.evaluate((raw) => localStorage.setItem('starweave.cinema.v1', raw), broken)
  await reopen()
  await button('Cinema').click()
  await page.getByRole('dialog', { name: 'Could not open the draft' }).waitFor()
  const [copy] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Download draft/ }).click(),
  ])
  assert.equal(await readFile(await copy.path(), 'utf-8'), broken)
  assert.equal(await page.evaluate(() => localStorage.getItem('starweave.cinema.v1')), broken)
  console.log(
    'Cinema checks passed, including HTML playback, stereo WAV, PNG, JSON and',
    encoded.length ? 'WebM at ' + encoded.join(', ') : 'no WebM on this browser',
  )
}
