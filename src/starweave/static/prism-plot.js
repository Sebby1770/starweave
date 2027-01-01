// The spectrum has a static layer and a cheap cursor pass. Missing
// wavelengths stay empty. No interpolation goes into the measurements.
const mint = '#75f6dc',
  purple = '#c1a2ff',
  blue = '#a7c7f5',
  amber = '#ffb376'
const fmt = (x) => x.toLocaleString('en-US', { maximumSignificantDigits: 7 })
function ticks(a, b, n) {
  const step = (b - a) / n
  const unit = 10 ** Math.floor(Math.log10(step))
  const scale = unit * ([1, 2, 2.5, 5, 10].find((i) => i * unit >= step) ?? 10)
  const values = []
  for (let i = 0; i < n + 2; i++) {
    const t = (Math.ceil(a / scale) + i) * scale
    if (t > b) break
    if (t >= a) values.push(+t.toPrecision(12))
  }
  return values
}
function paint(ctx, width, height, model, engine) {
  const { report, source, zoom, other } = model
  const { windows: w, result } = report,
    rows = source.rows
  const small = width < 520,
    fs = small ? 10 : 12
  const top = 12,
    bottom = height - 44,
    left = small ? 51 : 68,
    right = width - 13
  const margin = (w[5] - w[0]) * 0.07
  const a = zoom ? w[0] - margin : rows[0][0],
    b = zoom ? w[5] + margin : rows.at(-1)[0]
  const visible = ([x]) => x >= a && x <= b
  const baseRows = rows.filter(visible)
  const groups = [[baseRows, result, false]]
  if (other) groups.push([other.source.rows.filter(visible), other.report.result, true])
  const continuum = (r, x) => r.level + r.slope * (x - (w[2] + w[3]) / 2)
  const value = (r, x, y) => (other ? y - continuum(r, x) : y)
  let lo = Infinity,
    hi = -Infinity
  for (const [data, r] of groups) {
    for (const [x, y, s] of data) {
      const v = value(r, x, y)
      lo = Math.min(lo, v - s)
      hi = Math.max(hi, v + s)
    }
  }
  const padding = (hi - lo) * 0.07
  lo -= padding
  hi += padding
  const X = (x) => left + ((right - left) * (x - a)) / (b - a)
  const Y = (y) => top + ((bottom - top) * (hi - y)) / (hi - lo)
  const line = (x, y, u, v) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.stroke()
  }
  ctx.font = fs + 'px Inter, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillStyle = '#aab6d2'
  ctx.strokeStyle = '#28324a'
  for (const t of ticks(lo, hi, Math.max(3, Math.floor((bottom - top) / 28)))) {
    line(left, Y(t), right, Y(t))
    ctx.fillText(fmt(t), left - 9, Y(t) + 4, left - 10)
  }
  for (const t of ticks(a, b, Math.floor((right - left) / (small ? 51 : 75)))) {
    ctx.textAlign = 'center'
    ctx.fillText(fmt(t), Math.min(X(t), right - 7), height - 5, small ? 44 : 65)
  }
  ctx.textAlign = 'left'
  ctx.fillText('µm', left - 27, height - 5)
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top - 6, right - left, bottom - top + 11)
  ctx.clip()
  for (let i = 0; i < 3; i++) {
    const u = X(w[2 * i]),
      v = X(w[2 * i + 1]),
      color = i === 1 ? mint : purple
    ctx.fillStyle = color + '19'
    ctx.fillRect(u, top - 5, v - u, bottom - top + 10)
    ctx.fillStyle = color
    ctx.fillRect(u, top - 6, v - u, 2)
  }
  // Display quoted per-bin uncertainties for both sources even when
  // comparing continuum-subtracted depths. Fit error belongs to the result.
  for (const [data, r, second] of groups) {
    const radius = data.length > (right - left) * 0.52 ? 1.2 : data.length > 150 ? 2.1 : 3
    for (const [x, y, s] of data) {
      const i = engine.inside(x, w)
      const color = second ? amber : other ? mint : i === 1 ? mint : i >= 0 ? purple : blue
      const u = X(x),
        v = value(r, x, y)
      ctx.strokeStyle = color + (data.length > 400 ? '47' : '8a')
      line(u, Y(v - s), u, Y(v + s))
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(u, Y(v), radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.setLineDash([5, 4])
  ctx.strokeStyle = other ? '#dae1ee' : purple
  ctx.lineWidth = 1.6
  line(
    X(w[0]),
    Y(other ? 0 : continuum(result, w[0])),
    X(w[5]),
    Y(other ? 0 : continuum(result, w[5])),
  )
  ctx.restore()
  // Illustrative infrared color. Brightness tracks relative transit depth.
  const p = bottom + 13,
    l = Math.ceil(right - left)
  const scale = model.strength
  const step = (b - a) / l
  for (let i = 0; i < l; i++) {
    const wave = a + i * step,
      r = rows[engine.nearest(rows, wave)]
    const gap = Math.abs(r[0] - wave) > Math.max(((b - a) / baseRows.length) * 2, step)
    const t = scale(r[1])
    ctx.fillStyle = gap
      ? '#20263a'
      : 'hsl(' + (260 - (235 * i) / l) + ' 88% ' + (73 - 46 * t) + '%)'
    ctx.fillRect(left + i, p, 1, 9)
  }
  return { left, right, a, b, top, p, X, Y, y: (x, y) => Y(value(result, x, y)) }
}
export function prismPlot(engine) {
  let last, layout, key
  const base = document.createElement('canvas')
  function draw(canvas, model, frame, dpr = 1) {
    const width = canvas.width / dpr,
      height = canvas.height / dpr
    if (width < 100 || height < 90) return
    const next = [width, height, dpr].join('/')
    if (last !== model || key !== next) {
      base.width = canvas.width
      base.height = canvas.height
      const ctx = base.getContext('2d')
      ctx.scale(dpr, dpr)
      layout = paint(ctx, width, height, model, engine)
      last = model
      key = next
    }
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(base, 0, 0)
    const { left, right, a, b, top, p, X, y } = layout
    if (frame.wavelength >= a && frame.wavelength <= b) {
      const u = X(frame.wavelength),
        v = y(frame.wavelength, frame.depth)
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.fillStyle = '#ffffff9e'
      ctx.fillRect(u - 0.5, top - 4, 1, p - top + 16)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.5
      ctx.fillStyle = '#121c33'
      ctx.beginPath()
      ctx.arc(u, v, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.fillRect(u - 1.5, p - 3, 3, 15)
      ctx.restore()
    }
    return (px) => a + (b - a) * Math.min(1, Math.max(0, (px - left) / (right - left)))
  }
  return draw
}
