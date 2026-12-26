// Self-contained so the worker, Studio and the offline viewer run identical fits.
export function dopplerEngine() {
  const tau = Math.PI * 2
  const wrap = (angle) => angle - tau * Math.round(angle / tau)
  const clip = (x, min, max) => Math.min(max, Math.max(min, x))
  const between = (x, min, max) => Number.isFinite(x) && x >= min && x <= max
  const vector = (v) => Array.isArray(v) || (ArrayBuffer.isView(v) && Number.isInteger(v.length))

  // The training window alone defines the reference time, search grid,
  // sample weights, fitted parameters and constant-velocity control.
  function prepare(data, holdout) {
    const { time, rv, error, starMass } = data ?? {}
    if (
      ![time, rv, error].every(vector) ||
      !between(time.length, 12, 5000) ||
      time.length !== rv.length ||
      rv.length !== error.length
    )
      throw new RangeError('Provide 12 to 5,000 matching times, velocities and uncertainties.')
    if (!between(starMass, 0.0001, 10000))
      throw new RangeError('Choose a stellar mass from 0.0001 to 10,000 solar masses.')
    for (let i = 0; i < time.length; i++) {
      if (!between(time[i], -1e8, 1e8) || (i && time[i] <= time[i - 1]))
        throw new RangeError('Use strictly increasing times within ±100 million days.')
      if (!between(rv[i], -1e7, 1e7) || !between(error[i], 1e-6, 1e7))
        throw new RangeError(
          'Check the velocity and positive uncertainty in m/s on row ' + (i + 1) + '.',
        )
    }
    if (time[time.length - 1] - time[0] < 1)
      throw new RangeError('Use observations spanning at least one day.')
    const n = holdout ? Math.floor(0.75 * time.length) : time.length
    const span = time[n - 1] - time[0]
    const epoch = time[0] + span / 2
    const t = new Float64Array(n)
    const w = new Float64Array(n)
    const y = new Float64Array(n)
    let total = 0,
      shift = 0
    for (let i = 0; i < n; i++) {
      t[i] = time[i] - epoch
      w[i] = 1 / (error[i] * error[i])
      total += w[i]
      shift += w[i] * (rv[i] - rv[0])
    }
    shift /= total
    let variance = 0
    for (let i = 0; i < n; i++) {
      w[i] /= total
      y[i] = rv[i] - rv[0] - shift
      variance += w[i] * y[i] * y[i]
    }
    if (!(variance > 0))
      throw new RangeError('The training velocities are constant. No period can be measured.')
    return {
      data,
      n,
      span,
      epoch,
      t,
      w,
      y,
      variance,
      mean: rv[0] + shift,
      x1: new Float64Array(n),
      x2: new Float64Array(n),
    }
  }

  // Solve E − e sin E = M. Reducing to a single turn also bounds the
  // argument of every subsequent trigonometric function.
  function anomaly(mean, e) {
    const m = wrap(mean)
    if (e === 0 || m === 0) return m
    let x = m + Math.sign(m) * 0.85 * e
    for (let i = 0; i < 12; i++) {
      const step = (x - e * Math.sin(x) - m) / (1 - e * Math.cos(x))
      x -= step
      if (Math.abs(step) < 1e-14) break
    }
    return x
  }

  function predict({ period, phase, omega, eccentricity: e, amplitude, offset }, t) {
    const E = anomaly(tau * (t / period) + phase, e)
    // cos(nu) + e = (1 − e²) cos(E) / (1 − e cos(E))
    const c = Math.cos(E)
    const beta = Math.sqrt(1 - e * e)
    return (
      offset +
      (amplitude * beta * (beta * c * Math.cos(omega) - Math.sin(E) * Math.sin(omega))) /
        (1 - e * c)
    )
  }

  // Planet relative to star, in units of the relative semimajor axis.
  // +y points towards the observer. Stellar recession gives positive RV.
  function orbit({ period, phase, omega, eccentricity: e }, t) {
    const E = anomaly(tau * (t / period) + phase, e)
    const x = Math.cos(E) - e,
      y = Math.sqrt(1 - e * e) * Math.sin(E)
    const c = Math.cos(omega),
      s = Math.sin(omega)
    return { x: c * x - s * y, y: s * x + c * y }
  }

  // Project the data onto two centred basis vectors. Recompute the mean
  // for each trial rather than forcing the sinusoid through the sample mean.
  function project(ctx, details) {
    const { n, w, y, x1, x2, variance, mean } = ctx
    let u = 0,
      v = 0
    for (let i = 0; i < n; i++) {
      u += w[i] * x1[i]
      v += w[i] * x2[i]
    }
    let xx = 0,
      xy = 0,
      yy = 0,
      xz = 0,
      yz = 0
    for (let i = 0; i < n; i++) {
      const a = x1[i] - u,
        b = x2[i] - v
      const wa = w[i] * a,
        wb = w[i] * b
      xx += wa * a
      xy += wa * b
      yy += wb * b
      xz += wa * y[i]
      yz += wb * y[i]
    }
    const det = xx * yy - xy * xy
    // Almost a single phase or an effectively one-dimensional design.
    if (!(det > 1e-12 * (xx + yy) ** 2 && xx + yy > 1e-12)) return details ? null : -1
    const a = (yy * xz - xy * yz) / det,
      b = (xx * yz - xy * xz) / det
    const power = clip((a * xz + b * yz) / variance, 0, 1)
    if (!details) return power
    // Evaluate the actual residual for local optimization, avoiding
    // cancellation when the model explains almost all observed variance.
    let loss = 0
    for (let i = 0; i < n; i++) {
      const r = y[i] - a * (x1[i] - u) - b * (x2[i] - v)
      loss += w[i] * r * r
    }
    return { a, b, offset: mean - a * u - b * v, loss }
  }

  function trial(ctx, f, e = 0, phase = 0) {
    const { n, t, x1, x2 } = ctx
    const beta = Math.sqrt(1 - e * e)
    for (let i = 0; i < n; i++) {
      const E = anomaly(tau * (f * t[i]) + phase, e)
      const c = Math.cos(E),
        d = 1 - e * c
      x1[i] = ((1 - e * e) * c) / d
      x2[i] = (beta * Math.sin(E)) / d
    }
    const p = project(ctx, true)
    return p && { ...p, f, e, phase }
  }

  // Frequency decreases uniformly so the published periods increase.
  // A complex rotation avoids a trigonometric call per observation per bin.
  // Re-anchor every 128 bins to prevent the accumulation of step error.
  function scan(ctx, min, max) {
    const { n, span, t, x1, x2 } = ctx
    const range = 1 / min - 1 / max
    const wanted = Math.max(128, Math.ceil(8 * span * range))
    const count = Math.min(wanted, 160000, Math.floor(48e6 / n))
    const step = range / count
    const dc = t.map((d) => Math.cos(-tau * d * step))
    const ds = t.map((d) => Math.sin(-tau * d * step))
    const periods = [],
      power = []
    const maxima = []
    for (let k = 0; k <= count; k++) {
      const f = k === count ? 1 / max : 1 / min - k * step
      if (k % 128 === 0 || k === count) {
        for (let i = 0; i < n; i++) {
          const m = tau * (f * t[i])
          x1[i] = Math.cos(m)
          x2[i] = Math.sin(m)
        }
      } else {
        for (let i = 0; i < n; i++) {
          const a = x1[i],
            b = x2[i]
          x1[i] = a * dc[i] - b * ds[i]
          x2[i] = a * ds[i] + b * dc[i]
        }
      }
      periods.push(k === 0 ? min : k === count ? max : 1 / f)
      power.push(Math.max(0, project(ctx, false)))
    }
    for (let k = 0; k <= count; k++) {
      if (
        power[k] > 0 &&
        (!k || power[k] >= power[k - 1]) &&
        (k === count || power[k] >= power[k + 1])
      )
        maxima.push(k)
    }
    maxima.sort((i, j) => power[j] - power[i])
    const refined = []
    for (const k of maxima) {
      if (refined.length === 12) break
      const f = 1 / periods[k]
      if (refined.some((p) => Math.abs(f - p.f) * span < 0.5)) continue
      const p = refine(ctx, f, Math.max(1 / max, f - step), Math.min(1 / min, f + step))
      if (p) refined.push(p)
    }
    if (!refined.length)
      throw new RangeError('No usable periods. Try another search range or observation cadence.')
    refined.sort((a, b) => a.loss - b.loss)
    const distinct = []
    for (const p of refined) {
      if (!distinct.some((q) => Math.abs(q.f - p.f) * span < 0.5)) distinct.push(p)
      if (distinct.length === 5) break
    }
    const peaks = distinct.map((p) => ({
      period: clip(1 / p.f, min, max),
      power: clip(1 - p.loss / ctx.variance, 0, 1),
    }))
    return { periods, power, peaks, capped: count < wanted }
  }

  function refine(ctx, f, lo, hi) {
    let best = null
    function evaluate(freq) {
      const candidate = trial(ctx, freq)
      if (candidate && (!best || candidate.loss < best.loss)) best = candidate
      return candidate?.loss ?? Infinity
    }
    evaluate(f)
    const ratio = (Math.sqrt(5) - 1) / 2
    let left = hi - (hi - lo) * ratio,
      right = lo + (hi - lo) * ratio
    let a = evaluate(left),
      b = evaluate(right)
    for (let i = 0; i < 48; i++) {
      if (a < b) {
        hi = right
        right = left
        b = a
        left = hi - (hi - lo) * ratio
        a = evaluate(left)
      } else {
        lo = left
        left = right
        a = b
        right = lo + (hi - lo) * ratio
        b = evaluate(right)
      }
    }
    return best
  }

  // Minimize the projected loss over eccentricity, phase and optionally
  // frequency drift (cycles across the training span). Search several
  // phase basins to reduce sensitivity to a sparse periastron passage.
  function kepler(ctx, circular, limits) {
    let best = circular
    const lower = limits ? Math.max(-0.4, (1 / limits.max - circular.f) * ctx.span) : 0
    const upper = limits ? Math.min(0.4, (1 / limits.min - circular.f) * ctx.span) : 0
    function evaluate(params) {
      // Cartesian coordinates keep the simplex regular as e approaches zero
      // and the time of periastron becomes undefined.
      const length = Math.hypot(params[0], params[1])
      const e = Math.min(length, 0.85)
      const phase = Math.atan2(params[1], params[0])
      const drift = clip(params[2] ?? 0, lower, upper)
      const point = length > e ? [e * Math.cos(phase), e * Math.sin(phase)] : params.slice(0, 2)
      if (limits) point.push(drift)
      const model = trial(ctx, circular.f + drift / ctx.span, e, phase)
      if (model && model.loss < best.loss) best = model
      return { point, loss: model?.loss ?? Infinity }
    }
    const probes = []
    for (const e of [0.08, 0.3, 0.55, 0.75, 0.85]) {
      const count = e > 0.7 ? 32 : 16
      for (let i = 0; i < count; i++) {
        const m = (tau * i) / count
        probes.push(evaluate([e * Math.cos(m), e * Math.sin(m)]))
      }
    }
    probes.sort((a, b) => a.loss - b.loss)
    const seeds = []
    for (const { point } of probes) {
      if (seeds.some((p) => Math.hypot(p[0] - point[0], p[1] - point[1]) < 0.2)) continue
      seeds.push(point)
      const steps = [point[0] > 0 ? -0.08 : 0.08, point[1] > 0 ? -0.08 : 0.08]
      if (limits) steps.push(upper >= -lower ? 0.05 : -0.05)
      minimize(evaluate, point, steps)
      if (seeds.length === 4) break
    }
    return best
  }

  // A bounded, derivative-free Nelder–Mead simplex in two or three dimensions.
  function minimize(evaluate, start, steps) {
    const d = start.length
    const simplex = [
      evaluate(start),
      ...steps.map((s, i) => evaluate(start.map((x, j) => (i === j ? x + s : x)))),
    ]
    for (let k = 0; k < 150; k++) {
      simplex.sort((a, b) => a.loss - b.loss)
      if (simplex.every((v) => v.point.every((x, j) => Math.abs(x - simplex[0].point[j]) < 1e-10)))
        break
      const center = new Array(d).fill(0)
      for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) center[j] += simplex[i].point[j] / d
      const last = simplex[d]
      const move = (factor) => evaluate(center.map((x, j) => x + factor * (x - last.point[j])))
      const reflection = move(1)
      if (reflection.loss < simplex[0].loss) {
        const expansion = move(2)
        simplex[d] = expansion.loss < reflection.loss ? expansion : reflection
      } else if (reflection.loss < simplex[d - 1].loss) {
        simplex[d] = reflection
      } else {
        const contraction = move(reflection.loss < last.loss ? 0.5 : -0.5)
        if (contraction.loss < Math.min(last.loss, reflection.loss)) simplex[d] = contraction
        else {
          for (let i = 1; i <= d; i++)
            simplex[i] = evaluate(simplex[i].point.map((x, j) => (x + simplex[0].point[j]) / 2))
        }
      }
    }
  }

  // Invert the full edge-on mass function, retaining companion mass.
  // Values of GM are the nominal solar and jovian parameters in m³/s².
  function physical(starMass, period, amplitude, e) {
    const gm = starMass * 1.3271244e20
    const seconds = period * 86400
    const ratio = amplitude * Math.sqrt(1 - e * e) * Math.cbrt(seconds / (tau * gm))
    let lo = 0,
      hi = Math.max(2 * ratio, 4 * ratio ** 3)
    for (let i = 0; i < 60; i++) {
      const q = (lo + hi) / 2
      if (q / Math.cbrt((1 + q) ** 2) < ratio) lo = q
      else hi = q
    }
    const q = (lo + hi) / 2
    return {
      mass: (q * gm) / 1.2668653e17,
      axis: Math.cbrt(gm * (1 + q) * (seconds / tau) ** 2) / 149597870700,
    }
  }

  function modelAt(ctx, period, eccentric, limits) {
    const circular = trial(ctx, 1 / period)
    if (!circular) throw new RangeError('Too few distinct orbital phases. Choose another period.')
    const solved = eccentric ? kepler(ctx, circular, limits) : circular
    const { f, a, b, offset, e, loss } = solved
    if (limits) period = clip(1 / f, limits.min, limits.max)
    const omega = Math.atan2(-b, a)
    const amplitude = Math.hypot(a, b)
    const { n, mean, epoch, variance, data } = ctx
    const model = {
      period,
      amplitude,
      offset,
      eccentricity: e,
      omega: e === 0 ? 0 : omega,
      phase: wrap(solved.phase + (e === 0 ? omega : 0) - tau * (epoch / period)),
      power: clip(1 - loss / variance, 0, 1),
      rms: Math.sqrt(loss),
      baselineRms: Math.sqrt(variance),
      trainCount: n,
      ...physical(data.starMass, period, amplitude, e),
      testRms: null,
      nullRms: null,
    }
    model.residuals = Array.from(data.time, (time, i) => data.rv[i] - predict(model, time))
    if (n < data.time.length) {
      let baseline = 0,
        test = 0,
        weight = 0
      for (let i = n; i < data.time.length; i++) {
        const w = 1 / data.error[i] ** 2
        baseline += w * (data.rv[i] - mean) ** 2
        test += w * model.residuals[i] ** 2
        weight += w
      }
      model.testRms = Math.sqrt(test / weight)
      model.nullRms = Math.sqrt(baseline / weight)
    }
    return model
  }

  function search(data, { min = 2, max = 100, holdout = false, eccentric = false } = {}) {
    if (!between(min, 0.5, 5000) || !between(max, 0.5, 5000) || max - min < 1e-8 * max)
      throw new RangeError('Choose distinct increasing period limits from 0.5 to 5,000 days.')
    const ctx = prepare(data, holdout)
    const result = scan(ctx, min, max)
    const model = modelAt(ctx, result.peaks[0].period, eccentric, { min, max })
    return { ...result, trainCount: ctx.n, model }
  }

  function fit(data, period, { holdout = false, eccentric = false } = {}) {
    if (!between(period, 0.5, 5000)) throw new RangeError('Choose a period from 0.5 to 5,000 days.')
    return modelAt(prepare(data, holdout), period, eccentric)
  }
  return { search, fit, predict, orbit }
}
