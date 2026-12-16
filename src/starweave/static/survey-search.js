// Keep the whole solver inside this factory so Studio and the standalone
// viewer can pass the same implementation to a worker without external code.
export function createSurveySearch() {
  const isVector = (v) => Array.isArray(v) || (ArrayBuffer.isView(v) && Number.isInteger(v.length))
  const validFlux = (f) => Number.isFinite(f) && f >= 1e-50 && f <= 1e50
  function validate(time, flux) {
    if (
      !isVector(time) ||
      !isVector(flux) ||
      time.length !== flux.length ||
      time.length < 40 ||
      time.length > 20000
    ) {
      throw new Error('Provide between 40 and 20,000 matching time and flux values.')
    }
    for (let i = 0; i < time.length; i++) {
      if (!Number.isFinite(time[i]) || Math.abs(time[i]) > 1e8 || (i && time[i] <= time[i - 1])) {
        throw new Error('Times must be strictly increasing finite days within ±100 million days.')
      }
      if (!validFlux(flux[i])) {
        throw new Error('Provide positive finite flux values in a consistent scale.')
      }
    }
    return time[time.length - 1] - time[0]
  }

  function median(values) {
    values.sort((a, b) => a - b)
    const i = values.length >> 1
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
  }

  // Sliding median via a Fenwick tree of counts over sorted flux ranks.
  // Both updates and rank lookups are O(log n), even in dense intervals.
  function detrendFlux(time, flux) {
    const n = time.length
    const cadence = median(Array.from({ length: n - 1 }, (_, i) => time[i + 1] - time[i]))
    const halfWindow = Math.max(0.5, 5 * cadence)
    const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => flux[i] - flux[j])
    const ranks = new Int32Array(n)
    order.forEach((i, j) => {
      ranks[i] = j + 1
    })
    const tree = new Int32Array(n + 1)
    function update(i, delta) {
      for (let k = ranks[i]; k <= n; k += k & -k) tree[k] += delta
    }
    function atRank(rank) {
      let i = 0
      for (let step = 1 << Math.floor(Math.log2(n)); step; step >>= 1) {
        if (i + step <= n && tree[i + step] <= rank) {
          i += step
          rank -= tree[i]
        }
      }
      return flux[order[i]]
    }

    const trend = []
    let lo = 0,
      hi = 0
    while (lo < n) {
      let end = lo + 1
      while (end < n && time[end] - time[end - 1] <= 5 * cadence) end++
      for (let i = lo; i < end; i++) {
        while (hi < end && time[hi] - time[i] <= halfWindow) update(hi++, 1)
        while (time[i] - time[lo] > halfWindow) update(lo++, -1)
        const length = hi - lo
        trend.push((atRank((length - 1) >> 1) + atRank(length >> 1)) / 2)
      }
      while (lo < end) update(lo++, -1)
    }
    return trend
  }

  function scatter(flux) {
    const center = median(Array.from(flux))
    return Math.max(1e-9, 1.4826 * median(Array.from(flux, (f) => Math.abs(f - center))))
  }

  // The gain from two fitted levels over a constant is
  //   (outsideMean - insideMean)^2 * nInside * nOutside / n.
  // Centering once lets us score each folded window with two prefix sums.
  function makeFit(time, flux, noise, fine) {
    const n = time.length
    const mean = flux.reduce((a, b) => a + b, 0) / n
    const t = Float64Array.from(time, (value) => value - time[0])
    const residual = Float64Array.from(flux, (value) => mean - value)
    const bins = fine ? 1024 : 128
    const widths = fine
      ? [
          4, 6, 8, 10, 13, 16, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 64, 72, 84, 96, 112, 128,
          152, 176,
        ]
      : [1, 2, 3, 4, 6, 8, 12, 16, 22]
    const end = bins + widths[widths.length - 1]
    const sums = new Float64Array(end)
    const counts = new Int32Array(end)

    return function fit(period) {
      sums.fill(0)
      counts.fill(0)
      for (let i = 0; i < n; i++) {
        const phase = t[i] / period
        const bin = Math.floor((phase - Math.floor(phase)) * bins) + 1
        sums[bin] += residual[i]
        counts[bin]++
      }
      // Duplicate the start of the cycle so a box can straddle phase zero.
      sums.copyWithin(bins + 1, 1)
      counts.copyWithin(bins + 1, 1)
      for (let i = 1; i < end; i++) {
        sums[i] += sums[i - 1]
        counts[i] += counts[i - 1]
      }
      let power = 0,
        start = 0,
        width = bins / 32
      for (const w of widths) {
        for (let b = 0; b < bins; b++) {
          const sum = sums[b + w] - sums[b]
          if (sum <= 0) continue
          const inside = counts[b + w] - counts[b]
          if (inside < 3 || inside > n / 2) continue
          const value = (sum * sum) / (inside * (n - inside))
          if (value > power) {
            power = value
            width = w
            start = b
          }
        }
      }
      return {
        period,
        start: start / bins,
        width: width / bins,
        score: Math.sqrt(n * power) / noise,
      }
    }
  }

  function describe(time, flux, fit) {
    const { period, start, width, score } = fit
    let center = start + width / 2
    if (start + width > 1) center--
    const epoch = time[0] + period * center
    const events = []
    let inside = 0,
      nIn = 0,
      outside = 0,
      secondary = 0,
      nSecondary = 0
    let odd = 0,
      nOdd = 0
    for (let i = 0; i < time.length; i++) {
      const phase = (time[i] - time[0]) / period
      const offset = phase - Math.floor(phase) - start
      if ((offset < 0 ? offset + 1 : offset) < width) {
        const cycle = Math.round(phase - center) + 1
        let event = events[events.length - 1]
        if (!event || event.cycle !== cycle) {
          event = { cycle, time: epoch + (cycle - 1) * period, count: 0, depth: 0 }
          events.push(event)
        }
        event.count++
        event.depth += flux[i]
        inside += flux[i]
        nIn++
        if (cycle % 2) {
          odd += flux[i]
          nOdd++
        }
      } else {
        outside += flux[i]
        if (Math.abs(phase - center - Math.floor(phase - center) - 0.5) < width / 2) {
          secondary += flux[i]
          nSecondary++
        }
      }
    }
    const nOut = time.length - nIn
    const baseline = nOut ? outside / nOut : inside / nIn
    const depth = nIn && score ? Math.max(0, baseline - inside / nIn) : 0
    let nSupporting = 0
    for (const event of events) {
      event.depth = baseline - event.depth / event.count
      if (depth > 0 && event.count >= 2 && event.depth >= depth / 4) nSupporting++
    }
    return {
      period,
      epoch,
      duration: period * width,
      depth,
      baseline,
      score,
      nIn,
      events,
      nEvents: events.length,
      nSupporting,
      detected: score >= 8 && nSupporting >= 3,
      oddDepth: nOdd ? baseline - odd / nOdd : null,
      evenDepth: nIn > nOdd ? baseline - (inside - odd) / (nIn - nOdd) : null,
      secondaryDepth:
        nSecondary && nOut > nSecondary
          ? (outside - secondary) / (nOut - nSecondary) - secondary / nSecondary
          : null,
    }
  }

  function evaluate(time, flux, period) {
    const span = validate(time, flux)
    if (!Number.isFinite(period) || period < 0.2 || period > 100 || period > span / 2) {
      throw new Error('Choose a period of 0.2 to 100 days covering at least two cycles.')
    }
    const fit = makeFit(time, flux, scatter(flux), true)
    return describe(time, flux, fit(period))
  }

  function scan(time, input, { minPeriod = 0.5, maxPeriod = 10, detrend = true } = {}) {
    const span = validate(time, input)
    if (typeof detrend !== 'boolean') throw new Error('Use true or false for detrending.')
    if (
      !Number.isFinite(minPeriod) ||
      !Number.isFinite(maxPeriod) ||
      minPeriod < 0.2 ||
      maxPeriod > 100 ||
      minPeriod >= maxPeriod
    ) {
      throw new Error('Choose increasing period limits between 0.2 and 100 days.')
    }
    maxPeriod = Math.min(maxPeriod, span / 2)
    if (maxPeriod <= minPeriod) {
      throw new Error('Time span must exceed twice the shortest trial period.')
    }
    const trend = detrend
      ? detrendFlux(time, input)
      : Array(time.length).fill(median(Array.from(input)))
    const flux = Array.from(input, (f, i) => f / trend[i])
    if (!flux.every(validFlux))
      throw new Error('Flux variation is too large. Check the input units.')
    const noise = scatter(flux)
    const coarse = makeFit(time, flux, noise, false)
    const fine = makeFit(time, flux, noise, true)

    // Uniform frequency keeps the accumulated phase error independent of
    // period. Limit both trials and total sample folds for large uploads.
    const range = 1 / minPeriod - 1 / maxPeriod
    const steps = Math.min(
      16000,
      Math.floor(6e7 / time.length),
      Math.max(64, Math.ceil(range * span * 128)),
    )
    const step = range / steps
    const grid = []
    for (let i = 0; i <= steps; i++) {
      const period = i === 0 ? minPeriod : i === steps ? maxPeriod : 1 / (1 / minPeriod - i * step)
      grid.push(coarse(period))
    }
    const maxima = grid.filter(
      ({ score }, i) =>
        (!i || score > grid[i - 1].score) && (i === steps || score >= grid[i + 1].score),
    )
    maxima.sort((a, b) => b.score - a.score)
    // Keep independent starting locations, including possible harmonics.
    const seeds = []
    for (const peak of maxima) {
      if (seeds.every((p) => Math.abs(1 / p.period - 1 / peak.period) * span >= 0.35))
        seeds.push(peak)
      if (seeds.length === 10) break
    }

    // Two successively narrower passes around the strongest local peaks.
    const refined = seeds.map((seed) => {
      let best = fine(seed.period)
      for (const delta of [step / 5, step / 25]) {
        const frequency = 1 / best.period
        for (let j = -5; j <= 5; j++) {
          const period = 1 / (frequency + j * delta)
          if (!j || period < minPeriod || period > maxPeriod) continue
          const candidate = fine(period)
          if (candidate.score > best.score) best = candidate
        }
      }
      return best
    })
    refined.sort((a, b) => b.score - a.score)
    const peaks = refined.slice(0, 5).map((fit) => describe(time, flux, fit))
    const spectrum = new Map(grid.map((fit) => [fit.period, fit.score]))
    for (const fit of refined) spectrum.set(fit.period, fit.score)
    const periods = Array.from(spectrum.keys()).sort((a, b) => a - b)
    const scores = periods.map((p) => spectrum.get(p))
    return { best: peaks[0], peaks, periods, scores, flux, trend, noise, minPeriod, maxPeriod }
  }
  return { scan, evaluate }
}
