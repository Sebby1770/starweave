// Shared by the workspace and the standalone HTML viewer. DOM text coming
// from a project is assigned with textContent, never parsed as markup.
export function createOrreryView(root, drivers) {
  const { icon, dynamics } = drivers
  const art = drivers.createOrreryArt(drivers)
  const photometer = drivers.createPhotometer(dynamics.overlap)
  let measuring = false
  const plot = drivers.createPlot({ art, dynamics })
  const button = (id, glyph, name) =>
    '<button id="' +
    id +
    '" class="icon-only" aria-label="' +
    name +
    '" title="' +
    name +
    '">' +
    icon(glyph) +
    '</button>'
  const editable = !!drivers.edit
  root.innerHTML = `
 <section class="systemDesk" aria-label="Planetary system">
  <div id="sky">
   <canvas id="systemMap" tabindex="0" aria-label="Interactive orrery. Drag to change perspective, scroll to zoom or use arrow keys to select a planet."></canvas>
   <div class="mapHead bar">
    <div class="osName">
     <div class="row"><h2 id="systemTitle"></h2>${editable ? button('starSettings', 'studio', 'System settings') : ''}</div>
     <div id="systemSubtitle"></div>
    </div>
    <div class="osGlass row osSwitch">
      <button id="systemMode">${icon('orrery')}System</button>
      <button id="transitMode">${icon('transit')}Transit</button>
    </div>
   </div>
   <div class="mapFoot bar" id="mapOptions">
    <div class="osGlass row osSwitch">
      <button id="labelMode" aria-label="Labels" title="Toggle planet labels">${icon('type')}<span>Labels</span></button>
      <button id="pathMode" aria-label="Orbits" title="Toggle orbit lines">${icon('route')}<span>Orbits</span></button>
    </div>
    <div class="row osGlass" id="cameraTools">
     ${button('skyMinus', 'minus', 'Zoom system out')}
     <button id="skyZoom" aria-label="Reset system zoom"></button>
     ${button('skyPlus', 'plus', 'Zoom system in')}
     ${button('skyHome', 'reset', 'Reset perspective')}
    </div>
    <div class="osGlass row osSwitch">
      <button id="distanceMode" aria-label="Linear distances" title="Toggle proportional orbit distances. Bodies stay enlarged.">${icon('expand')}<span>Diagram</span></button>
    </div>
   </div>
   <div id="eventLabel" hidden></div>
  </div>
  <div id="lightPanel" hidden>
   <div class="bar"><h3>Light curve <span>· flux change in ppm</span></h3><div class="row osSignal"><output id="signal"></output><button id="measureMode" class="bordered" aria-pressed="false">${icon('transit')}Measure</button></div></div>
   <div id="measurementTools" class="row" hidden>
    <label class="row">Noise<select id="fluxNoise" aria-label="Synthetic noise">
     <option value="25">25 ppm</option><option value="150" selected>150 ppm</option><option value="650">650 ppm</option><option value="1500">1500 ppm</option>
    </select></label>
    <div id="fitResult" role="status"></div>
    <button class="link" id="samples">${icon('download')}Samples CSV</button>
   </div>
   <canvas id="lightCurve" aria-label="Flux over hours relative to closest approach. Scrub with the simulation slider."></canvas>
  </div>
  <div class="row" id="systemBar">
    ${button('rewindSystem', 'previous', 'Return to start')}
    <button class="primary" id="systemPlay"></button>
    <div id="timeLabel"><span id="clockMode">Day</span> <output id="dayDisplay"></output></div>
    <input type="range" id="timeTravel" min="0" max="1" step=".0001" aria-label="Simulation time"/>
    <select id="timeRate" aria-label="Simulation speed">
     <option value=".25">0.25 d/s</option><option value="1">1 d/s</option>
     <option value="5" selected>5 d/s</option><option value="20">20 d/s</option><option value="100">100 d/s</option>
    </select>
    <button id="nextPass" class="bordered" hidden>Next pass ${icon('next')}</button>
  </div>
 </section>
 <aside id="systemInfo" aria-label="System inspector">
   <section id="currentBody">
    <div class="bodyArt"><canvas id="bodyIcon" width="760" height="326" aria-hidden="true"></canvas>
      ${editable ? button('editWorld', 'pencil', 'Edit planet') : ''}
    </div>
    <h2 id="bodyName"></h2><p id="bodyKind"></p>
    <dl id="readings"></dl>
    ${editable ? '<button id="visitPlanet" class="primary">' + icon('globe') + 'Explore in Orbit' + icon('right') + '</button>' : ''}
   </section>
   <section id="worldInventory">
    <div class="bar"><h3 id="worldCount"></h3>${editable ? '<button id="addPlanet" class="link">' + icon('plus') + 'Add planet</button>' : ''}</div>
    <div id="worldRows"></div>
   </section>
   <p class="osNote" id="modelNote"></p>
 </aside>`
  const $ = (id) => root.querySelector('#' + id)
  const pressed = (id, v) => $(id).setAttribute('aria-pressed', String(v))
  const cap = (s) => s[0].toUpperCase() + s.slice(1)
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x))
  const fmt = (x, n = 2) => Number(x.toFixed(n)).toString()
  const home = () => ({
    angle: 0,
    pitch: 1,
    zoom: 1,
    x: 0,
    y: 0,
    labels: true,
    lines: true,
    linear: false,
  })
  let cam = home(),
    project,
    selected,
    cycle,
    day,
    origin,
    hit,
    crossing,
    transit = false,
    t = 0.5,
    active = false,
    frame = 0,
    then = 0
  const map = $('systemMap'),
    chart = $('lightCurve')
  const current = () => ({ ...project, day })
  const save = () => drivers.store?.(current())
  const action = (type) => {
    pause()
    drivers.edit(type, current())
  }
  const screen = (canvas, draw) => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3000000 / (w * h)))
    const rw = Math.round(w * ratio),
      rh = Math.round(h * ratio)
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw
      canvas.height = rh
    }
    const ctx = canvas.getContext('2d')
    ctx.setTransform(rw / w, 0, 0, rh / h, 0, 0)
    draw(ctx, w, h)
  }
  function readouts() {
    const info = $('readings')
    const names = transit
      ? ['Midpoint', 'Duration', 'Depth', 'Impact']
      : ['Distance', 'Orbital speed', 'Period', 'Radius']
    info.replaceChildren()
    for (const name of names) {
      const item = document.createElement('div')
      const term = document.createElement('dt')
      term.textContent = name
      item.append(term, document.createElement('dd'))
      info.append(item)
    }
  }
  function refresh() {
    if (!active || !project) return
    const values = $('readings').querySelectorAll('dd')
    const slider = $('timeTravel')
    let data
    if (transit) {
      screen(map, (ctx, w, h) => plot.observe(ctx, w, h, project, crossing, t))
      screen(chart, (ctx, w, h) => plot.graph(ctx, w, h, crossing, t))
      const drop =
        1e6 *
        (crossing.fit
          ? crossing.fit.samples[Math.round(500 * t)].drop
          : 1 - crossing.sample(t).flux)
      $('signal').textContent =
        (drop > 0 ? '−' : drop < 0 ? '+' : '') + Math.abs(drop).toFixed(2) + ' ppm'
      $('dayDisplay').textContent = ((t * 2 - 1) * crossing.span * 24).toFixed(2) + ' h'
      data = [
        'Day ' + fmt(crossing.mid, 3),
        crossing.transits ? fmt((crossing.end - crossing.start) * 24) + ' h' : 'No transit',
        fmt(crossing.depth * 1e6) + ' ppm',
        fmt(crossing.impact, 3) + ' R★',
      ]
      slider.value = t
    } else {
      screen(map, (ctx, w, h) => {
        hit = plot.draw(ctx, w, h, project, day, cam)
      })
      const v = dynamics.state(project, selected, day)
      data = [
        fmt(v.distance, 3) + ' AU',
        fmt(v.speed) + ' km/s',
        fmt(cycle) + ' d',
        fmt(selected.radius) + ' R⊕',
      ]
      $('dayDisplay').textContent = day.toFixed(2)
      slider.value = clamp((day - origin) / cycle, 0, 1)
    }
    for (const [i, value] of data.entries())
      if (values[i].textContent !== value) values[i].textContent = value
    slider.style.setProperty('--amount', slider.valueAsNumber * 100 + '%')
    slider.setAttribute(
      'aria-valuetext',
      $('clockMode').textContent + ' ' + $('dayDisplay').textContent,
    )
  }
  function mapOptions() {
    pressed('labelMode', cam.labels)
    pressed('pathMode', cam.lines)
    pressed('distanceMode', cam.linear)
    $('distanceMode').lastElementChild.textContent = cam.linear ? 'Linear AU' : 'Diagram'
    $('skyZoom').textContent = Math.round(cam.zoom * 100) + '%'
    $('skyMinus').disabled = cam.zoom <= 0.45
    $('skyPlus').disabled = cam.zoom >= 6
    $('modelNote').textContent =
      transit && measuring
        ? '501 simulated samples with Gaussian noise. The fit assumes a known orbit and stellar radius. Open the CSV to compare measured and fitted flux.'
        : transit
          ? 'One opaque planet across a uniform star. Times are relative to closest approach. Rings are decorative.'
          : 'Independent Kepler orbits. ' +
            (cam.linear ? 'Distances are proportional.' : 'Orbit spacing is compressed.') +
            ' Body sizes are enlarged.'
  }
  function measure() {
    pressed('measureMode', measuring)
    $('measurementTools').hidden = !measuring
    if (!measuring) {
      delete crossing.fit
      return
    }
    const noise = Number($('fluxNoise').value)
    const result = photometer.measure(
      crossing,
      noise,
      JSON.stringify([project.seed, selected.name, crossing.mid]),
    )
    crossing.fit = result
    const radius = (result.ratio * project.radius * 695700) / 6371
    $('fitResult').textContent = result.detected
      ? 'Fitted radius ' + fmt(radius, 3) + ' R⊕ · Actual ' + fmt(selected.radius, 3) + ' R⊕'
      : 'No clear detection'
  }
  $('measureMode').onclick = () => {
    measuring = !measuring
    measure()
    mapOptions()
    refresh()
  }
  $('fluxNoise').onchange = () => {
    measure()
    refresh()
  }
  $('samples').onclick = () => {
    const csv = photometer.csv(crossing.fit)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = 'orrery-observations.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  function mode(value) {
    pause()
    transit = value
    playLabel(false)
    pressed('transitMode', value)
    pressed('systemMode', !value)
    map.setAttribute(
      'aria-label',
      value
        ? 'Stellar passage. Left and right select planets. Space toggles playback.'
        : 'Interactive orrery. Drag to change perspective, scroll to zoom or use arrow keys to select a planet.',
    )
    $('mapOptions').hidden = $('timeRate').hidden = value
    $('lightPanel').hidden = $('nextPass').hidden = $('eventLabel').hidden = !value
    root.classList.toggle('observing', value)
    $('clockMode').textContent = value ? 'Offset' : 'Day'
    if (value) {
      crossing = plot.passage(current())
      measure()
      t = 0.5
      $('eventLabel').textContent = crossing.transits
        ? 'Inferior conjunction · Day ' + fmt(crossing.mid, 3)
        : 'No transit · the planet misses the stellar disk'
      $('nextPass').disabled = crossing.mid + cycle > 1e6
    }
    mapOptions()
    readouts()
    refresh()
  }
  function list() {
    const rows = $('worldRows')
    rows.replaceChildren()
    $('worldCount').textContent = 'Planets · ' + project.planets.length
    if (editable) $('addPlanet').disabled = project.planets.length >= 8
    for (const [i, p] of project.planets.entries()) {
      const b = document.createElement('button')
      b.setAttribute('aria-label', 'Select ' + p.name)
      b.innerHTML =
        '<canvas width="124" height="80" aria-hidden="true"></canvas><span></span><small></small>' +
        icon('right')
      b.querySelector('span').textContent = p.name
      b.querySelector('small').textContent = fmt(p.axis, 3) + ' AU'
      b.title = 'Semi-major axis ' + fmt(p.axis, 3) + ' AU'
      art.planet(b.firstChild.getContext('2d'), 62, 40, 31, p, -2.55)
      b.onclick = () => choose(i)
      rows.append(b)
    }
  }
  function choose(i, persist = true) {
    pause()
    project = { ...current(), selected: i }
    selected = project.planets[i]
    cycle = dynamics.period(project, selected)
    origin = clamp(Math.floor(day / cycle) * cycle, -1e6, 1e6)
    for (const [n, b] of [...$('worldRows').children].entries())
      b.setAttribute('aria-pressed', String(n === i))
    $('bodyName').textContent = selected.name
    $('bodyKind').textContent = cap(selected.biome) + ' world' + (selected.rings ? ' · Ringed' : '')
    const card = $('bodyIcon').getContext('2d')
    card.clearRect(0, 0, 760, 326)
    art.planet(card, 380, 175, 129, selected, -2.52)
    mode(transit)
    if (persist) save()
  }
  function load(data) {
    pause()
    active = true
    project = data
    day = project.day
    if (project.seed !== root.dataset.seed) {
      cam = home()
      root.dataset.seed = project.seed
      transit = false
    }
    $('systemTitle').textContent = project.seed
    $('systemSubtitle').textContent =
      { gold: 'Golden', white: 'White', blue: 'Blue', red: 'Red' }[project.star] +
      ' star · ' +
      fmt(project.mass, 3) +
      ' M☉ · ' +
      project.planets.length +
      ' planets'
    list()
    choose(project.selected, false)
  }
  function playLabel(running) {
    const label = (running ? 'Pause' : 'Play') + (transit ? ' transit' : ' simulation')
    $('systemPlay').innerHTML = icon(running ? 'pause' : 'play')
    $('systemPlay').setAttribute('aria-label', label)
    $('systemPlay').title = label
  }
  function pause() {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
      save()
    }
    playLabel(false)
  }
  function seek(value) {
    if (transit) t = value
    else day = clamp(origin + cycle * value, -1e6, 1e6)
    refresh()
  }
  function run(now) {
    const elapsed = Math.min(0.12, (now - then) / 1000)
    then = now
    if (transit) {
      t = Math.min(1, t + elapsed / 9)
      if (t >= 1) pause()
    } else {
      day = Math.min(1e6, day + elapsed * $('timeRate').value)
      if (day - origin >= cycle) origin += Math.floor((day - origin) / cycle) * cycle
      if (day >= 1e6) pause()
    }
    refresh()
    if (frame) frame = requestAnimationFrame(run)
  }
  function play() {
    if (frame) {
      pause()
      return
    }
    if (transit && (t === 0.5 || t >= 1)) t = 0
    if (!transit && day >= 1e6) {
      origin = day = 0
    }
    then = performance.now()
    frame = requestAnimationFrame(run)
    playLabel(true)
  }
  $('systemPlay').onclick = play
  $('rewindSystem').onclick = () => {
    pause()
    if (!transit) origin = 0
    seek(0)
    save()
  }
  $('timeTravel').oninput = (e) => {
    pause()
    seek(e.target.valueAsNumber)
  }
  $('timeTravel').onchange = save
  $('nextPass').onclick = () => {
    pause()
    day = clamp(crossing.mid + cycle * 0.5, -1e6, 1e6)
    origin = clamp(Math.floor(day / cycle) * cycle, -1e6, 1e6)
    mode(true)
    save()
  }
  $('systemMode').onclick = () => mode(false)
  $('transitMode').onclick = () => mode(true)
  if (editable) {
    $('starSettings').onclick = () => action('star')
    $('editWorld').onclick = () => action('planet')
    $('addPlanet').onclick = () => action('new')
    $('visitPlanet').onclick = () => {
      pause()
      drivers.visit(selected)
    }
  }
  function zoom(factor) {
    cam.zoom = clamp(cam.zoom * factor, 0.45, 6)
    mapOptions()
    refresh()
  }
  $('skyPlus').onclick = () => zoom(1.25)
  $('skyMinus').onclick = () => zoom(0.8)
  $('skyZoom').onclick = () => zoom(1 / cam.zoom)
  $('skyHome').onclick = () => {
    cam = { ...home(), labels: cam.labels, lines: cam.lines, linear: cam.linear }
    mapOptions()
    refresh()
  }
  for (const [id, key] of [
    ['labelMode', 'labels'],
    ['pathMode', 'lines'],
    ['distanceMode', 'linear'],
  ]) {
    $(id).onclick = () => {
      cam[key] = !cam[key]
      mapOptions()
      refresh()
    }
  }
  const pointers = new Map()
  let moved
  const distance = () => {
    const [a, b] = pointers.values()
    return Math.max(3, Math.hypot(a.x - b.x, a.y - b.y))
  }
  map.onpointerdown = (e) => {
    if (transit || e.button !== 0) return
    moved = pointers.size > 0
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    map.setPointerCapture(e.pointerId)
  }
  map.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) return
    const prev = pointers.get(e.pointerId)
    const dx = e.clientX - prev.x,
      dy = e.clientY - prev.y
    if (!moved && Math.hypot(dx, dy) < 4) return
    moved = true
    const before = pointers.size === 2 ? distance() : null
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (before) zoom(distance() / before)
    else if (e.shiftKey || cam.zoom > 1.01) {
      cam.x = clamp(cam.x + dx / map.clientWidth, -2, 2)
      cam.y = clamp(cam.y + dy / map.clientHeight, -2, 2)
    } else {
      cam.angle += dx * 0.008
      cam.pitch = clamp(cam.pitch - dy * 0.005, 0.05, 2.85)
    }
    refresh()
  }
  map.onpointerup =
    map.onpointercancel =
    map.onlostpointercapture =
      (e) => {
        if (!pointers.delete(e.pointerId) || e.type !== 'pointerup' || moved || transit) return
        const box = map.getBoundingClientRect()
        const i = hit?.(e.clientX - box.left, e.clientY - box.top)
        if (i !== undefined) choose(i)
      }
  map.onwheel = (e) => {
    if (!transit) {
      e.preventDefault()
      zoom(Math.exp(-clamp(e.deltaY, -220, 220) * 0.002))
    }
  }
  map.onkeydown = (e) => {
    if (!project) return
    const n = project.planets.length
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      choose((project.selected + n + (e.key === 'ArrowLeft' ? -1 : 1)) % n)
    else if (e.key === ' ') play()
    else if (e.key === '+' || e.key === '=') zoom(1.25)
    else if (e.key === '-') zoom(0.8)
    else return
    e.preventDefault()
  }
  function scrub(e) {
    const b = chart.getBoundingClientRect()
    seek(clamp((e.clientX - b.left - 49) / (b.width - 61), 0, 1))
  }
  chart.onpointerdown = (e) => {
    pause()
    chart.setPointerCapture(e.pointerId)
    scrub(e)
  }
  chart.onpointermove = (e) => {
    if (chart.hasPointerCapture(e.pointerId)) scrub(e)
  }
  const observer = new ResizeObserver(refresh)
  observer.observe(map)
  observer.observe(chart)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  function render(ctx, width, height, progress = null) {
    const k = width / 1440
    ctx.save()
    ctx.scale(k, k)
    const h = height / k
    if (transit) {
      const phase = progress ?? t
      plot.observe(ctx, 1440, h - 196, project, crossing, phase)
      ctx.fillStyle = '#141521'
      ctx.fillRect(0, h - 196, 1440, 196)
      ctx.save()
      ctx.translate(30, h - 160)
      plot.graph(ctx, 1380, 140, crossing, phase)
      ctx.restore()
      ctx.fillStyle = '#d4c5ff'
      ctx.font = '500 17px system-ui'
      ctx.fillText(
        'Flux change in ppm   /   Hours from closest approach' +
          (crossing.fit ? '   /   Synthetic data · ' + crossing.fit.noise + ' ppm noise' : ''),
        76,
        h - 167,
      )
    } else plot.draw(ctx, 1440, h, project, day + (progress || 0) * cycle, cam)
    ctx.fillStyle = '#f9f8ff'
    ctx.font = '650 30px system-ui'
    ctx.fillText(project.seed, 36, 50, 620)
    ctx.fillStyle = '#ddddee'
    ctx.font = '500 17px system-ui'
    const title = transit
      ? 'Transit · ' + selected.name + ' · Day ' + fmt(crossing.mid, 3)
      : 'Day ' +
        fmt(day + (progress || 0) * cycle) +
        ' · ' +
        (cam.linear ? 'Linear distances' : 'Compressed distances') +
        ' · Enlarged bodies'
    ctx.fillText(title, 36, 79)
    ctx.restore()
  }
  return {
    load,
    current,
    pause,
    render,
    isTransit: () => transit,
    hide() {
      pause()
      pointers.clear()
      active = false
    },
    show() {
      active = true
      refresh()
    },
  }
}
