// The model supplies one position in the orbital plane. Project both bodies
// about a shared focus. Inclination, reflex displacement and sizes are
// illustrative. Every frame is a pure function of the fit and playback time.
export function createDopplerStage(canvas) {
  const ctx = canvas.getContext('2d')
  const tau = 2 * Math.PI
  const mix = (a, b, f) => a + (b - a) * f
  const clamp = (v, low = 0, high = 1) => Math.max(low, Math.min(high, v))
  const prominences = [
    [-0.82, 0.36],
    [2.96, 0.26],
    [1.28, 0.16],
    [-1.93, 0.115],
    [0.25, 0.085],
    [-2.6, 0.09],
    [-0.91, 0.17],
    [2.81, 0.14],
    [1.38, 0.095],
  ]
  let sky, sun, giant

  function layer(w, h) {
    const el = document.createElement('canvas')
    el.width = w
    el.height = h
    return el.getContext('2d')
  }

  function brush(seed) {
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const grain = Float32Array.from({ length: 16384 }, () => 2 * rand() - 1)
    function noise(x, y) {
      const i = Math.floor(x),
        j = Math.floor(y)
      x -= i
      y -= j
      const a = i & 127,
        b = (i + 1) & 127
      const c = (j & 127) * 128,
        d = ((j + 1) & 127) * 128
      x *= x * (3 - 2 * x)
      y *= y * (3 - 2 * y)
      return mix(mix(grain[c + a], grain[c + b], x), mix(grain[d + a], grain[d + b], x), y)
    }
    return { rand, noise }
  }

  function glow(g, x, y, size, color, alpha, aspect = 1) {
    const r = size
    g.save()
    g.translate(x, y)
    g.scale(1, aspect)
    g.globalAlpha = alpha
    g.globalCompositeOperation = 'lighter'
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r)
    grad.addColorStop(0, color)
    grad.addColorStop(0.32, color + '4d')
    grad.addColorStop(1, color + '00')
    g.fillStyle = grad
    g.fillRect(-r, -r, 2 * r, 2 * r)
    g.restore()
  }

  function background() {
    const { rand, noise } = brush(414)
    const w = 720,
      h = 300
    const paint = layer(w, h)
    const img = paint.createImageData(w, h)
    // Cross a pair of dust lanes at a shallow angle. Warp them at several
    // scales to soften the silhouettes of the dark clouds in the foreground.
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = i / w - 0.5,
          y = j / h - 0.5
        const u = x * 8,
          v = y * 4
        const a = noise(u, v),
          b = noise(u * 3, v * 3 + a)
        const c = noise(10 * u + b, 10 * v - 2 * a)
        const d = noise(28 * u + c, 28 * v - b)
        const f = 0.63 * a + 0.28 * b + 0.14 * c + 0.07 * d
        const lane = y + 0.56 * x - 0.12 + 0.15 * f
        const dust = (0.72 + f) ** 2 / (1 + 64 * lane * lane)
        const far = (0.85 - b * 0.6) ** 2 / (1 + 16 * (y - x * 0.5 + 0.14 + 0.25 * f) ** 2)
        const grain = rand() * 2
        const p = (j * w + i) * 4
        img.data[p] = 4 + grain + dust * (10 + 17 * x) + far * 7
        img.data[p + 1] = 7 + grain + dust * (18 - 24 * x) + far * 6
        img.data[p + 2] = 17 + grain + dust * 32 + far * 15
        img.data[p + 3] = 255
      }
    paint.putImageData(img, 0, 0)
    const g = layer(w * 2, h * 2)
    g.drawImage(paint.canvas, 0, 0, w * 2, h * 2)
    for (let n = 0; n < 4900; n++) {
      const x = w * 2 * rand(),
        y = h * 2 * rand()
      const light = rand() ** 12
      const r = 0.68 + light * 1.4
      g.fillStyle = n % 7 ? '#c1dcff' : '#ffdcbe'
      g.globalAlpha = 0.13 + light * 0.73
      g.fillRect(x, y, r, r)
      if (light > 0.89) glow(g, x, y, 10 + 7 * rand(), '#95b4ff', 0.25)
      if (light > 0.979) {
        glow(g, x, y, 14, '#c8e5ff', 0.65, 0.09)
        glow(g, x, y, 2, '#94ceff', 0.76, 4.5)
      }
    }
    return g.canvas
  }

  function photosphere() {
    const { rand, noise } = brush(146)
    const r = 172,
      w = 4 * r
    const g = layer(w, w)
    const img = g.createImageData(w, w)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const x = (i + 0.5) / r - 2,
          y = (j + 0.5) / r - 2
        const r2 = x * x + y * y
        if (r2 >= 4) continue
        const d = Math.sqrt(r2)
        const k = 4 * (w * j + i)
        if (r2 > 1) {
          // A rapidly thinning fringe and slower, turbulent coronal rays.
          const h = d - 1
          const u = x / d,
            v = y / d
          const wave = noise(8 * x, 8 * y)
          const a = u + 0.07 * h * wave,
            b = v - 0.09 * h * wave
          const gas = clamp(
            0.4 +
              0.4 * noise(6 * a, 6 * b) +
              0.21 * noise(22 * a, 22 * b) +
              0.17 * noise(87 * a, 87 * b),
          )
          const ray = Math.exp(-h / (0.026 + 0.165 * gas)) * (0.35 + gas + wave * 0.18)
          const fire = Math.exp(-h / (0.012 + 0.025 * noise(120 * a, 120 * b) ** 2))
          img.data[k] = 255
          img.data[k + 1] = 81 + ray * 45 + fire * 86
          img.data[k + 2] = 11 + ray * 20 + fire * 89
          img.data[k + 3] = (fire * 250 + ray * 197) * (1 - h)
          continue
        }
        const z = Math.sqrt(1 - r2)
        // A deformed field of nested ridges traces the flowing plasma.
        const u = 5 * x + z * 0.85,
          v = 5 * y - z
        const warpX = noise(u, v) + 0.3 * noise(4 * u, 4 * v)
        const warpY = noise(v + 11, u) + 0.24 * noise(3 * v, 3 * u)
        const a = u + warpX * 0.62,
          b = v + warpY * 0.62
        const plume = noise(a, b) + 0.56 * noise(2.7 * a, 2.7 * b)
        const ridge = Math.abs(noise(3 * a, 4 * b) + 0.25 * noise(10 * a, 8 * b))
        const cell = noise(20 * u, 20 * v) + 0.27 * noise(50 * u, 50 * v)
        const active = clamp((plume - 0.12) * 1.2)
        const temp =
          0.14 +
          0.68 * z +
          0.14 * plume +
          0.12 * cell +
          0.045 * rand() +
          (0.36 - ridge) * (0.25 + active * 0.45)
        const edge = clamp(1 - (1 - d) * 48)
        img.data[k] = 147 + temp * 204 + edge * 74
        img.data[k + 1] = 38 + temp * 185 + edge * 98
        img.data[k + 2] = 7 + 158 * clamp(temp) ** 3 + edge * 97
        img.data[k + 3] = 255
      }
    g.putImageData(img, 0, 0)
    g.translate(2 * r, 2 * r)
    g.globalCompositeOperation = 'lighter'
    // Arcing bundles of filaments with a dense foot and a diffuse crest.
    for (const [angle, size] of prominences) {
      const L = r * size
      g.save()
      g.rotate(angle + Math.PI / 2)
      g.translate(0, -r)
      for (let t = 0; t < 54; t++) {
        const h = L * (0.58 + rand() * 0.52)
        const spread = L * (0.24 + rand() * 0.14)
        const bend = -0.15 + rand() * 0.48 + Math.sin(4 * angle) * 0.5
        g.beginPath()
        for (let j = 0; j <= 54; j++) {
          const u = j / 54
          const a = Math.sin(u * Math.PI)
          const x = spread * (2 * u - 1) * (1 + 1.9 * a) + h * (bend * a + 0.035 * noise(t, u * 16))
          const y = h * (0.042 - a * (0.94 + 0.061 * noise(t, 18 * u)))
          g.lineTo(x, y)
        }
        g.strokeStyle = t % 4 ? '#ff730c' : '#ffcb66'
        g.globalAlpha = t % 4 ? 0.16 : 0.042
        g.lineWidth = t % 4 ? 0.8 : 3
        g.stroke()
      }
      glow(g, 0, 0, L * 1.8, '#ff7616', 0.57)
      glow(g, L * 0.32, 1, L * 0.62, '#ffc13a', 0.66)
      g.restore()
    }
    return g.canvas
  }

  // The gas giant rotates around the star, so a pre-lit sprite would show a
  // fixed phase. Cache surface normals and clouds and relight them in 3D.
  function gasGiant() {
    const { noise } = brush(98)
    const n = 128
    const g = layer(n, n)
    const img = g.createImageData(n, n)
    const normal = new Float32Array(n * n * 4)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = (2 * i + 1) / n - 1,
          y = (2 * j + 1) / n - 1
        const r2 = x * x + y * y
        if (r2 >= 1) continue
        const k = (j * n + i) * 4
        const z = Math.sqrt(1 - r2)
        const lat = y + 0.16 * x + 0.22 * z
        const wind = noise(4 * x + z, 16 * lat) + 0.5 * noise(13 * x, 44 * lat)
        const stripes =
          noise(0.2 * x, 11 * lat + wind * 0.54) + 0.62 * noise(0.4 * x, 33 * lat + wind * 1.1)
        normal[k] = x
        normal[k + 1] = y
        normal[k + 2] = z
        normal[k + 3] = clamp(0.55 + 0.38 * stripes + wind * 0.12)
        img.data[k + 3] = 255 * clamp(((1 - r2) * n) / 4)
      }
    return (dx, dy, dz) => {
      const p = img.data
      for (let i = 0; i < normal.length; i += 4) {
        const z = normal[i + 2]
        if (!z) continue
        const cos = normal[i] * dx + normal[i + 1] * dy + z * dz
        const lit = Math.sqrt(clamp(0.82 * cos + 0.096))
        const band = normal[i + 3]
        const air = (1 - z) ** 3
        const edge = air * (0.22 + 1.55 * clamp(cos + 0.2))
        p[i] = 5 + lit * (71 + 159 * band) + 198 * edge
        p[i + 1] = 10 + lit * (98 + 121 * band) + 218 * edge
        p[i + 2] = 24 + lit * (122 + 74 * band) + 255 * edge
      }
      g.putImageData(img, 0, 0)
      return g.canvas
    }
  }

  // Perspective is illustrative. Keep the near arc in front and the far arc
  // behind the stellar disk, including when the planet crosses the limb.
  function draw({ x, y, phase, velocity, eccentricity: e, omega }) {
    const w = canvas.isConnected ? canvas.clientWidth : canvas.width
    const h = canvas.isConnected ? canvas.clientHeight : canvas.height
    if (!w || !h) return
    const ratio = canvas.isConnected
      ? Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(w, h))
      : 1
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio)
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio)
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    sky ??= background()
    sun ??= photosphere()
    giant ??= gasGiant()
    const scale = Math.max(w / sky.width, h / sky.height)
    ctx.drawImage(
      sky,
      (w - sky.width * scale) / 2,
      (h - sky.height * scale) / 2,
      sky.width * scale,
      sky.height * scale,
    )
    // Transform the orbital plane orthographically, then rotate the view a
    // little in the image plane. The projected focus moves with eccentricity.
    const ec = e * Math.cos(omega),
      es = e * Math.sin(omega)
    const a = Math.min(1.56 * h, (0.41 * w) / Math.sqrt(1 - es * es))
    const b = Math.min(0.32 * a, 0.251 * h)
    // At extreme eccentricity the apparent disks must still clear each
    // other at both nodes, where their depth ordering switches.
    const node = (a * (1 - e * e)) / (1 + Math.abs(ec))
    const r = Math.min(0.219 * h, 0.109 * w, 0.74 * node)
    const radius = 0.35 * r
    const tilt = (-0.067 * h) / a
    const c = Math.cos(tilt),
      s = Math.sin(tilt)
    const px = (u, v) => a * c * u - b * s * v
    const py = (u, v) => a * s * u + b * c * v
    const ox = w / 2 + px(ec, es),
      oy = h / 2 + py(ec, es)
    const reflex = 0.068
    const dx = px(x, y),
      dy = py(x, y)
    const sx = ox - reflex * dx,
      sy = oy - reflex * dy
    const bx = ox + dx,
      by = oy + dy
    const planetAngle = (Math.atan2(y, x) + tau) % tau
    const line = ctx.createLinearGradient(0, 0, w, 0)
    line.addColorStop(0, '#85d9ff')
    line.addColorStop(0.42, '#9aeeff')
    line.addColorStop(1, '#c1a7ff')
    function orbit(near) {
      ctx.save()
      const start = near ? 0 : Math.PI
      const end = start + Math.PI
      function arc(lo, hi, n) {
        ctx.beginPath()
        for (let i = 0; i <= n; i++) {
          const angle = lo + ((hi - lo) * i) / n
          const cosine = Math.cos(angle),
            sine = Math.sin(angle)
          const d = (1 - e * e) / (1 + ec * cosine + es * sine)
          ctx.lineTo(ox + px(d * cosine, d * sine), oy + py(d * cosine, d * sine))
        }
      }
      function mark(width, alpha) {
        ctx.lineWidth = width
        ctx.globalAlpha = alpha
        ctx.stroke()
      }
      ctx.globalCompositeOperation = 'lighter'
      ctx.strokeStyle = line
      arc(start, end, 128)
      mark(5, near ? 0.046 : 0.024)
      mark(1, near ? 0.66 : 0.39)
      const span = 1.36
      const head = planetAngle < start ? planetAngle + tau : planetAngle
      for (let i = 0; i < 16; i++) {
        const t = i / 16
        const hi = head - (1 - t - 1 / 16) * span
        const left = Math.max(start, hi - span / 16)
        const right = Math.min(end, hi)
        if (left >= right) continue
        arc(left, right, 6)
        mark(11, 0.085 * t)
        mark(4, 0.24 * t)
        mark(1.36, t)
      }
      ctx.restore()
    }
    function planet() {
      const distance = a * Math.hypot(x, y)
      const dz = -y * Math.sqrt(a * a - b * b)
      const texture = giant(-dx / distance, -dy / distance, dz / distance)
      glow(ctx, bx, by, radius * 2, '#86b7ff', 0.29)
      ctx.drawImage(texture, bx - radius, by - radius, radius * 2, radius * 2)
      ctx.beginPath()
      ctx.arc(bx, by, radius, 0, tau)
      ctx.lineWidth = 0.8
      ctx.strokeStyle = '#a5ceffbc'
      ctx.stroke()
    }
    const shift = clamp(Math.abs(velocity))
    glow(ctx, sx, sy, 5.4 * r, '#ff6b11', 0.27)
    glow(ctx, sx, sy, 2.4 * r, '#ff830e', 0.48)
    glow(ctx, sx, sy, 7 * r, '#ff8a2b', 0.32 - 0.23 * shift, 0.017)
    glow(ctx, sx, sy, 5 * r, '#ffad56', 0.2, 0.072)
    glow(ctx, sx, sy, 6.3 * r, velocity > 0 ? '#ff334c' : '#3a95ff', 0.65 * shift, 0.021)
    orbit(false)
    if (y < 0) planet()
    ctx.drawImage(sun, sx - 2 * r, sy - 2 * r, 4 * r, 4 * r)
    for (const [angle, height] of prominences) {
      const pulse = (0.5 + 0.5 * Math.sin(tau * phase + 3 * angle)) ** 3
      const d = r * (1 + height * 0.3)
      glow(
        ctx,
        sx + d * Math.cos(angle),
        sy + d * Math.sin(angle),
        height * r * 1.34,
        '#ff9829',
        pulse * 0.54,
      )
    }
    orbit(true)
    if (y >= 0) planet()
  }
  return {
    draw,
    destroy() {
      sky = sun = giant = null
    },
  }
}
