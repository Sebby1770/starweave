// Forecasts are scored on exactly the same last quarter, in the original
// velocity frame. In particular, the two-signal prediction sums both fits.
export function dopplerCompare({
  tools,
  modal,
  dialog,
  content,
  message,
  action,
  save,
  source,
  options,
  apply,
}) {
  const { time, rv, error, name } = source
  const { min, max } = options
  const settings = { min, max, holdout: true, second: false, eccentric: false }
  const candidates = [
    ['Circular', settings],
    ['Eccentric', { ...settings, eccentric: true }],
    ['Two signals', { ...settings, second: true }],
  ]
  const n = Math.floor(0.75 * time.length)
  const count = time.length - n
  const fmt = (v) => Number(v.toPrecision(4)).toString()
  const runs = []
  modal('Which model predicts best?', true)
  dialog.style.setProperty('--comparison-width', '750px')
  message(
    name +
      ' · Fit the first ' +
      n +
      ' velocities and predict the last ' +
      count +
      '. Each search starts fresh between ' +
      min +
      ' and ' +
      max +
      ' days. Lower error is better.',
  )
  const area = document.createElement('div')
  area.id = 'dpComparePanel'
  area.innerHTML = `
    <div class="dpScores" id="dpScores"><div><span>Model</span><span>Fit error</span><span>Test error</span></div></div>
    <p role="status" id="dpVerdict">Testing models…</p>
    <div id="dpScatter" hidden>
     <div class="dpRow"><strong id="dpCaption"></strong><span>Velocity · m/s</span></div>
     <canvas id="dpPredictions" aria-label="Measured and predicted velocities, connected by a line for each test observation"></canvas>
     <div class="dpRow"><span>Earlier</span><span><b>● Measured</b>　<i>◇ Predicted</i></span><span>Later</span></div>
    </div>
    <div class="dpRow" id="dpSave"></div>`
  content.append(area)
  const $ = (id) => area.querySelector('#dp' + id)
  const weights = error.map((e) => 1 / (e * e))
  function mean(values, a, b) {
    let sum = 0,
      w = 0
    for (let i = a; i < b; i++) {
      sum += values[i] * weights[i]
      w += weights[i]
    }
    return sum / w
  }
  function add(label, forecast, params) {
    const squares = rv.map((y, i) => (y - forecast[i]) ** 2)
    runs.push({
      label,
      forecast,
      params,
      train: Math.sqrt(mean(squares, 0, n)),
      test: Math.sqrt(mean(squares, n, rv.length)),
    })
  }
  const baseline = mean(rv, 0, n)
  add(
    'Constant',
    time.map(() => baseline),
    null,
  )
  let selected, cancel, observer
  function plot() {
    const canvas = $('Predictions')
    if (!selected || !canvas.clientWidth) return
    const c = canvas.getContext('2d'),
      w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = w * dpr
    canvas.height = h * dpr
    c.scale(dpr, dpr)
    const data = runs.flatMap((r) => r.forecast.slice(n)).concat(rv.slice(n))
    const low = Math.min(...data),
      high = Math.max(...data)
    const gap = (high - low) * 0.1 || 1
    const top = high + gap,
      bottom = low - gap
    const y = (v) => h - ((v - bottom) / (top - bottom)) * h
    c.font = '11px Inter, sans-serif'
    for (let j = 1; j < 5; j++) {
      const v = bottom + ((top - bottom) * j) / 5
      c.fillStyle = '#aab9d4'
      c.fillText(fmt(v), 1, y(v) + 3, 47)
      c.fillStyle = '#34394d'
      c.fillRect(51, y(v), w - 51, 1)
    }
    for (let i = n; i < rv.length; i++) {
      const x = 53 + ((w - 60) * (i - n + 0.5)) / count
      const p = y(selected.forecast[i]),
        v = y(rv[i])
      c.strokeStyle = '#8983b1'
      c.lineWidth = 1
      c.beginPath()
      c.moveTo(x, p)
      c.lineTo(x, v)
      c.stroke()
      const r = Math.max(1.6, Math.min(4, ((w - 60) / count) * 0.32))
      c.fillStyle = '#80efd8'
      c.beginPath()
      c.arc(x, v, r, 0, 2 * Math.PI)
      c.fill()
      c.save()
      c.translate(x, p)
      c.rotate(Math.PI / 4)
      c.strokeStyle = '#ffc689'
      c.lineWidth = 1.6
      c.strokeRect(-r, -r, r * 2, r * 2)
      c.restore()
    }
  }
  function select(row) {
    selected = row
    for (const r of runs) r.button.setAttribute('aria-pressed', String(row === r))
    $('Caption').textContent = row.label + ' · ' + count + ' test observations'
    $('Scatter').hidden = false
    $('Save').firstChild.disabled = !row.params
    plot()
  }
  function download() {
    const csv = [
      ['time', 'rv', 'error', ...runs.map((r) => r.label.toLowerCase().replace(' ', '_'))].join(
        ',',
      ),
    ]
    for (let i = n; i < rv.length; i++)
      csv.push(
        [source.epoch + time[i], rv[i], error[i], ...runs.map((r) => r.forecast[i])].join(','),
      )
    save('doppler-predictions.csv', new Blob([csv.join('\n') + '\n'], { type: 'text/csv' }))
  }
  function display() {
    const scale = Math.max(...runs.flatMap((r) => [r.train, r.test]), 1e-15)
    const best = runs.reduce((a, b) => (a.test <= b.test ? a : b))
    for (const r of runs) {
      const b = document.createElement('button')
      r.button = b
      const name = document.createElement('span')
      name.textContent = r.label
      b.append(name)
      for (const key of ['train', 'test']) {
        const item = document.createElement('span')
        const bar = document.createElement('i')
        bar.style.width = (100 * r[key]) / scale + '%'
        item.textContent = fmt(r[key])
        item.append(bar)
        b.append(item)
      }
      b.onclick = () => select(r)
      $('Scores').append(b)
    }
    $('Verdict').textContent =
      'The lowest test error is ' +
      fmt(best.test) +
      ' m/s (' +
      best.label.toLowerCase() +
      '). Select a row to inspect its predictions.'
    $('Save').append(
      action(
        'Open fit',
        () => {
          dialog.close()
          apply(selected.params)
        },
        'right',
        'primary',
      ),
      action('Predictions CSV', download, 'download'),
    )
    select(best)
    observer = new ResizeObserver(plot)
    observer.observe($('Predictions'))
    message(
      'Errors are weighted RMS in m/s. The two-signal model fits a second circular orbit after subtracting the first. To independently evaluate a model chosen here, test it on new observations.',
    )
  }
  function next(i) {
    if (!dialog.open || !area.isConnected) return
    if (i === candidates.length) return display()
    const [label, params] = candidates[i]
    cancel = tools.run(source, params, ({ result, error }) => {
      if (!area.isConnected || !dialog.open) return
      if (error) {
        message(label + ' unavailable. ' + error)
      } else {
        const { model, first } = result
        add(
          label,
          time.map(
            (t) => tools.engine.predict(model, t) + (first ? tools.engine.predict(first, t) : 0),
          ),
          params,
        )
      }
      next(i + 1)
    })
  }
  dialog.addEventListener(
    'close',
    () => {
      cancel?.()
      observer?.disconnect()
    },
    { once: true },
  )
  next(0)
}
