// Exercise browser PNG encoding and inspect the resulting binary glTF directly.
// Run node tests/browser/mesh.js with the existing Playwright Chromium install.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
let bytes
try {
  // Serve only the checked-out modules. No external server or network.
  const page = await browser.newPage()
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (!/^\/[a-z-]+\.js$/.test(path)) return route.abort()
    const source = new URL('../../src/starweave/static' + path, import.meta.url)
    return route.fulfill({ contentType: 'text/javascript', path: fileURLToPath(source) })
  })
  await page.goto('http://orbit.test/')
  const url = await page.evaluate(async () => {
    const { generateFields } = await import('/planet-fields.js')
    const { exportGlb } = await import('/orbit-mesh.js')
    const fields = generateFields('Moonrise', 512)
    const model = await exportGlb({ sea: 55, biome: 'ocean' }, fields)
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(model)
    })
  })
  assert.match(url, /^data:model\/gltf-binary;base64,/)
  bytes = Buffer.from(url.split(',')[1], 'base64')
} finally {
  await browser.close()
}

assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
assert.equal(bytes.readUInt32LE(4), 2)
assert.equal(bytes.readUInt32LE(8), bytes.length)
assert.equal(bytes.toString('ascii', 16, 20), 'JSON')
const binHeader = 20 + bytes.readUInt32LE(12)
const model = JSON.parse(bytes.toString('utf8', 20, binHeader))
const bin = bytes.subarray(binHeader + 8)
assert.equal(bytes.readUInt32LE(binHeader), bin.length)
assert.equal(bytes.readUInt32LE(binHeader + 4), 0x004e4942)
const padding = bin.length - model.buffers[0].byteLength
assert.ok(padding >= 0 && padding < 4)
assert.equal(model.asset.version, '2.0')

function view(index) {
  const { byteOffset, byteLength, buffer } = model.bufferViews[index]
  assert.equal(byteOffset % 4, 0)
  assert.equal(buffer, 0)
  assert.ok(byteOffset + byteLength <= model.buffers[buffer].byteLength)
  return bin.subarray(byteOffset, byteOffset + byteLength)
}
function accessor(index, components) {
  const a = model.accessors[index]
  const data = view(a.bufferView)
  assert.equal(a.type, components === 1 ? 'SCALAR' : 'VEC' + components)
  const ArrayType = components === 1 ? Uint16Array : Float32Array
  assert.equal(a.componentType, components === 1 ? 5123 : 5126)
  assert.equal(data.length, a.count * components * ArrayType.BYTES_PER_ELEMENT)
  return new ArrayType(data.buffer, data.byteOffset, a.count * components)
}
const node = model.nodes[model.scenes[model.scene].nodes[0]]
const primitive = model.meshes[node.mesh].primitives[0]
const { POSITION, NORMAL, TEXCOORD_0 } = primitive.attributes
const positions = accessor(POSITION, 3),
  normals = accessor(NORMAL, 3),
  uv = accessor(TEXCOORD_0, 2)
const indices = accessor(primitive.indices, 1)
const count = positions.length / 3
assert.ok(count > 1000 && count < 65536)
assert.equal(normals.length, count * 3)
assert.equal(uv.length, count * 2)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const point = (i) => positions.subarray(3 * i, 3 * i + 3)
const seam = new Map()
let water = 0,
  land = 0,
  joined = 0
for (let i = 0; i < count; i++) {
  const u = uv[2 * i],
    v = uv[2 * i + 1]
  assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1)
  const p = point(i),
    n = normals.subarray(3 * i, 3 * i + 3)
  const radius = Math.sqrt(dot(p, p))
  assert.ok(radius >= 0.99999 && radius < 1.05)
  if (radius < 1.00001) water++
  if (radius > 1.01) land++
  assert.ok(Math.abs(dot(n, n) - 1) < 1e-5 && dot(n, p) > 0)
  const lat = (0.5 - v) * Math.PI,
    lon = (u - 0.5) * 2 * Math.PI
  const direction = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]
  assert.ok(dot(direction, p) / radius > 0.999999)
  if (u === 0) seam.set(v, [...p, ...n])
  if (u === 1) {
    assert.deepEqual([...p, ...n], seam.get(v))
    joined++
  }
}
assert.ok(water > 0 && land > 0 && joined > 0 && joined === seam.size)
assert.equal(indices.length % 3, 0)
const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i],
    b = indices[i + 1],
    c = indices[i + 2]
  assert.ok(a < count && b < count && c < count)
  const p = point(a),
    u = delta(point(b), p),
    v = delta(point(c), p)
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  assert.ok(dot(p, cross) > 0, 'Triangles must be nondegenerate and outward-facing')
}
const material = model.materials[primitive.material].pbrMetallicRoughness
const image = model.images[model.textures[material.baseColorTexture.index].source]
assert.equal(image.mimeType, 'image/png')
assert.equal(image.uri, undefined)
const png = view(image.bufferView)
assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a')
assert.equal(png.readUInt32BE(16), 512)
assert.equal(png.readUInt32BE(20), 256)
console.log(
  'Orbit GLB passed:',
  count,
  'vertices,',
  indices.length / 3,
  'triangles,',
  bytes.length,
  'bytes',
)
