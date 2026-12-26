export function createDoppler(workspace) {
  const { drivers, root, visitHost, modal, dialog, message, content, action } = workspace
  const { icon, velocities } = drivers
  const $ = drivers.dopplerPanel(root, icon)
  const panel = root.querySelector('#vyDopplerView')
  const tools = drivers.dopplerTools(drivers.dopplerEngine)
  const charts = drivers.dopplerCharts(tools.engine)
  const stage = drivers.createDopplerStage($('Sky'))
  const audio = drivers.dopplerAudio()
  const tabs = ['Folded', 'Timeline', 'Residuals', 'Power']
  const defaults = { min: 2, max: 100, eccentric: false, holdout: false, second: false }
  const set = (id, value) => ($(id).textContent = value)
  const pressed = (id, v) => $(id).setAttribute('aria-pressed', String(v))
  const fmt = (v, digits = 3) => Number(v.toPrecision(digits)).toString()
  const measure = (id, v, unit) => {
    set(id, v)
    const span = document.createElement('span')
    span.textContent = ' ' + unit
    $(id).append(span)
  }
  let active = false,
    current,
    local = drivers.local,
    pending,
    stop,
    layout,
    hover,
    frame = 0,
    last,
    phase = 0.09,
    mode = 'Folded',
    sound = false,
    token = 0
  const sources = () => (local ? [...velocities, local] : velocities)
  const byId = (id) => sources().find((d) => d.id === id)
  function targets() {
    $('Target').replaceChildren(...sources().map((s) => new Option(s.name, s.id)))
  }
  targets()
  function mute() {
    sound = false
    audio.stop()
    pressed('Sound', false)
    $('Sound').innerHTML = icon('silent')
    $('Sound').title = 'Hear the velocity curve'
  }
  function pause() {
    token++
    cancelAnimationFrame(frame)
    frame = 0
    audio.stop()
    $('Play').innerHTML = icon('play') + 'Play'
  }
  function paint() {
    if (!active || !current || stop) return
    const f = tools.at(current.model, phase)
    stage.draw(f)
    if (frame && sound) audio.sync(f.velocity, f.x)
    charts.band($('Spectrum'), f.velocity)
    charts.cursor($('Cursor'), layout, f, hover)
    set(
      'Velocity',
      (f.rv > 0 ? '+' : '') + (Math.abs(f.rv) < 10000 ? f.rv.toFixed(1) : fmt(f.rv)) + ' m/s',
    )
    set('Shift', f.rv > 0 ? 'Moving away' : f.rv < 0 ? 'Approaching' : 'At rest')
    $('Velocity').style.color = f.rv > 0 ? '#ffb29e' : '#93c7ff'
    set('Phase', phase.toFixed(3))
    $('Seek').value = Math.round(phase * 1000)
    $('Seek').setAttribute('aria-valuetext', (phase * 100).toFixed(1) + '% of one orbit')
    $('Seek').style.setProperty('--amount', phase * 100 + '%')
  }
  function tick(now) {
    phase = (phase + (Math.min(100, now - last) * Number($('Rate').value)) / 12000) % 1
    last = now
    paint()
    frame = requestAnimationFrame(tick)
  }
  function play() {
    if (!current || stop || !active) return
    if (frame) return pause()
    $('Play').innerHTML = icon('pause') + 'Pause'
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
  $('Play').onclick = play
  $('Sound').onclick = async () => {
    if (sound) return mute()
    const id = ++token
    const ready = await audio.enable()
    if (id !== token || !active) return
    if (!ready) {
      modal('Sound unavailable')
      message('This browser could not start audio. Export a WAV file to listen offline.')
      return
    }
    sound = true
    pressed('Sound', true)
    $('Sound').innerHTML = icon('volume')
    $('Sound').title = 'Mute the velocity curve'
    if (!frame) play()
  }
  mute()
  $('Seek').oninput = () => {
    pause()
    phase = Number($('Seek').value) / 1000
    paint()
  }
  function clearTip() {
    $('Tip').hidden = true
    hover = null
  }
  function draw() {
    if (!active || !current || stop) return
    clearTip()
    for (const id of tabs) pressed(id, id === mode)
    $('Test').hidden = !current.options.holdout
    $('Line').hidden = mode === 'Residuals'
    $('Key').hidden = mode === 'Power'
    set(
      'Obs',
      mode === 'Residuals' ? 'Residuals' : current.first ? 'After subtraction' : 'Observed',
    )
    layout = charts.chart($('Chart'), current, mode)
    charts.chart($('Mini'), current, 'Power', true)
    paint()
  }
  function tab(id) {
    mode = id
    draw()
  }
  for (const name of tabs) $(name).onclick = () => tab(name)
  $('Expand').onclick = () => {
    tab('Power')
    $('Chart').focus()
  }
  function redraw() {
    const { source: s, model: m, options: o, peaks, first } = current
    if (s.id === 'local') {
      local = s
      targets()
    }
    $('Target').value = s.id
    $('Map').hidden = !s.planet
    set('Name', s.name)
    set('Source', s.instrument + ' · ' + s.time.length + ' velocities')
    set('Title', first ? 'Second signal' : 'Orbit fit')
    pressed('Circle', !o.eccentric)
    pressed('Ellipse', o.eccentric)
    set(
      'PeriodLabel',
      o.period != null ? 'Trial period' : first ? 'Residual period' : 'Best period',
    )
    measure('Period', fmt(m.period, 7), 'days')
    const compare = first
      ? 'Subtracted ' + fmt(first.period, 7) + ' d signal'
      : s.period
        ? 'Catalog ' + s.period + ' d  ·  ' + s.planet
        : 'Local measurements · ' + s.starMass + ' M☉'
    set('Compare', compare)
    measure('K', fmt(m.amplitude, 4), 'm/s')
    measure('Mass', fmt(m.mass, 4), 'M Jup')
    set('E', m.eccentricity.toFixed(3))
    measure('Rms', fmt(m.rms), 'm/s')
    set('Range', fmt(o.min, 5) + ' – ' + fmt(o.max, 5) + ' d')
    $('Peaks').replaceChildren(
      ...peaks.slice(0, 3).map(({ period, power }, i) => {
        const b = document.createElement('button')
        b.textContent = fmt(period, 5) + ' d'
        b.title =
          'Fit ' +
          period.toPrecision(9) +
          ' days · ' +
          (power * 100).toFixed(2) +
          '% circular power'
        b.setAttribute('aria-pressed', String(o.period != null ? period === m.period : i === 0))
        b.onclick = () => trial(i === 0 ? null : period)
        return b
      }),
    )
    $('Limit').hidden = !current.capped
    $('Holdout').innerHTML =
      icon(o.holdout ? 'check' : 'reticle') +
      (o.holdout ? 'Use all observations' : 'Test predictions')
    pressed('Holdout', o.holdout)
    $('Forecast').hidden = !o.holdout
    if (o.holdout)
      set(
        'Forecast',
        'Fit on ' +
          m.trainCount +
          ' · tested on ' +
          (s.time.length - m.trainCount) +
          '. Weighted error ' +
          fmt(m.testRms) +
          ' m/s vs ' +
          fmt(m.nullRms) +
          (first ? ' m/s for constant residuals.' : ' m/s for a constant velocity.') +
          (o.period || o.firstPeriod ? ' Trial periods supplied.' : ''),
      )
    $('Remove').innerHTML =
      icon(first ? 'undo' : 'layers') + (first ? 'Restore first signal' : 'Subtract & search again')
    $('Chart').setAttribute(
      'aria-label',
      'Orbital fit, ' +
        fmt(m.period, 7) +
        ' days and ' +
        fmt(m.amplitude) +
        ' m/s semi-amplitude. Use left and right to explore individual measurements or periods, Enter to select.',
    )
    draw()
  }
  function busy(value) {
    $('Busy').hidden = !value
    $('Duel').disabled = value || !current
    panel.setAttribute('aria-busy', String(value))
    $('Side').setAttribute('aria-busy', String(value))
    for (const id of ['Side', 'Deck']) $(id).inert = value || !current
  }
  function search(source, options = defaults, restore = {}) {
    pause()
    stop?.()
    clearTip()
    busy(true)
    if (!source) {
      stop = null
      busy(false)
      set(
        'Busy',
        'The archived velocities could not be loaded. Open a CSV or reload Voyager to retry.',
      )
      $('Busy').hidden = false
      $('Target').disabled = true
      return
    }
    set('Busy', 'Searching stellar velocities…')
    $('Target').disabled = false
    $('Target').value = source.id
    stop = tools.run(source, options, ({ result, error }) => {
      stop = null
      if (error) {
        busy(false)
        if (current) {
          $('Target').value = current.source.id
          draw()
        } else reset()
        modal('Could not fit these velocities')
        message(error)
        return
      }
      current = { ...result, options, source }
      phase = restore.phase ?? 0.09
      mode = restore.mode ?? 'Folded'
      busy(false)
      redraw()
    })
  }
  function reset() {
    $('Rate').value = '1'
    search(current?.source ?? velocities[0])
  }
  function change(values) {
    const options = { ...current.options, period: null, firstPeriod: null, ...values }
    search(current.source, options)
  }
  function trial(period) {
    change({ period, firstPeriod: current.options.firstPeriod })
  }
  $('Target').onchange = () => search(byId($('Target').value))
  $('Reset').onclick = reset
  $('Circle').onclick = () => change({ eccentric: false })
  $('Ellipse').onclick = () => change({ eccentric: true })
  $('Holdout').onclick = () => change({ holdout: !current.options.holdout })
  $('Remove').onclick = () => {
    const o = current.options
    if (o.second) change({ second: false, period: o.firstPeriod })
    else change({ second: true, firstPeriod: o.period })
  }
  $('Duel').onclick = () =>
    drivers.dopplerCompare({
      ...workspace,
      tools,
      source: current.source,
      options: current.options,
      apply: (options) => search(current.source, options),
    })
  $('Map').onclick = () => visitHost(current.source.planet)
  function point(e) {
    if (!layout) return null
    const rect = $('Chart').getBoundingClientRect(),
      x = e.clientX - rect.left,
      y = e.clientY - rect.top
    let nearest = null,
      distance = layout.full ? 10 : 20
    for (const dot of layout.dots) {
      const d = layout.full ? Math.abs(dot.x - x) : Math.hypot(dot.x - x, dot.y - y)
      if (d < distance) {
        nearest = dot
        distance = d
      }
    }
    return nearest
  }
  function showPoint(p) {
    hover = p
    $('Tip').hidden = !p
    if (p) {
      set('Tip', p.text)
      const tip = $('Tip')
      tip.style.left =
        Math.max(0, Math.min($('Chart').clientWidth - tip.offsetWidth, p.x + 10)) + 'px'
      tip.style.top = Math.max(0, p.y - tip.offsetHeight - 10) + 'px'
    }
    charts.cursor($('Cursor'), layout, tools.at(current.model, phase), hover)
  }
  function selectPoint(p) {
    if (!p) return
    pause()
    if (layout.full) return trial(p.period)
    phase = p.phase
    tab('Folded')
  }
  $('Chart').onpointermove = (e) => {
    if (current && !stop) showPoint(point(e))
  }
  $('Chart').onpointerleave = () => {
    if (current && !stop) showPoint(null)
  }
  $('Chart').onclick = (e) => selectPoint(point(e))
  $('Chart').onkeydown = (e) => {
    if (!layout || stop) return
    if (e.key === 'Enter') return selectPoint(hover)
    if (e.key === 'Escape') return showPoint(null)
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const dots = layout.dots,
      i = dots.indexOf(hover)
    showPoint(dots[(i < 0 ? 0 : i + (e.key === 'ArrowRight' ? 1 : -1) + dots.length) % dots.length])
  }
  function field(title, value, type = 'number') {
    const label = document.createElement('label'),
      el = document.createElement('input')
    label.className = 'dpField'
    label.textContent = title
    el.type = type
    if (type === 'file') el.accept = '.csv,text/csv'
    else {
      el.value = value
      el.step = 'any'
    }
    label.append(el)
    content.append(label)
    return el
  }
  function submit(text, fn) {
    const error = document.createElement('p')
    error.className = 'dpError'
    error.role = 'alert'
    const button = action(
      text,
      async () => {
        error.hidden = true
        button.disabled = true
        try {
          await fn()
          if (button.isConnected) dialog.close()
        } catch (e) {
          error.hidden = false
          error.textContent = e.message
        } finally {
          button.disabled = false
        }
      },
      'check',
      'primary',
    )
    error.hidden = true
    content.append(error, button)
    for (const el of content.querySelectorAll('input'))
      el.onkeydown = (e) => {
        if (e.key === 'Enter' && el.type === 'number') button.click()
      }
  }
  $('Range').onclick = () => {
    modal('Search range')
    message(
      'Scan evenly spaced frequencies between these periods. Changing the range repeats the search from the original measurements.',
    )
    const a = field('Shortest period in days', current.options.min),
      b = field('Longest period in days', current.options.max)
    submit('Search', () => {
      const min = a.valueAsNumber,
        max = b.valueAsNumber
      if (!(min >= 0.5 && max <= 5000 && max - min >= max * 1e-8))
        throw new Error('Use increasing periods from 0.5 to 5,000 days.')
      change({ min, max, second: false })
    })
  }
  $('Trial').onclick = () => {
    modal('Try a period')
    const { min, max } = current.options
    message(
      'Fix the period and fit the remaining orbit parameters. Select the leading peak to return to the automatic result.',
    )
    const trialInput = field('Period in days', current.model.period)
    submit('Fit period', () => {
      const p = trialInput.valueAsNumber
      if (!(p >= min && p <= max))
        throw new Error('Choose a period between ' + min + ' and ' + max + ' days.')
      trial(p)
    })
  }
  $('Import').onclick = () => {
    modal('Open radial velocities')
    message(
      'Use a CSV with time,rv,error columns. Time is in days, radial velocity and its uncertainty are in m/s. Include 12 to 5,000 measurements from a single instrument, sorted by time. Files stay in this browser.',
    )
    const input = field('CSV file', null, 'file')
    const mass = field('Star mass in solar masses', 1)
    submit('Open & fit', async () => {
      const file = input.files[0]
      if (!file || file.size > 2097152) throw new Error('Choose a CSV up to 2 MiB.')
      const data = tools.parse(await file.text(), mass.valueAsNumber, file.name)
      if (input.isConnected && dialog.open && active) search(data)
    })
  }
  function guide() {
    modal('How Doppler works')
    message(
      'A planet pulls its star toward and away from us. Watch the dark lines shift left as the star approaches. The pitch rises with the blueshift. The illustration exaggerates the motion, line shifts and sizes.',
    )
    message(
      'We fit a velocity offset and a sine wave at each trial period. Power measures the fraction of weighted variance explained. Click a peak to try another period. Eccentric refines the strongest peak with a Keplerian orbit.',
    )
    message(
      'The periodogram always scans circular fits. Its mint marker shows the active fit, which can explain more variance after eccentric refinement.',
    )
    message(
      'Folded orbit aligns the observations over one cycle. The fitted offset is removed. Timeline marks predictions at observation times. Select a point to see its orbital phase. Error bars show reported uncertainties.',
    )
    message(
      'Test predictions fits only the earliest 75% and scores the later points in orange. Try HD 3651 with both shapes. Subtract & search again fits a second signal to residuals. Try GJ 876. Harmonics, sampling and stellar activity can all mimic planets.',
    )
    message(
      'The orbit tilt is illustrative. The mass assumes an edge-on orbit. These fits alone cannot establish a new planet.',
    )
    if (!current) return
    const { source: s, model: m, periods } = current
    message(
      s.name +
        ' · ' +
        s.instrument +
        ' · ' +
        s.time.length +
        ' measurements over ' +
        fmt(s.time.at(-1), 6) +
        ' days · ' +
        s.starMass +
        ' solar masses. ' +
        (s.reference ?? 'Local data.'),
    )
    message(
      periods.length.toLocaleString('en-US') +
        ' frequencies · offset ' +
        fmt(m.offset, 4) +
        ' m/s · semimajor axis ' +
        fmt(m.axis, 4) +
        ' AU · ' +
        fmt(100 * m.power, 4) +
        '% weighted variance explained on the fitted data.',
    )
    if (s.url) {
      const a = document.createElement('a')
      a.href = s.url
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.textContent = 'NASA Exoplanet Archive · source table ↗'
      content.append(a)
    }
  }
  $('Help').onclick = $('Credit').onclick = guide
  function suspend() {
    pause()
    mute()
    stop?.()
    stop = null
    active = false
  }
  function display(show) {
    root.classList.toggle('dpActive', show)
    $('Menu').hidden = $('Side').hidden = $('Deck').hidden = !show
    if (!show) {
      if (active) suspend()
      return
    }
    root.querySelector('.vySide').hidden = true
    active = true
    if (pending || !current) {
      const next = pending ?? { source: velocities[0] }
      pending = null
      search(next.source, next.options, next)
    } else if (!stop) {
      $('Busy').hidden = true
      busy(false)
      redraw()
    }
  }
  function usePlanet(name) {
    const source = velocities.find((s) => s.planet === name)
    if (source && source !== current?.source) pending = { source }
  }
  function restore(params) {
    const src = sources().find(
      (s) =>
        s.id === params.get('target') ||
        (!params.has('target') && s.planet === params.get('planet')),
    )
    const num = (name, low, high, fallback) => {
      const v = Number(params.get(name))
      return params.has(name) && v >= low && v <= high ? v : fallback
    }
    let min = num('low', 0.5, 5000, 2),
      max = num('high', 0.5, 5000, 100)
    if (max - min < max * 1e-8) {
      min = 2
      max = 100
    }
    const yes = (k) => params.get(k) === '1'
    const second = yes('second')
    mute()
    pending = {
      source: src ?? velocities[0],
      options: {
        min,
        max,
        second,
        holdout: yes('test'),
        eccentric: yes('ecc'),
        period: num('trial', min, max, null),
        firstPeriod: second ? num('removed', min, max, null) : null,
      },
      phase: num('phase', 0, 1, 0.09),
      mode: tabs.find((k) => k === params.get('plot')),
    }
  }
  function share(params) {
    if (!current) return
    const { options: o, source } = current
    params.set('target', source.id)
    const values = {
      low: o.min,
      high: o.max,
      second: +o.second,
      test: +o.holdout,
      ecc: +o.eccentric,
      trial: o.period,
      removed: o.firstPeriod,
      phase,
      plot: mode,
    }
    for (const [k, v] of Object.entries(values)) if (v != null) params.set(k, v)
  }
  function exports() {
    if (!current || stop) return message('Wait for the search to finish before saving a fit.')
    drivers.dopplerExport({ ...workspace, tools, audio, charts, current, phase })
  }
  new ResizeObserver(draw).observe($('ChartBox'))
  window.addEventListener('pagehide', pause)
  return {
    display,
    pause,
    suspend,
    share,
    restore,
    usePlanet,
    guide,
    exports,
    shareable: () => current && current.source.id !== 'local' && !stop,
  }
}
