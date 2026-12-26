// Chart geometry stays in CSS pixels, including hit targets. Only the
// light cursor layer changes during playback.
export function dopplerCharts(engine) {
  const lilac = '#c3acff',
    mint = '#7cf6da',
    gold = '#ffbc80',
    slate = '#9ba9c5'
  function context(canvas) {
    const attached = canvas.isConnected,
      dpr = attached ? Math.min(2, devicePixelRatio || 1) : 1
    const w = attached ? canvas.clientWidth : canvas.width,
      h = attached ? canvas.clientHeight : canvas.height
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const c = canvas.getContext('2d')
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, w, h)
    return { c, w, h }
  }
  function line(c, x, y, a, b, color, width = 1) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(a, b)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  function circle(c, x, y, r, fill, stroke) {
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
    c.fillStyle = fill
    c.fill()
    if (stroke) {
      c.lineWidth = 1.35
      c.strokeStyle = stroke
      c.stroke()
    }
  }
  function label(c, str, x, y, align = 'center', color = slate) {
    c.textAlign = align
    c.fillStyle = color
    c.fillText(str, x, y)
  }
  const sig = (x, n = 3) => String(Number(x.toPrecision(n)))
  const fmt = (x) => x.toLocaleString('en-US', { maximumSignificantDigits: 5 })
  function chart(canvas, run, mode, small = false) {
    const { c, w, h } = context(canvas)
    if (!w || !h) return
    const { data, model: m, periods, power, options: o } = run
    const full = mode === 'Power',
      folded = mode === 'Folded',
      residual = mode === 'Residuals'
    const left = small ? 2 : w < 480 ? 39 : 54,
      right = w - (small ? 2 : 12),
      top = small ? 6 : 20,
      bottom = h - (small ? 20 : 26)
    const width = right - left,
      height = bottom - top
    const textSize = w < 480 ? 10 : 11
    c.font = '500 ' + textSize + 'px Inter, system-ui'
    const span = data.time.at(-1)
    const phase = (t) => (t / m.period) % 1
    const log = Math.log(o.max / o.min)
    const px = (t) => left + width * (full ? Math.log(t / o.min) / log : folded ? t : t / span)
    let bound = 1
    if (!full) {
      bound = 0
      for (let i = 0; i < data.time.length; i++)
        bound = Math.max(
          bound,
          Math.abs(residual ? m.residuals[i] : data.rv[i] - m.offset) + data.error[i],
        )
      if (folded || mode === 'Timeline')
        bound = Math.max(bound, m.amplitude * (1 + Math.abs(m.eccentricity * Math.cos(m.omega))))
      const step = 10 ** Math.floor(Math.log10(bound || 1)) / 2
      bound = Math.ceil((bound * 1.09) / step) * step
    }
    const py = (v) => (full ? bottom - v * height : (top + bottom) / 2 - ((v / bound) * height) / 2)
    const divisions = folded ? (w < 520 ? 4 : 10) : w < 410 ? 4 : w < 630 ? 6 : 8
    if (!small)
      label(c, full ? 'Power' : residual ? 'Residual · m/s' : 'Velocity · m/s', left, 11, 'left')
    const rows = small ? 2 : 4
    for (let i = 0; i <= rows; i++) {
      const v = full ? i / rows : bound * ((2 * i) / rows - 1),
        y = py(v)
      line(c, left, y, right, y, i === rows / 2 && !full ? '#404760' : '#242b3f')
      if (!small) label(c, sig(v), left - 9, y + 3, 'right')
    }
    for (let j = 0; j <= divisions; j++) {
      const f = j / divisions,
        x = left + width * f
      const value = full
        ? sig(o.min * Math.exp(log * f), 2) + ' d'
        : folded
          ? f.toFixed(divisions === 4 ? 2 : 1)
          : sig(span * f, 4) + ' d'
      const align = !j ? 'left' : j === divisions ? 'right' : 'center'
      if (!small) line(c, x, top, x, bottom, '#20283b')
      if (!j || j === divisions || !full || width / divisions > 50 || j % 2 === 0)
        label(c, value, x, h - 4, align)
    }
    const dots = []
    if (full) {
      // Peak hold per column keeps narrow peaks visible even for multi-year baselines.
      const bins = new Map()
      periods.forEach((period, i) => {
        const x = px(period),
          k = Math.round(x)
        if (!bins.has(k) || bins.get(k).power < power[i])
          bins.set(k, { x, y: py(power[i]), period, power: power[i] })
      })
      for (const { period, power } of run.peaks) {
        const x = px(period),
          k = Math.round(x)
        if (!bins.has(k) || bins.get(k).power < power)
          bins.set(k, { x, y: py(power), period, power })
      }
      const ink = c.createLinearGradient(0, top, 0, bottom)
      ink.addColorStop(0, mint)
      ink.addColorStop(0.51, '#9a96ff')
      ink.addColorStop(1, '#5f57b880')
      for (const d of bins.values()) {
        line(c, d.x, bottom, d.x, d.y, ink, 1.22)
        dots.push({ ...d, text: fmt(d.period) + ' d · ' + (d.power * 100).toFixed(2) + '%' })
      }
      const x = px(m.period),
        y = py(m.power)
      if (x >= left - 0.1 && x <= right + 0.1) {
        line(c, x, bottom, x, y, mint, 1.5)
        circle(c, x, y, 3.6, mint, '#17332f')
        label(
          c,
          fmt(m.period) + ' d',
          x + (x > w * 0.63 ? -8 : 8),
          Math.max(11, y + 1),
          x > w * 0.63 ? 'right' : 'left',
          mint,
        )
      }
    } else {
      if (folded) {
        const path = new Path2D()
        for (let i = 0; i <= width * 2; i++) {
          const f = i / (width * 2)
          const y = py(engine.predict(m, f * m.period) - m.offset)
          if (!i) path.moveTo(left, y)
          else path.lineTo(px(f), y)
        }
        c.strokeStyle = lilac
        c.lineWidth = 2.25
        c.stroke(path)
        path.lineTo(right, bottom)
        path.lineTo(left, bottom)
        path.closePath()
        const g = c.createLinearGradient(0, top, 0, bottom)
        g.addColorStop(0, '#ae89ff25')
        g.addColorStop(1, '#ae89ff02')
        c.fillStyle = g
        c.fill(path)
      } else if (m.testRms !== null) {
        const split = px((data.time[m.trainCount - 1] + data.time[m.trainCount]) / 2)
        c.fillStyle = '#ffc0700c'
        c.fillRect(split, top, right - split, height)
        line(c, split, top, split, bottom, '#ffb57070')
      }
      const scale = data.rv.length > 500 ? 1.8 : w < 460 || data.rv.length > 110 ? 3 : 4.2
      data.time.forEach((t, i) => {
        const v = residual ? m.residuals[i] : data.rv[i] - m.offset
        const x = px(folded ? phase(t) : t),
          y = py(v),
          col = i < m.trainCount ? mint : gold
        const half = py(0) - py(data.error[i])
        if (mode === 'Timeline') {
          const fit = py(engine.predict(m, t) - m.offset)
          if (fit >= top && fit <= bottom) {
            line(c, x, fit, x, y, '#b7a2ff77')
            line(c, x - 3, fit, x + 3, fit, lilac, 2)
          }
        }
        line(c, x, y - half, x, y + half, col + '99')
        if (half >= scale) {
          for (const z of [-1, 1]) line(c, x - 2, y + z * half, x + 2, y + z * half, col + '99')
        }
        circle(c, x, y, scale, col, '#121c30')
        dots.push({
          x,
          y,
          phase: phase(t),
          text:
            (i < m.trainCount ? 'Observation ' : 'Test ') +
            (i + 1) +
            ' · day ' +
            fmt(t) +
            '\n' +
            fmt(v) +
            ' ± ' +
            fmt(data.error[i]) +
            ' m/s',
        })
      })
    }
    return { dots, left, right, top, bottom, px, py, full, folded }
  }
  function cursor(canvas, layout, frame, hover) {
    const { c } = context(canvas)
    if (!layout) return
    const { px, py, folded, top, bottom } = layout
    if (folded) {
      const x = px(frame.phase),
        y = py(frame.rv)
      line(c, x, top, x, bottom, '#d3bef48c')
      circle(c, x, y, 10, '#c7afff38')
      circle(c, x, y, 5.2, lilac, 'white')
    }
    if (hover) circle(c, hover.x, hover.y, 6, '#ffffff22', '#fff')
  }
  // The spectrum is a synthetic teaching graphic. Stretch the displacement
  // so the direction is visible on small displays, independent of camera tilt.
  function band(canvas, v) {
    const { c, w, h } = context(canvas)
    if (!w || !h) return
    const g = c.createLinearGradient(0, 0, w, 0)
    const colors = [
      '#6240b7',
      '#545aff',
      '#2d9ffc',
      '#4bcdda',
      '#82da8d',
      '#ebde75',
      '#ffaf4a',
      '#ff7052',
      '#be3447',
    ]
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col))
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    const shift = v * w * 0.016
    for (let i = 0; i < 220; i++) {
      const pos = ((i + 1) ** 3 * 0.618033989) % 1
      c.fillStyle = 'rgba(7,10,35,' + (0.075 + (0.45 * ((i * 7) % 13)) / 13) + ')'
      c.fillRect(pos * w + shift, 0, (i % 4) * 0.39 + 0.5, h)
    }
    for (const p of [0.055, 0.184, 0.226, 0.383, 0.387, 0.5, 0.645, 0.78, 0.915]) {
      c.fillStyle = '#080912e8'
      c.fillRect(p * w + shift - 1.8, 0, 3.6, h)
      c.fillStyle = '#05082555'
      c.fillRect(p * w + shift - 3.5, 0, 7, h)
    }
    c.fillStyle = '#fffe'
    c.fillRect(w / 2 - 0.65, 0, 1.3, h)
    const shade = c.createLinearGradient(0, 0, 0, h)
    shade.addColorStop(0, '#08091955')
    shade.addColorStop(0.45, '#08091900')
    shade.addColorStop(1, '#08091960')
    c.fillStyle = shade
    c.fillRect(0, 0, w, h)
  }
  return { chart, cursor, band }
}
