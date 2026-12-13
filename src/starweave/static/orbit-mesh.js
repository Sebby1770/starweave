// A static glTF globe with a single PBR material. Use the same triangle count
// at all texture resolutions so indices always fit into 16 bits.
import { mapTexture } from './orbit-map.js'

const slices = 256
const bands = slices / 2

// Bilinear sampling at the same pixel centres as the globe shader. Longitude
// wraps while latitude clamps to the two constant rows at the poles.
function sample({ width, height, data }, u, v) {
  const x = u * width - 0.5
  const y = Math.min(height - 1, Math.max(0, v * height - 0.5))
  const ix = Math.floor(x),
    iy = Math.floor(y)
  const a = (ix + width) % width,
    b = (ix + 1) % width
  const row = (j) =>
    (1 - (x - ix)) * data[4 * (j * width + a)] + (x - ix) * data[4 * (j * width + b)]
  return (row(iy) * (1 - (y - iy)) + row(Math.min(iy + 1, height - 1)) * (y - iy)) / 255
}

function globe(fields, sea) {
  // Ordinary rings duplicate the antimeridian to keep U continuous within a
  // triangle. Each cap triangle gets a separate pole UV centred on its wedge.
  const stride = slices + 1
  const north = (bands - 1) * stride,
    south = north + slices
  const count = south + slices
  const position = new Float32Array(3 * count)
  const normal = new Float32Array(3 * count)
  const uv = new Float32Array(2 * count)
  const indices = new Uint16Array(6 * slices * (bands - 1))
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  function vertex(i, u, v) {
    const lon = ((u === 1 ? 0 : u) - 0.5) * 2 * Math.PI
    const lat = (0.5 - v) * Math.PI
    const ring = v === 0 || v === 1 ? 0 : Math.cos(lat)
    const altitude = Math.max(0, sample(fields, ring ? u : 0, v) - sea) / Math.max(0.1, 1 - sea)
    const radius = 1 + 0.036 * altitude
    position[3 * i] = radius * ring * Math.sin(lon)
    position[3 * i + 1] = radius * Math.sin(lat)
    position[3 * i + 2] = radius * ring * Math.cos(lon)
    uv[2 * i] = u
    uv[2 * i + 1] = v
    for (let j = 0; j < 3; j++) {
      min[j] = Math.min(min[j], position[3 * i + j])
      max[j] = Math.max(max[j], position[3 * i + j])
    }
  }
  // Y up, +Z at Greenwich, east toward +X. The PNG's top row is north.
  for (let row = 1; row < bands; row++) {
    for (let col = 0; col <= slices; col++) {
      vertex((row - 1) * stride + col, col / slices, row / bands)
    }
  }
  let cursor = 0
  function triangle(a, b, c) {
    indices[cursor++] = a
    indices[cursor++] = b
    indices[cursor++] = c
  }
  for (let col = 0; col < slices; col++) {
    const u = (col + 0.5) / slices
    vertex(north + col, u, 0)
    vertex(south + col, u, 1)
    normal[3 * (north + col) + 1] = 1
    normal[3 * (south + col) + 1] = -1
    triangle(north + col, col, col + 1)
    for (let row = 0; row < bands - 2; row++) {
      const a = row * stride + col
      triangle(a, a + stride, a + 1)
      triangle(a + 1, a + stride, a + stride + 1)
    }
    triangle(north - stride + col, south + col, north - stride + col + 1)
  }
  // Cross the two local tangents. Wrapping neighbours at either copy of the
  // seam gives exactly matching normals without smoothing across the poles.
  for (let i = 0; i < north; i++) {
    const col = i % stride
    const left = 3 * (col === 0 ? i + slices - 1 : i - 1)
    const right = 3 * (col === slices ? i - slices + 1 : i + 1)
    const up = 3 * (i < stride ? north : i - stride)
    const down = 3 * (i + stride >= north ? south : i + stride)
    const dx = position[down] - position[up],
      dy = position[down + 1] - position[up + 1],
      dz = position[down + 2] - position[up + 2]
    const ex = position[right] - position[left],
      ey = position[right + 1] - position[left + 1],
      ez = position[right + 2] - position[left + 2]
    const x = dy * ez - dz * ey,
      y = dz * ex - dx * ez,
      z = dx * ey - dy * ex
    const length = Math.hypot(x, y, z)
    normal[3 * i] = x / length
    normal[3 * i + 1] = y / length
    normal[3 * i + 2] = z / length
  }
  return { position, normal, uv, indices, min, max, count }
}

const padding = (length) => (4 - (length % 4)) % 4

export async function exportGlb(project, fields) {
  const texture = mapTexture(project, fields)
  const png = await new Promise((resolve) => texture.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('Could not encode the globe texture')
  const { position, normal, uv, indices, min, max, count } = globe(fields, project.sea / 100)
  const chunks = [position, normal, uv, indices, png]
  let length = 0
  const bufferViews = chunks.map((chunk, i) => {
    const byteLength = chunk.byteLength ?? chunk.size
    const view = { buffer: 0, byteOffset: length, byteLength }
    if (i < 4) view.target = i === 3 ? 34963 : 34962
    length += byteLength
    return view
  })
  const model = {
    asset: { version: '2.0', generator: 'Starweave Orbit' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        name: 'Globe',
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
            indices: 3,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0,
          roughnessFactor: 0.86,
        },
      },
    ],
    samplers: [{ wrapS: 10497, wrapT: 33071 }],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ bufferView: 4, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews,
    buffers: [{ byteLength: length }],
  }
  // The GLB header and both chunks use little-endian words. JSON ends with
  // spaces, binary with zeroes. Only the final image may need padding.
  const json = new TextEncoder().encode(JSON.stringify(model))
  const spaces = new Uint8Array(padding(json.length)).fill(32)
  const zeros = new Uint8Array(padding(length))
  const jsonLength = json.length + spaces.length
  const binLength = length + zeros.length
  const header = new Uint32Array([
    0x46546c67,
    2,
    28 + jsonLength + binLength,
    jsonLength,
    0x4e4f534a,
  ])
  const bin = new Uint32Array([binLength, 0x004e4942])
  return new Blob([header, json, spaces, bin, ...chunks, zeros], { type: 'model/gltf-binary' })
}
