// Synthetic photometry with a known trajectory and known unocculted flux.
// Keep the inference path independent of the simulated planet's true radius.
export function createPhotometer(overlap) {
  function fit(samples, sigma) {
    // Radius ratio 0.35 covers the largest planet and smallest allowed star.
    const loss = (ratio) => {
      let sum = 0
      for (const s of samples) {
        const residual = (s.drop - overlap(s.distance, ratio)) / sigma
        sum += residual * residual
      }
      return sum
    }
    const flat = loss(0)
    const lower = Math.max(0, Math.min(...samples.map((s) => s.distance)) - 1)
    const upper = 0.35
    if (lower >= upper) return { ratio: 0, improvement: 0, detected: false }
    // Bracket the smallest residual on a grid before local refinement. In a
    // grazing event the objective may be perfectly flat at small ratios.
    const step = (upper - lower) / 96
    let best = lower,
      min = flat
    for (let i = 1; i <= 96; i++) {
      const ratio = lower + i * step
      const l = loss(ratio)
      if (l < min) {
        min = l
        best = ratio
      }
    }
    let a = Math.max(lower, best - step),
      b = Math.min(upper, best + step)
    for (let i = 0; i < 42; i++) {
      const left = (2 * a + b) / 3,
        right = (a + 2 * b) / 3
      if (loss(left) < loss(right)) b = right
      else a = left
    }
    const ratio = (a + b) * 0.5
    const improvement = Math.max(0, flat - loss(ratio))
    // A display threshold for this simulation, not a significance estimate.
    return { ratio, improvement, detected: improvement >= 25 }
  }
  function measure(event, noise, seed) {
    let hash = 2166136261
    for (const ch of seed) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619)
    const random = () => {
      hash = (Math.imul(1664525, hash) + 1013904223) >>> 0
      return (hash + 0.5) / 4294967296
    }
    const sigma = noise * 1e-6
    const samples = event.curve.map((ideal, i) => {
      const t = i / (event.curve.length - 1)
      const point = event.sample(t)
      const gaussian = Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())
      return {
        day: event.days(t),
        distance: point.front ? Math.hypot(point.x, point.z) : 2,
        drop: ideal + gaussian * sigma,
      }
    })
    const result = fit(samples, sigma)
    return {
      ...result,
      noise,
      samples,
      curve: samples.map((s) => (result.detected ? overlap(s.distance, result.ratio) : 0)),
    }
  }
  function csv(result) {
    const header = 'day,separation_star_radii,observed_flux,noise_ppm,model_flux'
    const rows = result.samples.map(({ day, distance, drop }, i) =>
      [
        day.toFixed(12),
        distance.toFixed(10),
        (1 - drop).toFixed(12),
        result.noise,
        (1 - result.curve[i]).toFixed(12),
      ].join(','),
    )
    return [header, ...rows, ''].join('\n')
  }
  return { measure, fit, csv }
}
