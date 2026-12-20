// Draw individual points so transit gaps survive downsampling to the screen.
// Removed observations stay visible in gray throughout a recovery experiment.
function plot(canvas, source, input) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h || !source) return
  const dpr = Math.min(devicePixelRatio || 1, 2)
  canvas.width = w * dpr
  canvas.height = h * dpr
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  const left = 56,
    top = 28,
    height = h - 54,
    width = w - left - 16
  const floor = Math.min(...source.flux),
    ceiling = Math.max(...source.flux)
  const spread = Math.max(0.0001, ceiling - floor)
  const high = ceiling + 0.08 * spread
  const range = spread * 1.16
  ctx.font = '11px Inter, sans-serif'
  ctx.fillStyle = '#adb5cd'
  ctx.fillText('Relative brightness', 12, 17)
  ctx.textAlign = 'right'
  for (let j = 0; j <= 3; j++) {
    const y = top + (j * height) / 3
    ctx.fillStyle = '#272e42'
    ctx.fillRect(left, y, width, 1)
    ctx.fillStyle = '#adb5cd'
    ctx.fillText((high - (range * j) / 3).toFixed(4), left - 6, y + 4)
  }
  for (let j = 0; j <= 4; j++) {
    ctx.textAlign = j === 4 ? 'right' : j === 0 ? 'left' : 'center'
    ctx.fillText((source.span * j) / 4 + ' d', left + (j * width) / 4, h - 8)
  }
  function points(data, color) {
    ctx.fillStyle = color
    for (let i = 0; i < data.time.length; i++) {
      const x = left + (data.time[i] * width) / source.span
      const y = top + ((high - data.flux[i]) / range) * height
      ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6)
    }
  }
  if (source !== input) points(source, '#68718b88')
  points(input, '#77f4dcb8')
}

export function createResonanceLab({ drivers, modal, dialog, content, action, save }) {
  const samples = drivers.surveySamples(drivers.dynamics)
  function open(model) {
    modal('Simulate transits · ' + model.host, true)
    dialog.style.setProperty('--comparison-width', '760px')
    content.innerHTML = `
      <div class="rsSettings">
        <label>Observe <select id="rsSpan"></select></label>
        <label>Noise <select id="rsNoise"></select></label>
      </div>
      <div id="rsSources" role="group" aria-label="Include planets in the simulation"></div>
      <div id="rsCount"></div>
      <canvas id="rsPlot" aria-label="Synthetic relative brightness versus days. Masked samples are gray."></canvas>
      <div id="rsFits" aria-live="polite"></div>
      <div class="rsActions" id="rsSearches"></div>
      <p id="rsMethod">Synthetic data from day zero. Circular, edge-on orbits cross a uniform star at illustrative phases. The search uses only sample times and brightness, testing periods from 0.5 to 10 days, up to half the observation span.</p>
      <div class="rsActions" id="rsFiles"></div>`
    const $ = (name) => content.querySelector('#rs' + name)
    const canvas = $('Plot')
    let source,
      input,
      job,
      fit,
      masks = 0
    const observer = new ResizeObserver(() => plot(canvas, source, input))
    observer.observe(canvas)
    dialog.addEventListener(
      'close',
      () => {
        observer.disconnect()
        job?.terminate()
      },
      { once: true },
    )
    for (const n of [10, 20, 40, 80, 120])
      $('Span').add(new Option(n + ' days', n, false, n === 40))
    for (const n of [0, 100, 200, 500, 1000, 3000, 10000])
      $('Noise').add(new Option(n + ' ppm', n, false, n === 200))
    $('Span').onchange = $('Noise').onchange = simulate
    const boxes = model.worlds.map((w) => {
      const label = document.createElement('label')
      label.style.setProperty('--track', w.color)
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = w.eligible
      box.disabled = !w.eligible
      box.setAttribute('aria-label', w.name)
      box.onchange = simulate
      label.title = w.name + ' · ' + (w.reason || w.period + ' days')
      label.append(box, w.label)
      $('Sources').append(label)
      return box
    })
    const run = action('Find period', search, 'spark', 'primary')
    const remove = action(
      'Mask dip & search',
      () => {
        const next = samples.masked(input, fit)
        if (next.time.length === input.time.length) {
          remove.hidden = true
          return
        }
        input = next
        masks++
        search()
      },
      'layers',
    )
    const reset = action('Clear masks', simulate, 'reset')
    $('Searches').append(run, remove, reset)
    const csv = action(
      'Save original CSV',
      () => {
        const rows = source.time.map((t, i) => t + ',' + source.flux[i])
        save(
          'voyager-simulation.csv',
          new Blob(['time,flux\n', rows.join('\n'), '\n'], { type: 'text/csv' }),
        )
      },
      'download',
    )
    $('Files').append(csv)
    if (drivers.survey)
      $('Files').append(
        action(
          'Open in Survey',
          () => {
            const { time, flux, span, noise, indices } = source
            const names = indices.map((i) => model.worlds[i].label).join(', ')
            dialog.close()
            drivers.survey({
              id: 'resonance',
              name: model.host,
              mission: 'Voyager · Simulation',
              time,
              flux,
              note:
                'Synthetic ' +
                span +
                '-day light curve for ' +
                names +
                ' at ' +
                noise +
                ' ppm. Illustrative phases, edge-on orbits and uniform brightness. Original samples before masking.',
            })
          },
          'transit',
        ),
      )
    function count() {
      $('Count').textContent =
        input.time.length.toLocaleString('en-US') +
        ' samples · ' +
        source.crossings +
        ' simulated crossings' +
        (masks
          ? ' · ' + (source.time.length - input.time.length).toLocaleString('en-US') + ' masked'
          : '')
      plot(canvas, source, input)
    }
    function simulate() {
      job?.terminate()
      source = input = fit = null
      masks = 0
      const indices = boxes.flatMap((box, i) => (box.checked ? [i] : []))
      const none = !indices.length
      $('Searches').hidden = $('Files').hidden = canvas.hidden = none
      $('Fits').replaceChildren()
      remove.hidden = reset.hidden = true
      run.hidden = run.disabled = false
      $('Method').hidden = !model.eligible.length
      if (none) {
        $('Count').textContent = model.eligible.length
          ? 'Choose at least one planet.'
          : 'No usable transit geometry. ' +
            [...new Set(model.worlds.map((w) => w.reason))].join(' · ') +
            '. Try TRAPPIST-1.'
        return
      }
      source = input = model.curve({
        span: Number($('Span').value),
        noise: Number($('Noise').value),
        indices,
      })
      count()
    }
    function search() {
      run.hidden = reset.hidden = remove.hidden = true
      count()
      const row = document.createElement('div')
      row.textContent = 'Searching the brightness samples…'
      $('Fits').append(row)
      job = drivers.runSurveySearch(
        drivers.createSurveySearch,
        input,
        { minPeriod: 0.5, maxPeriod: 10, detrend: true },
        ({ result, error }) => {
          if (!dialog.open || !row.isConnected) return
          reset.hidden = masks === 0
          if (error) {
            row.textContent = error
            return
          }
          fit = result.best
          const estimate = document.createElement('strong')
          estimate.textContent = fit.period.toFixed(5) + ' d'
          const info = document.createElement('span')
          info.textContent = fit.nSupporting + ' supporting crossings'
          const match = document.createElement('b')
          if (fit.detected) {
            const delta = (w) => Math.abs(fit.period / w.period - 1)
            const nearest = source.indices
              .map((i) => model.worlds[i])
              .sort((a, b) => delta(a) - delta(b))[0]
            if (delta(nearest) < 0.01) {
              match.style.color = nearest.color
              match.textContent =
                'Near ' + nearest.label + ' · ' + (100 * delta(nearest)).toFixed(3) + '% apart'
            } else match.textContent = 'No input within 1%'
          } else match.textContent = 'Below detection threshold'
          row.replaceChildren(estimate, info, match)
          remove.hidden = !fit.detected || masks >= 7
        },
      )
    }
    simulate()
  }
  return { open }
}
