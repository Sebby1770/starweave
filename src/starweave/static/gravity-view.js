// A run has two independent selections. The target receives the change,
// while tracking another planet reads the same cached trajectories.
export function createGravity(workspace) {
  const { drivers, root, db, modal, message, dialog, onSelect } = workspace
  const $ = drivers.gravityPanel(root, drivers.icon)
  const data = drivers.gravityData(db, drivers.resonanceModel)
  const stage = drivers.createGravityStage($('Sky'), { onSelect: track })
  const details = root.querySelector('.vySide')
  const audio = drivers.createResonanceAudio()
  let tones,
    sound = false,
    audioRequest = 0
  function setSound(on) {
    sound = on
    if (!on) audio.stop()
    $('Sound').innerHTML = drivers.icon(on ? 'volume' : 'silent')
    $('Sound').title = on ? 'Turn sound off' : 'Play the experimental orbits as bells'
    pressed('Sound', on)
  }
  $('Sound').onclick = async () => {
    const token = ++audioRequest
    if (sound) return setSound(false)
    const ready = await audio.enable()
    if (!active || audioRequest !== token) return
    if (!ready) {
      modal('Sound unavailable')
      message('This browser could not start live audio. You can still save a stereo WAV file.')
      return
    }
    // An escaping planet may already be past its only crossing.
    if (!tones.beats(cursor * result.dt, Infinity).length) seek(0)
    setSound(true)
    if (frame) syncSound()
    else $('Play').click()
  }
  const examples = [
    ['TRAPPIST-1 e', 'A small push', 3, 1, 32, 3],
    ['TRAPPIST-1 c', 'Tug on a neighbor', 0, 30, 64, 0],
    ['HD 82943 b', 'Two giants', 0, 5, 32, 0],
    ['Kepler-36 b', 'Close encounter', 0, 40, 32, 1],
    ['51 Peg b', 'An open orbit', 44, 1, 6, 0],
  ]
  examples.forEach(([name, title], i) => {
    if (db.byName.has(name)) $('Example').add(new Option(title + ' · ' + name, i))
  })
  const defaultSettings = { massFactor: 1, kick: 3, laps: 32 }
  const fmt = (x, digits = 4) =>
    x === 0
      ? '0'
      : Math.abs(x) < 0.00001 || Math.abs(x) >= 1e10
        ? x.toExponential(2)
        : x.toLocaleString('en-US', { maximumSignificantDigits: digits })
  const km = (x) => (x >= 1e6 ? fmt(x / 1e6) + 'M km' : fmt(x) + ' km')
  const day = (t) => 'Day ' + fmt(t, 5)
  const pressed = (id, v) => $(id).setAttribute('aria-pressed', String(v))
  const set = (id, value) => ($(id).textContent = value)
  const limit = (n, min, max) => Math.max(min, Math.min(max, n))
  const number = (params, k, min, max, fallback) => {
    const raw = params.get(k),
      n = Number(raw)
    return raw?.trim() && n >= min && n <= max ? n : fallback
  }
  const camera = () => ({
    zoom: 1,
    tilt: root.querySelector('#vyStage').clientWidth < 650 ? 42 : 60,
    angle: 0,
    ghost: true,
    labels: true,
  })
  let active = false,
    input,
    result,
    diagnostics,
    focus = 0,
    cursor = 0,
    options,
    frame = 0,
    last,
    pending,
    running,
    loading,
    selectedName,
    generation = 0
  const sample = () => Math.round(cursor)
  const currentMetric = () => $('Metric').value
  const view = () => ({ ...options, focus })
  function playLabel() {
    const playing = !!frame
    $('Play').innerHTML = drivers.icon(playing ? 'pause' : 'play') + (playing ? 'Pause' : 'Play')
  }
  function pause() {
    audioRequest++
    audio.stop()
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    cursor = sample()
    playLabel()
    paint()
  }
  function suspend() {
    pause()
    generation++
    loading?.()
    loading = null
    if (running) {
      running()
      running = null
      selectedName = null
    }
    active = false
    setSound(false)
  }
  function paint() {
    if (!active || !result) return
    const i = sample(),
      metric = currentMetric(),
      v = diagnostics.series[metric]
    stage.draw(input, result, cursor, view())
    $('Seek').value = i
    const time = day(cursor * result.dt)
    set('Time', time)
    $('Seek').setAttribute('aria-valuetext', time)
    const value = (x) => fmt(x, 5) + ' ' + v.unit
    const delta = v.experiment[i] - v.baseline[i]
    set('Test', 'Experiment  ' + value(v.experiment[i]))
    $('Reference').hidden = $('Delta').hidden = metric === 'gap' || !options.ghost
    set('Reference', 'Baseline  ' + value(v.baseline[i]))
    set('Delta', 'Δ  ' + (delta > 0 ? '+' : '') + value(delta))
    set('Gap', km(diagnostics.series.gap.experiment[i]))
    set('Zoom', fmt(options.zoom, 3) + '×')
    pressed('Tilt', !options.tilt)
    pressed('Ghost', options.ghost)
    pressed('Labels', options.labels)
  }
  function draw() {
    if (!active || !result) return
    const metric = currentMetric(),
      series = diagnostics.series[metric]
    const bounds = drivers.gravityPlot($('Plot'), result, series, metric, options.ghost)
    if (bounds) {
      const bound = (x) =>
        x !== 0 && (Math.abs(x) >= 1e6 || Math.abs(x) < 0.01) ? x.toExponential(2) : fmt(x)
      set('Min', bound(bounds.low))
      set('Max', bound(bounds.high))
      $('Plot').setAttribute(
        'aria-label',
        $('Metric').selectedOptions[0].text +
          ' from ' +
          fmt(bounds.low, 6) +
          ' to ' +
          fmt(bounds.high, 6) +
          ' ' +
          series.unit,
      )
    }
    paint()
  }
  function syncSound() {
    if (sound)
      audio.sync(
        tones,
        cursor * result.dt,
        result.dt * 32 * Number($('Speed').value),
        tones.indices,
      )
  }
  function tick(now) {
    cursor = Math.min(
      result.count - 1,
      cursor + (limit(now - last, 0, 150) / 1000) * 32 * Number($('Speed').value),
    )
    last = now
    syncSound()
    paint()
    if (cursor >= result.count - 1) pause()
    else frame = requestAnimationFrame(tick)
  }
  $('Play').onclick = () => {
    if (frame) return pause()
    if (!result || result.count < 2) return
    if (cursor >= result.count - 1) cursor = 0
    syncSound()
    last = performance.now()
    frame = requestAnimationFrame(tick)
    playLabel()
  }
  function seek(i) {
    pause()
    cursor = limit(i, 0, result.count - 1)
    paint()
  }
  $('Start').onclick = () => seek(0)
  $('Seek').oninput = () => seek(Number($('Seek').value))
  $('Metric').onchange = draw
  function targetOptions(control, bodies, index) {
    control.replaceChildren(...bodies.map((b, i) => new Option(b.name, i)))
    if (index === -1) {
      const placeholder = new Option(bodies.length ? 'Choose a sibling' : 'Unavailable', '-1')
      placeholder.disabled = true
      control.add(placeholder, 0)
    }
    control.value = index
  }
  function controls() {
    const body = input.bodies[input.target]
    $('Mass').value = input.massFactor
    $('Kick').value = input.kick
    $('MassRange').value = Math.log10(input.massFactor) * 100
    $('KickRange').value = input.kick
    const lengths = [...new Set([1, 4, 6, 8, 16, 32, 64, 128, 160, input.laps])].sort(
      (a, b) => a - b,
    )
    $('Laps').replaceChildren(
      ...lengths.map(
        (n) =>
          new Option(
            n + ' orbit' + (n === 1 ? '' : 's') + ' · ' + fmt(n * input.bodies[0].period) + ' d',
            n,
          ),
      ),
    )
    $('Laps').value = input.laps
    set('Name', input.host)
    set(
      'Summary',
      body.label +
        '  ·  ' +
        fmt(input.massFactor) +
        '× mass  ·  ' +
        (input.kick > 0 ? '+' : '') +
        fmt(input.kick) +
        '% speed',
    )
    set(
      'System',
      input.bodies.length +
        ' planet' +
        (input.bodies.length === 1 ? '' : 's') +
        ' · ' +
        fmt(input.starMass) +
        ' M☉',
    )
    const source =
      body.provenance === 'Mass'
        ? 'catalog'
        : body.provenance === 'Msini'
          ? 'minimum'
          : body.provenance === 'M-R relationship'
            ? 'estimated'
            : 'derived'
    $('Mass').title = body.name + ' · ' + source + ' mass'
    preview()
  }
  function preview() {
    const body = input.bodies[input.target]
    const source =
      body.provenance === 'Mass' ? '' : body.provenance === 'Msini' ? ' · minimum' : ' · estimated'
    const before =
      (((2 *
        Math.PI *
        Math.cbrt((input.starMass + body.mass / 332946) * (body.period / 365.25) ** 2)) /
        body.period) *
        149597870.7) /
      86400
    set(
      'MassNote',
      fmt(body.mass) + ' → ' + fmt(body.mass * Number($('Mass').value)) + ' M⊕' + source,
    )
    set(
      'KickNote',
      fmt(before) + ' → ' + fmt(before * (1 + Number($('Kick').value) / 100)) + ' km/s',
    )
    for (const id of ['MassRange', 'KickRange']) {
      const el = $(id)
      el.style.setProperty('--amount', (100 * (el.value - el.min)) / (el.max - el.min) + '%')
    }
    $('MassRange').setAttribute('aria-valuetext', $('Mass').value + ' times')
  }
  function jump(id, title, value, i) {
    const el = $(id)
    el.querySelector('small').textContent = title
    el.querySelector('strong').textContent = value
    el.querySelector('span').textContent = day(i * result.dt)
    el.onclick = () => seek(i)
  }
  function track(i) {
    if (!result || !input.bodies[i]) return
    focus = i
    $('Focus').value = i
    diagnostics = data.traces(input, result, i)
    const { series, peak, near, maxEnergy, maxAngular } = diagnostics
    jump('Peak', 'Largest gap', km(series.gap.experiment[peak]), peak)
    $('Near').hidden = !near
    if (near)
      jump('Near', 'Closest to ' + input.bodies[near.index].label, km(near.distance), near.sample)
    set('Energy', maxEnergy.toExponential(2))
    set('Angular', maxAngular.toExponential(2))
    set('Steps', result.stepsPerLap)
    draw()
  }
  $('Focus').onchange = () => track(Number($('Focus').value))
  function busy(value) {
    root.querySelector('#vyGravityView').setAttribute('aria-busy', String(value))
    $('Loading').hidden = !value
    $('Sweep').disabled = value || !result
  }
  function complete(out, state) {
    running = null
    busy(false)
    if (out.error) {
      $('Empty').hidden = false
      set('Empty', out.error)
      return
    }
    result = out.result
    tones = data.tones(input, result)
    $('Sound').disabled = !tones.count
    setSound(sound && !!tones.count)
    if (!tones.count) $('Sound').title = 'No crossings in this interval'
    $('Sweep').disabled = false
    const end = result.count - 1,
      time = end * result.dt
    cursor = limit(state.sample ?? Math.min(155, Math.floor(end * 0.45)), 0, end)
    $('Play').disabled = $('Seek').disabled = $('Start').disabled = !end
    $('Seek').max = end
    playLabel()
    set('End', 'of ' + fmt(time, 5) + ' d')
    $('Ticks').replaceChildren(
      ...[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const span = document.createElement('span')
        span.textContent = fmt(time * f) + ' d'
        return span
      }),
    )
    $('Results').hidden = $('Deck').hidden = $('Overlay').hidden = $('Sky').hidden = false
    $('Stop').hidden = !result.stop
    if (result.stop)
      set(
        'Stop',
        result.stop.reason + ' Showing complete samples through day ' + fmt(time, 6) + '.',
      )
    targetOptions($('Focus'), input.bodies, input.target)
    track(input.bodies[state.focus] ? state.focus : input.target)
  }
  function run(newInput, state = {}) {
    pause()
    generation++
    loading?.()
    loading = null
    running?.()
    input = newInput
    result = null
    options = state.options ?? camera()
    $('Metric').value = state.metric ?? 'radius'
    $('Empty').hidden = true
    $('Results').hidden = $('Deck').hidden = $('Overlay').hidden = $('Sky').hidden = true
    const available = input?.starMass && input.target >= 0
    $('Target').disabled = !input?.starMass || !input.bodies.length
    $('Controls').hidden = $('Reset').hidden = !available
    $('Unavailable').hidden = !!available
    targetOptions($('Target'), input?.bodies ?? [], input?.target ?? -1)
    set(
      'Notice',
      input?.skipped.length ? 'Missing a mass or period · ' + input.skipped.join(', ') : '',
    )
    if (!available) {
      busy(false)
      running = null
      const note = !input
        ? 'Choose a planet to start.'
        : !input.starMass
          ? 'The star has no catalog mass.'
          : selectedName + ' needs a planet mass and an orbital period.'
      set('Unavailable', note)
      set('Empty', note + ' Choose an experiment or find another planet.')
      $('Empty').hidden = false
      return
    }
    controls()
    busy(true)
    if (state.out) return complete(state.out, state)
    running = drivers.runGravity(drivers.simulateGravity, input, (out) => complete(out, state))
  }
  function change() {
    const settings = {
      kick: $('Kick').valueAsNumber,
      massFactor: $('Mass').valueAsNumber,
      laps: Number($('Laps').value),
    }
    if (!data.valid(settings)) {
      controls()
      return
    }
    run({ ...input, ...settings }, { sample: sample(), focus, options, metric: currentMetric() })
  }
  for (const name of ['Mass', 'Kick']) {
    $(name + 'Range').oninput = () => {
      pause()
      const n = Number($(name + 'Range').value)
      $(name).value = name === 'Mass' ? Number((10 ** (n / 100)).toPrecision(4)) : n
      preview()
    }
    $(name + 'Range').onchange = change
    $(name).onkeydown = (event) => {
      if (event.key === 'Enter') $(name).blur()
    }
    $(name).onchange = () => {
      if (!$(name).checkValidity()) $(name).reportValidity()
      change()
    }
  }
  $('Laps').onchange = change
  $('Reset').onclick = () => {
    $('Mass').value = 1
    $('Kick').value = 0
    change()
  }
  function choose(planet, state) {
    pending = state
    onSelect(planet)
  }
  $('Target').onchange = () =>
    choose(db.byName.get(input.bodies[Number($('Target').value)].name), {
      settings: { kick: input.kick, massFactor: input.massFactor, laps: input.laps },
      metric: currentMetric(),
    })
  $('Example').onchange = () => {
    if ($('Example').value === '') return
    const [name, , kick, massFactor, laps, index] = examples[Number($('Example').value)]
    $('Example').value = ''
    choose(db.byName.get(name), {
      settings: { kick, massFactor, laps },
      focus: index,
      metric: index !== data.catalog(db.byName.get(name)).target ? 'gap' : 'radius',
    })
  }
  function display(show, planet) {
    $('Menu').hidden = $('Side').hidden = !show
    details.hidden = show
    if (!show) {
      $('Deck').hidden = true
      if (active) suspend()
      return
    }
    active = true
    if (planet?.name !== selectedName || pending || !input) {
      const state = pending ?? {}
      pending = null
      selectedName = planet?.name
      const base = planet && data.catalog(planet)
      run(base ? { ...base, ...(state.settings ?? defaultSettings) } : null, state)
    } else {
      $('Deck').hidden = !result
      draw()
    }
  }
  function guide() {
    modal('How Gravity works')
    message(
      'Turn on the speaker to play a bell whenever an experimental orbit crosses the positive x axis in the original plane. Pitch identifies the planet. Turning the camera leaves the music unchanged.',
    )
    message(
      'Change the mass or initial tangential speed of one planet. Both runs start at the same positions. The dashed baseline keeps the original masses and speeds. The solid experiment changes just the selected planet.',
    )
    message(
      'Track any planet to measure its response. Drag or use arrow keys on the sky to turn the camera. Scrub the graph or jump to a saved extreme. At 1× the recording advances by one initial inner orbit per second.',
    )
    message(
      'Orbital distance and speed are measured relative to the star. Path separation compares the tracked planet in the two runs, after centering each star. Closest approach uses sampled distances to the other planets. Stellar speed measures motion around the center of mass.',
    )
    message(
      'The solver integrates pairwise Newtonian gravity. Energy and angular momentum drift show the largest fractional changes in either run. A close encounter can stop integration early. Low drift alone cannot establish orbital stability.',
    )
    message(
      'Masses and periods come from the NASA Exoplanet Archive snapshot. Initial angles, orbital plane and circular starting speeds are illustrative. This model cannot predict an actual encounter.',
    )
    if (input)
      for (const b of input.bodies)
        message(
          b.name +
            ' · ' +
            fmt(b.mass) +
            ' M⊕ · ' +
            fmt(b.period, 6) +
            ' days · ' +
            (b.provenance || 'Unknown mass source'),
        )
  }
  $('Sweep').onclick = () => {
    if (!result) return
    drivers.gravitySweep({
      ...workspace,
      input,
      focus,
      data,
      apply: (next) => {
        run(
          { ...input, ...next },
          { focus, sample: next.laps * 32, metric: 'gap', options: { ...options, zoom: 1 } },
        )
      },
    })
  }
  $('Help').onclick = $('Method').onclick = guide
  function zoom(factor) {
    options.zoom = limit(options.zoom * factor, 0.25, 12)
    paint()
  }
  $('In').onclick = () => zoom(1.25)
  $('Out').onclick = () => zoom(0.8)
  $('Center').onclick = () => {
    Object.assign(options, { zoom: 1, angle: 0, tilt: camera().tilt })
    paint()
  }
  $('Labels').onclick = () => {
    options.labels = !options.labels
    paint()
  }
  $('Ghost').onclick = () => {
    options.ghost = !options.ghost
    draw()
  }
  $('Tilt').onclick = () => {
    options.tilt = options.tilt ? 0 : camera().tilt
    paint()
  }
  const sky = $('Sky')
  sky.onkeydown = (e) => {
    if (!result) return
    const keys = {
      ArrowLeft: () => (options.angle -= 8),
      ArrowRight: () => (options.angle += 8),
      ArrowUp: () => (options.tilt = limit(options.tilt + 5, 0, 76)),
      ArrowDown: () => (options.tilt = limit(options.tilt - 5, 0, 76)),
      '+': () => zoom(1.25),
      '=': () => zoom(1.25),
      '-': () => zoom(0.8),
      ' ': () => $('Play').click(),
      Home: () => $('Center').click(),
    }
    if (!Object.hasOwn(keys, e.key)) return
    e.preventDefault()
    keys[e.key]()
    paint()
  }
  let drag
  sky.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    sky.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, angle: options.angle, tilt: options.tilt }
  }
  sky.onpointermove = (e) => {
    if (!drag || !e.isPrimary || !result) return
    options.angle = drag.angle + (e.clientX - drag.x) * 0.4
    options.tilt = limit(drag.tilt - (e.clientY - drag.y) * 0.24, 0, 76)
    paint()
  }
  sky.onlostpointercapture = () => (drag = null)
  sky.onwheel = (e) => {
    if (!result || e.ctrlKey) return
    e.preventDefault()
    zoom(Math.exp(-limit(e.deltaY, -150, 150) * 0.002))
  }
  function share(params) {
    if (!input || !result) return
    const { massFactor, kick, laps } = input
    const { zoom, tilt, angle, ghost, labels } = options
    const entries = {
      massFactor,
      kick,
      laps,
      focus,
      sample: sample(),
      chart: currentMetric(),
      zoom,
      tilt,
      angle: angle % 360,
      ghost: +ghost,
      labels: +labels,
      rate: $('Speed').value,
    }
    for (const [k, v] of Object.entries(entries)) params.set(k, v)
  }
  function restore(params) {
    setSound(false)
    const get = (k, a, b, d) => number(params, k, a, b, d)
    const chart = params.get('chart'),
      rate = params.get('rate')
    const metric = Array.from($('Metric').options).some((o) => o.value === chart) ? chart : 'radius'
    $('Speed').value = Array.from($('Speed').options).some((o) => o.value === rate) ? rate : '1'
    pending = {
      settings: {
        massFactor: get('massFactor', 0.1, 100, 1),
        kick: get('kick', -30, 50, 3),
        laps: Math.round(get('laps', 1, 160, 32)),
      },
      focus: get('focus', 0, 7, -1),
      sample: params.has('sample') ? Math.round(get('sample', 0, 5120, 0)) : undefined,
      metric,
      options: {
        zoom: get('zoom', 0.25, 12, 1),
        tilt: get('tilt', 0, 76, camera().tilt),
        angle: get('angle', -360, 360, 0),
        ghost: params.get('ghost') !== '0',
        labels: params.get('labels') !== '0',
      },
    }
  }
  $('Load').onclick = () => {
    pause()
    $('File').click()
  }
  $('File').onchange = async () => {
    const file = $('File').files[0]
    $('File').value = ''
    if (!file) return
    const ticket = ++generation
    loading?.()
    function problem(note) {
      if (ticket !== generation || !active) return
      modal('Snapshot unavailable')
      message(note)
    }
    try {
      if (file.size > 65536) throw new Error('Choose a Gravity JSON file up to 64 KiB.')
      const report = JSON.parse(await file.text())
      if (ticket !== generation || !active) return
      const { planet, input: check } = data.read(report)
      loading = drivers.runGravity(drivers.simulateGravity, check, (out) => {
        loading = null
        if (ticket !== generation || !active) return
        if (out.error || !data.matches(check, out.result, report))
          return problem(
            'The saved positions or velocities disagree with a fresh simulation. Your current experiment is unchanged.',
          )
        const { kick, massFactor, laps } = check
        choose(planet, { settings: { kick, massFactor, laps }, sample: report.sample, out })
      })
    } catch (e) {
      problem(e instanceof SyntaxError ? 'Choose a valid Gravity JSON file.' : e.message)
    }
  }
  function exports() {
    if (!result)
      return message('Choose a planet with a completed simulation to export its trajectory.')
    drivers.gravityExport({
      ...workspace,
      audio,
      tones,
      input,
      result,
      diagnostics,
      focus,
      sample: sample(),
      options: view(),
      data,
    })
  }
  setSound(false)
  new ResizeObserver(draw).observe($('Plot'))
  window.addEventListener('pagehide', pause)
  return { display, restore, draw, pause, suspend, share, exports, guide }
}
