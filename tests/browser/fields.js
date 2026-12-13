// Run with node tests/browser/fields.js. No browser or server required.
import { strict as assert } from 'node:assert'
import { generateFields } from '../../src/starweave/static/planet-fields.js'

const first = generateFields('氷🌌', 128)
const different = generateFields('氷🌍', 128)
assert.deepEqual(generateFields('氷🌌', 128), first)
assert.notDeepEqual(first.data, different.data)
assert.deepEqual(generateFields(0, 128), generateFields('0', 128))
for (const invalid of [0, -4, 127, 1024.5, NaN, 8192]) {
  assert.throws(() => generateFields('size', invalid), RangeError)
}

for (const seed of ['Halcyon', 'Night Passage', '星✨']) {
  const { width, height, data } = generateFields(seed, 384)
  assert.equal(width, 384)
  assert.equal(height, 192)
  assert.ok(data instanceof Uint8Array)
  assert.equal(data.length, 4 * width * height)
  const areaByLevel = new Float64Array(256)
  const seam = new Float64Array(4)
  const neighbors = new Float64Array(4)
  let area = 0,
    cloud = 0,
    lights = 0
  for (let y = 0; y < height; y++) {
    // Equal weights per texel would overcount the poles.
    const weight = Math.sin((Math.PI * (y + 0.5)) / height)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      area += weight
      areaByLevel[data[i]] += weight
      const t = Math.max(0, Math.min(1, (data[i + 2] / 255 - 0.7) / 0.22))
      cloud += weight * t * t * (3 - 2 * t)
      if (data[i + 3] > 128) lights += weight
      const step = x === 0 ? seam : neighbors
      const prev = x === 0 ? i + (width - 1) * 4 : i - 4
      for (let k = 0; k < 4; k++) {
        step[k] += Math.abs(data[i + k] - data[prev + k])
        if (y === 0 || y === height - 1) assert.equal(data[i + k], data[prev + k])
      }
    }
  }
  // The seam spans exactly one pixel step, just like interior neighbors.
  for (let k = 0; k < 4; k++) {
    const meanStep = neighbors[k] / (width - 1)
    assert.ok(meanStep > 0 && seam[k] < 2 * meanStep, seed + ' seam in channel ' + k)
  }
  let wet = 0
  for (let level = 0; level < areaByLevel.length; level++) {
    assert.ok(Math.abs(wet / area - level / 256) < 0.005, seed + ' water fraction at ' + level)
    wet += areaByLevel[level]
  }
  assert.ok(cloud / area > 0.25 && cloud / area < 0.35)
  assert.ok(lights / area > 0.01 && lights / area < 0.08)
}
console.log('Orbit fields passed deterministic, seam and surface coverage checks.')
