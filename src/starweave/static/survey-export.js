export function surveyExport(state, plots, star) {
  const { input, source, fit, result, options, mask } = state
  const stem = 'starweave-' + source.id
  function save(suffix, body, type) {
    const a = document.createElement('a')
    a.download = stem + suffix
    a.href = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], { type }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  function csv(name, columns, rows) {
    save(
      '-' + name + '.csv',
      columns + '\n' + rows.map((row) => row.join(',') + '\n').join(''),
      'text/csv',
    )
  }
  const timeSystem = source.kic ? 'BKJD' : 'input days'
  function report() {
    const { time, flux, ...target } = source
    const summary = ({ events, ...item }) => item
    const data = {
      version: 1,
      method: 'Starweave Survey / binned box least squares',
      target,
      timeSystem,
      settings: options,
      mask: mask ? summary(mask) : null,
      observations: { time, flux },
      pointsUsed: input.time.length,
      selected: fit,
      peaks: result.peaks.map(summary),
      trialCount: result.periods.length,
      noise: result.noise,
      limits:
        'Exploratory fit only. Scores are not calibrated probabilities. Duration is the fitted box width.',
    }
    save('.json', JSON.stringify(data, null, 2) + '\n', 'application/json')
  }
  function image() {
    const canvas = document.createElement('canvas')
    canvas.width = 3840
    canvas.height = 2160
    const ctx = canvas.getContext('2d')
    ctx.scale(3, 3)
    ctx.fillStyle = '#101117'
    ctx.fillRect(0, 0, 1280, 720)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, 1280, 265)
    ctx.clip()
    star.draw(ctx, 1280, 265, 0, fit.detected ? fit.depth : 0, source.name)
    ctx.restore()
    function line(text, x, y, size, color = '#eeeeff', weight = 500) {
      ctx.fillStyle = color
      ctx.font = weight + ' ' + size + 'px Inter,system-ui,sans-serif'
      ctx.fillText(text, x, y, 600)
    }
    line('STARWEAVE   /   SURVEY', 44, 47, 13, '#d7c6ff', 680)
    line(source.name, 42, 112, 46, '#ffffff', 670)
    line(
      source.mission +
        '    ·    ' +
        input.time.length +
        ' samples' +
        (mask ? '    ·    masked' : '') +
        '    ·    ' +
        (fit.detected ? 'Periodic dip' : 'No clear detection'),
      45,
      145,
      15,
    )
    line(
      fit.period.toFixed(5) +
        ' days     /     ' +
        (fit.depth * 100).toFixed(3) +
        '% depth     /     ' +
        (24 * fit.duration).toFixed(2) +
        ' h box width',
      44,
      212,
      19,
    )
    line('Illustration', 1165, 244, 12)
    for (const [i, draw] of [plots.curve, plots.spectrum].entries()) {
      const x = 42 + i * 618
      line(i ? 'Periodogram' : 'Folded light curve', x, 323, 18, '#f4f1ff', 620)
      ctx.save()
      ctx.translate(x, 350)
      draw(ctx, 572, 260, state)
      ctx.restore()
    }
    line(
      source.kic ? 'NASA Kepler   /   STScI MAST   /   Q1   /   KIC ' + source.kic : source.mission,
      43,
      672,
      13,
      '#adadbf',
    )
    line('Exploratory box fit   ·   Scores are not probabilities', 840, 672, 13, '#adadbf')
    canvas.toBlob((blob) => {
      if (blob) save('.png', blob)
    })
  }
  return [
    ['image', '4K figure', 'Illustration, folded observations and periodogram', image],
    ['code', 'Analysis JSON', 'Input, settings, mask, ranked peaks and selected fit', report],
    [
      'timeline',
      'Light curve CSV',
      'Time, input flux, trend, normalized flux and phase',
      () =>
        csv(
          'curve',
          'time,flux,trend,normalized_flux,offset_days',
          input.time.map((t, i) => [
            t,
            input.flux[i],
            result.trend[i],
            result.flux[i],
            plots.phase(t, fit),
          ]),
        ),
    ],
    [
      'transit',
      'Events CSV',
      'Predicted midpoints, observed depths and sample counts',
      () =>
        csv(
          'events',
          'cycle,center_days,depth,samples',
          fit.events.map((e) => [e.cycle, e.time, e.depth, e.count]),
        ),
    ],
    [
      'audio',
      'Periodogram CSV',
      'All trial periods and search scores',
      () =>
        csv(
          'periods',
          'period_days,score',
          result.periods.map((p, i) => [p, result.scores[i]]),
        ),
    ],
  ]
}
