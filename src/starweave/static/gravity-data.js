// The catalog supplies masses and periods. The starting phases are the same
// illustrative ones as the System player. No state vectors come from a file.
export function gravityData(db, resonanceModel) {
  const AU = 149597870.7
  const between = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
  function catalog(planet) {
    const model = resonanceModel(db.hosts.get(planet.host))
    const bodies = [],
      skipped = []
    for (const world of model.worlds) {
      const { mass, provenance } = db.byName.get(world.name)
      if (!world.period || !(mass > 0)) skipped.push(world.name)
      else bodies.push({ ...world, mass, provenance })
    }
    const { host, starMass, temperature } = model
    const target = bodies.findIndex((b) => b.name === planet.name)
    return { host, starMass, temperature, bodies, skipped, target }
  }
  function valid({ kick, massFactor, laps }) {
    return (
      between(kick, -30, 50) &&
      between(massFactor, 0.1, 100) &&
      Number.isInteger(laps) &&
      between(laps, 1, 160)
    )
  }
  function distance(q, i, j, offset = 0) {
    return Math.hypot(q[i + offset] - q[j + offset], q[i + offset + 1] - q[j + offset + 1])
  }
  // Compare positions in each star's rest frame. A mass change alters the
  // barycentre at t=0, even though every star-relative position is unchanged.
  function traces(input, result, focus) {
    const { count, baseline: a, experiment: b } = result
    const stride = (input.bodies.length + 1) * 4
    const cols = { radius: 'AU', speed: 'km/s', gap: 'km', wobble: 'm/s', energy: 'ppm' }
    const series = {}
    for (const [key, unit] of Object.entries(cols))
      series[key] = { unit, baseline: new Float64Array(count), experiment: new Float64Array(count) }
    let peak = 0,
      near = null,
      maxEnergy = 0,
      maxAngular = 0
    for (let sample = 0; sample < count; sample++) {
      const star = sample * stride
      const k = star + (focus + 1) * 4
      for (const key of ['baseline', 'experiment']) {
        const { state: q, energy, angular } = result[key]
        series.radius[key][sample] = distance(q, k, star)
        series.speed[key][sample] = (distance(q, k, star, 2) * AU) / 86400
        series.wobble[key][sample] = (Math.hypot(q[star + 2], q[star + 3]) * AU * 1000) / 86400
        series.energy[key][sample] = energy[sample] * 1e6
        maxEnergy = Math.max(maxEnergy, Math.abs(energy[sample]))
        maxAngular = Math.max(maxAngular, Math.abs(angular[sample]))
      }
      const axis = (j) => b.state[k + j] - b.state[star + j] - (a.state[k + j] - a.state[star + j])
      const gap = sample === 0 ? 0 : Math.hypot(axis(0), axis(1)) * AU
      series.gap.experiment[sample] = gap
      if (gap > series.gap.experiment[peak]) peak = sample
      for (let i = 0; i < input.bodies.length; i++) {
        if (i === focus) continue
        const d = distance(b.state, k, star + 4 * (i + 1)) * AU
        if (!near || d < near.distance) near = { distance: d, index: i, sample }
      }
    }
    return { series, peak, near, maxEnergy, maxAngular }
  }
  function snapshot(input, result, sample) {
    const { host, starMass, target, massFactor, kick, laps } = input
    const bodies = input.bodies.map(({ name, mass, period, phase }) => ({
      name,
      mass,
      period,
      phase,
    }))
    const stride = 4 * (bodies.length + 1)
    const run = ({ state }) => ({
      state: Array.from(state.subarray(stride * sample, stride * (sample + 1))),
    })
    return {
      version: 1,
      input: { host, starMass, bodies, target, massFactor, kick, laps },
      sample,
      day: sample * result.dt,
      baseline: run(result.baseline),
      experiment: run(result.experiment),
    }
  }
  // Strictly match the portable snapshot to this catalog before running it.
  function read(report) {
    const problem = () => {
      throw new Error('Choose a Gravity snapshot from this catalog.')
    }
    const fields = (obj, keys) => {
      const names = keys.split(' ')
      if (
        !obj ||
        typeof obj !== 'object' ||
        Object.keys(obj).length !== names.length ||
        !names.every((k) => Object.hasOwn(obj, k))
      )
        problem()
    }
    fields(report, 'version input sample day baseline experiment')
    const input = report.input
    fields(input, 'host starMass bodies target massFactor kick laps')
    if (
      report?.version !== 1 ||
      !input ||
      !valid(input) ||
      !Array.isArray(input.bodies) ||
      !Number.isInteger(input.target)
    )
      problem()
    const planet = db.byName.get(input.bodies[input.target]?.name)
    if (!planet) problem()
    const base = catalog(planet)
    if (
      !base.starMass ||
      base.host !== input.host ||
      base.starMass !== input.starMass ||
      base.target !== input.target ||
      base.bodies.length !== input.bodies.length
    )
      problem()
    for (const [i, b] of base.bodies.entries()) {
      fields(input.bodies[i], 'name mass period phase')
      if (['name', 'mass', 'phase', 'period'].some((k) => input.bodies[i]?.[k] !== b[k])) problem()
    }
    if (
      !Number.isInteger(report.sample) ||
      !between(report.sample, 0, 32 * input.laps) ||
      report.day !== (report.sample * base.bodies[0].period) / 32
    )
      problem()
    for (const run of [report.baseline, report.experiment]) {
      fields(run, 'state')
      if (
        !Array.isArray(run?.state) ||
        run.state.length !== 4 * (base.bodies.length + 1) ||
        !run.state.every(Number.isFinite)
      )
        problem()
    }
    const { massFactor, kick, laps } = input
    return { planet, input: { ...base, massFactor, kick, laps } }
  }
  function matches(input, result, report) {
    if (report.sample >= result.count) return false
    const actual = snapshot(input, result, report.sample)
    return ['baseline', 'experiment'].every((key) =>
      actual[key].state.every(
        (n, i) => Math.abs(n - report[key].state[i]) <= 1e-9 * Math.max(Math.abs(n), 1e-5),
      ),
    )
  }
  // A note marks the upward crossing of the positive x axis in the fixed
  // simulation frame. Refine sampled crossings with position and velocity.
  function tones(input, result) {
    const worlds = input.bodies
    const stride = 4 * (worlds.length + 1)
    const { state } = result.experiment
    const events = []
    for (let sample = 1; sample < result.count; sample++) {
      const base = (sample - 1) * stride
      for (let index = 0; index < worlds.length; index++) {
        const offset = base + 4 * (index + 1)
        const value = (step, k) =>
          state[offset + step * stride + k] - state[base + step * stride + k]
        if (value(0, 1) > 0 || value(1, 1) <= 0) continue
        function at(t, k) {
          const u = 1 - t
          return (
            u * u * (1 + 2 * t) * value(0, k) +
            t * t * (1 + 2 * u) * value(1, k) +
            result.dt * t * u * (u * value(0, k + 2) - t * value(1, k + 2))
          )
        }
        let lo = 0,
          hi = 1
        for (let j = 0; j < 30; j++) {
          const mid = (lo + hi) / 2
          if (at(mid, 1) > 0) hi = mid
          else lo = mid
        }
        if (at(lo, 0) > 0) events.push({ day: (sample - 1 + lo) * result.dt, index })
      }
    }
    events.sort((a, b) => a.day - b.day)
    return {
      worlds,
      indices: worlds.map((_, i) => i),
      count: events.length,
      beats: (start, end) => events.filter((event) => event.day >= start && event.day < end),
    }
  }
  return { catalog, valid, traces, snapshot, read, matches, tones }
}
