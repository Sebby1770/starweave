// An illustrative transit in false colour. Cache only the three painted
// textures. The glowing rim tracks depth and wavelength at the selected bin.
const tau = Math.PI * 2
const clamp = (x) => Math.min(1, Math.max(x, 0))
const mix = (x, y, a) => x + (y - x) * a
const smooth = (x) => x * x * (3 - 2 * x)
let stars, sun, giant, paintedPlanet

function texture(width, height, seed, shader) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  const pixels = g.createImageData(width, height)
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const grain = Float32Array.from({ length: 256 * 256 }, () => 2 * rand() - 1)
  function noise(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y)
    const a = i & 255,
      b = (i + 1) & 255
    const c = (j & 255) << 8,
      d = ((j + 1) & 255) << 8
    const k = smooth(x - i)
    return mix(
      mix(grain[a + c], grain[b + c], k),
      mix(grain[a + d], grain[b + d], k),
      smooth(y - j),
    )
  }
  const plot = shader(noise, rand)
  for (let j = 0; j < height; j++) {
    const y = (2 * j + 1) / height - 1
    for (let i = 0; i < width; i++) {
      plot((2 * i + 1) / width - 1, y, pixels.data, (j * width + i) * 4)
    }
  }
  g.putImageData(pixels, 0, 0)
  return { g, rand, canvas }
}

function glow(g, x, y, radius, color, power, aspect = 1) {
  g.save()
  g.translate(x, y)
  g.scale(1, aspect)
  g.globalAlpha = power
  const bloom = g.createRadialGradient(0, 0, 0, 0, 0, radius)
  bloom.addColorStop(0, color)
  bloom.addColorStop(0.16, color + '93')
  bloom.addColorStop(0.5, color + '33')
  bloom.addColorStop(1, color + '00')
  g.fillStyle = bloom
  g.fillRect(-radius, -radius, 2 * radius, 2 * radius)
  g.restore()
}

function sky() {
  const w = 1400,
    h = 534
  // Paint the faint dust at half resolution, then place sharp stars above it.
  const { canvas: dustLayer, rand } = texture(w / 2, h / 2, 8592, (noise, rand) => (x, y, p, k) => {
    const a = noise(4 * x, 2 * y)
    const b = noise(20 * x + 0.9 * a, 8 * y - a)
    const c = noise(54 * x + b, 22 * y + b)
    const dust = 0.8 * a + 0.4 * b + 0.24 * c + 0.13 * noise(240 * x + c, 88 * y + b)
    const lane = 1 / (1 + 6 * (y + 1.8 * x - 0.8 + 0.25 * dust) ** 2)
    const haze = (0.21 + lane) * (0.62 + dust) ** 2
    const base = 3 + rand() * 2
    p[k] = base + 4 * haze
    p[k + 1] = base + 4 + 9 * haze
    p[k + 2] = base + 12 + 16 * haze
    p[k + 3] = 255
  })
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  g.drawImage(dustLayer, 0, 0, w, h)
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 3800; i++) {
    const u = rand() * w,
      v = rand() * h
    const light = rand() ** 15
    const radius = 0.4 + light * 1.3
    g.fillStyle = i % 7 ? '#bee6ff' : '#fff0c3'
    g.globalAlpha = 0.24 + 0.76 * light
    g.fillRect(u, v, radius, radius)
    if (light > 0.86) glow(g, u, v, 10, '#a0caff', 0.23)
    if (light > 0.975) {
      glow(g, u, v, 14, '#b0d6ff', 0.65, 0.12)
      glow(g, u, v, 2, '#cae0ff', 0.88, 5)
    }
  }
  return canvas
}

function photosphere() {
  // Radial streamers off the limb. On the disk, foreshorten granulation as
  // the normal tilts away from the observer and darken the outer fringe.
  const r = 189
  const { canvas, g, rand } = texture(4 * r, 4 * r, 672, (noise, rand) => (x, y, p, k) => {
    x *= 2
    y *= 2
    const d = Math.sqrt(x * x + y * y)
    if (d >= 2) return
    if (d > 1) {
      const t = d - 1
      const u = x / d + 0.041 * t * noise(9 * x, 8 * y)
      const v = y / d + 0.05 * t * noise(8 * y, 8 * x)
      const streamer = clamp(
        0.4 +
          0.36 * noise(10 * u, 10 * v) +
          0.2 * noise(50 * u, 50 * v) +
          0.16 * noise(218 * u, 218 * v),
      )
      const edge = Math.exp(-t / (0.025 + 0.031 * noise(170 * u, 170 * v) ** 2))
      p[k] = 255
      p[k + 1] = 72 + 78 * edge
      p[k + 2] = 24 + 68 * edge
      p[k + 3] = (1 - t) * (242 * edge + 184 * streamer * Math.exp(-t / (0.06 + 0.25 * streamer)))
      return
    }
    const z = Math.sqrt(1 - d * d)
    const a = 10 * x + z,
      b = 10 * y - z
    const u = a + 0.75 * noise(a, b) + 0.34 * noise(3 * a, 3 * b)
    const v = b + 0.86 * noise(b, a) + 0.22 * noise(4 * b, 4 * a)
    const ridges = Math.abs(noise(2 * u, 2 * v) + 0.33 * noise(6 * u, 6 * v))
    const mottle = 0.58 * noise(u, v) + 0.34 * noise(5 * u, 5 * v) + 0.22 * noise(10 * a, 10 * b)
    const knots = clamp((mottle + 0.28 * noise(0.27 * a, 0.27 * b) - 0.35) * 3)
    const temp =
      0.06 + 0.58 * z + 0.22 * mottle + 0.14 * rand() + 0.3 * (0.4 - ridges) - 0.32 * knots
    const edge = clamp(1 - 36 * (1 - d))
    p[k] = 152 + 209 * temp + 83 * edge
    p[k + 1] = 31 + 187 * temp + 99 * edge
    p[k + 2] = 3 + 144 * clamp(temp) ** 2 + 78 * edge
    p[k + 3] = 255
  })
  g.translate(2 * r, 2 * r)
  g.globalCompositeOperation = 'lighter'
  // Filament bundles follow curved loops around the limb.
  for (const [angle, size, lean] of [
    [-2.55, 0.33, 0.41],
    [-2.4, 0.13, 0.1],
    [-1.8, 0.11, -0.4],
    [2.93, 0.08, 0.45],
    [2.52, 0.21, -0.36],
    [2.48, 0.18, -0.38],
  ]) {
    const a = r * size
    g.save()
    g.rotate(angle + Math.PI / 2)
    g.translate(0, -r)
    for (let j = 0; j < 45; j++) {
      const length = a * (0.48 + 0.61 * rand())
      const spread = a * (0.11 + 0.44 * rand())
      const bend = a * (lean + (rand() - 0.5) * 0.4)
      g.beginPath()
      for (let i = 0; i <= 44; i++) {
        const u = i / 44,
          h = Math.sin(Math.PI * u)
        g.lineTo(spread * (2 * u - 1) * (1 + 1.36 * h) + bend * h, length * (-h + 0.052 * rand()))
      }
      g.lineWidth = j % 4 ? 1.1 : 2.3
      g.strokeStyle = j % 4 ? '#ff671c29' : '#ff942c18'
      g.stroke()
    }
    glow(g, 0, 0, a * 1.7, '#ff531a', 0.54)
    glow(g, -a * 0.32, 0, a * 0.68, '#ff9622', 0.71)
    g.restore()
  }
  return canvas
}

// LHS 475 b illustrates one possibility for a weak spectral feature.
// Paint a stone surface with relief using a projected sphere and a field
// of circular depressions in the local longitude / latitude plane.
function rockyDisk(seed) {
  const { canvas } = texture(808, 808, seed, (noise, rand) => (x, y, p, k) => {
    const r2 = x * x + y * y
    if (r2 >= 1) return
    const z = Math.sqrt(1 - r2)
    const u = Math.atan2(x, z),
      v = Math.asin(y)
    const rock = (a, b) => {
      const relief = noise(7 * a, 7 * b) + 0.47 * noise(19 * a, 19 * b)
      let h =
        relief +
        0.25 * noise(a * 56 + relief, b * 56) +
        0.16 * noise(a * 123, b * 123) +
        0.06 * noise(235 * a, b * 235)
      for (const size of [6, 19, 55]) {
        const i = Math.floor(a * size),
          j = Math.floor(b * size)
        const cx = i + 0.5 + 0.14 * noise(i + size, j),
          cy = j + 0.5 + 0.14 * noise(j, i)
        const rad = 0.16 + 0.11 * noise(i, j + size)
        const d = ((a * size - cx) ** 2 + (b * size - cy) ** 2) / rad ** 2
        h += 0.4 * Math.exp(-((d - 1) ** 2) * 7) - 0.55 * clamp(2 - 2 * d)
      }
      return h
    }
    const height = rock(u, v)
    const light = clamp(-0.8 * x - 0.6 * y - 0.38 * z)
    const slope = clamp(0.6 + (height - rock(u - 0.004, v - 0.003)) * 1.4)
    const tone = (0.24 + light) * (0.24 + slope) * (0.59 + 0.18 * height)
    const grain = rand() * 5
    p[k] = 5 + 155 * tone + grain
    p[k + 1] = 6 + 115 * tone + grain
    p[k + 2] = 12 + 97 * tone + grain
    p[k + 3] = 255 * clamp((1 - r2) * 202)
  })
  return canvas
}
function planetDisk(name) {
  let seed = 392
  for (const char of name) seed = Math.imul(seed, 31) + char.charCodeAt(0)
  if (name === 'LHS 475 b') return rockyDisk(seed)
  const warm = name === 'HIP 67522 b'
  const radius = 404
  const { canvas } = texture(radius * 2, radius * 2, seed, (noise, rand) => (x, y, p, k) => {
    const r2 = x * x + y * y
    if (r2 >= 1) return
    const z = Math.sqrt(1 - r2)
    const edge = 1 - Math.sqrt(r2)
    // Tilt the cloud bands on the sphere. Small-scale shear folds the bands
    // around larger eddies before the latitudinal jets are sampled.
    const east = 0.95 * x - 0.31 * y
    const lat = 0.28 * x + 0.86 * y + 0.425 * z
    const a = 6 * east + z,
      b = 12 * lat
    const wind = noise(a, b) + 0.53 * noise(3 * a, 3 * b)
    const u = a + 0.72 * wind,
      v = b + 0.48 * noise(b, a)
    const swirl = noise(2 * u, 2 * v) + 0.5 * noise(6 * u, 6 * v) + 0.29 * noise(16 * u, 14 * v)
    const belt = b + 0.23 * wind + 0.28 * swirl + 0.07 * noise(11 * u, 14 * v)
    const cloud = clamp(
      0.47 +
        0.48 * noise(0.27 * u, 1.3 * belt) +
        0.23 * noise(u, 5 * belt) +
        0.12 * noise(3 * u, 14 * belt) +
        0.075 * noise(u * 16, belt * 31) +
        0.12 * swirl,
    )
    const day = clamp(-0.79 * x - 0.61 * y)
    const light = (0.17 + 0.83 * day ** 2) * (0.41 + 0.59 * Math.exp(-4 * edge))
    const air = (0.32 + 0.68 * day) * Math.exp(-26 * edge)
    const frost = cloud ** 2
    const grain = rand() * 2
    p[k] = 2 + grain + light * (8 + 132 * frost) + air * 38
    p[k + 1] = 6 + grain + light * (22 + 125 * cloud + 49 * frost) + air * 64
    p[k + 2] = 15 + grain + light * (44 + 163 * cloud) + air * 82
    if (warm) {
      p[k] += light * (46 + 135 * cloud)
      p[k + 1] *= 0.73
      p[k + 2] *= 0.84
    }
    p[k + 3] = 255 * clamp(edge * radius)
  })
  return canvas
}

export function drawLimb(
  ctx,
  width,
  height,
  { wavelength = 4.3, strength = 0.5, time = 0, planet = 'WASP-39 b', reduced = false },
) {
  if (!width || !height) return
  stars ??= sky()
  sun ??= photosphere()
  if (!giant || paintedPlanet !== planet) {
    giant = planetDisk(planet)
    paintedPlanet = planet
  }
  const cycle = reduced ? 0 : ((time % 16) * tau) / 16
  const scale = Math.min(height, width * 0.5)
  const r = scale * 0.63,
    sr = scale * 0.34
  const px = width / 2 + 0.12 * scale,
    py = height * 0.5 + 0.24 * scale
  const sx = px - 0.46 * scale + 0.03 * r * Math.sin(cycle)
  const sy = py - 0.36 * scale + 0.009 * r * (1 - Math.cos(cycle))
  const d = Math.hypot(sx - px, sy - py)
  const fx = px + ((sx - px) * r) / d,
    fy = py + ((sy - py) * r) / d
  const amount = Number.isFinite(strength) ? clamp(strength) : 0.5
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()
  ctx.imageSmoothingQuality = 'high'
  const fit = Math.max(width / stars.width, height / stars.height)
  ctx.drawImage(
    stars,
    (width - fit * stars.width) / 2,
    (height - fit * stars.height) / 2,
    stars.width * fit,
    stars.height * fit,
  )
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, sx, sy, sr * 4, '#ff661d', 0.37)
  glow(ctx, sx, sy, sr * 2, '#ff7c19', 0.38)
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(sun, sx - 2 * sr, sy - 2 * sr, 4 * sr, 4 * sr)
  ctx.globalCompositeOperation = 'lighter'
  for (const angle of [-2.55, 2.52, -1.8]) {
    const phase = 0.5 + 0.5 * Math.cos(3 * cycle + angle * 7)
    glow(
      ctx,
      sx + 1.09 * sr * Math.cos(angle),
      sy + 1.09 * sr * Math.sin(angle),
      0.48 * sr,
      '#ff7314',
      0.48 * phase,
    )
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(giant, px - r, py - r, 2 * r, 2 * r)
  ctx.globalCompositeOperation = 'lighter'
  // Map infrared wavelengths into visible hues. Exaggerate the apparent
  // variation in radius so the scan is legible at phone scale.
  const hue = 256 - 110 * clamp(wavelength / 5.5)
  const radius = r * (1.001 + 0.024 * amount)
  if (planet === 'LHS 475 b') ctx.globalAlpha = 0.35
  const color = (alpha) => `hsla(${hue},95%,64%,${alpha})`
  const gradient = ctx.createRadialGradient(px, py, radius * 0.83, px, py, radius * 1.25)
  gradient.addColorStop(0, color(0))
  gradient.addColorStop(0.29, color(0.17 + 0.18 * amount))
  gradient.addColorStop(0.387, color(0.31 + 0.21 * amount))
  gradient.addColorStop(0.406, color(0.65 + 0.35 * amount))
  gradient.addColorStop(0.419, color(0.21 + 0.25 * amount))
  gradient.addColorStop(0.52, color(0.07 + 0.15 * amount))
  gradient.addColorStop(1, color(0))
  ctx.fillStyle = gradient
  ctx.fillRect(px - 1.25 * radius, py - 1.25 * radius, 2.5 * radius, 2.5 * radius)
  ctx.strokeStyle = '#bfffff'
  ctx.lineWidth = r * 0.0042
  ctx.globalAlpha = (planet === 'LHS 475 b' ? 0.5 : 1) * (0.56 + amount * 0.44)
  ctx.beginPath()
  ctx.arc(px, py, radius, 0, tau)
  ctx.stroke()
  glow(ctx, fx, fy, r * 1.3, '#ff7b24', 0.43)
  glow(ctx, fx, fy, r * 0.73, '#ffaf4e', 0.56)
  glow(ctx, fx, fy, r * 0.26, '#ffebb2', 0.73 + 0.22 * Math.sin(2 * cycle))
  glow(ctx, fx, fy, r * 2, '#ffbc74', 0.46, 0.009)
  glow(ctx, fx, fy, r * 1.8, '#ff972c', 0.23, 0.069)
  ctx.restore()
}
