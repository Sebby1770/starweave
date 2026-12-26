// Keep labels, catalog periods and archive URLs outside the solver.
export function dopplerTools(dopplerEngine) {
  const numeric = ({ time, rv, error, starMass }) => ({ time, rv, error, starMass })
  const engine = dopplerEngine()
  const fields =
    'period amplitude offset eccentricity omega phase rms mass axis testRms nullRms'.split(' ')
  function report({ source, first, model }) {
    return {
      version: 1,
      source: source.id,
      observations: source.id === 'local' ? numeric(source) : null,
      trainCount: model.trainCount,
      models: [first, model]
        .filter(Boolean)
        .map((m) => Object.fromEntries(fields.map((k) => [k, m[k]]))),
    }
  }

  // One short-lived worker per request. Releasing a workspace cancels both
  // a pending search and its fallback if Blob workers are unavailable.
  function solve(dopplerEngine, { data, options }) {
    const engine = dopplerEngine()
    function find(period) {
      const result = engine.search(data, options)
      if (period != null) result.model = engine.fit(data, period, options)
      return result
    }
    const first = options.second ? find(options.firstPeriod).model : null
    if (first) data = { ...data, rv: Array.from(first.residuals) }
    const result = find(options.period)
    return { ...result, data, first }
  }
  function run(source, options, accept) {
    const payload = { data: numeric(source), options }
    let worker,
      url,
      timer,
      done = false
    function cancel() {
      done = true
      clearTimeout(timer)
      worker?.terminate()
    }
    function finish(response) {
      if (done) return
      cancel()
      accept(response)
    }
    function fallback() {
      if (done || timer !== undefined) return
      worker?.terminate()
      timer = setTimeout(() => {
        let result
        try {
          result = solve(dopplerEngine, payload)
        } catch (e) {
          return finish({ error: e.message })
        }
        finish({ result })
      }, 0)
    }
    function task() {
      self.onmessage = ({ data }) => {
        try {
          self.postMessage({ result: solve(dopplerEngine, data) })
        } catch (e) {
          self.postMessage({ error: e.message })
        }
      }
    }
    try {
      url = URL.createObjectURL(
        new Blob(
          [dopplerEngine.toString(), '\n', solve.toString(), '\n(', task.toString(), ')()'],
          { type: 'text/javascript' },
        ),
      )
      worker = new Worker(url)
      worker.onmessage = (e) => finish(e.data)
      worker.onerror = (e) => {
        e.preventDefault()
        fallback()
      }
      worker.onmessageerror = fallback
      worker.postMessage(payload)
    } catch {
      fallback()
    } finally {
      if (url) URL.revokeObjectURL(url)
    }
    return cancel
  }

  function parse(text, mass, name) {
    if (!Number.isFinite(mass) || mass < 0.0001 || mass > 10000)
      throw new Error('Enter a stellar mass from 0.0001 to 10,000 Suns.')
    const lines = text.trim().split(/\r?\n/)
    const keys = lines
      .shift()
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
    const indices = ['time', 'rv', 'error'].map((k) => keys.indexOf(k))
    if (indices.includes(-1) || new Set(keys).size !== keys.length)
      throw new Error('Use unique headers including time,rv,error.')
    if (lines.length < 12 || lines.length > 5000) throw new Error('Choose 12 to 5,000 rows.')
    const series = {
      id: 'local',
      name:
        name
          .replace(/\.csv$/i, '')
          .slice(0, 56)
          .replace(/[\uD800-\uDBFF]$/, '') || 'My data',
      instrument: 'Local CSV',
      starMass: mass,
      time: [],
      rv: [],
      error: [],
    }
    const num = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
    let last = -Infinity
    lines.forEach((line, i) => {
      const cols = line.split(',').map((s) => s.trim())
      const [t, v, s] = indices.map((k) => (num.test(cols[k]) ? Number(cols[k]) : NaN))
      if (
        cols.length !== keys.length ||
        !(Math.abs(t) <= 1e8 && t > last && Math.abs(v) <= 1e7 && s >= 1e-6 && s <= 1e7)
      )
        throw new Error(
          'Check row ' +
            (i + 2) +
            '. Times must increase and uncertainties must be positive. Use numeric values.',
        )
      if (!i) series.epoch = t
      last = t
      const day = t - series.epoch
      if (i && day <= series.time.at(-1))
        throw new Error('Time must increase on row ' + (i + 2) + '.')
      series.time.push(day)
      series.rv.push(v)
      series.error.push(s)
    })
    if (last - series.epoch < 1 || last - series.epoch > 1e8)
      throw new Error('Use a span of 1 to 100 million days.')
    return series
  }
  function table({ source, first, model }) {
    const rows = ['time,rv,error,prediction,residual,subset']
    source.time.forEach((t, i) => {
      const y = engine.predict(model, t) + (first ? engine.predict(first, t) : 0)
      rows.push(
        [
          t + source.epoch,
          source.rv[i],
          source.error[i],
          y,
          source.rv[i] - y,
          i < model.trainCount ? 'train' : 'test',
        ].join(','),
      )
    })
    return rows.join('\n') + '\n'
  }
  function at(m, phase) {
    const t = m.period * phase
    const rv = engine.predict(m, t) - m.offset
    return {
      ...engine.orbit(m, t),
      phase,
      rv,
      velocity: rv / (m.amplitude || 1),
      omega: m.omega,
      eccentricity: m.eccentricity,
    }
  }
  return { engine, run, report, parse, table, at }
}
