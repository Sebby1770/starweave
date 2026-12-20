// A tilted view of circular orbits. The star, planets and dust are illustrations.
// Animation time comes entirely from the player, including while scrubbing.
const turn = 2 * Math.PI
const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n))
const mix = (a, b, t) => a + (b - a) * t

function randomFor(name) {
  let s = 2166136261
  for (const c of name) s = Math.imul(s ^ c.codePointAt(0), 16777619)
  return () => ((s = Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
}

function surface(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')
}

function noiseField(random) {
  const cells = Float32Array.from({ length: 16384 }, () => 2 * random() - 1)
  return (x, y) => {
    const a = Math.floor(x),
      b = Math.floor(y)
    const u = a & 127,
      v = (a + 1) & 127,
      s = (b & 127) << 7,
      t = ((b + 1) & 127) << 7
    x -= a
    y -= b
    x *= x * (3 - 2 * x)
    y *= y * (3 - 2 * y)
    return mix(mix(cells[s + u], cells[s + v], x), mix(cells[t + u], cells[t + v], x), y)
  }
}

function glow(ctx, x, y, size, color, opacity) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, size)
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.42, color + '58')
  gradient.addColorStop(1, color + '00')
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = opacity
  ctx.fillStyle = gradient
  ctx.fillRect(x - size, y - size, size * 2, size * 2)
  ctx.restore()
}

function sky() {
  const random = randomFor('Resonance')
  const noise = noiseField(random)
  const w = 768,
    h = 432,
    ctx = surface(w, h)
  const image = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h
      const cloud = noise(u * 5, v * 4)
      const dust = noise(u * 17 + cloud, v * 10 - cloud) + 0.38 * noise(u * 44, v * 34)
      const z = v + u * 0.74 - 0.89 + 0.11 * cloud + 0.06 * dust
      const light = (0.81 + 0.35 * cloud + 0.24 * dust) ** 2 / (1 + z * z * 32)
      const band = clamp(u + 0.16 * cloud)
      const grain = random() * 2
      const i = (y * w + x) * 4
      image.data[i] = 5 + grain + light * (29 - 18 * band)
      image.data[i + 1] = 8 + grain + light * (13 + 16 * band)
      image.data[i + 2] = 21 + grain + light * 51
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const layer = surface(1920, 1080)
  layer.drawImage(ctx.canvas, 0, 0, 1920, 1080)
  for (let i = 0; i < 8800; i++) {
    const x = random() * 1920,
      y = random() * 1080,
      f = random() ** 7
    const size = 0.76 + f * 1.66
    if (f > 0.945) glow(layer, x, y, random() * 16 + 3, '#98b9ff', 0.17)
    layer.fillStyle = i % 5 ? '#cad9ff' : '#ffdebe'
    layer.globalAlpha = 0.12 + f * 0.74
    layer.fillRect(x - size / 2, y - size / 2, size, size)
  }
  return layer.canvas
}

function spectrum(t) {
  if (!t) return '#ffbc52'
  if (t < 3700) return '#ff5418'
  if (t < 5200) return '#ff8525'
  if (t < 6400) return '#ffc049'
  if (t < 8000) return '#b5d7ff'
  return '#649dff'
}

const rgb = (color) => [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16))

// Fold a second noise field around the photosphere's active regions.
// Outside its limb, vary the falloff with direction to form fine streamers.
function stellarDisk(color) {
  const c = rgb(color),
    random = randomFor(color),
    noise = noiseField(random)
  const r = 100,
    n = 4 * r,
    ctx = surface(n, n)
  const image = ctx.createImageData(n, n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / r - 2,
        y = (j + 0.5) / r - 2
      const d = Math.hypot(x, y)
      if (d >= 2) continue
      const p = (j * n + i) * 4
      if (d > 1) {
        const u = x / d,
          v = y / d
        const ray = clamp(0.4 + 0.43 * noise(17 * u, 17 * v) + 0.31 * noise(125 * u, 125 * v))
        const brightness = Math.exp(-(d - 1) / (0.027 + 0.12 * ray))
        for (let k = 0; k < 3; k++) image.data[p + k] = mix(c[k], 255, brightness * 0.74)
        image.data[p + 3] = 255 * brightness * (0.38 + ray)
      } else {
        const z = Math.sqrt(1 - d * d)
        const u = 6 * x + 1.1 * noise(3 * x, 3 * y),
          v = 6 * y + 0.96 * noise(4 * y, 4 * x)
        const granules = noise(u, v) + 0.53 * noise(4 * u, 4 * v) + 0.31 * noise(80 * x, 80 * y)
        const light = clamp(0.02 + z * 0.6 + 0.39 * granules + 0.2 * random())
        for (let k = 0; k < 3; k++)
          image.data[p + k] = mix(c[k], 255, light ** (1 + k * 0.36)) + 80 * clamp(1 - 19 * (1 - d))
        image.data[p + 3] = 255
      }
    }
  }
  ctx.putImageData(image, 0, 0)
  ctx.translate(2 * r, 2 * r)
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = color
  // Filaments gather in loops near active regions.
  for (let i = 0; i < 17; i++) {
    ctx.rotate(turn * random())
    const height = r * (0.09 + 0.5 * random() ** 3),
      width = height * 0.88
    for (let j = 0; j < 13; j++) {
      const h = height * (0.7 + 0.65 * random()),
        w = width * (0.64 + random() * 0.51)
      ctx.globalAlpha = 0.07 + 0.45 * random()
      ctx.beginPath()
      ctx.moveTo(-w * 0.27, -r)
      ctx.bezierCurveTo(-w * 0.45, -r - h, w * 1.36, -r - h, w * 0.32, -r)
      ctx.stroke()
    }
  }
  return ctx.canvas
}

// The left limb of the cached texture faces the star. Rotate it in screen
// space to keep the sunward highlight consistent around each orbit.
function globe(world) {
  const random = randomFor(world.name),
    noise = noiseField(random),
    c = rgb(world.color)
  const n = 72,
    ctx = surface(n, n)
  const image = ctx.createImageData(n, n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * 2) / n - 1,
        y = ((j + 0.5) * 2) / n - 1
      const zz = 1 - x * x - y * y
      if (zz < 0) continue
      const z = Math.sqrt(zz)
      const t = noise(4 * x, 4 * y)
      const cloud =
        noise(8 * x + t, 16 * y + (world.radius > 4 ? 0.32 : 1.8) * t) +
        0.48 * noise(29 * x, 29 * y)
      const high = clamp(0.42 + 0.62 * cloud)
      const light = clamp(0.42 * z - 0.8 * x - 0.06 * y)
      const limb = (1 - z) ** 2
      const p = (j * n + i) * 4
      for (let k = 0; k < 3; k++) {
        const base = mix(c[k] * (0.64 + t * 0.19), 255, high * 0.66)
        image.data[p + k] = 7 + k * 5 + base * light ** 0.8 + c[k] * (0.08 + 0.6 * limb)
      }
      image.data[p + 3] = 255 * clamp(zz * n * 0.38)
    }
  }
  ctx.putImageData(image, 0, 0)
  return ctx.canvas
}

function frame(w, h, radii) {
  const phone = w < 540
  const top = Math.min(clamp(90 - (w - 540) * 0.14, 46, 90), h * 0.26)
  const bottom = phone ? Math.min(33, h * 0.11) : Math.min(39, h * 0.1)
  const x = w / 2,
    y = (h + top - bottom) / 2
  const a = Math.min(w * (phone ? 0.435 : 0.426), h * 1.2)
  const extent = Math.min(y - top, a * 0.83)
  const tilt = -Math.min(extent * 0.39, a * 0.135)
  const b = Math.sqrt(extent ** 2 - tilt ** 2)
  // Preserve orbital ratios in proportional mode. Shrink the illustrations
  // when the inner tracks would otherwise sit inside the stellar disk.
  const inner = Math.min(1, ...radii)
  const star = Math.min(b * 0.21, 48, Math.max(6, b * inner * 0.68))
  return { w, h, x, y, a, b, tilt, star, phone }
}

function orbitRadii(worlds, physical) {
  if (physical) {
    const known = worlds.every((world) => world.orbit > 0)
    const sizes = worlds.map((world) => (known ? world.orbit : world.period ** (2 / 3)))
    const max = Math.max(...sizes)
    return sizes.map((size) => size / max)
  }
  // Keep the single-planet illustration spacious without pushing it out to
  // the canvas edges. Multi-planet diagrams use equally spaced tracks.
  return worlds.map((_, i) =>
    worlds.length === 1 ? 0.75 : 0.34 + (0.66 * i) / (worlds.length - 1),
  )
}

function point(layout, r, angle) {
  const sine = Math.sin(angle)
  return {
    x: layout.x + r * layout.a * sine,
    y: layout.y + r * (layout.b * Math.cos(angle) + layout.tilt * sine),
  }
}

function circle(ctx, x, y, r) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, turn)
}

function paths(ctx, layout, bodies) {
  if (!bodies.length) return
  const { x, y, a, b, tilt } = layout
  // Form ellipses in the projected basis, then stroke in screen units.
  for (const p of bodies) {
    ctx.save()
    ctx.translate(x, y)
    ctx.transform(a * p.r, tilt * p.r, 0, b * p.r, 0, 0)
    circle(ctx, 0, 0, 1)
    ctx.restore()
    ctx.strokeStyle = p.world.color + (p.selected ? 'b0' : '54')
    ctx.lineWidth = p.selected ? 1.55 : 1
    ctx.stroke()
  }
  ctx.save()
  ctx.beginPath()
  ctx.setLineDash([2, 4])
  ctx.moveTo(x, y)
  ctx.lineTo(x, y + b * Math.max(...bodies.map((p) => p.r)) + 19)
  ctx.strokeStyle = '#ebe8ff88'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  // Use the player clock (the fastest orbit) so a distant planet's
  // crossing flashes for as long as a close planet's.
  const flash = 0.24 * Math.min(...bodies.map((p) => p.world.period))
  for (const p of bodies) {
    const at = y + p.r * b
    const pulse = clamp(1 - (p.cycle * p.world.period) / flash) ** 2
    ctx.fillStyle = p.world.color
    circle(ctx, x, at, p.selected ? 3 : 2)
    ctx.fill()
    if (pulse > 0) {
      glow(ctx, x, at, 35, p.world.color, pulse * 0.64)
      circle(ctx, x, at, 4 + 24 * (1 - pulse))
      ctx.strokeStyle = p.world.color
      ctx.globalAlpha = pulse
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }
}

// Taper motion trails along the projected ellipse. A bright line through
// the centre keeps each trace crisp against its diffuse glow.
function trail(ctx, layout, p) {
  const start = p.cycle * turn
  const tail = point(layout, p.r, start - 1.36)
  const fill = ctx.createLinearGradient(tail.x, tail.y, p.x, p.y)
  fill.addColorStop(0, p.world.color + '00')
  fill.addColorStop(0.55, p.world.color + '99')
  fill.addColorStop(1, p.world.color)
  ctx.strokeStyle = fill
  ctx.beginPath()
  for (let i = 0; i <= 50; i++) {
    const pt = point(layout, p.r, start - 1.36 * (1 - i / 50))
    ctx.lineTo(pt.x, pt.y)
  }
  for (const [width, alpha] of [
    [11, 0.1],
    [5, 0.31],
    [1.8, 1],
  ]) {
    ctx.globalAlpha = alpha
    ctx.lineWidth = width
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function planet(ctx, layout, p, sprite) {
  const { x, y, size, world, selected } = p
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.atan2(y - layout.y, x - layout.x))
  ctx.drawImage(sprite, -size, -size, 2 * size, 2 * size)
  ctx.restore()
  circle(ctx, x, y, size)
  ctx.strokeStyle = world.color + 'bc'
  ctx.lineWidth = 0.9
  ctx.stroke()
  if (!selected) return
  const radius = size + 5
  ctx.strokeStyle = world.color
  ctx.lineWidth = 1.9
  for (let i = 0; i < 4; i++) {
    const angle = (turn * i) / 4
    ctx.beginPath()
    ctx.arc(x, y, radius, angle + 0.2, angle + turn / 4 - 0.2)
    ctx.stroke()
  }
}

function labels(ctx, layout, bodies, show) {
  if (!show) return []
  const { x, y, star, w, h, phone } = layout
  const occupied = [
    { x: 0, y: 0, w: phone ? w * 0.62 : 245, h: 90 },
    { x: w - 160, y: 0, w: 160, h: 60 },
    { x: 0, y: h - 30, w: 205, h: 30 },
    { x: w - 120, y: h - 30, w: 120, h: 30 },
    { x: x - 4, y, w: 8, h: layout.b + 19 },
    { x: x - star * 1.2, y: y - star * 1.2, w: star * 2.4, h: star * 2.4 },
  ]
  for (const p of bodies) {
    const r = p.size + (p.selected ? 8 : 3)
    occupied.push({ x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 })
  }
  const valid = (a, b, width, height) =>
    a >= 5 &&
    b >= 6 &&
    a + width <= w - 5 &&
    b + height <= h - 6 &&
    occupied.every((q) => a > q.x + q.w || a + width < q.x || b > q.y + q.h || b + height < q.y)
  const boxes = []
  const order = [...bodies].sort((a, b) => Number(b.selected) - Number(a.selected))
  for (const p of order) {
    const main = p.selected
    const text =
      p.world.label + (main ? '  ·  ' + Number(p.world.period.toPrecision(4)) + ' d' : '')
    ctx.font = (main ? '650 13px' : '600 12px') + ' Inter,system-ui'
    const width = ctx.measureText(text).width + 16,
      height = 22
    // Keep names away from the bright ends of near-horizontal trails.
    const dy = p.y >= y ? 1 : -1
    const dx = Math.abs(p.x - x) < layout.a * p.r * 0.46 ? dy : Math.sign(p.x - x)
    const sides = [
      [dx, 0],
      [dx, dy],
      [dx, -dy],
      [-dx, 0],
      [-dx, dy],
      [-dx, -dy],
      [0, dy],
      [0, -dy],
    ]
    let box
    for (let offset = p.size + (main ? 12 : 6); !box && offset < 110; offset += 14) {
      for (const [i, j] of sides) {
        const a = p.x + i * (offset + width / 2) - width / 2
        const b = p.y + j * (offset + height / 2) - height / 2
        if (valid(a, b, width, height)) {
          box = { x: a, y: b, w: width, h: height, name: p.world.name }
          break
        }
      }
    }
    if (!box) continue
    boxes.push(box)
    occupied.push(box)
    const tx = box.x + width / 2,
      ty = box.y + height / 2
    const angle = Math.atan2(ty - p.y, tx - p.x)
    const gap = p.size + (main ? 5 : 0)
    ctx.strokeStyle = p.world.color + 'a8'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(p.x + gap * Math.cos(angle), p.y + gap * Math.sin(angle))
    ctx.lineTo(tx, ty)
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(box.x + 0.5, box.y + 0.5, width - 1, height - 1, 6)
    ctx.fillStyle = '#080d1bf7'
    ctx.fill()
    ctx.strokeStyle = p.world.color + (main ? 'c4' : '6e')
    ctx.stroke()
    ctx.fillStyle = p.world.color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, tx, ty)
  }
  return boxes
}

// The PNG travels without the HTML controls and needs its own context.
function caption(ctx, { w, h, phone }, host, day, scale) {
  const edge = phone ? 14 : 22
  const left = Math.min(222, (w - 2 * edge) * 0.57)
  const right = Math.min(136, w - 2 * edge - left - 8)
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#b7a9ff'
  ctx.font = '600 10px Inter, system-ui'
  ctx.letterSpacing = '1.25px'
  ctx.fillText('STARWEAVE  /  VOYAGER', edge, 24, left)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#f5f7ff'
  ctx.font = phone ? '650 20px Inter, system-ui' : '650 25px Inter, system-ui'
  ctx.fillText(host, edge, 50, left)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#9ef6e5'
  ctx.font = '600 15px Inter, system-ui'
  const stamp = day.toLocaleString('en-US', { maximumSignificantDigits: 6 })
  ctx.fillText('Day ' + stamp, w - edge, 24, right)
  ctx.fillStyle = '#c2cae5'
  ctx.font = '500 12px Inter, system-ui'
  ctx.fillText(scale === 'physical' ? 'Relative spacing' : 'Even spacing', w - edge, 46, right)
  ctx.textAlign = 'left'
  ctx.fillText('Illustrative sizes and phases', edge, h - 17, left)
  ctx.restore()
}

export function createResonanceStage(canvas, { onSelect } = {}) {
  const ctx = canvas.getContext('2d')
  const sprites = new WeakMap()
  let background,
    disk,
    starColor,
    boxes = [],
    bodies = [],
    contact
  function draw(model, day, selectedName, options = {}) {
    const embedded = canvas.isConnected
    const w = embedded ? canvas.clientWidth : canvas.width
    const h = embedded ? canvas.clientHeight : canvas.height
    if (!(w > 0 && h > 0)) return
    const density = embedded ? Math.min(devicePixelRatio || 1, 2, 4096 / Math.max(w, h)) : 1
    if (canvas.width !== Math.round(w * density)) canvas.width = Math.round(w * density)
    if (canvas.height !== Math.round(h * density)) canvas.height = Math.round(h * density)
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    ctx.lineCap = 'round'
    const worlds = model.worlds.filter((p) => Number.isFinite(p.period) && p.period > 0)
    const radii = orbitRadii(worlds, options.scale === 'physical')
    const layout = frame(w, h, radii)
    const { x, y, star, phone } = layout
    bodies = worlds.map((world, i) => {
      const cycle = ((day % world.period) / world.period + world.phase + 1) % 1
      const r = radii[i],
        selected = world.name === selectedName
      const size =
        (phone ? 6.5 : 10) *
          clamp(Math.sqrt(world.radius || 1), 0.77, 1.35) *
          clamp(r / 0.24, 0.46, 1) +
        (selected ? 2 : 0)
      return { world, cycle, r, selected, size, ...point(layout, r, turn * cycle) }
    })
    background ??= sky()
    const zoom = Math.max(w / background.width, h / background.height)
    const bw = background.width * zoom,
      bh = background.height * zoom
    ctx.drawImage(background, (w - bw) / 2, (h - bh) / 2, bw, bh)
    const color = spectrum(model.temperature)
    if (starColor !== color) {
      starColor = color
      disk = stellarDisk(color)
    }
    glow(ctx, x, y, star * 6, color, 0.28)
    glow(ctx, x, y, star * 2.7, color, 0.43)
    paths(ctx, layout, bodies)
    for (const p of bodies) trail(ctx, layout, p)
    ctx.drawImage(disk, x - 2 * star, y - 2 * star, 4 * star, 4 * star)
    for (const p of bodies) glow(ctx, p.x, p.y, 4 * p.size, p.world.color, p.selected ? 0.48 : 0.33)
    for (const p of [...bodies].sort((a, b) => Number(a.selected) - Number(b.selected))) {
      let sprite = sprites.get(p.world)
      if (!sprite) {
        sprite = globe(p.world)
        sprites.set(p.world, sprite)
      }
      planet(ctx, layout, p, sprite)
    }
    boxes = labels(ctx, layout, bodies, options.labels !== false)
    if (options.caption) caption(ctx, layout, model.host, day, options.scale)
  }
  function pick(e) {
    const rect = canvas.getBoundingClientRect()
    const x = ((e.clientX - rect.left) * canvas.clientWidth) / rect.width,
      y = ((e.clientY - rect.top) * canvas.clientHeight) / rect.height
    const label = boxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
    if (label) return label.name
    let best = e.pointerType === 'touch' ? 22 : 18,
      name
    for (const p of bodies) {
      const d = Math.hypot(p.x - x, p.y - y)
      if (d < best || (d === best && p.selected)) {
        best = d
        name = p.world.name
      }
    }
    return name
  }
  const move = (e) => {
    canvas.style.cursor = pick(e) ? 'pointer' : ''
  }
  // A fast planet can move out from under a finger before the tap ends.
  const down = (e) => {
    contact = pick(e)
  }
  const click = (e) => {
    const name = contact ?? pick(e)
    contact = undefined
    if (name && bodies.some((p) => p.world.name === name)) onSelect?.(name)
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('click', click)
  return {
    draw,
    destroy() {
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('click', click)
      canvas.style.cursor = ''
      bodies = []
      boxes = []
      background = disk = starColor = null
    },
  }
}
