// Draw one static chart per metric. The native range control on top supplies
// scrubbing and keyboard navigation without redrawing thousands of vertices.
export function gravityPlot(canvas, result, series, metric, ghost) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(devicePixelRatio || 1, 2)
  canvas.width = w * ratio
  canvas.height = h * ratio
  const ctx = canvas.getContext('2d')
  ctx.scale(ratio, ratio)
  const { baseline: a, experiment: b } = series
  const both = metric !== 'gap' && ghost
  const low = both ? Math.min(...a, ...b) : Math.min(...b)
  const high = both ? Math.max(...a, ...b) : Math.max(...b)
  const spread = high - low
  // In a circular two-body run even rounding error can resemble a wave.
  const floor = Math.max(Math.abs(high) * 1e-7, metric === 'energy' ? 1e-9 : 1e-12)
  const range = Math.max(spread, floor)
  const bottom = low - (range - spread) / 2
  const pad = 6
  const width = w - 2,
    height = h - 2 * pad
  const point = (i, v) => [
    1 + (width * i) / Math.max(result.count - 1, 1),
    pad + height * (1 - (v - bottom) / range),
  ]
  ctx.lineWidth = 1
  ctx.strokeStyle = '#2c3549'
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath()
    ctx.moveTo(0, pad + (height * i) / 4)
    ctx.lineTo(w, pad + (height * i) / 4)
    ctx.stroke()
  }
  ctx.strokeStyle = '#252d40'
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath()
    ctx.moveTo((width * i) / 8 + 1, 0)
    ctx.lineTo((width * i) / 8 + 1, h)
    ctx.stroke()
  }
  function trace(values, color, dashed) {
    ctx.beginPath()
    ctx.moveTo(...point(0, values[0]))
    for (let i = 1; i < values.length; i++) ctx.lineTo(...point(i, values[i]))
    ctx.strokeStyle = color
    ctx.lineWidth = dashed ? 1.5 : 2
    ctx.lineJoin = 'round'
    ctx.setLineDash(dashed ? [6, 5] : [])
    ctx.stroke()
    if (dashed) return
    ctx.lineTo(width + 1, h)
    ctx.lineTo(1, h)
    const fill = ctx.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0, '#5ce4cf36')
    fill.addColorStop(1, '#5ce4cf00')
    ctx.fillStyle = fill
    ctx.fill()
  }
  trace(b, '#67ecd4', false)
  if (both) trace(a, '#c3adff', true)
  return { low, high }
}
