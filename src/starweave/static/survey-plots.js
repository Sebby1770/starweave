// Logical pixels throughout. Keep the expensive scatter/periodogram redraws
// separate from the moving time cursor so replay scales to long light curves.
export function createSurveyPlots() {
  const ink = '#aeb0c3',
    blue = '#90d4ff',
    violet = '#c3a6ff',
    amber = '#ffb874'
  const font = '11px Inter,system-ui,sans-serif'
  const span = (a, b, t) => a + (b - a) * t
  function axes(ctx, w, h, xmin, xmax, ymin, ymax, xlabel, ylabel, formatX, formatY) {
    const left = w < 450 ? 47 : 59,
      right = w - 21,
      top = 12,
      bottom = h - 42
    const X = (x) => span(left, right, (x - xmin) / (xmax - xmin))
    const Y = (y) => span(bottom, top, (y - ymin) / (ymax - ymin))
    ctx.font = font
    ctx.lineWidth = 1
    ctx.textBaseline = 'middle'
    ctx.fillStyle = ink
    ctx.strokeStyle = '#ffffff16'
    ctx.beginPath()
    const nx = w < 450 ? 4 : w < 720 ? 6 : 8
    const ny = h < 168 ? 2 : 4
    for (let i = 0; i <= ny; i++) {
      const value = span(ymin, ymax, i / ny),
        y = Y(value)
      ctx.moveTo(left, y)
      ctx.lineTo(right, y)
      ctx.textAlign = 'right'
      ctx.fillText(formatY(value), left - 10, y, left - 12)
    }
    for (let i = 0; i <= nx; i++) {
      const value = span(xmin, xmax, i / nx),
        x = X(value)
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
      ctx.textAlign = 'center'
      ctx.fillText(formatX(value), x, bottom + 14, (right - left) / nx - 3)
    }
    ctx.stroke()
    ctx.fillStyle = '#9294a8'
    ctx.fillText(xlabel, (left + right) / 2, h - 7)
    ctx.textAlign = 'left'
    ctx.fillText(ylabel, 3, h - 7)
    return {
      left,
      right,
      top,
      bottom,
      X,
      Y,
      read: (x) => span(xmin, xmax, Math.min(1, Math.max(0, (x - left) / (right - left)))),
    }
  }
  function dot(ctx, x, y, r, fill) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
  }
  function spectrum(ctx, w, h, { result, fit }) {
    const { periods, scores, minPeriod, maxPeriod } = result
    const topScore = Math.max(1, Math.ceil(Math.max(...scores, fit.score) * 1.08))
    const scale = axes(
      ctx,
      w,
      h,
      minPeriod,
      maxPeriod,
      0,
      topScore,
      'Trial period (days)',
      'Score',
      (n) => Number(n.toFixed(maxPeriod - minPeriod < 0.1 ? 5 : 2)),
      (n) => Math.round(n),
    )
    const { X, Y, bottom, top, left, right } = scale
    const fill = ctx.createLinearGradient(0, top, 0, bottom)
    fill.addColorStop(0, '#b29aff95')
    fill.addColorStop(1, '#9883fe17')
    ctx.beginPath()
    ctx.moveTo(X(periods[0]), Y(scores[0]))
    for (let i = 1; i < periods.length; i++) ctx.lineTo(X(periods[i]), Y(scores[i]))
    ctx.lineWidth = 1.25
    ctx.strokeStyle = '#a78cf7'
    ctx.stroke()
    ctx.lineTo(right, bottom)
    ctx.lineTo(left, bottom)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    const x = X(fit.period),
      y = Y(fit.score)
    if (x >= left && x <= right) {
      ctx.fillStyle = amber
      ctx.fillRect(x - 0.8, y, 1.6, bottom - y)
      dot(ctx, x, y, 7, '#ffb57438')
      dot(ctx, x, y, 3.6, amber)
      ctx.textAlign = x > right - 100 ? 'right' : 'left'
      ctx.fillStyle = amber
      ctx.font = '600 ' + font
      ctx.fillText(
        fit.period.toFixed(4) + ' d',
        x + (ctx.textAlign === 'left' ? 10 : -10),
        Math.max(10, y),
      )
    }
    function nearest(px) {
      const x = scale.read(px)
      let nearest = 0,
        best = -1
      // Choose the tallest peak in a small pixel window, not a narrow trough
      // between adjacent trial frequencies.
      for (let i = 0; i < periods.length; i++) {
        if (Math.abs(X(periods[i]) - px) < 6 && scores[i] > best) {
          nearest = i
          best = scores[i]
        } else if (best < 0 && Math.abs(periods[i] - x) < Math.abs(periods[nearest] - x))
          nearest = i
      }
      return { period: periods[nearest], score: scores[nearest] }
    }
    return { nearest, ...scale }
  }
  function phase(t, fit) {
    const cycles = (t - fit.epoch) / fit.period
    return (cycles - Math.round(cycles)) * fit.period
  }
  function curve(ctx, w, h, { input, result, fit, source }, mode = 'fold', event = null) {
    const { time } = input
    const { period, duration, baseline, depth, epoch } = fit
    const full = mode === 'time'
    const range = Math.min(period * 0.5, duration * 2)
    const first = time[0]
    const x0 = full ? 0 : -range * 24,
      x1 = full ? time.at(-1) - first : range * 24
    const rows = []
    let lo = -depth * 100,
      hi = 0
    for (let i = 0; i < time.length; i++) {
      const offset = event ? time[i] - event.time : phase(time[i], fit)
      const x = full ? time[i] - first : offset * 24
      if (x < x0 || x > x1) continue
      const y = (result.flux[i] - baseline) * 100
      const odd = Math.round((time[i] - epoch) / period) % 2 === 0
      rows.push({ x, y, odd, t: time[i], inside: Math.abs(offset) <= duration / 2 })
      lo = Math.min(lo, y)
      hi = Math.max(hi, y)
    }
    const pad = Math.max(0.0001, (hi - lo) * 0.12)
    const decimals = Math.min(5, Math.max(1, 1 - Math.floor(Math.log10(hi - lo + 2 * pad))))
    const scale = axes(
      ctx,
      w,
      h,
      x0,
      x1,
      lo - pad,
      hi + pad,
      full ? 'Days since first sample' : 'Hours from transit center',
      'Δ %',
      (n) => Number(n.toFixed(x1 < 1 ? 2 : 1)),
      (n) => n.toFixed(decimals),
    )
    const { X, Y, top, bottom, left, right } = scale
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, top, right - left, bottom - top)
    ctx.clip()
    ctx.fillStyle = '#bca4ff12'
    const windows = full ? fit.events.map((e) => e.time - first) : [0]
    const half = (duration / 2) * (full ? 1 : 24)
    for (const x of windows) ctx.fillRect(X(x - half), top, X(x + half) - X(x - half), bottom - top)
    const r = full ? 1.7 : event ? 3.6 : rows.length > 600 ? 1.9 : 2.9
    for (const p of rows) {
      const color = mode === 'split' ? (p.odd ? blue : amber) : full && p.inside ? violet : blue
      dot(ctx, X(p.x), Y(p.y), r, color + (full ? '97' : 'c5'))
    }
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2
    function model(d, color) {
      if (d === null) return
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(left, Y(0))
      ctx.lineTo(X(-half), Y(0))
      ctx.lineTo(X(-half), Y(-d * 100))
      ctx.lineTo(X(half), Y(-d * 100))
      ctx.lineTo(X(half), Y(0))
      ctx.lineTo(right, Y(0))
      ctx.stroke()
    }
    if (mode === 'split') {
      model(fit.oddDepth, blue)
      model(fit.evenDepth, amber)
    } else if (!full) model(depth, violet)
    ctx.restore()
    function closest(x, y) {
      let p = null,
        min = Infinity
      for (const row of rows) {
        const d = (X(row.x) - x) ** 2 + (Y(row.y) - y) ** 2
        if (d < min) {
          min = d
          p = row
        }
      }
      if (!p) return null
      const label = source.kic ? 'BKJD ' : 'Day '
      return (
        label + p.t.toFixed(4) + '  ·  ' + (p.y >= 0 ? '+' : '') + p.y.toFixed(decimals + 1) + '%'
      )
    }
    return { ...scale, closest, range, phase }
  }
  return { curve, spectrum, phase }
}
