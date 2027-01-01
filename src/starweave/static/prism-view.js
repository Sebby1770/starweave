const middle = (w) => (w[2] + w[3]) / 2
const fixed = (x) =>
  Number(x.toPrecision(6)).toLocaleString('en-US', { maximumSignificantDigits: 6 })
const signed = (x) => (x > 0 ? '+' : '') + x.toLocaleString('en-US', { maximumFractionDigits: 1 })
const same = (a, b) => a.join() === b.join()
const label = (s) => s.planet + ' · ' + s.instrument
export function createPrism(workspace) {
  const { drivers, root, visitHost, action, content, dialog, modal, message, save } = workspace
  const { prismEngine: engine, icon, spectra } = drivers
  const $ = drivers.prismPanel(icon)
  const text = (id, s) => ($(id).textContent = s)
  const press = (id, v) => $(id).setAttribute('aria-pressed', String(v))
  const audio = drivers.dopplerAudio(),
    plot = drivers.prismPlot(engine)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let model,
    index = 0,
    mode = 'Full',
    active = false,
    sound = false,
    playing = 0,
    start,
    elapsed = 0,
    resume = false,
    inverse,
    dragging = false
  const dialogs = drivers.prismDialogs(workspace, {
    choose,
    seek: (i) => {
      if (i < model.first || i > model.last) setMode('Full', bin(i)[0])
      else seek(i)
    },
    label,
    signed,
    fixed,
  })
  let readRequest = 0
  const view = document.getElementById('vyPrismView')
  const bin = (i) => model.source.rows[i]
  function frame(m, i, t) {
    const [wavelength, depth, uncertainty] = m.source.rows[i]
    const strength = m.strength(depth)
    return {
      wavelength,
      depth,
      uncertainty,
      strength,
      index: i,
      planet: m.source.planet,
      time: t,
      velocity: 2 - 4 * strength,
      x: (2 * (wavelength - m.a)) / (m.b - m.a) - 1,
    }
  }
  function frameAt(m, t) {
    return frame(m, engine.nearest(m.source.rows, m.a + ((m.b - m.a) * t) / 16), t)
  }
  function size(canvas) {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr)
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr)
    return dpr
  }
  function paint() {
    if (!active || !model || root.hidden) return
    const f = frame(model, index, elapsed)
    const art = $('Art'),
      dpr = size(art)
    const ctx = art.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drivers.drawLimb(ctx, art.width / dpr, art.height / dpr, { ...f, reduced: reduced.matches })
    inverse = plot($('Plot'), model, f, size($('Plot')))
    const wave = f.wavelength.toFixed(4) + ' µm'
    const depth = fixed(f.depth) + ' ± ' + fixed(f.uncertainty) + ' ppm'
    text('Wave', wave)
    text('Depth', depth)
    text('Sample', index + 1 + ' / ' + model.source.rows.length)
    $('Plot').setAttribute('aria-valuenow', index + 1)
    $('Plot').setAttribute('aria-valuetext', wave + ' · ' + depth)
    if (playing && sound) audio.sync(f.velocity, f.x)
  }
  function playLabel() {
    $('Play').innerHTML =
      icon(playing ? 'pause' : 'play') + (playing ? 'Pause' : resume ? 'Resume' : 'Scan')
  }
  function pause() {
    if (!playing && $('Play').textContent === 'Scan') return
    cancelAnimationFrame(playing)
    playing = 0
    audio.stop()
    playLabel()
  }
  function seek(i) {
    resume = false
    pause()
    index = Math.min(model.last, Math.max(model.first, i))
    elapsed = (16 * (bin(index)[0] - model.a)) / (model.b - model.a)
    paint()
  }
  function tick(now) {
    if (!active || root.hidden) return pause()
    elapsed = (now - start) / 1000
    if (elapsed >= 16) return seek(model.last)
    index = frameAt(model, elapsed).index
    paint()
    playing = requestAnimationFrame(tick)
  }
  function play() {
    if (playing) {
      resume = true
      return pause()
    }
    if (!resume) elapsed = 0
    resume = false
    if (index === model.last || elapsed >= 15.99) elapsed = 0
    start = performance.now() - 1000 * elapsed
    playing = requestAnimationFrame(tick)
    playLabel()
  }
  $('Play').onclick = play
  let soundRequest = 0
  $('Sound').onclick = async () => {
    const id = ++soundRequest
    const next = !sound
    if (next && !(await audio.enable())) {
      if (id === soundRequest && active) {
        modal('Sound unavailable')
        message('This browser could not start stereo playback. You can still export a WAV.')
      }
      return
    }
    if (id !== soundRequest || !active || dialog.open || root.hidden) return
    sound = next
    press('Sound', sound)
    $('Sound').innerHTML = icon(sound ? 'volume' : 'silent')
    if (!sound) audio.stop()
    else if (!playing) play()
  }
  function point(e) {
    if (!inverse || !model) return
    const x = inverse(e.clientX - $('Plot').getBoundingClientRect().left)
    const i = engine.nearest(model.source.rows, x)
    if (i !== index || playing) seek(i)
  }
  $('Plot').onpointerdown = (e) => {
    dragging = true
    $('Plot').setPointerCapture(e.pointerId)
    point(e)
  }
  $('Plot').onlostpointercapture = () => {
    dragging = false
  }
  $('Plot').onpointermove = (e) => {
    if (dragging || (e.pointerType === 'mouse' && !playing)) point(e)
  }
  $('Plot').onkeydown = (e) => {
    const map = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowDown: index - 1,
      Home: model.first,
      End: model.last,
      PageDown: index - 10,
      PageUp: index + 10,
    }
    if (Object.hasOwn(map, e.key)) {
      e.preventDefault()
      seek(map[e.key])
    }
  }
  function presets(s) {
    return engine.bands.filter((b) => engine.supported(s, b[2]))
  }
  function options() {
    $('Target').replaceChildren(...spectra.map((s) => new Option(label(s), s.id)))
  }
  options()
  function choose(source, settings = {}) {
    readRequest++
    pause()
    const list = presets(source)
    const w = settings.windows ?? list[0]?.[2] ?? engine.split(source.rows)
    const baseline = settings.baseline ?? 'linear'
    const report = engine.analyze(source, w, baseline)
    const depths = source.rows.map((r) => r[1])
    const lo = Math.min(...depths),
      hi = Math.max(...depths)
    const strength = (y) => (hi > lo ? (y - lo) / (hi - lo) : 0.5)
    const peer = spectra.find(
      (s) => s !== source && s.planet === source.planet && engine.supported(s, w),
    )
    model = { source, report, strength, peer }
    const entry = list.find((b) => same(b[2], w))
    $('Target').value = source.id
    text('Name', source.planet)
    text('Mission', source.id === 'local' ? 'Local spectrum' : 'JWST  /  ' + source.instrument)
    $('Map').hidden = source.id === 'local' || !workspace.db.byName.has(source.planet)
    $('Bands').replaceChildren()
    if (!entry) list.push(['λ', 'Custom band', w])
    for (const [formula, name, windows] of list) {
      const button = action(
        '',
        () => {
          const focused = document.activeElement === button
          choose(source, { windows, baseline, mode })
          if (focused)
            $('Bands').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true })
        },
        null,
        'prChoice',
      )
      button.setAttribute('aria-pressed', String(same(w, windows)))
      button.innerHTML = '<b></b><span></span><small></small>'
      button.firstChild.textContent = formula
      button.children[1].textContent = name
      button.lastChild.textContent = middle(windows).toFixed(2) + ' µm'
      $('Bands').append(button)
    }
    const { counts, excess, error } = report.result
    text('Title', 'EXCESS DEPTH  /  ' + fixed(w[2]) + ' – ' + fixed(w[3]) + ' µm')
    text('Value', signed(excess))
    text('Error', ' ± ' + fixed(+error.toPrecision(3)) + ' ppm')
    text(
      'Explain',
      Math.abs(excess) < 2 * error
        ? 'The band is within two formal errors of the nearby continuum.'
        : 'The transit blocks ' +
            fixed(+Math.abs(excess / 10000).toPrecision(3)) +
            '% ' +
            (excess > 0 ? 'more' : 'less') +
            ' of the star’s light here than the continuum predicts.',
    )
    text('Breakdown', counts[1] + ' band bins  ·  ' + (counts[0] + counts[2]) + ' reference bins')
    text(
      'Credit',
      source.reference
        ? source.reference + '  ·  Source'
        : 'Local observations  ·  Private to this viewer',
    )
    $('Credit').disabled = source.id === 'local'
    press('Linear', baseline === 'linear')
    press('Flat', baseline === 'flat')
    $('Overlay').hidden = !peer
    $('Overlay').title = peer ? 'Compare with ' + peer.instrument : ''
    setMode(settings.mode, settings.wavelength ?? middle(w))
  }
  function setMode(next, x) {
    const { source, report, peer } = model
    const { windows: w, baseline } = report
    mode = next === 'Overlay' && peer ? 'Overlay' : next === 'Zoom' ? 'Zoom' : 'Full'
    for (const v of ['Full', 'Zoom', 'Overlay']) press(v, v === mode)
    const other =
      mode === 'Overlay' ? { source: peer, report: engine.analyze(peer, w, baseline) } : null
    const zoom = mode !== 'Full'
    const edge = (w[5] - w[0]) * 0.07
    const rows = source.rows
    const first = zoom ? rows.findIndex((r) => r[0] >= w[0] - edge) : 0
    let last = rows.length - 1
    if (zoom) while (rows[last][0] > w[5] + edge) last--
    model = { ...model, other, zoom, first, last, a: rows[first][0], b: rows[last][0] }
    $('Plot').setAttribute('aria-valuemin', first + 1)
    $('Plot').setAttribute('aria-valuemax', last + 1)
    $('Axis').innerHTML = (other ? 'Above continuum' : 'Transit depth') + ' <span>ppm</span>'
    $('Key').classList.toggle('prPair', !!other)
    text('Data', other ? source.instrument : 'Observed')
    text('Band', other ? peer.instrument : 'Band')
    text('Anchor', 'Continuum')
    seek(engine.nearest(rows, x >= model.a && x <= model.b ? x : middle(w)))
  }
  for (const v of ['Full', 'Zoom', 'Overlay']) $(v).onclick = () => setMode(v, bin(index)[0])
  function remeasure(update) {
    choose(model.source, { ...model.report, wavelength: bin(index)[0], mode, ...update })
  }
  for (const b of ['Linear', 'Flat']) $(b).onclick = () => remeasure({ baseline: b.toLowerCase() })
  $('Reset').onclick = () => choose(model.source)
  $('Edit').onclick = () =>
    dialogs.edit(model, (windows) =>
      remeasure({ windows, wavelength: middle(windows), mode: 'Zoom' }),
    )
  $('Compare').onclick = () => dialogs.compare(model)
  $('Noise').onclick = () => dialogs.noise(model)
  $('Rows').onclick = () => dialogs.table(model, index)
  $('Map').onclick = () => visitHost(model.source.planet)
  $('Credit').onclick = $('Guide').onclick = () => dialogs.guide(model)
  $('Target').onchange = () => {
    const s = spectra.find((s) => s.id === $('Target').value)
    choose(s, model && engine.supported(s, model.report.windows) ? { ...model.report, mode } : {})
  }
  $('Open').onclick = () => $('File').click()
  $('File').onchange = async () => {
    const file = $('File').files[0]
    if (!file) return
    const request = ++readRequest
    $('File').value = ''
    pause()
    try {
      if (file.size > 2 ** 21) throw Error('Choose a CSV or Prism report up to 2 MiB.')
      const input = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      const { source: s, report } = input.trimStart().startsWith('{')
        ? engine.replay(input, spectra)
        : { source: engine.parse(input) }
      if (request !== readRequest || !active || root.hidden) return
      if (s.id === 'local') {
        const old = spectra.findIndex((item) => item.id === 'local')
        if (old >= 0) spectra.splice(old, 1)
        spectra.push(s)
        options()
      }
      choose(s, report)
      display(true)
      if (report) {
        modal('Measurement reproduced')
        message(
          label(s) +
            ' · ' +
            signed(report.result.excess) +
            ' ± ' +
            fixed(+report.result.error.toPrecision(3)) +
            ' ppm. The saved contrast and its uncertainty match a fresh fit. Use the Python verifier for an independent calculation.',
        )
        content.append(action('View spectrum', () => dialog.close(), 'check', 'primary'))
      }
    } catch (e) {
      if (request === readRequest && active && !root.hidden) {
        modal('Cannot open spectrum')
        message(e.message)
      }
    }
  }
  function display(show) {
    active = show
    root.classList.toggle('prActive', show)
    $('Menu').hidden = !show
    $('Play').disabled = $('Sound').disabled = !spectra.length
    if (show) {
      root.querySelector('.vySide').hidden = true
      if (!model && spectra.length) choose(spectra[0])
    } else {
      soundRequest++
      readRequest++
      sound = false
      press('Sound', false)
      $('Sound').innerHTML = icon('silent')
      pause()
    }
    $('Deck').hidden = $('Side').hidden = !show || !model
    if (!show) return
    if (!model) {
      $('Map').hidden = true
      if (!$('Missing')) {
        const p = document.createElement('p')
        p.id = 'prMissing'
        p.textContent =
          'Spectrum data unavailable. Use Open to import a local CSV or report with embedded data.'
        view.append(p)
      }
    } else {
      $('Missing')?.remove()
      paint()
    }
  }
  function restore(params) {
    const s =
      spectra.find((v) => v.id === params.get('spectrum')) ??
      spectra.find((v) => v.planet === params.get('planet')) ??
      spectra[0]
    if (!s) return
    const w = params.get('bands')?.split(',').map(Number)
    choose(s, {
      windows: w && engine.supported(s, w) ? w : undefined,
      baseline: params.get('continuum') === 'flat' ? 'flat' : 'linear',
      mode: params.get('chart'),
      wavelength: Number(params.get('wave')),
    })
  }
  function share(params) {
    if (!model) return
    params.set('spectrum', model.source.id)
    params.set('bands', model.report.windows.join(','))
    params.set('continuum', model.report.baseline)
    params.set('chart', mode)
    params.set('wave', bin(index)[0])
  }
  function exports() {
    if (!model) return
    const { source, report } = model
    function file(name, suffix, type, build) {
      content.append(
        action(
          name,
          () => {
            save('prism-' + suffix, new Blob([build()], { type }))
            dialog.close()
          },
          'download',
        ),
      )
    }
    file(
      'Prism report JSON',
      'report.json',
      'application/json',
      () => JSON.stringify(report, null, 2) + '\n',
    )
    file(
      'Spectrum CSV',
      'spectrum.csv',
      'text/csv',
      () =>
        ['wavelength_um,depth_ppm,error_ppm', ...source.rows.map((r) => r.join(','))].join('\n') +
        '\n',
    )
    message(
      'Open the JSON in Prism to replay the fit, or check it independently with starweave voyager --verify-prism. Media exports use the full spectrum.',
    )
    const rows = source.rows
    const full = { ...model, zoom: false, other: null, a: rows[0][0], b: rows.at(-1)[0] }
    const movie = drivers.prismPlot(engine)
    drivers.prismExport(workspace, {
      source,
      report,
      selected: frame(full, index, elapsed),
      audio,
      frameAt: (t) => frameAt(full, t),
      plot: (canvas, f, dpr) => movie(canvas, full, f, dpr),
    })
  }
  new ResizeObserver(paint).observe(view)
  new ResizeObserver(paint).observe($('Plot'))
  document.fonts.ready.then(paint)
  return {
    display,
    pause,
    suspend() {
      readRequest++
      soundRequest++
      pause()
    },
    restore,
    share,
    exports,
    guide: () => dialogs.guide(model),
    shareable: () => model && model.source.id !== 'local',
    usePlanet(name) {
      const s = spectra.find((s) => s.planet === name)
      if (s && model?.source.planet !== name) choose(s)
    },
  }
}
