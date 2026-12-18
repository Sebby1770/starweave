// Shared by the editor and the offline, single-file instrument.
export function createSurvey(root, tools, drivers) {
  const {
    icon,
    createSurveyStar,
    createSurveyPlots,
    createSurveySearch,
    surveySamples,
    dynamics,
    sources,
    surveyPanel,
    surveyExport,
    surveyForecast,
  } = drivers
  surveyPanel(root, tools, icon)
  const $ = (id) => document.getElementById('sv' + id)
  const text = (id, value) => ($(id).textContent = value)
  const samples = surveySamples(dynamics),
    plots = createSurveyPlots(),
    star = createSurveyStar()
  const solver = createSurveySearch()
  const choices = [...sources, ...['twin', 'binary', 'quiet'].map(samples.simulate)]
  const dialog = $('Modal'),
    content = $('Content')
  const defaults = { minPeriod: 0.5, maxPeriod: 10, detrend: true }
  const count = (n) => n.toLocaleString('en-US')
  const pct = (d) => (d === null ? '—' : (d * 100).toFixed(3) + '%')
  const days = (d) => Number(d.toFixed(5)) + ' d'
  const byMode = { Fold: 'fold', TimeSeries: 'time', Split: 'split', Single: 'event' }
  let state,
    job,
    currentCSV,
    frame = 0,
    phase = 0,
    eventIndex = 0,
    mode = 'fold',
    curve,
    spectrum
  function pause() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    $('Play').innerHTML = icon('play')
    $('Play').title = 'Play transit'
    $('Play').setAttribute('aria-label', $('Play').title)
  }
  function modal(title, html = '') {
    pause()
    dialog.classList.remove('svForecastModal')
    text('Title', title)
    content.innerHTML = html
    if (!dialog.open) dialog.showModal()
    content.scrollTop = 0
  }
  $('Close').onclick = () => dialog.close()
  dialog.onclick = (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close()
  }
  function action(glyph, title, detail, fn) {
    const b = document.createElement('button')
    b.className = 'svAction'
    b.innerHTML = icon(glyph) + '<span><strong></strong><small></small></span>'
    b.querySelector('strong').textContent = title
    b.querySelector('small').textContent = detail
    b.onclick = () => {
      dialog.close()
      fn()
    }
    content.append(b)
  }
  function error(message) {
    modal('Could not complete search', '<p></p>')
    content.querySelector('p').textContent = message
    action('reset', 'Choose target', 'Search a different light curve', choose)
  }
  function surface(id, draw) {
    const canvas = $(id)
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const scale = Math.min(2, devicePixelRatio || 1)
    if (canvas.width !== Math.round(w * scale)) canvas.width = Math.round(w * scale)
    if (canvas.height !== Math.round(h * scale)) canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    ctx.clearRect(0, 0, w, h)
    return draw(ctx, w, h)
  }
  function replay(t) {
    if (!state || root.hidden) return
    phase = Math.max(-1, Math.min(1, t))
    const { fit, source } = state
    surface('Star', (ctx, w, h) =>
      star.draw(ctx, w, h, phase, fit.detected ? fit.depth : 0, source.name),
    )
    $('Scrub').value = phase
    $('Scrub').style.setProperty('--amount', 50 + 50 * phase + '%')
    const hours = phase * fit.duration * 24
    text('Time', (hours > 0 ? '+' : '') + hours.toFixed(2) + ' h')
    $('Scrub').setAttribute('aria-valuetext', $('Time').textContent)
    $('Cursor').hidden = !curve || mode === 'time' || !fit.detected
    if (curve) {
      $('Cursor').style.left = curve.X(hours) + 'px'
      $('Cursor').style.top = curve.top + 'px'
      $('Cursor').style.height = curve.bottom - curve.top + 'px'
    }
  }
  $('Play').onclick = () => {
    if (frame) return pause()
    if (!state) return
    const start = performance.now()
    const from = phase >= 0.99 || Math.abs(phase) < 0.001 ? -1 : phase
    function step(now) {
      const t = from + (now - start) / 4400
      replay(t)
      if (t < 1 && !root.hidden) frame = requestAnimationFrame(step)
      else pause()
    }
    $('Play').innerHTML = icon('pause')
    $('Play').title = 'Pause transit'
    $('Play').setAttribute('aria-label', $('Play').title)
    frame = requestAnimationFrame(step)
  }
  $('Scrub').oninput = (e) => {
    pause()
    replay(e.target.valueAsNumber)
  }
  $('Center').onclick = () => {
    pause()
    replay(0)
  }
  function draw() {
    if (!state || root.hidden) return
    const events = state.fit.events
    const event = mode === 'event' ? events[eventIndex] : null
    if (event) {
      text(
        'Which',
        eventIndex +
          1 +
          ' / ' +
          events.length +
          '  ·  ' +
          (state.source.kic ? 'BKJD ' : 'Day ') +
          event.time.toFixed(4) +
          '  ·  ' +
          pct(event.depth),
      )
      $('Prev').disabled = eventIndex === 0
      $('Next').disabled = eventIndex === events.length - 1
    }
    curve = surface('Curve', (c, w, h) => plots.curve(c, w, h, state, mode, event))
    spectrum = surface('Spectrum', (c, w, h) => plots.spectrum(c, w, h, state))
    replay(phase)
  }
  function changeMode(next) {
    mode = next
    for (const [id, value] of Object.entries(byMode))
      $(id).setAttribute('aria-pressed', String(value === mode))
    $('Legend').innerHTML =
      mode === 'split'
        ? '<i></i>Odd<i></i>Even'
        : mode === 'time'
          ? '<i></i>Samples<i></i>In transit'
          : '<i></i>Samples<i></i>Box fit'
    $('EventBar').hidden = mode !== 'event'
    $('PeakTip').hidden = $('Point').hidden = true
    draw()
  }
  for (const [id, value] of Object.entries(byMode)) $(id).onclick = () => changeMode(value)
  $('Prev').onclick = () => {
    eventIndex--
    draw()
  }
  $('Next').onclick = () => {
    eventIndex++
    draw()
  }
  for (const [id, tip] of [
    ['Curve', 'Point'],
    ['Spectrum', 'PeakTip'],
  ]) {
    $(id).onpointermove = (e) => {
      if (!curve || !spectrum) return
      const p = spectrum.nearest(e.offsetX)
      const msg =
        id === 'Curve'
          ? curve.closest(e.offsetX, e.offsetY)
          : days(p.period) + '  ·  score ' + p.score.toFixed(1)
      if (!msg) return
      const hint = $(tip)
      hint.textContent = msg
      hint.hidden = false
      hint.style.left =
        Math.max(0, Math.min($(id).clientWidth - hint.offsetWidth, e.offsetX + 10)) + 'px'
      hint.style.top = Math.max(0, e.offsetY - 39) + 'px'
    }
    $(id).onpointerleave = () => ($(tip).hidden = true)
  }
  $('Spectrum').onclick = (e) => {
    if (spectrum) inspect(spectrum.nearest(e.offsetX).period)
  }
  $('Curve').onclick = (e) => {
    if (!curve) return
    const x = curve.read(e.offsetX)
    if (mode === 'time') {
      const events = state.fit.events
      if (!events.length) return
      const distance = (i) => Math.abs(events[i].time - x - state.input.time[0])
      eventIndex = events.reduce((best, _, i) => (distance(i) < distance(best) ? i : best), 0)
      changeMode('event')
    } else {
      pause()
      replay(x / (24 * state.fit.duration))
    }
  }

  function select(fit) {
    pause()
    state.fit = fit
    const { source, result, input, mask } = state
    const period = fit.period
    const best = period === result.best.period
    phase = 0
    eventIndex = 0
    text('Name', source.name)
    text('Mission', source.kic ? 'NASA Kepler  /  Q1  ·  KIC ' + source.kic : source.mission)
    text(
      'SampleCount',
      count(input.time.length) +
        ' measurements  ·  ' +
        (input.time.at(-1) - input.time[0]).toFixed(1) +
        ' days',
    )
    $('Masked').hidden = !mask
    if (mask) text('Masked', 'Excluded ' + days(mask.period) + ' signal')
    text('Status', fit.detected ? 'Periodic dip' : 'No clear detection')
    $('Status').classList.toggle('svFound', fit.detected)
    text(
      'ResultLabel',
      best ? 'Best trial period' : 'Selected period  ·  score ' + fit.score.toFixed(1),
    )
    text('Period', period.toFixed(5))
    text('Depth', pct(fit.depth))
    text('Duration', (fit.duration * 24).toFixed(2) + ' h')
    text('Events', count(fit.nEvents))
    text('Ratio', fit.detected && fit.depth <= 1 ? Math.sqrt(fit.depth).toFixed(4) : '—')
    text('Odd', pct(fit.oddDepth) + '  /  ' + pct(fit.evenDepth))
    text('Support', fit.nSupporting + ' of ' + fit.nEvents)
    text('Secondary', pct(fit.secondaryDepth))
    text('Trials', count(result.periods.length) + ' trials')
    $('Forecast').hidden = !source.kic
    $('Compare').hidden = !source.referenceName
    text('Reference', source.referenceName || '')
    if (source.kic) {
      const delta = (Math.abs(period - source.referencePeriod) / source.referencePeriod) * 100
      text(
        'Delta',
        'Catalog ' + days(source.referencePeriod) + '  ·  ' + delta.toFixed(3) + '% apart',
      )
    } else
      text(
        'Delta',
        { twin: '2.82 and 5.19 days', binary: '4.78 days', quiet: 'Noise and slow variability' }[
          source.id
        ] || '',
      )
    $('Peaks').replaceChildren()
    for (const peak of result.peaks) {
      const button = document.createElement('button')
      button.className = 'svPeak'
      button.setAttribute('aria-pressed', String(peak.period === period))
      button.innerHTML = '<span></span><i></i><span></span>'
      button.firstChild.textContent = days(peak.period)
      button.lastChild.textContent = peak.score.toFixed(1)
      button.style.setProperty('--score', (peak.score / (result.best.score || 1)) * 100 + '%')
      button.onclick = () => {
        select(peak)
        $('Peaks').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
      }
      $('Peaks').append(button)
    }
    $('Single').disabled = !fit.nEvents
    $('Trial').value = Number(period.toFixed(7))
    $('Half').disabled = period / 2 < 0.2
    $('Double').disabled = 2 * period > Math.min(100, (input.time.at(-1) - input.time[0]) / 2)
    $('Mask').innerHTML = mask
      ? icon('reset') + 'Restore all samples'
      : icon('hidden') + 'Mask dip and search again'
    $('Mask').disabled = !mask && !fit.detected
    text(
      'Note',
      source.note ||
        'A periodic dip can also come from eclipsing stars. Compare odd and even events before interpreting the period.',
    )
    for (const id of ['Play', 'Scrub', 'Center']) $(id).disabled = !fit.detected
    $('Export').disabled = false
    if (!root.hidden) document.title = source.name + ' · Starweave Survey'
    changeMode(mode === 'event' && !fit.nEvents ? 'fold' : mode)
  }

  function inspect(period) {
    if (!state) return
    try {
      select(solver.evaluate(state.input.time, state.result.flux, period))
    } catch (e) {
      error(e.message)
    }
  }
  $('Custom').onsubmit = (e) => {
    e.preventDefault()
    inspect($('Trial').valueAsNumber)
  }
  $('Half').onclick = () => inspect(state.fit.period / 2)
  $('Double').onclick = () => inspect(state.fit.period * 2)
  $('Mask').onclick = () =>
    scan(
      state.source,
      state.options,
      state.mask ? null : { ...state.fit, detrend: state.options.detrend },
    )

  function searchWorker() {
    const solver = createSurveySearch()
    self.onmessage = ({ data }) => {
      try {
        self.postMessage({ result: solver.scan(data.time, data.flux, data.options) })
      } catch (error) {
        self.postMessage({ error: error.message })
      }
    }
  }
  function scan(source, options = defaults, mask = null) {
    pause()
    job?.terminate()
    read++
    const input = samples.masked(source, mask)
    root.setAttribute('aria-busy', 'true')
    $('Working').hidden = false
    root.querySelector('.svPlots').inert = root.querySelector('.svSide').inert = true
    $('Export').disabled = true
    const end = () => {
      job?.terminate()
      job = null
      root.setAttribute('aria-busy', 'false')
      $('Working').hidden = true
      root.querySelector('.svPlots').inert = root.querySelector('.svSide').inert = false
      $('Export').disabled = !state
    }
    const accept = ({ result, error: problem }) => {
      end()
      if (problem) return root.hidden ? undefined : error(problem)
      if (source.id === 'local') currentCSV = source
      if (source !== state?.source) mode = 'fold'
      state = { source, input, options, mask, result }
      select(result.best)
    }
    function fallback() {
      try {
        accept({ result: solver.scan(input.time, input.flux, options) })
      } catch (e) {
        end()
        error(e.message)
      }
    }
    // Bundle only trusted function definitions. User observations are passed
    // by structured clone and never interpolated into executable code.
    const url = URL.createObjectURL(
      new Blob([createSurveySearch.toString(), '\n(', searchWorker.toString(), ')()'], {
        type: 'text/javascript',
      }),
    )
    try {
      const worker = new Worker(url)
      job = worker
      worker.onmessage = (e) => {
        if (job === worker) accept(e.data)
      }
      worker.onerror = (e) => {
        e.preventDefault()
        if (job === worker) fallback()
      }
      worker.postMessage({ time: input.time, flux: input.flux, options })
    } catch {
      fallback()
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function choose() {
    modal('Choose a light curve')
    for (const item of currentCSV ? [currentCSV, ...choices] : choices) {
      const label = item.kic ? 'NASA Kepler · Quarter 1 · KIC ' + item.kic : item.mission
      action(
        item.kic ? 'spark' : item.id === 'local' ? 'upload' : 'planet',
        item.name,
        label + ' · ' + count(item.time.length) + ' samples',
        () => scan(item),
      )
    }
    action('upload', 'Import CSV', 'Time in days and positive flux, up to 2 MiB', () =>
      $('File').click(),
    )
  }
  $('Choose').onclick = choose
  $('Import').onclick = () => {
    pause()
    $('File').click()
  }
  let read = 0
  async function loadFile(file) {
    if (!file) return
    const version = ++read
    try {
      if (file.size > samples.limit) throw new Error('Choose a CSV file no larger than 2 MiB.')
      const data = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (version === read) scan(samples.parseCSV(data, file.name))
    } catch (e) {
      if (version === read) error(e.message)
    }
  }
  $('File').onchange = (e) => {
    loadFile(e.target.files[0])
    e.target.value = ''
  }
  root.ondragover = (e) => e.preventDefault()
  root.ondrop = (e) => {
    e.preventDefault()
    if (!dialog.open) loadFile(e.dataTransfer.files[0])
  }
  $('Export').onclick = () => {
    modal('Export survey')
    for (const args of surveyExport(state, plots, star)) action(...args)
  }
  $('Configure').onclick = () => {
    if (!state) return
    modal(
      'Search settings',
      `<form id="svSettings">
      <label>Minimum period in days<input type="number" id="svMin" min="0.2" max="100" step="any" required></label>
      <label>Maximum period in days<input type="number" id="svMax" min="0.2" max="100" step="any" required></label>
      <label class="svRow">Remove slow trends<input id="svTrend" type="checkbox"></label>
      <p>Search up to half the observing span. A running median removes slow variations but can also reduce long dips. Turn it off to normalize by a single median.</p>
      <p id="svProblem" role="alert" hidden></p>
      <div class="svRow"><button class="link" type="button" id="svDefaults">Restore defaults</button>
      <button class="primary">${icon('reticle')}Run search</button></div>
    </form>`,
    )
    function fill(options) {
      $('Min').value = options.minPeriod
      $('Max').value = options.maxPeriod
      $('Trend').checked = options.detrend
    }
    fill(state.options)
    $('Defaults').onclick = () => fill(defaults)
    $('Settings').onsubmit = (e) => {
      e.preventDefault()
      const minPeriod = $('Min').valueAsNumber,
        maxPeriod = $('Max').valueAsNumber
      if (minPeriod >= Math.min(maxPeriod, (state.input.time.at(-1) - state.input.time[0]) / 2)) {
        $('Problem').hidden = false
        text('Problem', 'Set the minimum below the maximum and half the observing span.')
        return
      }
      dialog.close()
      scan(state.source, { minPeriod, maxPeriod, detrend: $('Trend').checked }, state.mask)
    }
  }
  $('Forecast').onclick = () => {
    // A separate experiment. The search cannot see the test observations,
    // full-series fit, mask or reference period.
    const { source } = state
    const { nTrain, nHold, best, windows } = surveyForecast(source.time, source.flux, solver)
    modal(
      'Predict the next dips',
      `<p id="svForecastText"></p>
      <div id="svForecastKey"><span>Predicted transit</span><span>Half-period control</span></div>
      <table id="svForecastTable"><thead><tr><th>Day (BKJD)</th><th>In box</th><th>Flux drop</th></tr></thead><tbody></tbody></table>
      <p>Tests use the original samples and default settings. Each drop compares the in-box mean with nearby brightness on both sides. A dash means insufficient coverage.</p>`,
    )
    dialog.classList.add('svForecastModal')
    text(
      'ForecastText',
      'Using only the first 65% of the time span (' +
        count(nTrain) +
        ' samples), Survey found a ' +
        best.period.toFixed(5) +
        '-day period. The remaining ' +
        count(nHold) +
        ' samples test the prediction.',
    )
    const body = $('ForecastTable').tBodies[0]
    const max = Math.max(...windows.map((w) => Math.abs(w.drop || 0)), 0.000001)
    for (const w of windows) {
      const row = body.insertRow()
      if (w.control) row.className = 'svControl'
      row.insertCell().textContent = w.center.toFixed(4)
      row.cells[0].setAttribute(
        'aria-label',
        (w.control ? 'Control day ' : 'Predicted day ') + w.center.toFixed(4),
      )
      row.insertCell().textContent = w.inside
      const cell = row.insertCell()
      cell.textContent = pct(w.drop)
      cell.style.setProperty('--bar', (Math.max(0, w.drop) / max) * 100 + '%')
    }
  }
  $('Source').onclick = () => {
    const { source } = state
    if (!source.kic) {
      modal('Simulated data', '<p></p>')
      content.querySelector('p').textContent = source.note
      return
    }
    modal(
      'Observation sources',
      `<p>NASA Kepler · Quarter 1 · DR25. Times are barycentric Julian dates minus 2,454,833 days (BKJD). Only finite, positive PDCSAP measurements with a zero quality flag are included. Flux is divided by its median.</p>
      <p id="svRecord"></p><p>The search sees only times and brightness. It receives no catalog period.</p>
      <p><a target="_blank" rel="noopener noreferrer">NASA Exoplanet Archive ↗</a></p>
      <p><a target="_blank" rel="noopener noreferrer">STScI MAST · Original FITS ↗</a></p>`,
    )
    text(
      'Record',
      source.referenceName + ' · DR25 supplemental KOI period ' + source.referencePeriod + ' days.',
    )
    const links = content.querySelectorAll('a')
    links[0].href = source.referenceUrl
    links[1].href = source.source
  }
  $('CheckInfo').onclick = () =>
    modal(
      'Signal checks',
      `<p><strong>Odd and even transits</strong> should have similar depths for a simple planet. A difference can indicate alternating eclipses. Try 2× to test a longer orbit.</p>
    <p><strong>Secondary depth</strong> measures dimming half an orbit later. A negative value indicates a brightening.</p>
    <p><strong>Supporting events</strong> contain two or more in-box samples and reach at least a quarter of the fitted depth.</p>
    <p><strong>Mask dip</strong> removes samples within 0.8 box durations of each center. It can reveal another signal or remove overlapping events. Restore the samples to undo.</p>`,
    )
  $('Explain').onclick = () =>
    modal(
      'Reading a candidate',
      `<p><strong>Search score</strong> measures the strength of a recurring box-shaped dip relative to scatter. A score of at least 8 with three supporting events triggers the periodic dip label. It is a heuristic, not a probability or a planet confirmation.</p>
    <p>The <strong>box duration</strong> is the width of the best rectangular fit. The <strong>radius ratio</strong> approximates planet radius divided by star radius as the square root of depth, assuming a uniform star and a fully superimposed dark disk.</p>
    <p>The animated star illustrates a central transit. Its color, surface, path and timing within the fitted box are illustrative.</p>`,
    )
  $('Help').onclick = () => {
    modal(
      'Survey guide',
      `<p>Pick a target by its name. The search looks for repeating dips in brightness. Compare the top period with the catalog or try one of the simulations.</p>
      <p><strong>Folded</strong> aligns events around the fitted centers. Click the curve to scrub the illustration. Choose <strong>Timeline</strong> and click near a dip to inspect one event.</p>
      <p>Click a periodogram peak or type a period in days and choose <strong>Fit</strong>. Other peaks may be multiples of the same signal.</p>
      <p>Drop or import a UTF-8 CSV with <code>time,flux</code>, 40–20,000 chronological rows and over one day of observations. All calculations stay in this browser. Reloading clears imports.</p>`,
    )
    action('spark', 'Change target', 'Compare Kepler data with simulations', choose)
  }
  const observer = new ResizeObserver(draw)
  for (const id of ['Curve', 'Spectrum', 'Star']) observer.observe($(id))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  function show(target) {
    const source = target && sources.find((item) => item.id === target)
    document.title = (state ? state.source.name + ' · ' : '') + 'Starweave Survey'
    if (source) scan(source)
    else if (state) draw()
    else if (!job) scan(currentCSV || choices[0])
  }
  if (drivers.initial) currentCSV = drivers.initial
  return { show, pause }
}
