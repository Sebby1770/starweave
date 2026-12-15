// All sources are generated locally. The player also embeds this module intact.
const turn = 2 * Math.PI
const clamp = (x) => Math.min(1, Math.max(0, x))

function randomFor(seed) {
  let x = 2166136261
  for (const c of seed) x = Math.imul(x ^ c.codePointAt(0), 16777619)
  if (!x) x = 1
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}

function surface(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')
}

// Periodic signed value noise. A tile is shared by all octaves in one scene.
function lattice(random) {
  const data = Float32Array.from({ length: 256 * 256 }, () => 2 * random() - 1)
  return (x, y) => {
    const i = Math.floor(x)
    const j = Math.floor(y)
    const left = i & 255
    const right = (i + 1) & 255
    const top = (j & 255) << 8
    const bottom = ((j + 1) & 255) << 8
    x -= i
    y -= j
    x *= x * (3 - 2 * x)
    y *= y * (3 - 2 * y)
    const a = data[top + left] * (1 - x) + data[top + right] * x
    const b = data[bottom + left] * (1 - x) + data[bottom + right] * x
    return a + (b - a) * y
  }
}

function nebula(noise, random) {
  const width = 960
  const height = 640
  const ctx = surface(width, height)
  const image = ctx.createImageData(width, height)
  const data = image.data
  const slope = 0.45 + 0.32 * random()
  for (let row = 0; row < height; row++) {
    const v = (row - height / 2) / height
    for (let col = 0; col < width; col++) {
      const u = (col - width / 2) / height
      // Warp a band of clouds, then cut a darker dust lane through it.
      const a = noise(3 * u, 4 * v)
      const b = noise(7 * u + 0.6 * a, 7 * v - 0.9 * a)
      const x = 4 * u + a * 0.44 + b * 0.21
      const y = 5 * v + b * 0.3 + noise(x - 11, 5 * v) * 0.62
      const c = noise(8 * x, 8 * y)
      const cloud =
        0.46 * noise(x, y) +
        0.28 * noise(2 * x + 8, 2 * y) +
        0.17 * noise(4 * x, 4 * y) +
        0.12 * c +
        0.08 * noise(19 * x, 18 * y) +
        0.055 * noise(35 * x, 36 * y) +
        0.04 * noise(75 * x, 78 * y)
      const distance = v + slope * u + a * 0.1 + b * 0.075 + cloud * 0.21
      const density = (0.56 + cloud) ** 2 / (1 + 29 * distance * distance)
      const lane = 1 - 0.84 / (1 + 1500 * (distance + c * 0.018) ** 2)
      const light = density * lane * (0.88 + 0.24 * random())
      const blue = clamp(0.52 + 1.4 * u + a * 0.55 + 0.25 * c)
      const grain = random() * 1.85
      const i = 4 * (row * width + col)
      data[i] = 3 + grain + light * (6 + 36 * blue)
      data[i + 1] = 6 + grain + light * (54 - 33 * blue)
      data[i + 2] = 15 + grain + light * (63 + 20 * blue)
      data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return ctx.canvas
}

function backdrop(seed) {
  const random = randomFor(seed)
  const width = 2160
  const height = 1440
  const ctx = surface(width, height)
  ctx.drawImage(nebula(lattice(random), random), 0, 0, width, height)
  const stars = ['#c1daff', '#b6eefa', '#fbecdb', '#e7deff']
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 8900; i++) {
    const x = random() * width
    const y = random() * height
    const light = random() ** 5
    const r = 0.5 + 1.32 * light
    const color = stars[Math.floor(random() * stars.length)]
    if (light > 0.77) {
      const radius = r * (light > 0.99 ? 10 : 4)
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius)
      glow.addColorStop(0, color + '4a')
      glow.addColorStop(0.19, color + '14')
      glow.addColorStop(1, color + '00')
      ctx.fillStyle = glow
      ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
      if (light > 0.99) {
        ctx.fillStyle = color + '40'
        ctx.fillRect(x - 0.5, y - radius * 0.54, 1, radius * 1.08)
        ctx.fillRect(x - radius * 0.32, y - 0.5, radius * 0.64, 1)
      }
    }
    ctx.globalAlpha = 0.24 + 0.62 * light
    ctx.fillStyle = color
    ctx.fillRect(x - r / 2, y - r / 2, r, r)
    ctx.globalAlpha = 1
  }
  return ctx.canvas
}

const spectra = {
  gold: { rim: [255, 93, 9], body: [255, 180, 38], core: [255, 251, 198], corona: '#ff8221' },
  red: { rim: [251, 33, 14], body: [255, 80, 23], core: [255, 225, 133], corona: '#ff421d' },
  blue: { rim: [27, 81, 252], body: [68, 165, 255], core: [210, 252, 255], corona: '#3a90ff' },
  white: { rim: [126, 170, 232], body: [202, 226, 255], core: [255, 255, 250], corona: '#bdd8ff' },
}

// Magnetic loops rise above the photosphere in small groups of filaments.
function prominences(ctx, spectrum, random) {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = spectrum.corona
  for (let i = 0; i < 24; i++) {
    const height = 0.06 + random() ** 3 * 0.45
    const width = height * (0.55 + random() * 0.9)
    const wind = (random() - 0.5) * height * 1.8
    ctx.rotate(turn * random())
    for (let j = 0; j < 25; j++) {
      const h = height * (1 - j / 39) + random() * 0.023
      const w = width * (0.6 + 0.5 * random())
      const drift = wind * (0.86 + random() * 0.32)
      ctx.globalAlpha = 0.06 + 0.19 * random()
      ctx.lineWidth = 0.002 + random() ** 4 * 0.012
      ctx.beginPath()
      ctx.moveTo(-w * 0.32, -0.96)
      ctx.bezierCurveTo(-w + drift, -1 - h, w + drift, -1 - h * 0.76, w * 0.32, -0.96)
      ctx.stroke()
    }
  }
  ctx.restore()
}

function stellarDisk(star) {
  const spectrum = spectra[star]
  const random = randomFor(star)
  const noise = lattice(random)
  const radius = 240
  const side = 3 * radius
  const ctx = surface(side, side)
  const image = ctx.createImageData(side, side)
  const pixels = image.data
  const { rim, body, core } = spectrum
  // Polar streamers vary in length, with a thin hot chromosphere underneath.
  for (let j = 0; j < side; j++) {
    const y = (j + 0.5 - side / 2) / radius
    for (let i = 0; i < side; i++) {
      const x = (i + 0.5 - side / 2) / radius
      const d = Math.sqrt(x * x + y * y)
      const k = 4 * (side * j + i)
      if (d > 1) {
        if (d > 1.48) continue
        const v = y / d,
          u = x / d
        const h = d - 1
        const ray = noise(u * 16 + h * 3, v * 16) + 0.47 * noise(u * 89, v * 89 - h * 4)
        const spike = clamp(0.3 + ray * 0.4 + 0.23 * noise(390 * u, 390 * v))
        const corona = Math.exp(-h / (0.018 + 0.087 * spike)) * (0.35 + 0.65 * spike)
        for (let c = 0; c < 3; c++) pixels[k + c] = rim[c] + (core[c] - rim[c]) * corona
        pixels[k + 3] = 255 * corona * clamp(2.96 - 2 * d)
        continue
      }
      const z = Math.sqrt(1 - d * d)
      // Project the mottling onto a curved surface. A second distortion
      // folds fine granules around the larger active regions.
      const a = x * (1.45 - 0.45 * z)
      const b = y * (1.45 - 0.45 * z)
      const eddy = noise(2 * a, 2 * b) + 0.22 * noise(10 * a, 10 * b)
      const u = 5 * a + eddy + 0.29 * noise(11 * b, 11 * a)
      const v = 5 * b + noise(3 * b, 3 * a) + 0.25 * noise(13 * a, 13 * b)
      const activity = noise(u, v) + 0.46 * noise(3 * u, 3 * v) + 0.22 * noise(8 * u, 8 * v)
      const grain = noise(15 * u, 15 * v) * 0.17 + noise(140 * a, 140 * b) * 0.14 + random() * 0.1
      const temp = clamp(0.17 + 0.5 * z + 0.29 * activity + grain)
      const high = clamp(1.72 * temp - 0.66)
      const edge = clamp(1 - 28 * (1 - d))
      for (let c = 0; c < 3; c++) {
        const low = rim[c] + (body[c] - rim[c]) * clamp(2.45 * temp)
        pixels[k + c] = low + (core[c] - low) * high + edge * 83
      }
      pixels[k + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  ctx.translate(side / 2, side / 2)
  ctx.scale(radius, radius)
  prominences(ctx, spectrum, random)
  return ctx.canvas
}

function halo(star) {
  const ctx = surface(768, 768)
  const tone = spectra[star].corona
  const glow = ctx.createRadialGradient(384, 384, 0, 384, 384, 384)
  for (const [distance, alpha] of [
    [0, 'ff'],
    [0.16, 'da'],
    [0.2, '91'],
    [0.24, '54'],
    [0.32, '2a'],
    [0.5, '12'],
    [0.8, '04'],
    [1, '00'],
  ]) {
    glow.addColorStop(distance, tone + alpha)
  }
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 768, 768)
  return ctx.canvas
}

const climates = {
  ocean: [55, 48],
  forest: [32, 40],
  desert: [7, 15],
  ice: [44, 45],
  volcanic: [25, 27],
}
const tilt = -18
const azimuth = 58
// Same camera and illumination convention as Orbit. Rotate this single
// pre-lit texture toward the star instead of re-shading every animation frame.
const lightBias = Math.atan2(0.35, Math.sqrt(1 - 0.35 ** 2) * Math.sin((azimuth * turn) / 360))
const roll = (tilt * turn) / 360

function globe({ generateFields, createSoftwareGlobe }, planet, large) {
  const [sea, clouds] = climates[planet.biome]
  const seed = planet.name
  const project = {
    seed,
    biome: planet.biome,
    sea,
    clouds,
    atmosphere: 65,
    rings: false,
    tilt,
    light: azimuth,
  }
  const side = large ? 720 : 236
  const target = surface(side, side).canvas
  const renderer = createSoftwareGlobe(target)
  try {
    renderer.setFields(generateFields(seed, large ? 480 : 160))
    renderer.draw(project, { lon: 20, lat: 18, zoom: 1 }, 0, false, true)
  } finally {
    renderer.dispose()
  }
  return target
}

// Independent ring plane keeps the axis fixed as the planet goes around the star.
function ringPlane() {
  const ctx = surface(1024, 360)
  ctx.translate(512, 180)
  ctx.scale(256, 256 * Math.sin((18 * turn) / 360))
  const rng = randomFor('Rings')
  const ring = ctx.createRadialGradient(0, 0, 1.18, 0, 0, 1.94)
  ring.addColorStop(0, '#abaad000')
  ring.addColorStop(0.05, '#c8c4d23d')
  ring.addColorStop(0.16, '#998a703d')
  ring.addColorStop(0.22, '#cec6be7d')
  ring.addColorStop(0.26, '#fcce9eca')
  ring.addColorStop(0.38, '#bea78ceb')
  ring.addColorStop(0.51, '#ffe6c3f4')
  ring.addColorStop(0.59, '#eacba6da')
  ring.addColorStop(0.62, '#a69c94d2')
  ring.addColorStop(0.63, '#6d6b7709')
  ring.addColorStop(0.67, '#64647009')
  ring.addColorStop(0.68, '#d1c1b697')
  ring.addColorStop(0.79, '#c3c6daae')
  ring.addColorStop(0.83, '#aba5b482')
  ring.addColorStop(0.89, '#bab3bc98')
  ring.addColorStop(0.91, '#c6c8d500')
  ring.addColorStop(0.95, '#dfdfec00')
  ring.addColorStop(0.96, '#ede8d886')
  ring.addColorStop(0.98, '#dedbc900')
  ring.addColorStop(1, '#fff2d800')
  ctx.fillStyle = ring
  ctx.fillRect(-2, -2, 4, 4)
  ctx.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 87; i++) {
    ctx.strokeStyle = rng() < 0.3 ? '#fff9c54a' : '#2215234a'
    ctx.lineWidth = 0.002 + 0.012 * rng()
    ctx.beginPath()
    ctx.arc(0, 0, 1.21 + 0.65 * rng(), 0, turn)
    ctx.stroke()
  }
  const lit = surface(1024, 360)
  lit.translate(512, 180)
  lit.scale(256, 256 * Math.sin((18 * turn) / 360))
  const shade = lit.createRadialGradient(0, 0, 0.85, 0, 0, 1.09)
  shade.addColorStop(0, '#080617dc')
  shade.addColorStop(1, '#08061700')
  const z = Math.sqrt(1 - 0.35 ** 2) * Math.cos((azimuth * turn) / 360)
  const side = Math.sqrt(1 - z * z)
  const opening = Math.sin((18 * turn) / 360)
  return (light) => {
    // The sphere projects an elliptical shadow onto the ring. Align its
    // major axis opposite the star's direction in the equatorial plane.
    const a = light - roll
    const x = side * Math.cos(a)
    const y = side * Math.sin(a) * opening + z * Math.cos((18 * turn) / 360)
    const incline = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    if (incline > 0.9) return ctx.canvas
    lit.save()
    lit.resetTransform()
    lit.globalCompositeOperation = 'copy'
    lit.drawImage(ctx.canvas, 0, 0)
    lit.restore()
    lit.save()
    lit.globalCompositeOperation = 'source-atop'
    lit.rotate(Math.atan2(-y, -x))
    lit.scale(1 / Math.max(0.04, incline), 1)
    lit.fillStyle = shade
    lit.fillRect(0, -1.1, 1.1, 2.2)
    lit.restore()
    return lit.canvas
  }
}

export function createOrreryArt(drivers) {
  const planets = new Map()
  let sky, skySeed, starType, starDisk, glow, ring
  return {
    background(ctx, width, height, seed) {
      if (!sky || seed !== skySeed) {
        sky = backdrop(seed)
        skySeed = seed
      }
      const scale = Math.max(width / sky.width, height / sky.height)
      const w = scale * sky.width,
        h = scale * sky.height
      ctx.drawImage(sky, (width - w) / 2, (height - h) / 2, w, h)
    },
    sun(ctx, x, y, radius, star) {
      if (star !== starType) {
        starType = star
        starDisk = stellarDisk(star)
        glow = halo(star)
      }
      ctx.save()
      ctx.translate(x, y)
      ctx.imageSmoothingQuality = 'medium'
      ctx.globalCompositeOperation = 'lighter'
      ctx.drawImage(glow, -6 * radius, -6 * radius, 12 * radius, 12 * radius)
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(starDisk, -1.5 * radius, -1.5 * radius, 3 * radius, 3 * radius)
      ctx.restore()
    },
    planet(ctx, x, y, radius, planet, light) {
      // A 4K export or a sidebar preview must not change the next small
      // frame. Select the texture by physical pixel size on this canvas.
      const { a, b } = ctx.getTransform()
      const large = radius * Math.hypot(a, b) > 54
      const id = [planet.biome, large, planet.name].join(':')
      const sprite = planets.get(id) ?? globe(drivers, planet, large)
      planets.delete(id)
      planets.set(id, sprite)
      if (planets.size > 24) planets.delete(planets.keys().next().value)
      ctx.save()
      ctx.translate(x, y)
      ctx.imageSmoothingQuality = 'medium'
      ctx.rotate(roll)
      const h = (radius * 180) / 256
      const annulus = planet.rings && (ring ??= ringPlane())(light)
      if (annulus) {
        ctx.drawImage(annulus, 0, 0, 1024, 180, -2 * radius, -h, 4 * radius, h)
      }
      ctx.save()
      ctx.rotate(light + lightBias - roll)
      const side = radius / 0.37
      ctx.drawImage(sprite, -side * 0.5, -side * 0.5, side, side)
      ctx.restore()
      if (annulus) ctx.drawImage(annulus, 0, 180, 1024, 180, -2 * radius, 0, 4 * radius, h)
      ctx.restore()
    },
  }
}
