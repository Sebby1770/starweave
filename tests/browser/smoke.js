// Run against the wheel's HTTP server or the WebAssembly site in a subdirectory.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:8741/'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.setDefaultTimeout(15000)
page.on('pageerror', (error) => errors.push(error.message))
page.on('request', (req) => {
  if (req.url().startsWith('http') && new URL(req.url()).origin !== new URL(url).origin) {
    errors.push('Unexpected network request ' + req.url())
  }
})
const button = (name) => page.getByRole('button', { name, exact: true })
const ready = async () => {
  await page.waitForSelector('#export:enabled')
  await page.locator('#poster').evaluate((img) => img.decode())
}
async function download(name) {
  await button('Export').click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: new RegExp('^' + name) })
      .click(),
  ])
  return readFile(await file.path())
}
async function upload(name, buffer) {
  await button('Library').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Import').click()])
  await chooser.setFiles({ name, buffer, mimeType: 'image/svg+xml' })
  await page.locator('#dialog').waitFor({ state: 'hidden' })
}
try {
  await page.goto(url)
  await ready()
  await page.waitForFunction(
    () =>
      document.querySelectorAll('#presets img').length === 5 &&
      [...document.querySelectorAll('#presets img')].every((img) => img.naturalWidth > 0),
  )
  assert.equal(await page.locator('h1').innerText(), 'Vesper Ridge')
  if (process.env.STUDIO_STATIC) {
    await context.setOffline(true)
    if (process.env.VERIFY_PYTHON) {
      const { checkParity } = await import('./site.js')
      await checkParity(page, process.env.VERIFY_PYTHON)
    }
  }

  await button('Save to library').click()
  await button('Rose').click()
  await ready()
  await button('Library').click()
  await button('Compare').click()
  await page.getByRole('slider', { name: 'Comparison split' }).press('ArrowRight')
  assert.equal(await page.locator('#split').inputValue(), '51')
  await page.locator('#exitCompare').click()
  await button('Layers').click()
  await button('Visibility planets').click()
  await ready()
  assert.equal(await button('Visibility planets').getAttribute('aria-pressed'), 'false')
  await button('Undo').click()
  await ready()
  assert.equal(await button('Visibility planets').getAttribute('aria-pressed'), 'true')
  await button('Design').click()
  await button('Animate').click()
  await ready()
  const seed = page.getByLabel('Seed phrase')
  await seed.fill('A previous seed')
  await seed.fill('Night λ <sky> & echo')
  await ready()
  assert.equal(await page.locator('h1').innerText(), 'Night λ <sky> & echo')
  const svg = await download('SVG')
  assert.match(svg.toString(), /@keyframes sw-/)
  const json = await download('JSON')
  assert.equal(JSON.parse(json).palette, 'rose')
  assert.equal(JSON.parse(json).seed, 'Night λ <sky> & echo')
  const png = await download('PNG')
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.equal(png.readUInt32BE(16), 1600)
  assert.equal(png.readUInt32BE(20), 1000)
  const wav = await download('WAV')
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.readUInt32LE(24), 44100)
  if (process.env.VERIFY_PYTHON) {
    execFileSync(
      process.env.VERIFY_PYTHON,
      ['-c', 'import starweave, sys; starweave.verify_svg(sys.stdin.buffer.read().decode())'],
      { input: svg },
    )
  }

  await page.selectOption('#style', 'classic')
  await ready()
  assert.equal(JSON.parse(await download('JSON')).style, 'classic')
  await upload('poster.svg', svg)
  assert.equal((await download('SVG')).compare(svg), 0)
  await upload('edited.svg', Buffer.from(svg.toString().replace('</svg>', '<!--changed--></svg>')))
  await page.getByText(/differs from replay/).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.selectOption('#size', '1080x1920')
  await ready()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const poster = await page.locator('#poster').boundingBox()
  assert.ok(Math.abs(poster.width / poster.height - 9 / 16) < 0.001)
  await button('Listen').click()
  await button('Stop sound').click()
  const { checkCinema } = await import('./cinema.js')
  await checkCinema(page)
  assert.deepEqual(errors, [])
  console.log(
    'Studio browser checks passed. SVG SHA-256',
    createHash('sha256').update(svg).digest('hex'),
  )
} finally {
  await browser.close()
}
