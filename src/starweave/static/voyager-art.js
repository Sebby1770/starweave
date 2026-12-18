// Fictional planet portraits. A seeded noise lattice sampled in object
// space avoids a seam at the date line and keeps the day/night edge smooth.
function field(seed) {
  let s = 1779033703
  for (const c of seed) s = Math.imul(s ^ c.charCodeAt(0), 3432918353)
  const lattice = Float32Array.from({ length: 32768 }, () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 4294967296
  })
  const smooth = (t) => t * t * (3 - 2 * t)
  const lerp = (a, b, k) => a + (b - a) * k
  return (x, y, z) => {
    const a = Math.floor(x),
      b = Math.floor(y),
      c = Math.floor(z)
    const u = smooth(x - a),
      v = smooth(y - b),
      w = smooth(z - c)
    const x0 = a & 31,
      x1 = (a + 1) & 31,
      y0 = (b & 31) << 5,
      y1 = ((b + 1) & 31) << 5
    function plane(k) {
      const i = (k & 31) << 10
      return lerp(
        lerp(lattice[i + y0 + x0], lattice[i + y0 + x1], u),
        lerp(lattice[i + y1 + x0], lattice[i + y1 + x1], u),
        v,
      )
    }
    return lerp(plane(c), plane(c + 1), w)
  }
}
const clamp = (x) => Math.max(0, Math.min(1, x))
function paint(p, n) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(n, n)
  const noise = field(p.name)
  const giant = p.radius > 4,
    hot = p.temp > 650,
    cold = p.temp !== null && p.temp < 230
  const tint = hot
    ? [255, 133, 71]
    : cold
      ? [131, 207, 255]
      : giant
        ? [248, 187, 129]
        : [89, 195, 230]
  const base = hot ? [87, 36, 28] : cold ? [49, 85, 151] : giant ? [141, 86, 75] : [14, 64, 127]
  const land = hot ? [193, 90, 52] : cold ? [174, 211, 228] : [189, 158, 114]
  for (let j = 0; j < n; j++) {
    const y = (2 * j + 1) / n - 1
    for (let i = 0; i < n; i++) {
      const x = (2 * i + 1) / n - 1
      const zz = 1 - x * x - y * y
      if (zz <= 0) continue
      const z = Math.sqrt(zz)
      const a = x * 0.941 - y * 0.339,
        b = x * 0.339 + y * 0.941
      const sun = -0.785 * x - 0.45 * y + 0.426 * z
      const rim = (1 - z) ** 3
      const light = Math.pow(clamp(sun + 0.025), 0.63)
      const air = (0.035 + rim) * (0.08 + clamp(sun + 0.32))
      const t = noise(3 * a, b * 3, z * 3)
      let height = 0,
        clouds = 0
      for (let f = 1; f <= 64; f *= 2) {
        height += (noise(f * 3 * a, f * 3 * b, f * 3 * z) - 0.5) / f ** 0.81
        clouds += (noise(f * 6 * a + 10, (b + 0.22 * t) * f * 11, f * 6 * z + 2) - 0.5) / f ** 0.74
      }
      const band = noise(a * 2, (b + t * 0.07 + clouds * 0.04) * 25, z * 2)
      const terrain = giant ? band : clamp(0.5 + (height - 0.075) * 24)
      const frost = clamp((Math.abs(b) + height * 0.18 - 0.86) * 14)
      const storm = clamp((clouds + 0.15 * height - 0.047) * 3.7)
      const white = giant ? 0.35 * storm + 0.25 * band : Math.max(storm, frost)
      const specular = clamp(1 - ((x + 0.46) ** 2 + (y + 0.28) ** 2) * 12) ** 4
      const idx = (j * n + i) * 4
      for (let k = 0; k < 3; k++) {
        const surf = base[k] * (1 - terrain) + (giant ? tint : land)[k] * terrain
        const color = surf * (0.89 + height * 0.62) * (1 - white) + 245 * white
        img.data[idx + k] = (color + specular * 60) * light + tint[k] * air + 6 + k * 3
      }
      img.data[idx + 3] = 255 * clamp(zz * n * 0.35)
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

export function drawVoyagerPlanet(canvas, p) {
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const d = canvas.height
  ctx.save()
  ctx.shadowBlur = d * 0.09
  ctx.shadowColor = p.temp > 650 ? '#f0836850' : '#5da5f973'
  ctx.drawImage(paint(p, Math.round(d * 0.8)), (canvas.width - d * 0.8) / 2, d * 0.1)
  ctx.restore()
}
