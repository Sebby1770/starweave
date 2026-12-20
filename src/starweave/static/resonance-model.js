// Index by period throughout. Audio, the orbital display and the light curve
// share the same illustrative conjunctions, with day zero at an arbitrary epoch.
const phases = [0.86, 0.28, 0.62, 0.37, 0.95, 0.73, 0.13, 0.48]
const colors = [
  '#ff9266',
  '#ffce79',
  '#b6e489',
  '#63edd7',
  '#77bbff',
  '#b69aff',
  '#f89aca',
  '#e1e5f5',
]
const AU = 149597870.7
const SUN = 695700
const EARTH = 6371
const TAU = 2 * Math.PI
const positive = (x) => Number.isFinite(x) && x > 0

function periodRatio(inner, outer) {
  const ratio = outer.period / inner.period
  let numerator = 1,
    denominator = 1,
    error = ratio - 1
  for (let d = 1; d <= 8; d++) {
    for (let n = d; n <= 12; n++) {
      const delta = ratio / (n / d) - 1
      if (Math.abs(delta) < Math.abs(error)) {
        numerator = n
        denominator = d
        error = delta
      }
    }
  }
  return { inner: inner.name, outer: outer.name, ratio, numerator, denominator, error }
}

function geometry(period, radius, orbit, starRadius) {
  if (!period) return { reason: 'Missing orbital period' }
  if (!orbit) return { reason: 'Missing stellar mass' }
  if (!starRadius) return { reason: 'Missing stellar radius' }
  if (!radius) return { reason: 'Missing planet radius' }
  const r = (radius * EARTH) / (starRadius * SUN)
  const a = (orbit * AU) / (starRadius * SUN)
  if (r >= 1) return { reason: 'Planet must be smaller than the star' }
  if (a <= 1 + r) return { reason: 'Orbit intersects the star' }
  return { r, a, duration: (period / Math.PI) * Math.asin((1 + r) / a), depth: r * r }
}

// All projected centers lie on the same diameter. Between disk edges and
// intersections, a single arc bounds the blocked strip above and below it.
// Integrate that arc once, even if two planets cover the same part of the star.
function unionLoss(disks) {
  const star = { x: 0, r: 1 }
  const cuts = [-1, 1]
  const all = [star, ...disks]
  for (let i = 1; i < all.length; i++) {
    const p = all[i]
    cuts.push(Math.max(-1, p.x - p.r), Math.min(1, p.x + p.r))
    for (let j = 0; j < i; j++) {
      const q = all[j]
      if (q.x === p.x) continue
      const x = (p.x + q.x + (q.r ** 2 - p.r ** 2) / (p.x - q.x)) / 2
      if (x > -1 && x < 1) cuts.push(x)
    }
  }
  cuts.sort((a, b) => a - b)
  function integral({ x, r }, edge) {
    const u = Math.max(-1, Math.min(1, (edge - x) / r))
    return r ** 2 * (Math.asin(u) + u * Math.sqrt(1 - u ** 2))
  }
  let area = 0
  for (let i = 1; i < cuts.length; i++) {
    const left = cuts[i - 1],
      right = cuts[i],
      x = (left + right) / 2
    let arc,
      tallest = 0
    for (const p of disks) {
      const height2 = p.r ** 2 - (x - p.x) ** 2
      if (height2 > tallest) {
        arc = p
        tallest = height2
      }
    }
    if (!arc) continue
    if (tallest > 1 - x * x) arc = star
    area += integral(arc, right) - integral(arc, left)
  }
  return Math.max(0, Math.min(1, area / Math.PI))
}

function gaussian(host) {
  let seed = 2246822519
  for (const c of host) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  const uniform = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(TAU * uniform())
}

export function resonanceModel(planets, dynamics) {
  if (
    !planets.length ||
    planets.length > colors.length ||
    planets.some((p) => p.host !== planets[0].host)
  )
    throw new RangeError('Choose one host with one to eight planets.')
  const sorted = planets
    .slice()
    .sort(
      (a, b) =>
        (positive(a.period) ? a.period : Infinity) - (positive(b.period) ? b.period : Infinity),
    )
  const host = sorted[0].host
  const first = (key) => sorted.find((p) => positive(p[key]))?.[key] ?? null
  const starMass = first('starMass'),
    starRadius = first('starRadius'),
    temperature = first('temperature')
  const bodies = []
  const worlds = sorted.map((p, index) => {
    const period = positive(p.period) ? p.period : null
    const radius = positive(p.radius) ? p.radius : null
    const orbit = period && starMass ? Math.cbrt(starMass * (period / 365.25) ** 2) : null
    const body = geometry(period, radius, orbit, starRadius)
    bodies.push(body)
    return {
      name: p.name,
      label: p.name.match(/(?:\s([a-zA-Z])|\.(\d+))$/)?.[0].trim() ?? String(index + 1),
      period,
      radius,
      orbit,
      phase: phases[index],
      color: colors[index],
      eligible: !body.reason,
      reason: body.reason ?? null,
      duration: body.duration ?? null,
      depth: body.depth ?? null,
    }
  })
  const base = worlds[0].period
  const eligible = worlds.flatMap((w, i) => (w.eligible ? [i] : []))
  const ratios = []
  for (let i = 1; i < worlds.length && worlds[i].period; i++)
    ratios.push(periodRatio(worlds[i - 1], worlds[i]))

  function beats(startDay, endDay) {
    if (!Number.isFinite(startDay) || !Number.isFinite(endDay) || endDay < startDay)
      throw new RangeError('Choose a finite, increasing time window.')
    const events = []
    if (endDay === startDay) return events
    for (const [index, { period, phase }] of worlds.entries()) {
      if (!period) continue
      // Compare computed timestamps themselves to avoid rounding away a beat
      // at a shared endpoint when scheduling adjacent audio buffers.
      const first = Math.floor(startDay / period + phase)
      const last = Math.ceil(endDay / period + phase)
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last))
        throw new RangeError('The requested time is outside the playable range.')
      for (let cycle = first; cycle <= last; cycle++) {
        const day = (cycle - phase) * period
        if (day >= endDay) break
        if (day < startDay) continue
        if (events.length >= 20000) throw new RangeError('Choose a shorter playback window.')
        events.push({ day, index })
      }
    }
    return events.sort((a, b) => a.day - b.day || a.index - b.index)
  }

  function curve({ span = 40, noise = 200, indices = eligible } = {}) {
    if (!Number.isFinite(span) || span < 2 || span > 365)
      throw new RangeError('Choose a simulation length of 2 to 365 days.')
    if (!Number.isFinite(noise) || noise < 0 || noise > 10000)
      throw new RangeError('Choose 0 to 10,000 ppm of noise.')
    if (!Array.isArray(indices)) throw new RangeError('Choose planet indices as an array.')
    const included = eligible.filter((i) => indices.includes(i))
    if (!included.length) throw new RangeError('Choose a planet with transit geometry.')
    const time = [],
      flux = []
    const sampleNoise = gaussian(host)
    const intervals = Math.min(19999, Math.ceil(span * 144))
    for (let i = 0; i <= intervals; i++) {
      const t = span * (i / intervals)
      time.push(t)
      const disks = []
      for (const index of included) {
        const { phase, period, duration } = worlds[index]
        const cycle = t / period + phase
        const offset = cycle - Math.round(cycle)
        if (Math.abs(offset) * period >= duration / 2) continue
        const { a, r } = bodies[index]
        disks.push({ x: a * Math.sin(TAU * offset), r })
      }
      let loss = 0
      if (disks.length === 1) loss = dynamics.overlap(Math.abs(disks[0].x), disks[0].r)
      else if (disks.length > 1) loss = unionLoss(disks)
      flux.push(Math.max(1e-12, 1 - loss + noise * 1e-6 * sampleNoise()))
    }
    const crossings = beats(0, span).filter((b) => included.includes(b.index)).length
    return { time, flux, span, noise, indices: included, crossings }
  }
  return { host, starMass, starRadius, temperature, worlds, base, ratios, eligible, beats, curve }
}
