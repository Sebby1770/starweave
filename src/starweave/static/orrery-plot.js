// The map, exports and portable viewer use the same projection and event clock.
// Diagram mode enlarges short orbits by assigning each orbit a radial lane.
// Projected distances in AU are retained when camera.linear is true.
export function createPlot({ dynamics, art }) {
  const tau = 2 * Math.PI
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
  const font = (size, weight = 500) => weight + ' ' + size + 'px Inter, system-ui, sans-serif'
  function draw(ctx, w, h, project, day, cam) {
    ctx.save()
    const { planets, selected } = project
    art.background(ctx, w, h, project.seed)
    const small = w < 590
    const cx = w * 0.505 + cam.x * w,
      cy = h * 0.5 + cam.y * h
    const fit = Math.min(w * 0.426, h * 0.71)
    const az = cam.angle,
      c = Math.cos(az),
      s = Math.sin(az)
    const tilt = clamp((h - 144) / Math.max(1, 2 * fit), 0.35, 0.72) * cam.pitch
    const sy = Math.min(1, tilt),
      sz = Math.sqrt(1 - sy * sy)
    const maxAxis = Math.max(...planets.map((p) => p.axis * (1 + p.eccentricity)))
    const order = planets.slice().sort((a, b) => a.axis - b.axis)
    const unit = clamp(fit / 420, 0.56, 1.65) * Math.sqrt(cam.zoom)
    const starRadius = unit * (cam.linear ? 14 : 39) * Math.pow(project.radius, 0.35)
    const bodies = []
    const path = (p, factor, t) => {
      const v = dynamics.state(project, p, t)
      const y = v.x * s + v.y * c
      return {
        x: cx + factor * (v.x * c - v.y * s),
        y: cy + factor * (sy * y - sz * v.z),
        depth: sz * y + sy * v.z,
      }
    }
    const scales = planets.map((p) => {
      const rank = order.indexOf(p) / (order.length - 1)
      return fit * cam.zoom * (cam.linear ? 1 / maxAxis : (0.235 + 0.765 * rank) / p.axis)
    })
    // Fit user-edited high-eccentricity systems without clipping apocentre.
    const outer = Math.max(...planets.map((p, i) => scales[i] * p.axis * (1 + p.eccentricity)))
    if (outer > fit * cam.zoom * 1.06) {
      const correction = (fit * cam.zoom * 1.06) / outer
      for (let i = 0; i < scales.length; i++) scales[i] *= correction
    }
    const point = (i, t) => path(planets[i], scales[i], t)
    for (const [i, p] of planets.entries()) {
      const pos = point(i, day)
      const radius = unit * (cam.linear ? 6 : 12 + 6.1 * Math.sqrt(p.radius))
      const selectedBody = i === selected
      if (cam.lines) {
        const period = dynamics.period(project, p)
        ctx.beginPath()
        for (let j = 0; j <= 200; j++) {
          const v = point(i, (period * j) / 200)
          ctx.lineTo(v.x, v.y)
        }
        ctx.strokeStyle = selectedBody ? '#cbb5ffbf' : '#b8c8f453'
        ctx.lineWidth = selectedBody ? 1.55 : 1
        ctx.stroke()
        if (selectedBody) {
          let prev = pos
          ctx.lineWidth = 2.8
          for (let j = 1; j <= 42; j++) {
            const v = point(i, day - (period * 0.16 * j) / 42)
            ctx.beginPath()
            ctx.moveTo(prev.x, prev.y)
            ctx.lineTo(v.x, v.y)
            ctx.strokeStyle = 'rgba(213,193,255,' + (1 - j / 42) + ')'
            ctx.stroke()
            prev = v
          }
        }
      }
      bodies.push({ ...pos, i, p, radius })
    }
    // Small decorative grains form a belt in the diagram, between outer lanes.
    if (!cam.linear && planets.length >= 5 && cam.lines) {
      const r =
        Math.min(1, (fit * cam.zoom * 1.06) / outer) *
        fit *
        cam.zoom *
        (1 - (1.5 * 0.765) / (planets.length - 1))
      for (let i = 0; i < 1300; i++) {
        const a = az + i * 2.399963 + day * 0.003
        const dist = r * (1 + 0.026 * Math.sin(i * 8.32) + 0.019 * Math.cos(i * 19.71))
        const size = (0.35 + (0.85 * (i % 9)) / 8) * unit
        ctx.fillStyle = i % 3 ? '#d4ddff54' : '#ebce9f73'
        ctx.fillRect(
          cx + dist * Math.cos(a),
          cy + dist * sy * Math.sin(a) + size * Math.cos(i) * 3,
          size,
          size,
        )
      }
    }
    bodies.push({ i: -1, x: cx, y: cy, radius: starRadius, depth: 0 })
    bodies.sort((a, b) => a.depth - b.depth)
    for (const { x, y, p, radius, i } of bodies) {
      if (!p) {
        art.sun(ctx, cx, cy, starRadius, project.star)
        continue
      }
      if (i === selected) {
        ctx.save()
        ctx.strokeStyle = '#d6c5ff'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(x, y, radius + 7, 0, tau)
        ctx.stroke()
        ctx.restore()
      }
      art.planet(ctx, x, y, radius, p, Math.atan2(cy - y, cx - x))
    }
    const labels = []
    if (cam.labels) {
      for (const b of bodies
        .filter((b) => b.p)
        .sort((a, b) => Number(b.i === selected) - Number(a.i === selected))) {
        const { p, x, y, radius, i } = b
        const active = i === selected
        ctx.font = font(small ? 11 : 13, active ? 680 : 540)
        const width = Math.min(ctx.measureText(p.name).width + 22, small ? 120 : 176)
        const height = small ? 21 : 25
        let r
        // Reserve the selected label first and keep the others off the disks.
        for (const [u, v] of [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ]) {
          const l = x - width / 2 + u * (radius + width / 2 + 12)
          const t = y - height / 2 + v * (radius + height / 2 + 12)
          if (l < 3 || t < 3 || l + width > w - 3 || t + height > h - 3) continue
          if (
            labels.some(
              (a) =>
                l < a.l + a.width + 2 &&
                l + width + 2 > a.l &&
                t < a.t + a.height + 2 &&
                t + height + 2 > a.t,
            )
          )
            continue
          if (
            bodies.some(
              (a) =>
                a.i !== i &&
                Math.hypot(clamp(a.x, l, l + width) - a.x, clamp(a.y, t, t + height) - a.y) <
                  a.radius + 4,
            )
          )
            continue
          r = { l, t, width, height, i }
          break
        }
        if (!r) continue
        labels.push(r)
        const { l, t } = r
        ctx.beginPath()
        ctx.roundRect(l, t, width, height, 7)
        ctx.fillStyle = active ? '#d5c2ff' : '#0b0e1cbb'
        ctx.fill()
        ctx.fillStyle = active ? '#1d1337' : '#f3f5ff'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText(p.name, l + width / 2, t + height / 2 + 0.4, width - 12)
      }
    }
    ctx.restore()
    return (x, y) => {
      const label = labels.find(
        (a) => x >= a.l && x <= a.l + a.width && y >= a.t && y <= a.t + a.height,
      )
      if (label) return label.i
      const pick = bodies.filter(
        (a) => a.p && Math.hypot(x - a.x, y - a.y) < Math.max(18, a.radius + 7),
      )
      return pick.sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y))[0]?.i
    }
  }
  function passage(project) {
    const p = project.planets[project.selected]
    const event = dynamics.event(project, p, project.day)
    const v = dynamics.state(project, p, event.mid)
    const span = (1.6 * 695700 * project.radius) / Math.hypot(v.vx, v.vz) / 86400
    const days = (t) => event.mid + (2 * t - 1) * span
    const sample = (t) => dynamics.transit(project, p, days(t))
    const curve = Array.from({ length: 501 }, (_, i) => 1 - sample(i / 500).flux)
    return { ...event, span, days, sample, curve }
  }
  function observe(ctx, w, h, project, window, t) {
    ctx.save()
    art.background(ctx, w, h, project.seed)
    const small = w < 590
    const planet = project.planets[project.selected]
    const x = w / 2,
      y = (h + 45) / 2
    const r = Math.max(12, Math.min((h - 112) * 0.425, w * 0.232))
    const s = window.sample(t)
    art.sun(ctx, x, y, r, project.star)
    // The astrometric limb, not the outer glow, marks R = 1.
    ctx.strokeStyle = '#ffffff8c'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.stroke()
    ctx.beginPath()
    for (let i = 0; i <= 100; i++) {
      const v = window.sample(i / 100)
      ctx.lineTo(x + r * v.x, y - r * v.z)
    }
    ctx.setLineDash([4, 5])
    ctx.lineWidth = 1.25
    ctx.strokeStyle = '#ffffffb0'
    ctx.stroke()
    ctx.setLineDash([])
    const px = x + r * s.x,
      py = y - r * s.z,
      pr = r * s.ratio
    if (s.front && py > 45 && py < h - 5) {
      ctx.beginPath()
      ctx.arc(px, py, pr, 0, tau)
      ctx.fillStyle = '#09091a'
      ctx.fill()
      ctx.strokeStyle = '#ffffff99'
      ctx.lineWidth = 0.8
      ctx.stroke()
      const dir = px < w * 0.57 ? 1 : -1
      const sign = py < y ? -1 : 1
      const end = clamp(py + sign * 65, 88, h - 33)
      ctx.strokeStyle = '#f0ebff'
      ctx.beginPath()
      ctx.moveTo(px, py + (end > py ? 1 : -1) * (pr + 4))
      ctx.lineTo(px, end)
      ctx.lineTo(px + dir * 24, end)
      ctx.stroke()
      ctx.fillStyle = '#181329'
      ctx.beginPath()
      ctx.font = font(small ? 11 : 13, 600)
      const width = Math.min(w * 0.34, ctx.measureText(planet.name).width + 21)
      ctx.roundRect(px + dir * 24 - (dir < 0 ? width : 0), end - 13, width, 26, 7)
      ctx.fill()
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#fff'
      ctx.fillText(planet.name, px + dir * (24 + width / 2), end, width - 13)
    }
    ctx.restore()
  }
  function graph(ctx, w, h, window, t) {
    ctx.fillStyle = '#15161e'
    ctx.fillRect(0, 0, w, h)
    const l = 49,
      r = w - 12,
      top = 12,
      bottom = h - 24
    const samples = window.fit?.samples
    const drops = samples?.map((s) => s.drop)
    const topDrop = samples ? Math.min(0, ...drops) * 1.05 : 0
    const bottomDrop = samples
      ? Math.max(0.000001, ...drops) * 1.05
      : Math.max(0.000001, window.depth) * 1.17
    const x = (u) => l + (r - l) * u,
      y = (d) => top + ((bottom - top) * (d - topDrop)) / (bottomDrop - topDrop)
    ctx.save()
    ctx.font = font(11, 450)
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    const ticks = samples
      ? [topDrop, 0, bottomDrop]
      : window.transits
        ? [0, 0.5 * window.depth, window.depth]
        : [0]
    for (const d of ticks) {
      ctx.fillStyle = '#b4b4c9'
      ctx.fillText(
        (d > 0 ? '−' : d < 0 ? '+' : '') +
          Math.abs(d * 1e6).toFixed(d !== 0 && Math.abs(d) < 0.00001 ? 1 : 0),
        l - 8,
        y(d),
        l - 9,
      )
      ctx.beginPath()
      ctx.moveTo(l, y(d))
      ctx.lineTo(r, y(d))
      ctx.strokeStyle = '#ffffff1e'
      ctx.stroke()
    }
    ctx.textAlign = 'center'
    for (let i = 0; i <= 4; i++) {
      const n = (i / 2 - 1) * window.span * 24
      ctx.fillStyle = '#b4b4c9'
      ctx.fillText(
        i === 2 ? '0 h' : (n > 0 ? '+' : '') + n.toFixed(1) + ' h',
        clamp(x(i / 4), l + 10, r - 15),
        h - 8,
      )
    }
    if (samples) {
      ctx.fillStyle = '#77d7efaf'
      for (const [i, s] of samples.entries()) {
        ctx.beginPath()
        ctx.arc(x(i / 500), y(s.drop), 1.55, 0, tau)
        ctx.fill()
      }
    }
    ctx.beginPath()
    const curve = window.fit?.curve ?? window.curve
    curve.forEach((v, i) => ctx.lineTo(x(i / 500), y(v)))
    ctx.strokeStyle = '#c7adff'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.lineTo(r, bottom)
    ctx.lineTo(l, bottom)
    ctx.closePath()
    const gradient = ctx.createLinearGradient(0, top, 0, bottom)
    gradient.addColorStop(0, '#bf9dff45')
    gradient.addColorStop(1, '#ae80ff05')
    ctx.fillStyle = gradient
    ctx.fill()
    const at = x(t)
    ctx.beginPath()
    ctx.moveTo(at, 0)
    ctx.lineTo(at, bottom)
    ctx.strokeStyle = '#e6d9ff9c'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(
      at,
      y(samples ? samples[Math.round(500 * t)].drop : 1 - window.sample(t).flux),
      4,
      0,
      tau,
    )
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.restore()
  }
  return { draw, passage, observe, graph }
}
