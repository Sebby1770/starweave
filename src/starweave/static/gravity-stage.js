// Orthographic, star-centred view. Positions, trails and separation use the
// integrated trajectories. The stellar and planetary disks are illustrations.
const turn = 2 * Math.PI
const radians = turn / 360
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
const mix = (a, b, t) => a + (b - a) * t

function layer(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')
}

function brush(name) {
  let seed = 1
  for (const char of name) seed = (31 * seed + char.codePointAt(0)) >>> 0
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const samples = Float32Array.from({ length: 16384 }, () => 2 * rand() - 1)
  function noise(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y)
    const a = i & 127,
      b = (i + 1) & 127,
      c = (j & 127) * 128,
      d = ((j + 1) & 127) * 128
    x -= i
    y -= j
    x *= x * (3 - 2 * x)
    y *= y * (3 - 2 * y)
    return mix(mix(samples[c + a], samples[c + b], x), mix(samples[d + a], samples[d + b], x), y)
  }
  return { rand, noise }
}
function bloom(ctx, x, y, r, color, alpha) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r)
  glow.addColorStop(0, color)
  glow.addColorStop(0.27, color + '65')
  glow.addColorStop(1, color + '00')
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = glow
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  ctx.restore()
}

function background() {
  const { rand, noise } = brush('Gravity')
  const w = 800,
    h = 500
  const sky = layer(w, h)
  const image = sky.createImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w - 0.5,
        v = y / h - 0.5
      const swirl = noise(5 * u, 6 * v)
      const gas = noise(u * 13 + swirl, 15 * v) + 0.54 * noise(26 * u, 24 * v + swirl)
      const grain = rand() * 1.5
      const ripple = noise(62 * u + gas, 46 * v)
      const band = u * 0.81 - v + 0.06 + 0.18 * swirl + 0.07 * gas + 0.018 * ripple
      const dust = (0.72 + 0.26 * swirl + 0.34 * gas + 0.12 * ripple) ** 2 / (1 + 23 * band * band)
      const lift = clamp(1 - 2.5 * (u * u + v * v))
      const index = 4 * (y * w + x)
      image.data[index] = 4 + grain + 5 * lift + dust * (14 + u * 26)
      image.data[index + 1] = 7 + grain + 8 * lift + dust * (17 - u * 14)
      image.data[index + 2] = 18 + grain + 13 * lift + dust * 38
      image.data[index + 3] = 255
    }
  sky.putImageData(image, 0, 0)
  const ctx = layer(1920, 1200)
  ctx.drawImage(sky.canvas, 0, 0, 1920, 1200)
  for (let n = 0; n < 7400; n++) {
    const x = rand() * 1920,
      y = rand() * 1200,
      light = rand() ** 10
    const r = 0.6 + light * 1.7
    ctx.fillStyle = n % 7 ? '#bdd8ff' : '#ffcfad'
    ctx.globalAlpha = 0.17 + light * 0.7
    ctx.fillRect(x, y, r, r)
    if (light > 0.95) bloom(ctx, x, y, 11, '#809bff', 0.18)
  }
  return ctx.canvas
}

function spectrum(t) {
  if (t > 7500) return '#80bdff'
  if (t > 6100) return '#ffe3ab'
  if (t > 4600) return '#ffbc51'
  if (t > 3500) return '#ff8d3b'
  return '#ff662d'
}

// Cache pictures in local coordinates. On each draw rotate the planet's
// illuminated limb towards the host. The texture stays crisp at high DPI.
function sphere(name, color, star = false) {
  const { rand, noise } = brush(name)
  const tint = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  const r = star ? 100 : 40,
    n = r * (star ? 4 : 2)
  const ctx = layer(n, n)
  const img = ctx.createImageData(n, n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) / r,
        y = (j + 0.5 - n / 2) / r
      const d = Math.sqrt(x * x + y * y),
        p = (j * n + i) * 4
      if (d >= 1) {
        if (!star) continue
        const a = x / d,
          b = y / d
        const flare = clamp(0.43 + 0.7 * noise(8 * a, 8 * b) + 0.37 * noise(41 * a, 41 * b))
        const corona = Math.exp(-(d - 1) / (0.04 + flare * 0.14))
        for (let k = 0; k < 3; k++) img.data[p + k] = mix(tint[k], 255, corona * 0.45)
        img.data[p + 3] = corona * 235 * (0.54 + flare + 0.25 * noise(150 * a, 150 * b))
        continue
      }
      const z = Math.sqrt(1 - d * d)
      const wave = noise(4 * x + z, 4 * y - z)
      if (star) {
        const fire =
          noise(9 * x + wave, 9 * y - wave) +
          0.46 * noise(30 * x, 30 * y) +
          0.33 * noise(77 * x, 77 * y)
        const hot = clamp(0.08 + 0.52 * z + 0.33 * fire + 0.18 * wave + 0.14 * rand())
        const edge = clamp(1 - (1 - d) * 20)
        for (let k = 0; k < 3; k++)
          img.data[p + k] = mix(tint[k], 255, hot ** (1.2 + 0.3 * k)) + 75 * edge
      } else {
        const clouds = noise(8 * x + wave, 20 * y + z + wave) + 0.4 * noise(38 * x, 42 * y)
        const light = clamp(0.32 * z - 0.89 * x - 0.12 * y)
        const rim = (1 - z) ** 2
        for (let k = 0; k < 3; k++) {
          const ground = mix(tint[k] * (0.75 + 0.2 * wave), 255, clamp(0.24 + 0.36 * clouds))
          img.data[p + k] = 9 + 3 * k + ground * light ** 0.74 + tint[k] * (0.08 + 0.7 * rim)
        }
      }
      img.data[p + 3] = 255 * clamp((1 - d) * r)
    }
  ctx.putImageData(img, 0, 0)
  if (star) {
    ctx.translate(n / 2, n / 2)
    ctx.strokeStyle = color
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 14; i++) {
      ctx.rotate(turn * rand())
      const height = r * (0.12 + 0.36 * rand() ** 2)
      for (let j = 0; j < 16; j++) {
        const tail = height * (0.6 + 0.5 * rand())
        ctx.beginPath()
        ctx.moveTo(-0.2 * tail, -r)
        ctx.bezierCurveTo(-tail, -r - tail, 0.9 * tail, -r - 1.3 * tail, 0.32 * tail, -0.96 * r)
        ctx.globalAlpha = 0.16 + 0.35 * rand()
        ctx.stroke()
      }
    }
  }
  return ctx.canvas
}

// Subtract the star in each run independently. Cubic Hermite interpolation
// uses the measured endpoint velocities, avoiding faceted inner orbits.
function position(state, stride, index, sample, dt) {
  const start = Math.floor(sample) * stride
  const b = (index + 1) * 4
  function point(p, k) {
    return state[p + b + k] - state[p + k]
  }
  const t = sample - Math.floor(sample)
  function axis(k) {
    const a = point(start, k)
    if (!t) return a
    const end = start + stride
    const f = t * t * (3 - 2 * t),
      g = dt * t * (1 - t)
    return mix(a, point(end, k), f) + g * ((1 - t) * point(start, k + 2) - t * point(end, k + 2))
  }
  return { u: axis(0), v: axis(1) }
}

// Measure the angular sweep of each path once. The faint guide spans up
// to one revolution of the integrated path, including on eccentric orbits.
// An escaping planet keeps the entire outbound path.
function trajectory(state, stride, index, count) {
  const sweep = new Float64Array(count)
  const offset = 4 * (index + 1)
  let previous = 0,
    farthest = 0
  for (let i = 0; i < count; i++) {
    const j = i * stride
    const u = state[j + offset] - state[j],
      v = state[j + offset + 1] - state[j + 1]
    farthest = Math.max(farthest, Math.hypot(u, v))
    const theta = Math.atan2(v, u)
    const change = Math.abs(theta - previous)
    if (i) sweep[i] = sweep[i - 1] + Math.min(change, turn - change)
    previous = theta
  }
  function sampleAt(arc) {
    if (arc <= 0) return 0
    if (arc >= sweep[count - 1]) return count - 1
    let lo = 0,
      hi = count - 1
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1
      if (sweep[mid] < arc) lo = mid
      else hi = mid
    }
    return lo + (arc - sweep[lo]) / (sweep[hi] - sweep[lo])
  }
  const firstTurn = sampleAt(turn)
  function interval(sample) {
    const i = Math.floor(sample)
    const arc = mix(sweep[i], sweep[Math.ceil(sample)], sample - i)
    return [sampleAt(arc - turn), Math.max(firstTurn, sample)]
  }
  return { interval, farthest }
}

function camera(
  w,
  h,
  radii,
  focus,
  experiment,
  reference,
  farthest,
  { zoom = 1, angle = 0, tilt = 45 },
) {
  const small = w < 540
  const squash = Math.cos(clamp(tilt, 0, 90) * radians)
  const top = small ? Math.min(0.25 * h, 92) : Math.min(0.15 * h, 65)
  const bottom = Math.min(57, h * 0.15)
  const x = w / 2,
    y = (h + top - bottom) / 2
  const rx = Math.min(
    w * (small ? 0.425 : 0.437),
    (Math.max(1, h - top - bottom) * 0.477) / Math.max(0.14, squash),
  )
  // Resolve close-in planets in very wide systems. Follow the selected body
  // if its perturbed trajectory goes beyond the original system.
  const outer = Math.max(...radii.filter((r) => r <= 5.5 * radii[focus]))
  const extent = Math.max(
    outer,
    // Keep the scale steady for bound orbits with moderate eccentricity.
    Math.min(farthest, outer * 1.65),
    Math.hypot(experiment.u, experiment.v),
    Math.hypot(reference.u, reference.v),
  )
  const scale = (rx * zoom) / extent
  const cos = Math.cos(angle * radians),
    sin = Math.sin(angle * radians)
  const project = ({ u, v }) => ({
    x: x + (u * cos - v * sin) * scale,
    y: y - (u * sin + v * cos) * scale * squash,
  })
  const star = clamp(
    Math.min(...radii) * scale * Math.min(0.57, 0.74 * squash),
    small ? 6 : 9,
    small ? 18 : clamp(h * 0.076, 14, 42),
  )
  return { w, h, small, x, y, scale, squash, project, star }
}

function grid(ctx, { w, h, x, y, scale, squash, small }) {
  const target = (small ? 61 : 98) / scale
  const unit = 10 ** Math.floor(Math.log10(target))
  const au = [1, 2, 5, 10].map((k) => unit * k).find((v) => v >= target * 0.73)
  const dx = au * scale,
    dy = squash > 0.18 ? dx * squash : h + 1
  ctx.save()
  ctx.beginPath()
  for (let i = x % dx; i < w; i += dx) {
    ctx.moveTo(i, 0)
    ctx.lineTo(i, h)
  }
  for (let j = y % dy; j < h; j += dy) {
    ctx.moveTo(0, j)
    ctx.lineTo(w, j)
  }
  ctx.lineWidth = 1
  ctx.strokeStyle = '#83c6ff0d'
  ctx.stroke()
  ctx.beginPath()
  for (let i = x % dx; i < w; i += dx)
    for (let j = y % dy; j < h; j += dy) {
      ctx.moveTo(i - 2.3, j)
      ctx.lineTo(i + 2.3, j)
      ctx.moveTo(i, j - 2.3)
      ctx.lineTo(i, j + 2.3)
    }
  ctx.strokeStyle = '#91caff3d'
  ctx.stroke()
  ctx.setLineDash([2, 6])
  ctx.beginPath()
  ctx.moveTo(0, y)
  ctx.lineTo(w, y)
  ctx.moveTo(x, 0)
  ctx.lineTo(x, h)
  ctx.strokeStyle = '#bce0ff44'
  ctx.stroke()
  ctx.restore()
  return { au, dx }
}

function ruler(ctx, { w, h, small }, { au, dx }) {
  const x = w - (small ? 16 : 24) - dx,
    y = h - 57
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#acbbd1'
  ctx.textAlign = 'center'
  ctx.font = '500 11px Inter, system-ui'
  ctx.fillText(Number(au.toPrecision(2)) + ' AU', x + dx / 2, y - 9)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + dx, y)
  for (let j = 0; j <= 4; j++) {
    const at = x + (dx * j) / 4,
      tick = j % 4 ? 2 : 4
    ctx.moveTo(at, y - tick)
    ctx.lineTo(at, y + tick)
  }
  ctx.strokeStyle = '#9caac2'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  return { x: x - 9, y: y - 25, w: dx + 18, h: 38 }
}

function line(ctx, x, y, r) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, turn)
}

function track(ctx, body, sample, ghost) {
  const { trace, path, color, selected } = body
  const [start, end] = path.interval(sample)
  function curve(from, to, maxSteps) {
    const count = Math.min(maxSteps, Math.ceil((to - from) * 3))
    if (!count) return
    ctx.beginPath()
    for (let j = 0; j <= count; j++) {
      const p = trace(j === count ? to : from + ((to - from) * j) / count)
      ctx.lineTo(p.x, p.y)
    }
  }
  if (end > start) {
    ctx.save()
    curve(start, end, 260)
    if (ghost) ctx.setLineDash([5, 5])
    ctx.lineWidth = ghost ? 1.25 : selected ? 1.55 : 1
    ctx.strokeStyle = ghost ? '#d4ddf3a8' : color + (selected ? 'ab' : '57')
    ctx.stroke()
    ctx.restore()
  }
  if (ghost || sample <= 0) return
  const duration = Math.min((end - start) * 0.31, sample)
  const segments = 14
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = color
  for (let i = 0; i < segments; i++) {
    const f = (i + 1) / segments
    const tail = sample - (1 - i / segments) * duration
    curve(Math.max(0, tail), sample - (1 - f) * duration, 8)
    for (const [width, alpha] of [
      [13, 0.08],
      [5, 0.19],
      [1.6, 0.8],
    ]) {
      ctx.lineWidth = width * (0.45 + 0.55 * f) * (selected ? 1.3 : 1)
      ctx.globalAlpha = alpha * f ** 1.3 * (selected ? 1 : 0.85)
      ctx.stroke()
    }
  }
  ctx.restore()
}

function connector(ctx, body, reference) {
  const { x, y } = reference
  ctx.save()
  ctx.strokeStyle = '#d0d9f1b8'
  ctx.lineWidth = 1
  ctx.setLineDash([2, 4])
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(body.x, body.y)
  ctx.stroke()
  ctx.setLineDash([])
  const r = body.size + 1
  line(ctx, x, y, r)
  ctx.fillStyle = '#273044'
  ctx.fill()
  ctx.lineWidth = 1.35
  ctx.strokeStyle = '#eaf1ff'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x - 3, y)
  ctx.lineTo(x + 3, y)
  ctx.moveTo(x, y - 3)
  ctx.lineTo(x, y + 3)
  ctx.stroke()
  ctx.restore()
}

function host(ctx, { x, y, star: r }, color, sprite) {
  bloom(ctx, x, y, 7 * r, color, 0.28)
  bloom(ctx, x, y, 3.5 * r, color, 0.38)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, 0.038)
  bloom(ctx, 0, 0, 8 * r, color, 0.46)
  ctx.restore()
  ctx.drawImage(sprite, x - 2 * r, y - 2 * r, 4 * r, 4 * r)
}

function planet(ctx, p, sprite, frame) {
  const { x, y, size, color, selected } = p
  bloom(ctx, x, y, size * 4, color, selected ? 0.52 : 0.32)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.atan2(y - frame.y, x - frame.x))
  ctx.drawImage(sprite, -size, -size, size * 2, size * 2)
  ctx.restore()
  line(ctx, x, y, size)
  ctx.strokeStyle = color + 'd0'
  ctx.lineWidth = 0.9
  ctx.stroke()
  if (!selected) return
  ctx.strokeStyle = color
  ctx.lineWidth = 1.8
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.arc(x, y, size + 5, (i * turn) / 4 + 0.2, ((i + 1) * turn) / 4 - 0.2)
    ctx.stroke()
  }
}

function annotations(ctx, frame, points, reference, scaleBox) {
  const { x, y, w, h, star, small } = frame
  const occupied = [
    { x: 0, y: 0, w: 280, h: 95 },
    { x: w - 76, y: 0, w: 76, h: 135 },
    { x: x - star * 1.3, y: y - star * 1.3, w: 2.6 * star, h: 2.6 * star },
    scaleBox,
  ]
  const labels = []
  const visible = (p) => p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h
  const queue = points.filter(visible).sort((a, b) => Number(b.selected) - Number(a.selected))
  if (reference && visible(reference)) queue.splice(1, 0, reference)
  for (const p of queue) {
    const margin = p.size + (p.selected ? 9 : 4)
    occupied.push({ x: p.x - margin, y: p.y - margin, w: 2 * margin, h: 2 * margin })
  }
  for (const p of queue) {
    const text = p.selected && !small ? p.name : p.label
    const height = p.selected ? 23 : 20
    ctx.font = (p.selected ? '650 12px' : '600 11px') + ' Inter, system-ui'
    const width = Math.min(w * 0.52, ctx.measureText(text).width + 15)
    const dx = p.x >= x ? 1 : -1,
      dy = p.y >= y ? 1 : -1
    const sides = [
      [dx, 0],
      [dx, dy],
      [0, dy],
      [dx, -dy],
      [-dx, dy],
      [-dx, 0],
      [0, -dy],
      [-dx, -dy],
    ]
    let box
    for (let offset = p.size + (p.selected ? 14 : 8); !box && offset < 130; offset += 13) {
      for (const [u, v] of sides) {
        const a = p.x + u * (offset + width / 2) - width / 2,
          b = p.y + v * (offset + height / 2) - height / 2
        if (a < 5 || b < 5 || a + width > w - 5 || b + height > h - 49) continue
        if (
          occupied.some(
            (q) =>
              q.x + q.w + 3 > a && a + width + 3 > q.x && q.y + q.h + 2 > b && b + height + 2 > q.y,
          )
        )
          continue
        box = { x: a, y: b, w: width, h: height, index: p.index }
        break
      }
    }
    if (!box) continue
    occupied.push(box)
    labels.push(box)
    const tx = box.x + width / 2,
      ty = box.y + height / 2
    const angle = Math.atan2(ty - p.y, tx - p.x)
    const r = p.size + (p.selected ? 6 : 1)
    ctx.beginPath()
    ctx.moveTo(p.x + r * Math.cos(angle), p.y + r * Math.sin(angle))
    ctx.lineTo(tx, ty)
    ctx.lineWidth = 1
    ctx.strokeStyle = p.color + '96'
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(box.x, box.y, width, height, 5)
    ctx.fillStyle = p.selected ? p.color : '#070d1bee'
    ctx.fill()
    ctx.strokeStyle = p.color + (p.selected ? 'cc' : '73')
    ctx.stroke()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillStyle = p.selected ? '#061323' : p.color
    ctx.fillText(text, tx, ty, width - 12)
  }
  return labels
}

function caption(ctx, frame, input, day, focus, ghost) {
  const { w, h, small } = frame
  const margin = small ? 13 : 23
  const target = input.bodies[input.target].label
  const right = (w - margin * 2) * 0.42
  const left = w - 2 * margin - right - 10
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = '650 11px Inter, system-ui'
  ctx.fillStyle = '#b6afff'
  ctx.letterSpacing = '1.4px'
  ctx.fillText('STARWEAVE  /  GRAVITY', margin, 22, left)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#f4f6ff'
  ctx.font = (small ? '650 19px' : '620 26px') + ' Inter, system-ui'
  ctx.fillText(input.host, margin, 50, left)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#e9eefc'
  ctx.font = '600 15px Inter, system-ui'
  ctx.fillText(
    'Day ' + day.toLocaleString('en-US', { maximumSignificantDigits: 6 }),
    w - margin,
    23,
    right,
  )
  ctx.font = '500 13px Inter, system-ui'
  ctx.fillStyle = '#c2cbe0'
  ctx.fillText(
    target +
      '   /   ' +
      input.massFactor +
      '× mass   ·   ' +
      (input.kick > 0 ? '+' : '') +
      input.kick +
      '% speed',
    w - margin,
    47,
    right,
  )
  ctx.font = '500 12px Inter, system-ui'
  ctx.fillText('Idealized dynamics · Illustrative sizes', w - margin, h - 23, right)
  ctx.textAlign = 'left'
  ctx.fillStyle = input.bodies[focus].color
  ctx.fillText(
    '●   Experiment ' + input.bodies[focus].label,
    margin,
    h - 23,
    Math.min(120, left * 0.5),
  )
  if (ghost) {
    ctx.fillStyle = '#d4ddf3'
    ctx.fillText('┄   Baseline', margin + Math.min(130, left * 0.54), h - 23, left * 0.45)
  }
  ctx.restore()
}

export function createGravityStage(canvas, { onSelect } = {}) {
  const ctx = canvas.getContext('2d')
  const sprites = new WeakMap()
  const paths = new WeakMap()
  let sky,
    sun,
    shade,
    contact,
    points = [],
    boxes = []
  function draw(input, result, sample, options = {}) {
    const exportScale = Math.max(1, Math.min(canvas.width / 1280, canvas.height / 720))
    const w = canvas.isConnected ? canvas.clientWidth : canvas.width / exportScale
    const h = canvas.isConnected ? canvas.clientHeight : canvas.height / exportScale
    if (!w || !h) return
    const ratio = canvas.isConnected
      ? Math.min(devicePixelRatio || 1, 2, 4096 / Math.max(w, h))
      : exportScale
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio)
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio)
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    sky ??= background()
    const size = Math.max(w / sky.width, h / sky.height)
    ctx.drawImage(
      sky,
      (w - size * sky.width) / 2,
      (h - size * sky.height) / 2,
      sky.width * size,
      sky.height * size,
    )
    const { bodies } = input
    const { dt, count, radii } = result
    const focus = options.focus ?? input.target
    const stride = 4 * (bodies.length + 1)
    sample = clamp(sample, 0, count - 1)
    const at = (i, t, ghost = false) =>
      position((ghost ? result.baseline : result.experiment).state, stride, i, t, dt)
    function pathsFor({ state }) {
      if (!paths.has(state))
        paths.set(
          state,
          bodies.map((_, i) => trajectory(state, stride, i, count)),
        )
      return paths.get(state)
    }
    const actual = pathsFor(result.experiment)
    const original = pathsFor(result.baseline)
    const farthest = Math.max(actual[focus].farthest, original[focus].farthest)
    const frame = camera(
      w,
      h,
      radii,
      focus,
      at(focus, sample),
      at(focus, sample, true),
      farthest,
      options,
    )
    const bar = grid(ctx, frame)
    const point = (i, t, ghost = false) => frame.project(at(i, t, ghost))
    points = bodies.map((body, index) => {
      const selected = index === focus
      const size =
        (frame.small ? 6 : 8.2) * clamp(Math.sqrt(body.radius || 1), 0.75, 1.5) +
        (selected ? 1.6 : 0)
      const screen = point(index, sample)
      // Keep inner disks legible without obscuring the star in systems
      // where the periods differ by orders of magnitude.
      const limit = Math.max(3, Math.hypot(screen.x - frame.x, screen.y - frame.y) * 0.35)
      return {
        ...body,
        ...screen,
        index,
        selected,
        size: selected ? size : Math.min(size, limit),
        path: actual[index],
        trace: (t) => point(index, t),
      }
    })
    const main = points[focus]
    const reference = {
      ...point(focus, sample, true),
      size: main.size,
      index: focus,
      path: original[focus],
      trace: (t) => point(focus, t, true),
      label: 'Baseline',
      color: '#d4ddf3',
    }
    const ghost = options.ghost !== false
    if (ghost) track(ctx, reference, sample, true)
    for (const p of points) track(ctx, p, sample, false)
    const separate =
      ghost && Math.hypot(main.x - reference.x, main.y - reference.y) > main.size * 1.45
    if (separate) connector(ctx, main, reference)
    const tint = spectrum(input.temperature)
    if (tint !== shade) {
      shade = tint
      sun = sphere('host', tint, true)
    }
    host(ctx, frame, shade, sun)
    for (const p of [...points].sort((a, b) => Number(a.selected) - Number(b.selected))) {
      if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) continue
      const body = bodies[p.index]
      if (!sprites.has(body)) sprites.set(body, sphere(body.name, body.color))
      planet(ctx, p, sprites.get(body), frame)
    }
    const scaleBox = ruler(ctx, frame, bar)
    boxes =
      options.labels === false
        ? []
        : annotations(ctx, frame, points, separate ? reference : null, scaleBox)
    if (options.caption) caption(ctx, frame, input, sample * dt, focus, ghost)
  }
  function pick(event) {
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * canvas.clientWidth) / rect.width
    const y = ((event.clientY - rect.top) * canvas.clientHeight) / rect.height
    const hit = boxes.find((b) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h)
    if (hit) return hit.index
    let best = event.pointerType === 'touch' ? 22 : 15,
      index
    for (const p of points) {
      const d = Math.hypot(x - p.x, y - p.y)
      if (d < best) {
        best = d
        index = p.index
      }
    }
    return index
  }
  function start(e) {
    contact = { index: pick(e), x: e.clientX, y: e.clientY }
  }
  function move(e) {
    if (e.buttons) {
      if (contact && Math.hypot(e.clientX - contact.x, e.clientY - contact.y) > 6)
        contact.dragged = true
      return
    }
    canvas.style.cursor = pick(e) != null ? 'pointer' : ''
  }
  function click(e) {
    const dragged =
      contact && (contact.dragged || Math.hypot(e.clientX - contact.x, e.clientY - contact.y) > 6)
    const index = contact?.index ?? pick(e)
    contact = null
    if (!e.defaultPrevented && !dragged && points[index]) onSelect(index)
  }
  if (onSelect) {
    canvas.addEventListener('pointerdown', start)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('click', click)
  }
  return {
    draw,
    destroy() {
      canvas.removeEventListener('pointerdown', start)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('click', click)
      canvas.style.cursor = ''
      points = []
      boxes = []
      sky = sun = shade = null
    },
  }
}
