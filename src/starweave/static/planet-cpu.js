// Software renderer for Orbit. All geometry is in planet radii. Increasing
// longitude points east, latitudes increase northward and Z faces the viewer.
const PI = Math.PI
const DEG = PI / 180
const clamp = (x) => Math.min(1, Math.max(0, x))
const mix = (a, b, t) => a + (b - a) * t
// Mirror the coverage readout, including a fully submerged highest texel.
const seaLevel = (percent) => (percent === 100 ? 256 : (percent / 100) * 255)

function smooth(lo, hi, x) {
  const t = clamp((x - lo) / (hi - lo))
  return t * t * (3 - 2 * t)
}

// Deep water, shelf, dry lowland, wet lowland, stone, summit and air.
const colors = {
  ocean: [
    [4, 19, 56],
    [31, 196, 194],
    [190, 154, 93],
    [32, 106, 75],
    [123, 103, 93],
    [249, 248, 241],
    [66, 170, 255],
  ],
  forest: [
    [3, 28, 52],
    [15, 161, 152],
    [159, 175, 66],
    [16, 86, 46],
    [119, 122, 80],
    [229, 240, 216],
    [75, 214, 220],
  ],
  desert: [
    [61, 20, 30],
    [161, 67, 48],
    [255, 195, 109],
    [195, 96, 55],
    [155, 66, 47],
    [255, 232, 188],
    [255, 164, 103],
  ],
  volcanic: [
    [15, 6, 24],
    [57, 23, 47],
    [95, 57, 51],
    [49, 39, 51],
    [82, 69, 78],
    [160, 135, 123],
    [255, 85, 28],
  ],
  ice: [
    [12, 53, 106],
    [103, 212, 240],
    [230, 246, 255],
    [154, 190, 218],
    [105, 143, 178],
    [255, 255, 255],
    [141, 219, 255],
  ],
}

// A height × moisture lookup table keeps flat maps and the globe on the same
// colour scale. Changing the camera, lighting or weather never rebuilds it.
function palette({ biome, sea }) {
  const [deep, shelf, dry, wet, stone, snow] = colors[biome]
  const level = seaLevel(sea)
  const lut = new Uint8ClampedArray(256 * 256 * 4)
  for (let h = 0; h < 256; h++) {
    const land = h >= level
    const elevation = (h - level) / Math.max(1, land ? 255 - level : level)
    const shallow = land ? 0 : smooth(-1, 0, elevation)
    const shelfMix = 0.4 * shallow + 0.6 * smooth(-0.23, 0, elevation)
    const beach = level && land ? 1 - smooth(0, 0.05, elevation) : 0
    const ridge = smooth(0.58, 0.91, elevation)
    const peak = smooth(0.87, 1, elevation)
    for (let m = 0; m < 256; m++) {
      const at = (h * 256 + m) * 4
      const moisture = smooth(32, 222, m)
      const light = 0.94 + 0.12 * moisture + 0.1 * elevation
      for (let c = 0; c < 3; c++) {
        if (!land) {
          lut[at + c] = mix(deep[c], shelf[c], shelfMix) * light
        } else {
          const lowland = mix(mix(dry[c], wet[c], moisture), dry[c] * 1.3, beach)
          lut[at + c] = mix(mix(lowland, stone[c], ridge), snow[c], peak) * light
        }
      }
      if (biome === 'volcanic') {
        const heat =
          smooth(0.93, 0.99, 1 - Math.abs(h - level) / 96) * (0.47 + 0.53 * moisture) +
          smooth(239, 255, m) * smooth(0.12, 0.6, elevation)
        lut[at] += heat * 255
        lut[at + 1] += heat * 61
        lut[at + 2] += heat * 6
        lut[at + 3] = heat * 255
      } else if (biome !== 'desert') {
        // Start glaciation further from the poles on high, wet ground.
        lut[at + 3] = 255 * clamp(0.17 * moisture + 0.65 * Math.max(0, elevation))
      }
    }
  }
  return lut
}

function iceCover(biome, north, climate) {
  if (biome === 'desert' || biome === 'volcanic') return 0
  const edge = biome === 'ice' ? 0.62 : 0.92
  return smooth(edge, edge + 0.065, Math.abs(north) + (climate - 54) * 0.00049)
}

// The map is a pure transform. Pixel centres sample (x+.5)/width and
// (y+.5)/height in the same equirectangular texture used for the globe.
export function surfaceMap(project, { width, height, data }) {
  const lut = palette(project)
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; ++y) {
    const north = Math.cos(((y + 0.5) * PI) / height)
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
      const k = (data[i] * 256 + data[i + 1]) * 4
      const snow = iceCover(project.biome, north, lut[k + 3])
      rgba[i] = mix(lut[k], 227, snow)
      rgba[i + 1] = mix(lut[k + 1], 239, snow)
      rgba[i + 2] = mix(lut[k + 2], 250, snow)
      rgba[i + 3] = 255
    }
  }
  return rgba
}

function nightSky(pixels, width, height, seed) {
  let state = 2166136261
  for (let i = 0; i < seed.length; ++i) {
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619)
  }
  function next() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
  const size = Math.max(128, Math.min(width, height))
  // Two diffuse dust lanes cross a very low-key background. Star positions
  // depend on the seed and aspect ratio, not on the output pixel density.
  const offset = next() - 0.5
  for (let y = 0; y < height; ++y) {
    let i = y * width * 4
    const v = (y - height / 2) / size
    for (let x = 0; x < width; ++x, i += 4) {
      const u = (x - width / 2) / size
      const a = 5 * (u * 0.47 + v + 0.08)
      const b = 8 * (u * 0.38 + v + offset)
      const dust = 1 / (1 + a * a) + 0.44 / (1 + b * b)
      pixels[i] = 3 + dust * 5
      pixels[i + 1] = 5 + dust * 5
      pixels[i + 2] = 13 + dust * 14
      pixels[i + 3] = 255
    }
  }
  const count = (1090 * width * height) / (size * size)
  for (let j = 0; j < count; ++j) {
    const x = next() * width,
      y = next() * height
    const power = next() ** 5
    const warmth = next()
    const radius = Math.max(0.47, size * (0.00045 + 0.00067 * power))
    const extent = Math.ceil((power > 0.84 ? 6 : 2) * radius)
    for (
      let py = Math.max(0, Math.floor(y) - extent);
      py <= Math.min(height - 1, y + extent);
      py++
    ) {
      for (
        let px = Math.max(0, Math.floor(x) - extent);
        px <= Math.min(width - 1, x + extent);
        px++
      ) {
        const d = ((px - x) ** 2 + (py - y) ** 2) / (radius * radius)
        const l =
          (30 + 235 * power) * (Math.exp(-d) + (power > 0.84 ? 0.13 * Math.exp(-d * 0.11) : 0))
        const i = (py * width + px) * 4
        pixels[i] += (0.67 + 0.44 * warmth) * l
        pixels[i + 1] += 0.87 * l
        pixels[i + 2] += (1.25 - 0.5 * warmth) * l
      }
    }
  }
}

// Build a one-dimensional optical profile. The Cassini division separates
// the bright, dusty inner band from cooler outer ice. Alpha fades at edges.
function ringProfile() {
  const bands = new Uint8ClampedArray(1024 * 4)
  for (let j = 0; j < 1024; j++) {
    const r = 1 + (j + 0.5) / 1024
    const edge = (a, b, f) => smooth(a, a + f, r) * (1 - smooth(b - f, b, r))
    const stripes = 0.09 * Math.sin(187 * r) + 0.064 * Math.sin(439 * r) + 0.08 * Math.sin(81 * r)
    const dust = edge(1.19, 1.66, 0.035) * (0.26 + 0.56 * smooth(1.3, 1.35, r))
    const ice = edge(1.69, 1.87, 0.012) * (0.58 - 0.29 * edge(1.812, 1.827, 0.003))
    const fine = edge(1.905, 1.93, 0.008) * 0.39 + edge(1.664, 1.671, 0.002) * 0.28
    const warm = smooth(1.35, 1.57, r) * (1 - smooth(1.62, 1.76, r))
    const tone = 0.91 + stripes
    bands[j * 4] = tone * (187 + 63 * warm)
    bands[j * 4 + 1] = tone * (183 + 30 * warm)
    bands[j * 4 + 2] = tone * (197 - 24 * warm)
    bands[j * 4 + 3] = (dust + ice + fine) * (1 + stripes) * 255
  }
  // Premultiplied prefix sums let a pixel cover arbitrarily many thin
  // bands in constant time. This also filters the shadow on the planet.
  const sum = new Float32Array(1025 * 4)
  for (let i = 0; i < bands.length; i += 4) {
    const density = bands[i + 3] / 255
    const weight = density * (0.63 + 0.68 * density)
    for (let c = 0; c < 3; ++c) sum[i + 4 + c] = sum[i + c] + bands[i + c] * weight
    sum[i + 7] = sum[i + 3] + density
  }
  return sum
}

// Source over. Space is normally opaque, but chips use a transparent sky.
function over(pixels, at, r, g, b, alpha) {
  if (alpha <= 0) return
  const prior = pixels[at + 3] / 255
  const opacity = alpha + prior * (1 - alpha)
  const fraction = alpha / opacity
  pixels[at] = mix(pixels[at], r, fraction)
  pixels[at + 1] = mix(pixels[at + 1], g, fraction)
  pixels[at + 2] = mix(pixels[at + 2], b, fraction)
  pixels[at + 3] = opacity * 255
}

function bilinear(data, a, b, c, d, x, y) {
  return mix(mix(data[a], data[b], x), mix(data[c], data[d], x), y)
}

// Longitude wraps. Latitude clamps at the closest polar texel.
function cloudSample(data, w, h, u, v) {
  u -= Math.floor(u / w) * w
  v = Math.max(0, Math.min(h - 1, v))
  const x = Math.floor(u),
    y = Math.floor(v)
  const a = (y * w + x) * 4 + 2
  const b = a + (x < w - 1 ? 4 : 4 - w * 4)
  const row = y < h - 1 ? w * 4 : 0
  return bilinear(data, a, b, a + row, b + row, u - x, v - y) / 255
}

function shade(camera, i, x, y, z, day, opacity) {
  const { fields, pixels, lut, opening, cosLat, incline, lx, biome, air, haze } = camera
  const { width: w, height: h, data } = fields
  const north = y * cosLat + z * opening
  const meridian = z * cosLat - y * opening
  let u = (camera.origin + Math.atan2(x, meridian) / (2 * PI)) * w - 0.5
  u -= Math.floor(u / w) * w
  const latitude = Math.asin(Math.max(-1, Math.min(1, north)))
  const v = Math.max(0, Math.min(h - 1, (0.5 - latitude / PI) * h - 0.5))
  const col = Math.floor(u),
    row = Math.floor(v)
  const a = (row * w + col) * 4
  const b = a + (col < w - 1 ? 4 : 4 - w * 4)
  const stride = row < h - 1 ? w * 4 : 0
  const c = a + stride,
    d = b + stride,
    fx = u - col,
    fy = v - row
  const height = bilinear(data, a, b, c, d, fx, fy)
  const moisture = bilinear(data, a + 1, b + 1, c + 1, d + 1, fx, fy)
  const k = (Math.round(height) * 256 + Math.round(moisture)) * 4
  const ice = iceCover(biome, north, lut[k + 3])
  const land = height >= camera.sea
  const lit = smooth(-0.19, 0.37, day)
  const limb = 1 - z

  // Project the directional light into the local east/north basis. The
  // bilinear height patch gives both terrain derivatives without more reads.
  const parallel = Math.sqrt(Math.max(0.001, 1 - north * north))
  const eastLight = (meridian * lx - x * camera.axialLight) / parallel
  const northLight = (incline - north * day) / parallel
  let hill = day
  if (land) {
    const gradient = camera.relief * smooth(0, 0.18, z)
    const east =
      (gradient * mix(data[b] - data[a], data[d] - data[c], fy)) / Math.max(0.33, parallel)
    const south = gradient * mix(data[c] - data[a], data[d] - data[b], fx)
    hill =
      (day - eastLight * east + northLight * south) / Math.sqrt(1 + east * east + south * south)
  }
  let sun = smooth(-0.055, 0.06, day)
  if (sun && camera.rings && Math.abs(incline) > 0.0001) {
    // Intersect the ray from the surface to the sun with the ring plane.
    const t = -north / incline
    if (t > 0) {
      const r = Math.sqrt(Math.max(0, 1 + t * (2 * day + t)))
      if (r > 1.19 && r < 1.93) {
        const mid = Math.round((r - 1) * 1024) * 4 + 3
        sun *= 1 - (0.61 * (camera.bands[mid + 32] - camera.bands[mid - 32])) / 16
      }
    }
  }

  // Cloud motion is a function of film time only. Project sunlight through
  // the cloud deck from a second location to detach clouds from their shade.
  let cloud = 0,
    vapor = 0,
    cloudShade = 1
  if (camera.clouds) {
    const drift = u - camera.wind
    const cover = cloudSample(data, w, h, drift, v)
    cloud = 0.96 * smooth(camera.clouds, camera.clouds + 0.22, cover)
    vapor =
      (10 + 32 * lit + 255 * sun * Math.sqrt(Math.max(0, day))) * (0.95 + (cover - 0.78) * 0.46)
    if (sun > 0) {
      const shift = (0.008 * w) / (2 * PI * Math.max(0.14, day))
      const shadow = cloudSample(
        data,
        w,
        h,
        drift + (shift * eastLight) / parallel,
        v - shift * northLight,
      )
      cloudShade -= 0.58 * smooth(camera.clouds, camera.clouds + 0.22, shadow)
    }
  }

  const direct = 1.18 * sun * Math.sqrt(Math.max(0, hill)) * cloudShade
  const ambient = 0.05 + lit * 0.115
  const warm = 1 - smooth(-0.04, 0.35, day)
  let glow = 0
  if (land && day < 0.12) {
    const city = bilinear(data, a + 3, b + 3, c + 3, d + 3, fx, fy)
    glow = city * (1 - ice) * (1 - smooth(-0.26, 0.12, day)) * 1.8
  } else if (!land && sun) {
    const half = clamp((day + z) * camera.half)
    let power = half * half
    power *= power
    power *= power
    power *= power
    power *= power
    const wide = power
    power *= power
    power *= power
    power *= power
    glow = (1 - ice) * (power + 0.2 * wide) * sun * cloudShade * 255
  }
  const lava = biome === 'volcanic' ? lut[k + 3] : 0
  let r = mix(lut[k], 227, ice) * (ambient + direct * (1.06 + 0.18 * warm)) + 1
  let g = mix(lut[k + 1], 239, ice) * (ambient + direct * (1 - 0.39 * warm)) + 2
  let bColor = mix(lut[k + 2], 250, ice) * (ambient + direct * (0.96 - 0.61 * warm)) + 4
  r = mix(r + glow + lava, vapor * (1.05 + 0.12 * warm), cloud)
  g = mix(g + glow * (land ? 0.6 : 0.83) + lava * 0.2, vapor * (1 - 0.39 * warm), cloud)
  bColor = mix(bColor + glow * (land ? 0.22 : 0.63), vapor * (0.98 - 0.6 * warm) + 6, cloud)

  const limb2 = limb * limb
  const optical = air * (0.21 + 0.74 * limb2) * lit
  const rim = air * limb2 * limb2 * limb2 * limb * (0.04 + lit)
  const scatter = optical * (0.52 + 0.54 * limb) + 1.26 * rim
  const white = 166 * rim
  r = r * (1 - optical) + scatter * haze[0] + white
  g = g * (1 - optical) + scatter * haze[1] + white
  bColor = bColor * (1 - optical) + scatter * haze[2] + white
  if (opacity < 1) {
    over(pixels, i, r, g, bColor, opacity)
  } else {
    pixels[i] = r
    pixels[i + 1] = g
    pixels[i + 2] = bColor
    pixels[i + 3] = 255
  }
}

function render(frame, project, view, fields, lut, bands, time) {
  const { width, height, data: pixels } = frame
  const radius = 0.37 * Math.min(width, height) * view.zoom
  const pixel = 1 / radius
  const roll = project.tilt * DEG,
    sin = Math.sin(roll),
    cos = Math.cos(roll)
  const opening = Math.sin(view.lat * DEG),
    cosLat = Math.cos(view.lat * DEG)
  const elevation = 0.35
  const side = Math.sqrt(1 - elevation * elevation)
  const horizontal = side * Math.sin(project.light * DEG)
  const lx = horizontal * cos - elevation * sin
  const ly = horizontal * sin + elevation * cos
  const lz = side * Math.cos(project.light * DEG)
  const incline = cosLat * ly + opening * lz
  const haze = colors[project.biome][6],
    air = project.atmosphere / 100
  const camera = {
    origin: 0.5 + ((((view.lon % 360) + 540) % 360) - 180) / 360,
    opening,
    cosLat,
    incline,
    lx,
    axialLight: cosLat * lz - opening * ly,
    half: 1 / Math.sqrt(2 + 2 * lz),
    relief: (0.01 * fields.width) / 1024,
    sea: seaLevel(project.sea),
    biome: project.biome,
    clouds: project.clouds ? 0.7 - (project.clouds / 100 - 0.5) * 1.02 : 0,
    wind: 0.0019 * time * fields.width,
    rings: project.rings,
    air,
    haze,
    fields,
    pixels,
    lut,
    bands,
  }
  const projection = Math.max(Math.abs(opening), pixel * 1.35)
  const transparency =
    (1.35 - 0.34 * Math.abs(opening)) * (0.4 + (0.6 * Math.abs(opening)) / projection)
  const brightness =
    (0.36 + 0.62 * Math.sqrt(Math.abs(incline))) *
    mix(0.64, 1.05, smooth(-0.08, 0.08, opening * incline))
  const extent = Math.ceil(radius * (project.rings ? 1.94 : 1.45) + 1)
  const left = Math.max(0, Math.floor(width / 2) - extent)
  const right = width - left
  const top = Math.max(0, Math.floor(height / 2) - extent)
  const edge = 1 + 0.65 * pixel
  for (let row = top; row < height - top; row++) {
    const dy = (row + 0.5 - height / 2) * pixel
    let at = (row * width + left) * 4
    for (let col = left; col < right; col++, at += 4) {
      const dx = (col + 0.5 - width / 2) * pixel
      const x = dx * cos + dy * sin,
        y = dx * sin - dy * cos
      const d2 = x * x + y * y
      if (d2 < 2.11) {
        const z = Math.sqrt(Math.max(0, 1 - d2))
        const day = lx * x + ly * y + lz * z
        const d = Math.sqrt(d2)
        if (air && d > 1 - 0.65 * pixel) {
          const h = Math.max(0, d - 1)
          const glow =
            air *
            (Math.exp(-67 * h) + 0.22 * Math.exp(-13 * h)) *
            (0.065 + 1.48 * smooth(-0.19, 0.37, day))
          over(pixels, at, haze[0], haze[1], haze[2], clamp(glow))
        }
        if (d < edge) {
          const alpha = d < 1 - 0.65 * pixel ? 1 : smooth(-0.65, 0.65, (1 - d) * radius)
          shade(camera, at, x, y, z, day, alpha)
        }
      }
      if (!project.rings || (d2 < 1 && y * opening >= 0)) continue
      const ringY = y / projection
      const r2 = x * x + ringY * ringY
      if (r2 < 1.1 ** 2 || r2 > 2 ** 2) continue
      const radiusOnRing = Math.sqrt(r2)
      const slope = ringY / projection
      const footprint = (Math.sqrt(x * x + slope * slope) * pixel) / radiusOnRing
      const halfBand = Math.max(0.5, Math.min(66, 576 * footprint))
      const middle = (radiusOnRing - 1) * 1024
      const start = Math.max(0, Math.round(middle - halfBand)) * 4
      const end = Math.min(1024, Math.round(middle + halfBand)) * 4
      const weight = bands[end + 3] - bands[start + 3]
      if (weight <= 0) continue
      // At a point on the ring, the sun is obscured if the ray passes
      // within one radius of the centre on its way to the light.
      const dot = lx * x + ly * y - lz * ringY * cosLat * Math.sign(opening)
      const ringLight = dot < 0 ? 0.12 + 0.88 * smooth(0.89, 1.1, r2 - dot * dot) : 1
      const tone = (brightness * ringLight) / weight
      const alpha = clamp((weight * transparency * 4) / (end - start))
      over(
        pixels,
        at,
        tone * (bands[end] - bands[start]),
        tone * (bands[end + 1] - bands[start + 1]),
        tone * (bands[end + 2] - bands[start + 2]),
        alpha,
      )
    }
  }
}

export function createSoftwareGlobe(canvas) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Orbit needs a 2D canvas.')
  const bands = ringProfile()
  let fields, map, mapKey, frame, sky, skySeed, preview
  return {
    setFields(next) {
      fields = next
    },
    draw(project, view, time = 0, interactive = false, transparent = false) {
      if (!fields || !canvas.width || !canvas.height) return
      // Shading dominates cost when the globe fills the whole view. Keep a
      // fixed pixel budget in each range so the sky stays cached during pans.
      const budget = view.zoom >= 2 ? 172000 : 260000
      const scale = interactive
        ? Math.min(1, Math.sqrt(budget / (canvas.width * canvas.height)))
        : 1
      const width = Math.max(1, Math.round(canvas.width * scale))
      const height = Math.max(1, Math.round(canvas.height * scale))
      const key = project.biome + ':' + project.sea
      if (key !== mapKey) {
        map = palette(project)
        mapKey = key
      }
      if (frame?.width !== width || frame.height !== height) {
        frame = context.createImageData(width, height)
        sky = null
      }
      if (transparent) {
        frame.data.fill(0)
      } else if (sky && skySeed === project.seed) {
        frame.data.set(sky)
      } else {
        nightSky(frame.data, width, height, project.seed)
        sky = width * height <= 2400000 ? frame.data.slice() : null
        skySeed = project.seed
      }
      render(frame, project, view, fields, map, bands, time)
      if (scale === 1) {
        context.putImageData(frame, 0, 0)
      } else {
        if (!preview) {
          preview =
            typeof OffscreenCanvas === 'function'
              ? new OffscreenCanvas(width, height)
              : canvas.ownerDocument.createElement('canvas')
        }
        if (preview.width !== width || preview.height !== height) {
          preview.width = width
          preview.height = height
        }
        preview.getContext('2d').putImageData(frame, 0, 0)
        if (transparent) context.clearRect(0, 0, canvas.width, canvas.height)
        context.drawImage(preview, 0, 0, canvas.width, canvas.height)
      }
    },
    dispose() {
      if (preview) preview.width = preview.height = 0
      fields = map = frame = sky = preview = mapKey = null
    },
  }
}
