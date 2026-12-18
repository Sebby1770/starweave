// Equatorial Cartesian coordinates in ly. Keep catalogue positions separate
// from the projected CSS pixels used for drawing, picking and label placement.
const DEG = Math.PI / 180
const TAU = 2 * Math.PI
const home = { zoom: 1, azimuth: 301, elevation: 34 }
const mint = '#79ffe4'
const clamp = (n, low, high) => Math.max(low, Math.min(n, high))
const circle = (angle) => ((angle % 360) + 360) % 360

function position(host) {
  const a = host.ra * DEG
  const d = host.dec * DEG
  const r = host.distance * Math.cos(d)
  return { host, x: r * Math.cos(a), y: r * Math.sin(a), z: host.distance * Math.sin(d) }
}

// Camera sits outside the outer shell. Zoom changes the field of view,
// leaving depth order intact even when inspecting a tiny region near the Sun.
function projection(camera, sun, radius, range) {
  const a = camera.azimuth * DEG
  const e = camera.elevation * DEG
  const ca = Math.cos(a),
    sa = Math.sin(a)
  const ce = Math.cos(e),
    se = Math.sin(e)
  const scale = (radius * camera.zoom) / range
  return (x, y, z = 0) => {
    const front = x * sa - y * ca
    const depth = (front * ce + z * se) / range
    const k = scale / (1 - depth * 0.28)
    return { x: sun.x + (x * ca + y * sa) * k, y: sun.y + (front * se - z * ce) * k, depth }
  }
}

function surface(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')
}

// Static grain and a faint, diffuse dust band. Only the catalogue layer
// below draws bright, selectable objects. Bake the texture once per map.
function backdrop() {
  let state = 721837
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const sky = surface(1152, 768)
  sky.fillStyle = '#050816'
  sky.fillRect(0, 0, 1152, 768)
  const glow = (x, y, r, color) => {
    const fill = sky.createRadialGradient(x, y, 0, x, y, r)
    fill.addColorStop(0, color)
    fill.addColorStop(1, color.slice(0, 7) + '00')
    sky.fillStyle = fill
    sky.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  glow(766, 275, 565, '#203f7080')
  glow(351, 423, 439, '#39295472')
  for (let i = 0; i < 550; i++) {
    const x = random() * 1152
    const s = 1 - x / 1152
    const y = 93 + 629 * s + (random() + random() - 1) * 268 + 34 * Math.sin(x / 59)
    glow(x, y, 10 + random() ** 3 * 130, s < 0.49 ? '#557fff09' : '#9470d90a')
  }
  for (let i = 0; i < 5600; i++) {
    sky.fillStyle = i % 3 ? '#7e91b452' : '#a3abdc85'
    const r = 0.6 + 0.8 * random() ** 4
    sky.fillRect(random() * 1152, random() * 768, r, r)
  }
  return sky.canvas
}

// One reusable sprite per colour, avoiding thousands of gradients per frame.
function sprite(color) {
  const g = surface(64, 64)
  const haze = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  for (const [r, alpha] of [
    [0, 'ff'],
    [0.11, 'f8'],
    [0.13, '72'],
    [0.21, '41'],
    [0.45, '15'],
    [1, '00'],
  ]) {
    haze.addColorStop(r, color + alpha)
  }
  g.fillStyle = haze
  g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#fff9'
  g.beginPath()
  g.arc(32, 32, 2.3, 0, TAU)
  g.fill()
  return g.canvas
}

// Reduce glare inside crowded sight lines (e.g. the Kepler field). A soft
// occupancy grid avoids sharp changes in brightness as stars cross cells.
function crowding(points, w, h) {
  const stride = Math.ceil(w / 32) + 4
  const cells = new Float32Array(stride * (Math.ceil(h / 32) + 4))
  for (const p of points) {
    const x = p.x / 32 + 1,
      y = p.y / 32 + 1
    const i = Math.floor(x) + Math.floor(y) * stride
    const dx = x % 1,
      dy = y % 1
    cells[i] += (1 - dx) * (1 - dy)
    cells[i + 1] += dx * (1 - dy)
    cells[i + stride] += (1 - dx) * dy
    cells[i + stride + 1] += dx * dy
    p.cell = i
    p.dx = dx
    p.dy = dy
  }
  for (const p of points) {
    const { cell: i, dx, dy } = p
    p.density =
      (cells[i] * (1 - dx) + cells[i + 1] * dx) * (1 - dy) +
      (cells[i + stride] * (1 - dx) + cells[i + stride + 1] * dx) * dy
  }
}

function burst(ctx, p, color, size) {
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.scale(size, size)
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 46)
  shade.addColorStop(0, '#080f25e6')
  shade.addColorStop(0.32, '#080f25ae')
  shade.addColorStop(1, '#080f2500')
  ctx.fillStyle = shade
  ctx.fillRect(-46, -46, 92, 92)
  ctx.globalCompositeOperation = 'lighter'
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 78)
  for (const [r, alpha] of [
    [0, 'ff'],
    [0.04, 'ff'],
    [0.09, '86'],
    [0.2, '3f'],
    [0.46, '14'],
    [1, '00'],
  ]) {
    halo.addColorStop(r, color + alpha)
  }
  ctx.fillStyle = halo
  ctx.fillRect(-78, -78, 156, 156)
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 19 : i % 4 ? 33 : 60
    const beam = ctx.createLinearGradient(0, 0, r, 0)
    beam.addColorStop(0, '#fff')
    beam.addColorStop(1, color + '00')
    ctx.fillStyle = beam
    ctx.beginPath()
    ctx.moveTo(0, -1.4)
    ctx.lineTo(r, 0)
    ctx.lineTo(0, 1.4)
    ctx.fill()
    ctx.rotate(TAU / 8)
  }
  ctx.fillStyle = 'white'
  ctx.beginPath()
  ctx.arc(0, 0, 4.3, 0, TAU)
  ctx.fill()
  ctx.restore()
}

function target(ctx, point) {
  ctx.save()
  ctx.translate(point.x, point.y)
  ctx.lineWidth = 1.45
  ctx.strokeStyle = mint
  ctx.shadowColor = '#03141c'
  ctx.shadowBlur = 4
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.arc(0, 0, 16, 0.17, Math.PI / 2 - 0.17)
    ctx.moveTo(18, 0)
    ctx.lineTo(22, 0)
    ctx.stroke()
    ctx.rotate(Math.PI / 2)
  }
  ctx.restore()
}

function grid(ctx, project, range, camera) {
  const visible = range / camera.zoom
  const power = 10 ** Math.floor(Math.log10(visible / 4))
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= visible / 4) * power
  const limit = Math.min(range, visible * 1.55)
  const at = (r, angle) => project(r * Math.cos(angle), r * Math.sin(angle))
  const labels = []
  ctx.save()
  ctx.lineWidth = 1
  ctx.globalAlpha = Math.min(1, Math.abs(camera.elevation) / 12)
  const ring = (r, outer) => {
    ctx.strokeStyle = outer ? '#a8d5ff55' : '#a0cbfd39'
    ctx.beginPath()
    for (let j = 0; j < 180; j++) {
      const p = at(r, (j * TAU) / 180)
      ctx.lineTo(p.x, p.y)
    }
    ctx.closePath()
    ctx.stroke()
    if (Math.abs(camera.elevation) >= 12) {
      const p = at(r, (camera.azimuth - 137) * DEG)
      labels.push({ ...p, text: Number(r.toPrecision(5)).toLocaleString('en-US') + ' ly' })
    }
  }
  for (let i = 1; i * step < limit - 0.12 * step; i++) ring(i * step, false)
  if (range <= limit) ring(range, true)
  const centre = at(0, 0)
  ctx.strokeStyle = '#9ebffa21'
  ctx.beginPath()
  for (let i = 0; i < 12; i++) {
    const p = at(limit, (i * TAU) / 12)
    ctx.moveTo(centre.x, centre.y)
    ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()
  if (range <= limit) {
    ctx.strokeStyle = '#b0d4ff65'
    ctx.beginPath()
    for (let i = 0; i < 180; i++) {
      const a = (i * TAU) / 180
      const p = at(range, a)
      const q = at(range * (i % 5 ? 0.99 : 0.976), a)
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(q.x, q.y)
    }
    ctx.stroke()
  }
  ctx.restore()
  return labels
}

function line(ctx, a, b, color) {
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.stroke()
}

function annotations(ctx, w, h, sun, visible, selected, route, rings, labels) {
  const hits = []
  const blocked = []
  const compact = w < 520 || h < 350
  const valid = (x, y, width, height, pad = 3) => {
    if (x < 8 || x + width > w - 8 || y < 8 || y + height > h - 8) return false
    // Keep labels clear of the count, playback controls and zoom strip.
    if (x < 222 && y < 85) return false
    if (x + width > w - 84 && y < 185) return false
    if ((x < 188 || x + width > w - 250) && y + height > h - 70) return false
    return blocked.every(
      (b) =>
        x > b.x + b.width + pad ||
        x + width + pad < b.x ||
        y > b.y + b.height + pad ||
        y + height + pad < b.y,
    )
  }
  const reserve = (p, r) => blocked.push({ x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r })
  reserve(sun, 12)
  if (selected) reserve(selected, 18)
  for (const p of route) reserve(p, 6)

  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const text = (value, x, y, color) => {
    ctx.strokeStyle = '#05091ae0'
    ctx.lineWidth = 3.5
    ctx.strokeText(value, x, y)
    ctx.fillStyle = color
    ctx.fillText(value, x, y)
    ctx.lineWidth = 1
  }
  // Try adjacent positions first. When a label would cover another
  // waypoint, widen the search for the route markers, preserving rank.
  const place = (p, rank = 0, extra = 0) => {
    if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) return false
    const main = p === selected
    const name = p === sun ? 'Sun' : p.host.name
    const key = main || p === sun || rank
    ctx.font = main
      ? '650 14px Inter, system-ui'
      : key
        ? '620 12px Inter, system-ui'
        : '500 11.5px Inter, system-ui'
    const length = Math.max(ctx.measureText(name).width, main ? 62 : 0)
    const width = (rank ? 22 : 0) + length
    const height = main ? 32 : 16
    const offset = (main ? 28 : key ? 18 : 10) + extra
    const side = p.x > sun.x ? 1 : -1
    const offsets = [
      [side, -1],
      [side, 1],
      [-side, -1],
      [-side, 1],
      [side, 0],
      [-side, 0],
    ]
    if (key) offsets.push([0, -1], [0, 1])
    for (const [sx, sy] of offsets) {
      const x = sx
        ? p.x + (sx < 0 ? -width - offset : offset)
        : clamp(p.x - width / 2, 8, w - 8 - width)
      const y = p.y + sy * (offset + (sx ? 0 : height / 2)) - height / 2
      if (!valid(x, y, width, height, key ? 2 : 9)) continue
      const box = { x, y, width, height }
      blocked.push(box)
      if (p !== sun) hits.push({ ...box, name })
      const color = main || rank ? mint : p === sun ? '#ffdfab' : '#c6d8f4'
      if (key) {
        const from = (main ? 17 : 7) / Math.hypot(sx, sy)
        const end = sx
          ? { x: x + (sx < 0 ? width + 3 : -3), y: y + 8 }
          : { x: p.x, y: y + (sy < 0 ? height + 2 : -2) }
        line(ctx, { x: p.x + sx * from, y: p.y + sy * from }, end, color + '90')
      }
      if (rank) {
        ctx.fillStyle = mint
        ctx.beginPath()
        ctx.arc(x + 8, y + 8, 8, 0, TAU)
        ctx.fill()
        ctx.fillStyle = '#061424'
        ctx.fillText(rank, x + 4, y + 8)
      }
      text(name, x + (rank ? 22 : 0), y + 8, color)
      if (main) {
        ctx.font = '500 11px Inter, system-ui'
        const distance = p.host.distance.toLocaleString('en-US', { maximumFractionDigits: 1 })
        text(distance + ' ly', x + (rank ? 22 : 0), y + 25, '#c4e3e8')
      }
      return true
    }
    if (key && extra < 88) return place(p, rank, extra + 22)
    return false
  }
  if (selected) place(selected, route.indexOf(selected) + 1)
  if (labels) place(sun)
  route.forEach((p, i) => {
    if (p === selected) return
    ctx.strokeStyle = mint
    ctx.beginPath()
    ctx.arc(p.x, p.y, 7, 0, TAU)
    ctx.stroke()
    place(p, i + 1)
  })
  if (!labels) return hits
  ctx.font = '10.5px ui-monospace, monospace'
  for (const r of rings) {
    const width = ctx.measureText(r.text).width
    const x = r.x - width / 2
    if (!valid(x, r.y - 6, width, 12)) continue
    blocked.push({ x, y: r.y - 6, width, height: 12 })
    text(r.text, x, r.y, '#839bbd')
  }
  let remaining = clamp(Math.floor((w * h) / 69000), 3, 17) - route.length
  if (remaining < 1) return hits
  const labelled = [sun, ...route]
  if (selected) labelled.push(selected)
  for (const p of visible) {
    if (
      p.host.name.length > 21 ||
      labelled.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < (compact ? 58 : 102))
    )
      continue
    if (place(p)) {
      labelled.push(p)
      if (--remaining === 0) break
    }
  }
  return hits
}

export function createVoyagerMap(canvas, { onSelect, onHover, onCamera }) {
  const ctx = canvas.getContext('2d', { alpha: false })
  const sky = backdrop()
  const stars = new Map()
  const camera = { ...home }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const listeners = new AbortController()
  const pointers = new Map()
  let w = 0,
    h = 0,
    frame = 0,
    last = 0
  let sources = [],
    visible = [],
    hits = [],
    path = []
  let selectedName = null,
    range = 100,
    labels = true
  let flight = null,
    spin = false,
    press = null,
    hovered = null

  function draw() {
    if (!w || !h) return
    const sun = { x: w / 2, y: h * 0.5 }
    // A route overview at 1× must fit the entire projected sphere, even
    // when a stop at the outer limit rotates above the equatorial grid.
    const radius = path.length ? Math.min(w * 0.43, h * 0.425) : Math.min(w * 0.458, h * 0.57)
    const project = projection(camera, sun, radius, range)
    const points = new Map()
    visible = []
    for (const s of sources) {
      const p = project(s.x, s.y, s.z)
      p.host = s.host
      points.set(p.host.name, p)
      if (p.x >= -10 && p.x <= w + 10 && p.y >= -10 && p.y <= h + 10) visible.push(p)
    }
    const selected = points.get(selectedName)
    const route = path.map((name) => points.get(name)).filter(Boolean)
    ctx.drawImage(sky, 0, 0, w, h)
    const rings = grid(ctx, project, range, camera)
    crowding(visible, w, h)
    for (const p of visible) {
      const c = p.host.color
      const weight = 1 + Math.min(p.host.count - 1, 4) * 0.09
      const intensity = Math.min(1, Math.sqrt(3 / p.density))
      const r = (15 + p.depth * 5) * weight * Math.max(0.35, intensity ** 0.65)
      if (!stars.has(c)) stars.set(c, sprite(c))
      ctx.globalAlpha = clamp(0.86 + p.depth * 0.25, 0.55, 1) * Math.max(0.13, intensity)
      ctx.drawImage(stars.get(c), p.x - r, p.y - r, 2 * r, 2 * r)
    }
    ctx.globalAlpha = 1
    burst(ctx, sun, '#ffb639', w < 520 ? 0.76 : 1.04)
    if (selected) burst(ctx, selected, selected.host.color, w < 520 ? 0.74 : 0.86)
    ctx.setLineDash([3, 4])
    ctx.lineWidth = 1.3
    if (route.length) {
      route.forEach((p, i) => line(ctx, route[i - 1] || sun, p, '#79ffe4d0'))
    } else if (selected) {
      const dx = selected.x - sun.x,
        dy = selected.y - sun.y
      const d = Math.hypot(dx, dy)
      if (d > 30) {
        const a = { x: sun.x + (10 * dx) / d, y: sun.y + (10 * dy) / d }
        const b = { x: selected.x - (18 * dx) / d, y: selected.y - (18 * dy) / d }
        line(ctx, a, b, '#79ffe4db')
      }
    }
    ctx.setLineDash([])
    ctx.lineWidth = 1
    if (selected) target(ctx, selected)
    hits = annotations(ctx, w, h, sun, visible, selected, route, rings, labels)
    const hover = points.get(hovered)
    if (hover && hover !== selected) {
      ctx.beginPath()
      ctx.arc(hover.x, hover.y, 10, 0, TAU)
      ctx.strokeStyle = '#d6e3ff'
      ctx.stroke()
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect()
    w = rect.width
    h = rect.height
    if (!w || !h) return
    const scale = Math.min(devicePixelRatio || 1, 2, 4096 / Math.max(w, h))
    const width = Math.round(w * scale),
      height = Math.round(h * scale)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    draw()
  }

  function render(now) {
    frame = 0
    if (flight) {
      const { from, to, start } = flight
      const t = reduced.matches ? 1 : clamp((now - start) / 680, 0, 1)
      const k = t * t * (3 - 2 * t)
      camera.zoom = from.zoom * (to.zoom / from.zoom) ** k
      camera.elevation = from.elevation + (to.elevation - from.elevation) * k
      camera.azimuth = circle(from.azimuth + (circle(to.azimuth - from.azimuth + 180) - 180) * k)
      if (t >= 1) flight = null
    } else if (spin && !pointers.size && !hovered) {
      camera.azimuth = circle(camera.azimuth + Math.min(60, now - last) * 0.005)
    }
    last = now
    draw()
    onCamera?.({ ...camera })
    if (flight || (spin && !pointers.size && !hovered && w && h)) request()
  }

  function request() {
    if (!frame && !listeners.signal.aborted) frame = requestAnimationFrame(render)
  }

  function move(to) {
    flight = { from: { ...camera }, to, start: performance.now() }
    request()
  }

  function rotate(dx, dy) {
    flight = null
    camera.azimuth = circle(camera.azimuth + dx)
    camera.elevation = clamp(camera.elevation + dy, -89, 89)
    request()
  }

  function zoom(factor) {
    flight = null
    camera.zoom = clamp(camera.zoom * factor, 0.5, Math.max(24, range / 5))
    request()
  }

  function pick(x, y, tolerance) {
    const label = hits.find(
      (b) => x >= b.x && y >= b.y && x <= b.x + b.width && y <= b.y + b.height,
    )
    if (label) return label.name
    let name = null
    for (const p of visible) {
      const d = Math.hypot(p.x - x, p.y - y)
      if (d < tolerance) {
        name = p.host.name
        tolerance = d
      }
    }
    return name
  }

  function hover(name, x = 0, y = 0) {
    if (name !== hovered) request()
    if (name || hovered) onHover?.(name, x, y)
    hovered = name
    canvas.style.cursor = pointers.size ? 'grabbing' : name ? 'pointer' : 'grab'
  }

  const pointer = (event) => {
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  const listen = (name, handler) =>
    canvas.addEventListener(name, handler, { signal: listeners.signal, passive: false })

  listen('pointerdown', (e) => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, pointer(e))
    press = pointers.size === 1 ? pointer(e) : null
    hover(null)
  })
  listen('pointermove', (e) => {
    const p = pointer(e)
    const prev = pointers.get(e.pointerId)
    if (!prev) {
      if (!pointers.size) hover(pick(p.x, p.y, 9), p.x, p.y)
      return
    }
    pointers.set(e.pointerId, p)
    if (press && Math.hypot(p.x - press.x, p.y - press.y) <= 4) return
    press = null
    if (pointers.size === 1) {
      rotate((prev.x - p.x) * 0.35, (p.y - prev.y) * 0.3)
    } else if (pointers.size === 2) {
      const q = [...pointers.values()].find((v) => v !== p)
      zoom(
        Math.max(5, Math.hypot(p.x - q.x, p.y - q.y)) /
          Math.max(5, Math.hypot(prev.x - q.x, prev.y - q.y)),
      )
    }
  })
  listen('pointerleave', () => hover(null))
  listen('lostpointercapture', (e) => {
    if (!pointers.delete(e.pointerId)) return
    press = null
    hover(null)
    request()
  })
  listen('pointerup', (e) => {
    if (!pointers.delete(e.pointerId)) return
    if (press) {
      const { x, y } = pointer(e)
      const name = pick(x, y, e.pointerType === 'touch' ? 17 : 10)
      if (name) onSelect?.(name)
    }
    press = null
    hover(null)
    request()
  })
  listen('wheel', (e) => {
    e.preventDefault()
    hover(null)
    zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -220, 220) * 0.002))
  })

  resize()
  return {
    setData(hosts, selected, rangeLy, focus = false) {
      // Prefer larger systems when placing contextual labels.
      sources = hosts.map(position).sort((a, b) => b.host.count - a.host.count)
      selectedName = selected
      hover(null)
      flight = null
      if (range !== rangeLy) camera.zoom = 1
      range = clamp(rangeLy, 0.01, 1e7)
      const subject = sources.find((s) => s.host.name === selected)?.host
      if (focus && subject) {
        // Keep the Sun as a reference and frame the selected system to
        // its right. Tilt toward southern targets to avoid foreshortening.
        move({
          azimuth: subject.ra + (subject.dec < -28 ? 43 : -43),
          elevation: subject.dec < -28 ? 26 : clamp(34 - subject.dec * 0.8, 15, 65),
          zoom: clamp((0.42 * range) / subject.distance, 0.78, Math.max(24, range / 5)),
        })
      }
      // The map may have been hidden throughout a layout change.
      resize()
      onCamera?.({ ...camera })
    },
    setLabels(show) {
      labels = show
      draw()
    },
    setRoute(names) {
      if (path.length === names.length && path.every((name, i) => names[i] === name)) return
      path = names.slice(0, 8)
      draw()
    },
    setSpin(active) {
      spin = active
      request()
    },
    reset(farthest = range) {
      const zoom = clamp((0.91 * range) / farthest, 1, Math.max(24, range / 5))
      move({ ...home, zoom })
    },
    zoom,
    rotate,
    resize,
    destroy() {
      listeners.abort()
      cancelAnimationFrame(frame)
      pointers.clear()
      stars.clear()
    },
  }
}
