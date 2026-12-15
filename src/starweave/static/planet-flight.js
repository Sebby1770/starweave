// This module is shared by the editor and portable viewer. A flight is
// a closed sequence of great-circle legs sampled at absolute times.
const rad = Math.PI / 180
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180
export function camera({ lon, lat, zoom }) {
  return { lon: wrap(lon), lat: clamp(lat, -90, 90), zoom: clamp(zoom, 0.5, 4) }
}
function direction(view) {
  const u = view.lon * rad,
    v = view.lat * rad
  return [Math.cos(v) * Math.sin(u), Math.sin(v), Math.cos(v) * Math.cos(u)]
}

export function interpolate(a, b, t) {
  if (t <= 0) return camera(a)
  if (t >= 1) return camera(b)
  const p = direction(a),
    q = direction(b)
  const dot = clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1)
  // Project the destination onto the departure tangent plane. At antipodes
  // infinitely many paths tie, so choose the great circle departing due east.
  const tangent = q.map((x, i) => x - p[i] * dot)
  const norm = Math.hypot(...tangent)
  const angle = Math.atan2(norm, dot)
  const east = [Math.cos(a.lon * rad), 0, -Math.sin(a.lon * rad)]
  const [x, y, z] = p.map(
    (x, i) =>
      x * Math.cos(angle * t) + (norm < 1e-9 ? east[i] : tangent[i] / norm) * Math.sin(angle * t),
  )
  return camera({
    lon: Math.atan2(x, z) / rad,
    lat: Math.atan2(y, Math.hypot(x, z)) / rad,
    zoom: a.zoom * (b.zoom / a.zoom) ** t,
  })
}

export function flightAt(project, time) {
  const { waypoints, seconds } = project
  const leg = clamp(time / seconds, 0, waypoints.length)
  const i = Math.floor(leg) % waypoints.length
  const t = leg - Math.floor(leg)
  return interpolate(waypoints[i], waypoints[(i + 1) % waypoints.length], t * t * (3 - 2 * t))
}

export function flightAudio(project, score) {
  return score({
    score: project.score,
    shots: project.waypoints.map((p, i) => ({
      seconds: project.seconds,
      recipe: { seed: project.seed, palette: project.biome, style: 'orbit', variant: i },
    })),
  })
}

// Invert the camera transform used by both globe renderers. x,y measure
// displacement from screen centre in projected planet radii, positive y down.
export function locationAt(view, tilt, x, y) {
  const d = x * x + y * y
  if (d > 1) return null
  const a = tilt * rad,
    phi = view.lat * rad
  const east = Math.cos(a) * x + Math.sin(a) * y
  const north = Math.sin(a) * x - Math.cos(a) * y
  const front = Math.sqrt(1 - d)
  const up = north * Math.cos(phi) + front * Math.sin(phi)
  const ahead = front * Math.cos(phi) - north * Math.sin(phi)
  return camera({
    lon: view.lon + Math.atan2(east, ahead) / rad,
    lat: Math.asin(clamp(up, -1, 1)) / rad,
    zoom: view.zoom,
  })
}

// A canvas that has requested a GL context may no longer accept a 2D one.
// Always give the software fallback a fresh surface on driver failure.
export function makeSurface(drivers, forceCPU = false) {
  let canvas = document.createElement('canvas')
  if (!forceCPU) {
    try {
      return { canvas, renderer: drivers.createGlobe(canvas), software: false }
    } catch {
      canvas = document.createElement('canvas')
    }
  }
  return { canvas, renderer: drivers.createSoftwareGlobe(canvas), software: true }
}

export function createFlight(host, drivers, notify = () => {}, onNavigate = () => {}) {
  let surface,
    project,
    fields,
    view,
    time = 0,
    mode = 'idle',
    raf = 0,
    active = true
  let start = 0,
    from,
    to,
    dragged = false,
    muted = false
  let audio, source, gain
  const pointers = new Map()
  const duration = () => project.waypoints.length * project.seconds
  const clock = () => (source ? audio.currentTime : performance.now() / 1000)
  const state = () => ({
    view: camera(view),
    time,
    mode,
    muted,
    software: surface.software,
    duration: duration(),
  })
  function install(cpu) {
    surface = makeSurface(drivers, cpu)
    host.replaceChildren(surface.canvas)
    if (!surface.software) {
      surface.canvas.addEventListener(
        'webglcontextlost',
        (event) => {
          event.preventDefault()
          if (!fields) return
          install(true)
          surface.renderer.setFields(fields)
          refresh()
        },
        { once: true },
      )
    }
  }
  install(false)

  function paint(moving = false) {
    if (!active || !fields || !host.clientWidth || !host.clientHeight) return
    const { canvas, renderer } = surface
    const ratio = Math.min(
      devicePixelRatio || 1,
      Math.sqrt((moving ? 950000 : 2350000) / (host.clientWidth * host.clientHeight)),
    )
    const w = Math.max(1, Math.round(host.clientWidth * ratio)),
      h = Math.max(1, Math.round(host.clientHeight * ratio))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    renderer.draw(project, view, time, moving)
    notify(state())
  }
  function refresh() {
    if (raf || !active) return
    raf = requestAnimationFrame(tick)
  }
  function stop() {
    mode = 'idle'
    if (source) {
      source.stop()
      source.disconnect()
      source = null
    }
    cancelAnimationFrame(raf)
    raf = 0
  }
  function tick() {
    raf = 0
    if (!fields || !active) return
    const elapsed = Math.max(0, clock() - start)
    if (mode === 'flight') {
      time = Math.min(duration(), elapsed)
      view = flightAt(project, time)
      if (time >= duration()) stop()
    } else if (mode === 'spin') {
      view = { ...from, lon: wrap(from.lon + elapsed * 8) }
    } else if (mode === 'jump') {
      const t = Math.min(1, elapsed / 0.65)
      view = interpolate(from, to, t * t * (3 - 2 * t))
      if (t >= 1) stop()
    }
    paint(mode !== 'idle' || pointers.size > 0)
    if (mode !== 'idle') refresh()
  }
  function pause() {
    stop()
    refresh()
  }
  function jump(next, at = 0, animate = true) {
    if (!fields) return
    stop()
    time = at
    from = view
    to = camera(next)
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      mode = 'jump'
      start = clock()
    } else view = to
    onNavigate(to)
    refresh()
  }
  function zoom(factor) {
    if (!fields) return
    jump({ ...view, zoom: view.zoom * factor }, 0, false)
  }
  function spin() {
    if (mode === 'spin') {
      pause()
      onNavigate(view)
      return
    }
    stop()
    mode = 'spin'
    from = view
    start = clock()
    refresh()
  }
  function play() {
    if (!fields) return
    if (mode === 'flight') {
      pause()
      return
    }
    stop()
    if (time >= duration()) time = 0
    if (project.score !== 'silent' && typeof AudioContext !== 'undefined') {
      try {
        if (!audio) {
          audio = new AudioContext()
          gain = audio.createGain()
          gain.connect(audio.destination)
        }
        audio.resume()
        gain.gain.value = muted ? 0 : 1
        const track = flightAudio(project, drivers.score)
        const buffer = audio.createBuffer(2, track.left.length, track.sampleRate)
        buffer.copyToChannel(track.left, 0)
        buffer.copyToChannel(track.right, 1)
        source = audio.createBufferSource()
        source.buffer = buffer
        source.connect(gain)
        source.start(0, time)
      } catch {
        source = null
      }
    }
    start = clock() - time
    mode = 'flight'
    refresh()
  }
  function seek(seconds) {
    stop()
    time = clamp(seconds, 0, duration())
    view = flightAt(project, time)
    refresh()
  }
  function mute() {
    muted = !muted
    if (gain) gain.gain.value = muted ? 0 : 1
    refresh()
  }

  const radius = () => Math.min(host.clientWidth, host.clientHeight) * 0.37 * view.zoom
  function pick(x, y) {
    const r = host.getBoundingClientRect()
    return locationAt(
      view,
      project.tilt,
      (x - r.left - r.width / 2) / radius(),
      (y - r.top - r.height / 2) / radius(),
    )
  }
  function distance() {
    const [a, b] = pointers.values()
    return Math.max(2, Math.hypot(a.x - b.x, a.y - b.y))
  }
  host.onpointerdown = (e) => {
    if (!active || !fields || e.button !== 0) return
    stop()
    if (!pointers.size) dragged = false
    else dragged = true
    host.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  host.onpointermove = (e) => {
    const old = pointers.get(e.pointerId)
    if (!old) return
    const x = e.clientX - old.x,
      y = e.clientY - old.y
    if (!dragged && Math.hypot(x, y) < 3) return
    dragged = true
    const pinch = pointers.size === 2 ? distance() : 0
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch) view = camera({ ...view, zoom: (view.zoom * distance()) / pinch })
    else {
      const angle = project.tilt * rad
      const k = 1 / (rad * radius())
      view = camera({
        lon: view.lon - k * (x * Math.cos(angle) + y * Math.sin(angle)),
        lat: view.lat + k * (y * Math.cos(angle) - x * Math.sin(angle)),
        zoom: view.zoom,
      })
    }
    time = 0
    refresh()
  }
  host.onpointerup =
    host.onpointercancel =
    host.onlostpointercapture =
      (e) => {
        if (!pointers.delete(e.pointerId) || pointers.size) return
        if (!dragged && e.type === 'pointerup') {
          const focus = pick(e.clientX, e.clientY)
          if (focus) return jump(focus)
        }
        onNavigate(view)
        refresh()
      }
  host.onwheel = (e) => {
    if (!fields) return
    e.preventDefault()
    zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 12 : 1), -250, 250) * 0.0018))
  }
  host.onkeydown = (e) => {
    if (!fields) return
    const steps = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }
    if (e.key in steps) {
      const [dx, dy] = steps[e.key]
      jump({ ...view, lon: view.lon + dx / view.zoom, lat: view.lat + dy / view.zoom }, 0, false)
    } else if (['+', '='].includes(e.key)) zoom(1.2)
    else if (e.key === '-') zoom(1 / 1.2)
    else if (e.key === ' ') play()
    else return
    e.preventDefault()
  }
  const observer = new ResizeObserver(refresh)
  observer.observe(host)
  return {
    load(next, texture) {
      stop()
      project = next
      view = camera(next.view)
      time = 0
      if (fields !== texture) {
        surface.renderer.setFields(texture)
        fields = texture
      }
      paint()
    },
    pause,
    play,
    seek,
    mute,
    spin,
    jump,
    zoom,
    pick,
    state,
    suspend() {
      stop()
      pointers.clear()
      active = false
    },
    resume() {
      active = true
      refresh()
    },
    dispose() {
      active = false
      stop()
      fields = null
      observer.disconnect()
      surface.renderer.dispose()
      audio?.close()
      host.replaceChildren()
    },
  }
}
