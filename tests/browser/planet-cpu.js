// Run with node tests/browser/planet-cpu.js. No server, GPU, or downloads.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

async function source(name) {
  const file = new URL('../../src/starweave/static/planet-' + name + '.js', import.meta.url)
  return 'data:text/javascript;base64,' + (await readFile(file)).toString('base64')
}

const cpu = await source('cpu')
const terrain = await source('fields')
const project = {
  seed: 'Aurelia',
  biome: 'ocean',
  sea: 55,
  clouds: 48,
  atmosphere: 65,
  rings: true,
  light: -48,
  tilt: -18,
}

// A flat map is a pure transform that needs neither a browser nor a canvas.
// Weather, cities and camera changes must leave unlit albedo unchanged.
const { surfaceMap } = await import(cpu)
const { generateFields } = await import(terrain)
const fields = generateFields(project.seed, 128)
const before = fields.data.slice()
const map = surfaceMap(project, fields)
assert.ok(map instanceof Uint8ClampedArray)
assert.equal(map.length, 128 * 64 * 4)
assert.ok(map.every((v, i) => i % 4 !== 3 || v === 255))
assert.deepEqual(fields.data, before)
for (let i = 0; i < before.length; i += 4) fields.data[i + 2] = fields.data[i + 3] = 0
assert.deepEqual(map, surfaceMap({ ...project, clouds: 0, atmosphere: 0, light: 180 }, fields))
for (const biome of ['desert', 'ice', 'forest', 'volcanic']) {
  assert.notDeepEqual(map, surfaceMap({ ...project, biome }, fields))
}
assert.notDeepEqual(map, surfaceMap({ ...project, sea: 100 }, fields))

async function checkGlobe({ cpu, terrain, project }) {
  const { createSoftwareGlobe } = await import(cpu)
  const { generateFields } = await import(terrain)
  const canvas = document.createElement('canvas')
  const check = (ok, label) => {
    if (!ok) throw new Error(label)
  }
  check(!canvas.getContext('webgl2'), 'Test browser must run without WebGL2')
  canvas.width = 641
  canvas.height = 401
  const globe = createSoftwareGlobe(canvas)
  const ctx = canvas.getContext('2d')
  const sample = (x, y) => ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data
  const image = () => canvas.toDataURL()
  const view = { lon: 20, lat: 18, zoom: 1 }
  globe.setFields(generateFields(project.seed, 512))
  globe.draw(project, view)
  const initial = image()
  globe.draw(project, view, 12)
  check(image() !== initial, 'Clouds should move as time advances')
  globe.draw(project, view)
  check(image() === initial, 'Seeking to the start must reproduce the same image')
  globe.draw(project, { ...view, lon: view.lon - 360 })
  check(image() === initial, 'Longitude must wrap at the antimeridian')

  const still = { ...project, clouds: 0, rings: false, atmosphere: 0, tilt: 0, light: 0 }
  globe.draw(still, view)
  const dry = image()
  globe.draw(still, view, 4)
  check(image() === dry, 'No animation should run without clouds')
  const sky = ctx.getImageData(0, 0, 100, 400).data
  check(
    sky.some((value, i) => i % 4 === 2 && value > 90),
    'Expected bright stars',
  )
  globe.draw({ ...still, seed: 'Bright sky' }, view)
  check(image() !== dry, 'The star field should depend on the seed')

  // Project one isolated landmass independently of the inverse transform in
  // the renderer. Positive longitude runs east. Clockwise roll tips north right.
  const radians = Math.PI / 180
  const width = 256,
    height = 128
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const lon = 360 * (((i % width) + 0.5) / width - 0.5)
    const lat = 180 * (0.5 - (Math.floor(i / width) + 0.5) / height)
    data[4 * i] = Math.abs(lon - 68) < 6 && Math.abs(lat - 38) < 5 ? 180 : 42
    data[4 * i + 1] = 222
  }
  globe.setFields({ width, height, data })
  const radius = canvas.height * 0.37
  const lon = (68 - view.lon) * radians,
    lat = 38 * radians
  const x = Math.cos(lat) * Math.sin(lon)
  const y =
    Math.sin(lat) * Math.cos(view.lat * radians) -
    Math.cos(lat) * Math.cos(lon) * Math.sin(view.lat * radians)
  for (const tilt of [-36, 0, 26]) {
    for (const zoom of [0.7, 1.15]) {
      const c = Math.cos(tilt * radians),
        s = Math.sin(tilt * radians)
      globe.draw({ ...still, tilt }, { ...view, zoom }, 0, false, true)
      const island = sample(
        320 + radius * zoom * (c * x + s * y),
        200 + radius * zoom * (s * x - c * y),
      )
      check(island[1] > island[2], 'The island must align with geography after rotation and zoom')
      check(sample(320, 200)[1] < sample(320, 200)[2], 'Center should be deep water')
    }
  }

  const center = { lon: 0, lat: 30, zoom: 1 }
  const ring = (x, y) => sample(320 + x * radius, 200 - y * radius)
  globe.draw(still, center, 0, false, true)
  check(ring(0.97, 0)[3] === 255 && ring(1.03, 0)[3] === 0, 'Disk silhouette and transparent sky')
  const front = ring(0, -0.75),
    back = ring(0, 0.75)
  globe.draw({ ...still, rings: true }, center, 0, false, true)
  check(ring(1.5, 0)[3] > 155 && ring(1.68, 0)[3] < 40, 'Annulus and its main division')
  check(ring(0, -0.75)[0] > front[0] + 40, 'Near side should pass over the globe')
  check(
    ring(0, 0.75).every((v, i) => v === back[i]),
    'Globe must occlude the far side',
  )
  globe.draw({ ...still, atmosphere: 80, light: -90 }, center, 0, false, true)
  check(ring(-1.03, 0)[3] > ring(1.03, 0)[3], 'Sky glow follows sunlight')
  check(ring(-0.6, 0)[2] > ring(0.6, 0)[2], 'Left side faces the sun at -90 degrees')

  // Moving previews downsample internally. Resizing must never alter the
  // requested backing dimensions or leak sky pixels into transparent chips.
  canvas.width = 1280
  canvas.height = 720
  globe.draw(project, view, 0, true)
  check(canvas.width === 1280 && canvas.height === 720, 'Preview dimensions')
  check(sample(640, 360)[3] === 255, 'Preview should cover the center')
  globe.draw(project, view, 0, true, true)
  check(sample(0, 0)[3] === 0, 'Transparent preview should clear previous sky')
  canvas.width = 70
  canvas.height = 70
  globe.draw(still, { ...view, lat: -90 }, 0, false, true)
  check(sample(35, 35)[3] === 255 && sample(0, 0)[3] === 0, 'Polar thumbnail')
  globe.dispose()
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL,
  args: ['--disable-webgl'],
})
try {
  const page = await browser.newPage()
  await page.context().setOffline(true)
  await page.evaluate(checkGlobe, { cpu, terrain, project })
  console.log('Orbit software rendering passed offline without WebGL2')
} finally {
  await browser.close()
}
