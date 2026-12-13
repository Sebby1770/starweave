// A spherical field packed as height, humidity, cloud density and night lights.
// Sample the 3D sphere directly: neither longitude nor the poles form noise seams.
export function generateFields(seed, width = 1024) {
  if (!Number.isInteger(width) || width < 2 || width > 4096 || width % 2) {
    throw new RangeError('Planet width must be an even integer between 2 and 4096')
  }
  const height = width / 2
  const count = width * height
  const data = new Uint8Array(count * 4)

  let state = 2166136261
  for (const ch of String(seed)) state = Math.imul(state ^ ch.codePointAt(0), 16777619)
  function random() {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
  if (!state) state = 1

  // Cache a periodic 64³ lattice. Eight reads and three Hermite weights per
  // sample are cheaper in a worker than hashing every corner on every octave.
  const lattice = new Float32Array(64 ** 3)
  for (let i = 0; i < lattice.length; i++) lattice[i] = 2 * random() - 1
  function noise(x, y, z) {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z)
    x -= i
    y -= j
    z -= k
    x *= x * (3 - 2 * x)
    y *= y * (3 - 2 * y)
    z *= z * (3 - 2 * z)
    const a = i & 63,
      b = (i + 1) & 63
    const c = (j & 63) << 6,
      d = ((j + 1) & 63) << 6
    const e = (k & 63) << 12,
      f = ((k + 1) & 63) << 12
    const ac = lattice[e + c + a],
      ad = lattice[e + d + a]
    const bc = lattice[f + c + a],
      bd = lattice[f + d + a]
    return (
      (1 - z) *
        ((1 - y) * (ac + x * (lattice[e + c + b] - ac)) +
          y * (ad + x * (lattice[e + d + b] - ad))) +
      z *
        ((1 - y) * (bc + x * (lattice[f + c + b] - bc)) + y * (bd + x * (lattice[f + d + b] - bd)))
    )
  }
  const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
  const sq = (x) => x * x

  // Cyclonic shear: rotate around a local surface normal, tapering to zero
  // twist at the edge of each storm. Opposite hemispheres turn opposite ways.
  const storms = []
  const stormCount = 4 + Math.floor(3 * random())
  const offset = random() * 2 * Math.PI
  for (let i = 0; i < stormCount; i++) {
    const lon = offset + ((i + random() * 0.83) * 2 * Math.PI) / stormCount
    const lat = (0.21 + 0.63 * random()) * (i % 2 ? 1 : -1)
    storms.push({
      x: Math.cos(lon) * Math.cos(lat),
      y: Math.sin(lat),
      z: Math.sin(lon) * Math.cos(lat),
      radius: 0.017 + 0.049 * random(),
      strength: Math.sign(lat) * (1.75 + 2.8 * random()),
    })
  }
  function atmosphere(x, y, z) {
    const billows = noise(52 * x + 31, 54 * y, 52 * z)
    const wisps = noise(115 * x, 127 * y + 22, 115 * z)
    y += 0.051 * noise(7 * x + 21, 6 * y, 7 * z) + 0.016 * noise(17 * x + 14, 16 * y, 17 * z)
    z += 0.061 * noise(5 * x, 5 * y + 8, 5 * z) + 0.02 * noise(15 * x, 18 * y + 32, 15 * z)
    const scale = 1 / Math.sqrt(x * x + y * y + z * z)
    x *= scale
    y *= scale
    z *= scale
    for (const storm of storms) {
      const dot = storm.x * x + storm.y * y + storm.z * z
      if (dot <= 1 - storm.radius) continue
      const angle = storm.strength * sq(1 - (1 - dot) / storm.radius)
      const c = Math.cos(angle),
        s = Math.sin(angle),
        t = dot * (1 - c)
      const a = x * c + (storm.y * z - storm.z * y) * s + storm.x * t
      const b = y * c + (storm.z * x - storm.x * z) * s + storm.y * t
      z = z * c + (storm.x * y - storm.y * x) * s + storm.z * t
      x = a
      y = b
    }
    const jet = 0.194 * Math.sin(9 * y) + 0.16 * noise(3 * x, 4 * y, 3 * z + 41)
    const a = x * Math.cos(jet) - z * Math.sin(jet)
    const b =
      y + 0.127 * noise(4 * x + 18, 5 * y, 4 * z) + 0.026 * noise(15 * x + 17, 11 * y, 15 * z)
    const c = z * Math.cos(jet) + x * Math.sin(jet)
    return (
      0.43 * noise(3 * a, 5 * b + 27, 3 * c) +
      0.31 * noise(8 * c, 20 * b, 8 * a + 32) +
      0.24 * noise(16 * a + 16, 44 * b, 14 * c) +
      0.15 * noise(33 * c + 33, 66 * b, 33 * a) +
      0.11 * billows +
      0.083 * wisps +
      0.3 * sq(sq(1 - Math.abs(noise(5 * c, 35 * b + 18, 5 * a))))
    )
  }

  const altitude = new Uint16Array(count)
  const clouds = new Uint16Array(count)
  const landMass = new Float64Array(8192)
  const vaporMass = new Float64Array(8192)
  const lonCos = new Float64Array(width),
    lonSin = new Float64Array(width)
  for (let i = 0; i < width; i++) {
    const lon = 2 * Math.PI * ((i + 0.5) / width - 0.5)
    lonCos[i] = Math.cos(lon)
    lonSin[i] = Math.sin(lon)
  }
  let total = 0
  for (let row = 0; row < height; row++) {
    const lat = Math.PI * (0.5 - (row + 0.5) / height)
    const area = Math.cos(lat)
    // The renderer clamps at both poles. Collapse the two end rows so
    // every possible longitude samples the same value at each singularity.
    const pole = height > 1 && (row === 0 || row === height - 1)
    const radius = pole ? 0 : area
    const y = pole ? Math.sign(lat) : Math.sin(lat)
    total += area * width
    for (let i = 0; i < width; i++) {
      const index = row * width + i
      const x = radius * lonCos[i],
        z = radius * lonSin[i]
      // Distort the low-frequency crust before adding ridges and finer relief.
      const a = x + 0.25 * noise(2 * x + 17, 2 * y, 2 * z) + 0.04 * noise(8 * z, 8 * y + 13, 8 * x)
      const b = y + 0.25 * noise(2 * z, 2 * x + 29, 2 * y) + 0.04 * noise(8 * x + 18, 8 * z, 8 * y)
      const c = z + 0.25 * noise(2 * y, 2 * z, 2 * x + 34) + 0.04 * noise(8 * y, 8 * x, 8 * z + 47)
      const land =
        0.91 * noise(1.8 * a, 1.8 * b + 9, 1.8 * c) +
        0.55 * noise(3.7 * b + 8, 3.7 * c, 3.7 * a) +
        0.35 * noise(7.5 * c, 7.5 * a, 7.5 * b + 31) +
        0.2 * noise(16 * x + 12, 16 * y, 16 * z) +
        0.088 * noise(32 * a, 32 * b, 32 * c) +
        0.056 * noise(67 * z, 67 * y + 34, 67 * x) +
        0.032 * noise(146 * x, 146 * y, 146 * z)
      const ridge = sq(
        sq(
          1 -
            Math.abs(noise(4.2 * a, 4.2 * b, 4.2 * c + 44) + 0.18 * noise(18 * c, 18 * b, 18 * a)),
        ),
      )
      const peaks =
        ridge *
        (0.84 -
          0.4 * Math.abs(noise(12 * c, 12 * a, 12 * b + 38)) -
          0.34 * Math.abs(noise(30 * z, 30 * y + 5, 30 * x)) -
          0.27 * Math.abs(noise(80 * x, 80 * y, 80 * z)))
      const level = Math.round(
        4096 +
          1100 * (land + peaks + 0.21 * sq(sq(1 - Math.abs(noise(14 * a, 14 * b + 45, 14 * c))))),
      )
      const vapor = Math.round(4096 + 1900 * atmosphere(x, y, z))
      altitude[index] = level
      clouds[index] = vapor
      landMass[level] += area
      vaporMass[vapor] += area

      const moisture =
        0.54 +
        0.39 * noise(2.8 * a + 12, 2.8 * b, 2.8 * c) +
        0.2 * noise(8 * c, 8 * a, 8 * b + 13) +
        0.1 * noise(26 * a, 26 * b + 29, 26 * c) +
        0.09 * Math.cos(y * 8) -
        0.16 * peaks
      data[4 * index + 1] = Math.round(255 * clamp(moisture))
      // Towns occupy a few connected basins. A second field traces narrow
      // filaments through them, while fine noise breaks the light into dots.
      const density = noise(12 * a, 12 * b + 39, 12 * c) + 0.44 * noise(26 * x, 26 * y, 26 * z + 21)
      const road = clamp(1 - 11 * Math.abs(noise(28 * a, 28 * b + 52, 28 * c)))
      const light = density + 0.42 * road + 0.77 * noise(163 * x, 163 * y, 163 * z + 7)
      data[4 * index + 3] = Math.round(255 * sq(clamp((light - 0.42) * 1.45)))
    }
  }

  // Use area-weighted mid-ranks for predictable sea level on a globe. Weighted
  // counting sort avoids allocating a comparison-sorted array of texels.
  const terrain = new Uint8Array(landMass.length)
  const weather = new Uint8Array(vaporMass.length)
  let below = 0,
    clear = 0
  for (let i = 0; i < landMass.length; i++) {
    terrain[i] = Math.floor((256 * (below + 0.5 * landMass[i])) / total)
    const q = (clear + 0.5 * vaporMass[i]) / total
    weather[i] = Math.round(255 * (0.75 * Math.sqrt(q) + 0.25 * q))
    below += landMass[i]
    clear += vaporMass[i]
  }
  for (let i = 0; i < count; i++) {
    const level = terrain[altitude[i]]
    data[i * 4] = level
    data[i * 4 + 2] = weather[clouds[i]]
    data[i * 4 + 3] *= clamp((253 - level) / 42)
  }
  return { width, height, data }
}
