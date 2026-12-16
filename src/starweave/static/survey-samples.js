// Only the two numeric vectors and search limits cross the worker boundary.
// The reference periods are for the comparison panel after a blind scan.
export function surveySamples(dynamics) {
  const limit = 2 * 1024 * 1024
  const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
  function parseCSV(text, name = 'Imported data') {
    const rows = text.trim().split(/\r?\n/)
    const header = rows
      .shift()
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
    const columns = [
      ['time', 'flux'],
      ['day', 'relative_flux'],
    ].find((pair) => pair.every((key) => header.includes(key)))
    if (!columns || new Set(header).size !== header.length || header.includes(''))
      throw new Error('Use a CSV header with time,flux or day,relative_flux. Time is in days.')
    if (rows.length < 40 || rows.length > 20000)
      throw new Error('Choose a light curve with 40 to 20,000 observations.')
    const [t, f] = columns.map((key) => header.indexOf(key))
    const time = [],
      flux = []
    for (const [i, line] of rows.entries()) {
      const cells = line.split(',').map((s) => s.trim())
      const value = (j) => (numeric.test(cells[j]) ? Number(cells[j]) : NaN)
      const x = value(t),
        y = value(f)
      if (cells.length !== header.length || !Number.isFinite(x) || !Number.isFinite(y) || y <= 0)
        throw new Error('Check row ' + (i + 2) + '. Use finite times and positive flux values.')
      if (i && x <= time[i - 1]) throw new Error('Times must increase. Check row ' + (i + 2) + '.')
      time.push(x)
      flux.push(y)
    }
    return {
      id: 'local',
      name: name.replace(/\.csv$/i, '').slice(0, 60) || 'Imported data',
      mission: 'Local CSV',
      time,
      flux,
    }
  }

  // Independent circular central transits sampled with irregular cadence,
  // low frequency drift, Gaussian errors and two observing gaps.
  function simulate(kind) {
    let seed = 0x9ed4c5
    const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) + 0.5) / 4294967296
    const time = [],
      flux = []
    function dip(t, period, epoch, radiusRatio) {
      const phase = (t - epoch) / period
      const angle = 2 * Math.PI * (phase - Math.round(phase))
      if (Math.abs(angle) >= Math.PI / 2) return 0
      const distance = (149597870.7 / 695700) * Math.cbrt((period / 365.25) ** 2)
      return dynamics.overlap(distance * Math.abs(Math.sin(angle)), radiusRatio)
    }
    for (let i = 0; i < 3000; i++) {
      const t = (i + rand() * 0.25) / 72
      if ((t > 8 && t < 9.4) || (t > 24.4 && t < 25.1) || rand() < 0.045) continue
      const noise = 0.00065 * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand())
      let loss = 0
      if (kind === 'twin') loss = dip(t, 2.82, 0.84, 0.098) + dip(t, 5.19, 1.2, 0.066)
      if (kind === 'binary') loss = dip(t, 4.78, 0.65, 0.127) + dip(t, 4.78, 3.04, 0.1)
      time.push(t)
      flux.push(1 + 0.0013 * Math.sin(1.17 * t) - loss + noise)
    }
    const cases = {
      twin: [
        'Two planets',
        'Two injected periods',
        'Mask the strongest signal and search again to find the second planet.',
      ],
      binary: [
        'Eclipsing pair',
        'Injected orbital period',
        'The two dips have different depths. Compare odd and even events, then try twice the period.',
      ],
      quiet: [
        'Quiet star',
        'No injected transit',
        'Only noise and slow variability. A search always finds a maximum, even when there is no planet.',
      ],
    }
    const [name, referenceName, note] = cases[kind]
    return { id: kind, name, mission: 'Simulation', time, flux, referenceName, note }
  }

  function masked(source, candidate) {
    if (!candidate) return source
    const { epoch, period, duration } = candidate
    const time = [],
      flux = []
    for (let i = 0; i < source.time.length; i++) {
      const cycles = (source.time[i] - epoch) / period
      // Include a margin for ingress/egress beyond the fitted box.
      if (Math.abs(cycles - Math.round(cycles)) * period <= duration * 0.8) continue
      time.push(source.time[i])
      flux.push(source.flux[i])
    }
    return { time, flux }
  }
  return { parseCSV, simulate, masked, limit }
}
