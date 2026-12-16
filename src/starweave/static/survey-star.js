// Illustrative transit replay. The measured depth sets the silhouette's area.
// The renderer never contributes samples to the light curve or the search.
const TAU = 2 * Math.PI
// All replay coordinates are in stellar radii. These two transparent
// textures extend beyond the photosphere to capture the faint outer glow.
const RAYS = 340 / 144
const LOOPS = 450 / 270
const saturate = (t) => Math.max(0, Math.min(1, t))

function generator(seed) {
  let state = 1779033703
  for (const letter of seed) state = Math.imul(state ^ letter.codePointAt(0), 16777619)
  if (state === 0) state = 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function texture(random) {
  const field = Float32Array.from({ length: 65536 }, () => random() * 2 - 1)
  return (u, v) => {
    const i = Math.floor(u)
    const j = Math.floor(v)
    const x = i & 255
    const y = (j & 255) << 8
    const x1 = (i + 1) & 255
    const y1 = ((j + 1) & 255) << 8
    u -= i
    v -= j
    u *= u * (3 - 2 * u)
    v *= v * (3 - 2 * v)
    const a = (1 - u) * field[x + y] + u * field[x1 + y]
    const b = (1 - u) * field[x + y1] + u * field[x1 + y1]
    return a * (1 - v) + b * v
  }
}

function surface(width, height = width) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')
}

function sky(random) {
  const width = 810
  const height = 340
  const ctx = surface(width, height)
  const noise = texture(random)
  const image = ctx.createImageData(width, height)
  const pixels = image.data
  for (let i = 0; i < width * height; i++) {
    const x = (i % width) / height
    const y = Math.floor(i / width) / height
    const u = 4 * x + noise(2 * x, 3 * y)
    const v = 6 * y + noise(3 * x, y)
    const clouds = noise(u, v) + 0.55 * noise(3 * u, 3 * v) + 0.33 * noise(10 * u, 10 * v)
    const light = (1.2 + clouds) ** 2 / (1 + 8 * (x + 1.85 * y - 2.2) ** 2)
    const grain = 2 * random()
    pixels[i * 4] = 4 + grain + 1.1 * light
    pixels[i * 4 + 1] = 5 + grain + light
    pixels[i * 4 + 2] = 12 + grain + 3.6 * light
    pixels[i * 4 + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  const high = surface(width * 2, height * 2)
  high.drawImage(ctx.canvas, 0, 0, width * 2, height * 2)
  for (let i = 0; i < 1800; i++) {
    const light = random() ** 5
    const x = random() * width * 2
    const y = random() * height * 2
    const r = 0.4 + 0.85 * light
    high.fillStyle = random() < 0.7 ? '#c7d2ff' : '#ffe8ce'
    high.globalAlpha = (0.24 + 0.68 * light) * (0.55 + 0.45 * saturate(x / width))
    high.beginPath()
    high.arc(x, y, r, 0, TAU)
    high.fill()
    if (light > 0.88) {
      high.globalAlpha = 0.07
      high.beginPath()
      high.arc(x, y, 3, 0, TAU)
      high.fill()
    }
  }
  return high.canvas
}

// Compress the surface along the line of sight near the limb. Distort the
// fine ridges with two larger fields to wind them around active regions.
function photosphere(random, noise) {
  const radius = 288
  const size = radius * 2
  const ctx = surface(size)
  const image = ctx.createImageData(size, size)
  const pixels = image.data
  for (let row = 0; row < size; row++) {
    const y = (row + 0.5) / radius - 1
    for (let col = 0; col < size; col++) {
      const x = (col + 0.5) / radius - 1
      const d2 = x * x + y * y
      if (d2 >= 1) continue
      const z = Math.sqrt(1 - d2)
      const a = x * (1.5 - 0.5 * z)
      const b = y * (1.5 - 0.5 * z)
      const u = 4 * a + noise(3 * a, 3 * b) + 0.28 * noise(11 * a, 12 * b)
      const v = 4 * b + noise(3 * b, 3 * a + 8) + 0.28 * noise(11 * b, 12 * a + 8)
      const swirl = noise(u, v) + 0.47 * noise(3 * u, 3 * v) + 0.22 * noise(10 * u, 10 * v)
      const active = saturate(Math.abs(swirl) - 0.58)
      const threads = Math.abs(noise(10 * u, 5 * v + 2.8 * swirl) + 0.34 * noise(23 * u, 20 * v))
      const grain =
        0.13 * noise(a * 98, b * 98) + 0.08 * noise(a * 210, b * 210) + 0.09 * (random() - 0.5)
      const t = 0.17 + 0.57 * z + grain + 0.14 * swirl + active * (0.34 - 0.61 * threads)
      const flash = saturate(1.15 - 2.4 * threads) * active
      const rim = saturate(1 - 63 * (1 - d2))
      const k = 4 * (row * size + col)
      pixels[k] = 159 + 230 * t + 110 * rim
      pixels[k + 1] = 12 + 245 * t + 143 * flash + 95 * rim
      pixels[k + 2] = 7 + 38 * t + 390 * Math.max(0, t - 0.6) + 192 * flash + 48 * rim
      pixels[k + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  ctx.translate(radius, radius)
  ctx.scale(radius, radius)
  ctx.globalCompositeOperation = 'source-atop'
  // Small sunspot groups, with a pale penumbra around each umbra.
  for (let i = 0; i < 6; i++) {
    const theta = ((i + 0.6 * random()) / 6) * TAU
    const orbit = 0.34 + random() * 0.53
    const spotRadius = 0.014 + 0.022 * random()
    ctx.save()
    ctx.rotate(theta)
    ctx.translate(orbit, 0)
    ctx.scale(Math.sqrt(1 - orbit * orbit), 1)
    ctx.rotate(random() * TAU)
    for (let j = 0; j < 9; j++) {
      const r = spotRadius / (1 + j * 0.45)
      const x = (random() - 0.38) * r * j * 1.8
      const y = (random() - 0.5) * r * j * 0.8
      const shade = ctx.createRadialGradient(x, y, 0, x, y, r)
      shade.addColorStop(0, '#280d06')
      shade.addColorStop(0.31, '#461103e6')
      shade.addColorStop(0.46, '#9e3102ad')
      shade.addColorStop(0.8, '#ae330547')
      shade.addColorStop(1, '#ae330500')
      ctx.fillStyle = shade
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
    ctx.restore()
  }
  return ctx.canvas
}

// Sample a flow field in polar coordinates. Increasing angular frequency
// with each octave produces a fine spray of rays within broad streamers.
function corona(noise) {
  const size = 680
  const ctx = surface(size)
  const image = ctx.createImageData(size, size)
  const pixels = image.data
  const radius = size / (2 * RAYS)
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5 - size / 2) / radius
    const y = (Math.floor(i / size) + 0.5 - size / 2) / radius
    const d = Math.sqrt(x * x + y * y)
    if (d >= RAYS || d < 0.96) continue
    const h = Math.max(0, d - 1)
    const u = x / d
    const v = y / d
    const wind = h * (0.3 * noise(3 * u, 3 * v) + 0.11 * noise(9 * u, 9 * v))
    const a = u - v * wind
    const b = v + u * wind
    const rays =
      0.5 +
      0.36 * noise(14 * a, 14 * b) +
      0.28 * noise(55 * a, 55 * b) +
      0.19 * noise(180 * a, 180 * b) +
      0.21 * noise(380 * a, 380 * b)
    const light = Math.exp(-h / (0.16 + 0.16 * u * u)) * (0.28 + 0.47 * rays)
    const heat = Math.exp(-h * 21) * (0.54 + 0.63 * rays)
    pixels[4 * i] = 211 * light + 222 * heat
    pixels[4 * i + 1] = 61 * light + 92 * heat
    pixels[4 * i + 2] = 10 * light + 18 * heat
    pixels[4 * i + 3] = 255 * saturate((RAYS - d) * 2.5)
  }
  ctx.putImageData(image, 0, 0)
  return ctx.canvas
}

// Thin strands follow the same bent arch with independent twists and knots.
function prominences(random, noise) {
  const size = 900
  const radius = size / (2 * LOOPS)
  const ctx = surface(size)
  ctx.translate(size / 2, size / 2)
  ctx.scale(radius, radius)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (let i = 0; i < 38; i++) {
    const angle = i === 0 ? -0.85 : i === 1 ? 2.55 : TAU * random()
    const loopHeight = i === 0 ? 0.33 : i === 1 ? 0.23 : 0.026 + 0.17 * random() ** 3
    const bend = random() - 0.5
    const width = 0.16 + random() * 0.55
    ctx.save()
    ctx.rotate(angle)
    for (let j = 0; j < 38; j++) {
      const height = loopHeight * (0.45 + 0.57 * random())
      ctx.strokeStyle = j % 3 ? '#ff6517' : '#ffe48c'
      ctx.globalAlpha = 0.028 + 0.14 * random()
      ctx.lineWidth = 0.002 + 0.005 * random() ** 4
      ctx.beginPath()
      for (let k = 0; k <= 45; k++) {
        const theta = (Math.PI * k) / 45
        const h = Math.sin(theta)
        const twist = 0.035 * noise(6 * theta, i) + 0.022 * noise(18 * theta, j)
        const x = 0.99 + height * (h + twist)
        const y = height * (width * Math.cos(theta) + bend * h + 2 * twist)
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.restore()
  }
  return ctx.canvas
}

function build(seed) {
  const random = generator(seed)
  const noise = texture(random)
  return {
    background: sky(random),
    rays: corona(noise),
    loops: prominences(random, noise),
    disk: photosphere(random, noise),
  }
}

export function createSurveyStar() {
  let scene, key
  return {
    draw(ctx, width, height, phase, depth, seed) {
      if (!(width > 0 && height > 0)) return
      if (!scene || seed !== key) {
        scene = build(String(seed))
        key = seed
      }
      const wide = width > height * 2
      const radius = Math.min(width * 0.37, height * 0.35)
      ctx.save()
      ctx.drawImage(scene.background, 0, 0, width, height)
      ctx.translate(width * (wide ? 0.67 : 0.5), height * (wide ? 0.46 : 0.45))
      ctx.scale(radius, radius)
      ctx.globalCompositeOperation = 'lighter'
      const bloom = ctx.createRadialGradient(0, 0, 0.9, 0, 0, 3.7)
      bloom.addColorStop(0, '#ff630158')
      bloom.addColorStop(0.3, '#f456121f')
      bloom.addColorStop(1, '#f4561200')
      ctx.fillStyle = bloom
      ctx.fillRect(-3.7, -3.7, 7.4, 7.4)
      const wave = Math.sin(phase * Math.PI)
      ctx.globalAlpha = 0.9 + 0.09 * wave
      ctx.drawImage(scene.rays, -RAYS, -RAYS, RAYS * 2, RAYS * 2)
      ctx.rotate(wave * 0.014)
      ctx.globalAlpha = 0.9 - 0.08 * wave
      ctx.drawImage(scene.loops, -LOOPS, -LOOPS, LOOPS * 2, LOOPS * 2)
      ctx.rotate(-wave * 0.014)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.drawImage(scene.disk, -1, -1, 2, 2)
      // A central transit spans one stellar and one planetary diameter
      // between first and last contact. Fade into the dark sky once clear.
      if (depth > 0 && Math.abs(phase) < 1) {
        const r = Math.sqrt(saturate(depth))
        const x = phase * 2 * (1 + r)
        ctx.translate(x, 0)
        const planet = new Path2D()
        planet.arc(0, 0, r, 0, TAU)
        ctx.fillStyle = '#06050a'
        ctx.globalAlpha = saturate(4 * (1 - Math.abs(phase)))
        ctx.fill(planet)
        const rim = ctx.createLinearGradient(-r, 0, r, 0)
        const light = saturate(0.5 + x)
        rim.addColorStop(0, 'rgba(255,190,82,' + light + ')')
        rim.addColorStop(1, 'rgba(255,190,82,' + (1 - light) + ')')
        ctx.globalAlpha = 0.8 * saturate(1.6 - Math.abs(x))
        ctx.strokeStyle = rim
        ctx.lineWidth = Math.min(0.008, r * 0.09)
        ctx.stroke(planet)
      }
      ctx.restore()
    },
    dispose() {
      scene = null
      key = undefined
    },
  }
}
