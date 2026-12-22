// Self-contained for the worker and the single-file viewer. Units are AU,
// solar masses and days. The model is planar, Newtonian and unsoftened.
export function simulateGravity(input) {
  const { starMass, bodies, target, massFactor, kick, laps } = input ?? {}
  const between = (x, low, high) => Number.isFinite(x) && x >= low && x <= high
  if (!Array.isArray(bodies) || !between(bodies.length, 1, 8))
    throw new RangeError('Choose one to eight planets.')
  if (!Number.isInteger(target) || !between(target, 0, bodies.length - 1))
    throw new RangeError('Select a planet in this system.')
  if (!Number.isInteger(laps) || !between(laps, 1, 160))
    throw new RangeError('Choose 1 to 160 complete laps.')
  if (!between(massFactor, 0.1, 100) || !between(kick, -30, 50))
    throw new RangeError('Use a mass multiplier of 0.1 to 100 and a speed change of −30% to +50%.')
  // Keep malformed inputs, including values that would overflow in r³,
  // out of the integrator. These bounds encompass the whole snapshot.
  if (!between(starMass, 1e-8, 1e6))
    throw new RangeError('Provide a positive stellar mass in solar units.')
  for (const body of bodies) {
    if (
      !between(body?.mass, 1e-12, 1e8) ||
      !between(body.period, 1e-6, 1e12) ||
      !between(body.phase, 0, 1) ||
      typeof body.name !== 'string' ||
      !body.name.trim()
    )
      throw new RangeError(
        'Each planet needs a name, positive mass and period, and a phase in [0, 1].',
      )
  }

  const G = (4 * Math.PI ** 2) / 365.25 ** 2
  const masses = [starMass, ...bodies.map((p) => p.mass / 332946)]
  const radii = bodies.map((p, i) =>
    Math.cbrt((starMass + masses[i + 1]) * (p.period / 365.25) ** 2),
  )
  const size = masses.length
  const stride = 4 * size
  const samplesPerLap = 32
  const shortest = Math.min(...bodies.map((p) => p.period))
  // A slower initial tangential speed can lead to a much faster periapsis.
  // In the target's isolated two-body problem, u = r v² / μ. When u < 1
  // this point is the apoapsis and r_apo / r_peri = (2 − u) / u.
  // Pick the resolution once, then hold the same fixed step for both runs.
  const original = masses[target + 1]
  const speedFactor = 1 + kick / 100
  const u = (speedFactor ** 2 * (starMass + original)) / (starMass + massFactor * original)
  const rate = u < 1 ? (speedFactor * ((2 - u) / u) ** 2 * shortest) / bodies[target].period : 1
  let stepsPerLap = 512
  while (stepsPerLap < 4096 && rate > 1.2 * (stepsPerLap / 512)) stepsPerLap *= 2
  const total = laps * samplesPerLap + 1
  const dt = shortest / samplesPerLap
  const h = shortest / stepsPerLap
  const h2 = h * h
  const weight = 1 / (2 - Math.cbrt(2))
  const stages = [weight * h, (1 - 2 * weight) * h, weight * h]

  function prepare(changed) {
    const mass = Float64Array.from(masses)
    if (changed) mass[target + 1] *= massFactor
    // Set the same star-relative positions and original circular speeds
    // in both runs, then change just the target's tangential speed.
    const q = new Float64Array(stride)
    const center = new Float64Array(4)
    let sum = starMass
    bodies.forEach(({ period, phase }, i) => {
      const r = radii[i]
      const v = ((2 * Math.PI * r) / period) * (changed && i === target ? speedFactor : 1)
      const a = 2 * Math.PI * phase
      const x = Math.cos(a)
      const y = Math.sin(a)
      const index = 4 * (i + 1)
      q.set([r * x, r * y, -v * y, v * x], index)
      const m = mass[i + 1]
      for (let k = 0; k < 4; k++) center[k] += m * q[index + k]
      sum += m
    })
    for (let i = 0; i < stride; i++) q[i] -= center[i % 4] / sum
    const state = new Float64Array(total * stride)
    state.set(q)
    return {
      label: changed ? 'Experiment' : 'Baseline',
      q,
      mass,
      acceleration: new Float64Array(stride),
      state,
      energy: new Float64Array(total),
      angular: new Float64Array(total),
    }
  }

  // Evaluate each pair once, applying equal and opposite forces. Refuse
  // steps that cannot resolve either the local dynamical or crossing time.
  function forces({ q, mass, acceleration: a, label }) {
    a.fill(0)
    for (let i = 0; i < size - 1; i++) {
      const u = i * 4
      for (let j = i + 1; j < size; j++) {
        const v = j * 4
        const dx = q[v] - q[u],
          dy = q[v + 1] - q[u + 1]
        const dvx = q[v + 2] - q[u + 2],
          dvy = q[v + 3] - q[u + 3]
        const r2 = dx * dx + dy * dy
        const f = G / (r2 * Math.sqrt(r2))
        if (!(h2 * f * (mass[i] + mass[j]) <= 0.01 && h2 * (dvx * dvx + dvy * dvy) <= 0.01 * r2)) {
          const first = i ? bodies[i - 1].name : 'the star'
          return (
            label +
            ' stopped. The step is too large to resolve the approach of ' +
            first +
            ' and ' +
            bodies[j - 1].name +
            '.'
          )
        }
        const fx = f * dx,
          fy = f * dy
        a[u] += mass[j] * fx
        a[u + 1] += mass[j] * fy
        a[v] -= mass[i] * fx
        a[v + 1] -= mass[i] * fy
      }
    }
    return null
  }

  // Symmetric fourth-order Yoshida composition of velocity-Verlet steps.
  // The middle stage runs backwards. Reuse the last force at each boundary.
  function advance(run) {
    const { q, acceleration: a } = run
    for (let stage = 0; stage < 3; stage++) {
      const d = stages[stage]
      const half = d / 2
      for (let k = 0; k < stride; k += 4) {
        q[k + 2] += half * a[k]
        q[k + 3] += half * a[k + 1]
        q[k] += d * q[k + 2]
        q[k + 1] += d * q[k + 3]
      }
      const problem = forces(run)
      if (problem) return problem
      for (let k = 0; k < stride; k += 4) {
        q[k + 2] += half * a[k]
        q[k + 3] += half * a[k + 1]
      }
    }
    return null
  }

  function record(run, sample) {
    const { q, mass } = run
    let kinetic = 0,
      potential = 0,
      angular = 0,
      magnitudes = 0
    for (let i = 0; i < size; i++) {
      const k = 4 * i
      kinetic += 0.5 * mass[i] * (q[k + 2] ** 2 + q[k + 3] ** 2)
      const l = mass[i] * (q[k] * q[k + 3] - q[k + 1] * q[k + 2])
      angular += l
      magnitudes += Math.abs(l)
      for (let j = i + 1; j < size; j++) {
        const dx = q[k] - q[4 * j],
          dy = q[k + 1] - q[4 * j + 1]
        potential -= (G * mass[i] * mass[j]) / Math.sqrt(dx * dx + dy * dy)
      }
    }
    const energy = kinetic + potential
    if (sample === 0) {
      run.energy0 = energy
      run.angular0 = angular
      // A near-parabolic orbit can have total energy arbitrarily close to zero.
      run.energyScale = Math.max(Math.abs(energy), 1e-12 * kinetic, Number.MIN_VALUE)
      run.angularScale = Math.max(Math.abs(angular), 1e-12 * magnitudes, Number.MIN_VALUE)
    }
    run.state.set(q, sample * stride)
    run.energy[sample] = (energy - run.energy0) / run.energyScale
    run.angular[sample] = (angular - run.angular0) / run.angularScale
  }

  const baseline = prepare(false)
  const experiment = prepare(true)
  let count = 1
  function result(day, reason) {
    // Omit any incomplete sample and the unused tail of transfer buffers.
    const trim = ({ state, energy, angular }) =>
      count === total
        ? { state, energy, angular }
        : {
            state: state.slice(0, count * stride),
            energy: energy.slice(0, count),
            angular: angular.slice(0, count),
          }
    return {
      dt,
      count,
      stepsPerLap,
      radii,
      baseline: trim(baseline),
      experiment: trim(experiment),
      stop: reason ? { day, reason } : null,
    }
  }
  const problem = forces(baseline) || forces(experiment)
  if (problem) return result(0, problem)
  record(baseline, 0)
  record(experiment, 0)
  for (let step = 1; step <= laps * stepsPerLap; step++) {
    const reason = advance(baseline) || advance(experiment)
    if (reason) return result(h * step, reason)
    if (step % (stepsPerLap / samplesPerLap) === 0) {
      record(baseline, count)
      record(experiment, count)
      count++
    }
  }
  return result()
}
