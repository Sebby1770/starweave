// A log-log population diagram. Missing and non-positive values never
// become zeroes on the axes. Picking always uses the displayed positions.
const labels = {
  radius: 'Planet radius  ·  Earth radii',
  mass: 'Mass or minimum mass  ·  Earth masses',
  temp: 'Reported temperature  ·  K',
  flux: 'Incident flux  ·  Earth flux',
}
function axis(values, start, end) {
  let low = Math.floor(Math.log10(Math.min(...values)))
  let high = Math.ceil(Math.log10(Math.max(...values)))
  if (low === high) {
    low--
    high++
  }
  const at = (value) => start + ((Math.log10(value) - low) / (high - low)) * (end - start)
  const ticks = []
  const span = Math.abs(end - start) / (high - low)
  for (let i = low; i <= high; i++) {
    const decimal = 10 ** i
    if (i < high && span > 110) ticks.push([at(2 * decimal), null], [at(5 * decimal), null])
    if (span < 43 && (i - low) % 2) continue
    const label = i > 4 || i < -2 ? '1e' + i : decimal.toLocaleString('en-US')
    ticks.push([at(decimal), label])
  }
  return { at, ticks }
}

export function createVoyagerPlot(canvas, { onSelect, onHover }) {
  let points = []
  function find(e) {
    let best,
      dist = e.pointerType === 'touch' ? 21 : 11
    for (const p of points) {
      const d = Math.hypot(p.x - e.offsetX, p.y - e.offsetY)
      if (d < dist) {
        best = p
        dist = d
      }
    }
    return best
  }
  canvas.onpointermove = (e) => {
    const hit = find(e)
    canvas.style.cursor = hit ? 'pointer' : 'crosshair'
    onHover(hit?.p.name, e.offsetX, e.offsetY)
  }
  canvas.onpointerleave = () => onHover(null)
  canvas.onclick = (e) => {
    const hit = find(e)
    if (hit) onSelect(hit.p.name)
  }
  function draw(rows, selected, field) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return 0
    const scale = Math.min(devicePixelRatio || 1, 2)
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')
    ctx.scale(canvas.width / w, canvas.height / h)
    ctx.fillStyle = '#090d19'
    ctx.fillRect(0, 0, w, h)
    const left = w < 500 ? 67 : 88,
      right = w - 31,
      bottom = h - 58,
      top = 28
    const data = rows.filter((p) => p.period > 0 && p[field] > 0)
    points = []
    const text = (s, x, y, align = 'center', color = '#a2acc6', size = 11) => {
      ctx.fillStyle = color
      ctx.textAlign = align
      ctx.textBaseline = 'middle'
      ctx.font = '500 ' + size + 'px Inter,system-ui'
      ctx.fillText(s, x, y)
    }
    if (!data.length) {
      text('No paired values in this selection', w / 2, h / 2)
      return 0
    }
    const X = axis(
      data.map((p) => p.period),
      left,
      right,
    )
    const Y = axis(
      data.map((p) => p[field]),
      bottom,
      top,
    )
    ctx.lineWidth = 1
    for (const [x, label] of X.ticks) {
      ctx.fillStyle = label ? '#252c40' : '#171c2d'
      ctx.fillRect(x, top, 1, bottom - top)
      if (label) text(label, x, bottom + 15)
    }
    for (const [y, label] of Y.ticks) {
      ctx.fillStyle = label ? '#252c40' : '#171c2d'
      ctx.fillRect(left, y, right - left, 1)
      if (label) text(label, left - 9, y, 'right')
    }
    text('Orbital period  ·  days', (left + right) / 2, h - 15, 'center', '#dce0f0', 12)
    ctx.save()
    ctx.translate(15, (top + bottom) / 2)
    ctx.rotate(-Math.PI / 2)
    text(labels[field], 0, 0, 'center', '#dce0f0', 12)
    ctx.restore()
    const dot = (x, y, r) => {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, 2 * Math.PI)
    }
    const radius = data.length > 2000 ? 2.1 : 3
    ctx.globalAlpha = data.length > 1500 ? 0.6 : 0.83
    for (const p of data) {
      const x = X.at(p.period),
        y = Y.at(p[field])
      points.push({ p, x, y })
      dot(x, y, radius)
      ctx.fillStyle = p.color
      ctx.fill()
    }
    ctx.globalAlpha = 1
    const target = points.find((d) => d.p === selected)
    if (target) {
      const { x, y, p } = target
      dot(x, y, 9)
      ctx.lineWidth = 2
      ctx.strokeStyle = '#83ffe6'
      ctx.stroke()
      dot(x, y, 4)
      ctx.fillStyle = '#fff'
      ctx.fill()
      ctx.font = '600 12px Inter,system-ui'
      const width = ctx.measureText(p.name).width + 20
      const tx = Math.min(w - width - 6, Math.max(4, x - width / 2)),
        ty = y < 55 ? y + 16 : y - 42
      ctx.fillStyle = '#102b34'
      ctx.fillRect(tx, ty, width, 24)
      text(p.name, tx + width / 2, ty + 12, 'center', '#9affed', 12)
    }
    return data.length
  }
  return { draw }
}
