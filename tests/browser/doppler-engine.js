// No browser, server or network. Reproduce with node tests/browser/doppler-engine.js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dopplerEngine } from '../../src/starweave/static/doppler-engine.js'

const { search, fit, predict, orbit } = dopplerEngine()
const close = (a, b, tolerance) =>
  assert.ok(Math.abs(a - b) <= tolerance, a + ' expected ' + b + ' ± ' + tolerance)
const tau = 2 * Math.PI
const archive = JSON.parse(
  readFileSync(new URL('../../src/starweave/static/doppler-data.json', import.meta.url), 'utf8'),
)
const byId = (id) => archive.find((row) => row.id === id)
const peg = byId('51-peg')
const first = search(peg)
const { model, periods, power, peaks } = first
close(model.period, 4.23077166, 1e-7)
close(model.amplitude, 55.8893, 0.001)
close(model.mass, 0.465407, 0.00001)
close(model.axis, 0.0523683, 1e-6)
close(model.rms, 2.42327, 0.0001)
close(model.power, 0.996717, 1e-6)
assert.equal(model.testRms, null)
assert.equal(model.nullRms, null)
assert.equal(model.period, peaks[0].period)
assert.equal(first.capped, false)
assert.equal(peaks.length, 5)
assert.equal(periods.length, power.length)
assert.equal(periods[0], 2)
assert.equal(periods.at(-1), 100)
const span = peg.time.at(-1) - peg.time[0]
const step = (1 / 2 - 1 / 100) / (periods.length - 1)
assert.ok(step * span <= 1 / 8)
for (let i = 0; i < periods.length; i++) {
  close(1 / periods[i], 1 / 2 - i * step, 1e-14)
  assert.ok(power[i] >= 0 && power[i] <= 1)
  if (i) assert.ok(periods[i] > periods[i - 1])
}
for (let i = 0; i < peaks.length; i++) {
  close(fit(peg, peaks[i].period).power, peaks[i].power, 1e-9)
  for (let j = 0; j < i; j++) {
    assert.ok(peaks[j].power >= peaks[i].power)
    assert.ok(Math.abs(1 / peaks[j].period - 1 / peaks[i].period) * span >= 0.5)
  }
}
assert.ok(Math.max(...power) <= peaks[0].power)

// Independent least squares reference. Whiten each row by its quoted
// uncertainty, orthogonalize the three columns and measure leftover energy.
function qrPower({ time, rv, error }, period) {
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
  const remove = (a, b) => {
    const factor = dot(a, b) / dot(b, b)
    return a.map((x, i) => x - factor * b[i])
  }
  const c = error.map((x) => 1 / x)
  const y = remove(
    rv.map((v, i) => v / error[i]),
    c,
  )
  const x1 = remove(
    time.map((t, i) => Math.cos((tau * t) / period) / error[i]),
    c,
  )
  const x2 = remove(
    remove(
      time.map((t, i) => Math.sin((tau * t) / period) / error[i]),
      c,
    ),
    x1,
  )
  const r = remove(remove(y, x1), x2)
  return 1 - dot(r, r) / dot(y, y)
}
for (const i of [
  0,
  1,
  126,
  127,
  128,
  129,
  1324,
  periods.length - 1,
  power.indexOf(Math.max(...power)),
]) {
  close(power[i], qrPower(peg, periods[i]), 1e-10)
}

// An independent signal generator uses bisection and the half-angle formula.
function radial({ period, eccentricity: e, omega, phase, offset, amplitude }, t) {
  const mean = tau * (t / period) + phase
  let lo = mean - e,
    hi = mean + e
  for (let i = 0; i < 60; i++) {
    const E = (hi + lo) / 2
    if (E - e * Math.sin(E) > mean) hi = E
    else lo = E
  }
  const nu = 2 * Math.atan(Math.sqrt((1 + e) / (1 - e)) * Math.tan((lo + hi) / 4))
  return offset + amplitude * (Math.cos(nu + omega) + e * Math.cos(omega))
}

const time = Float64Array.from(
  { length: 90 },
  (_, j) => j * 1.9 + Math.sin(j * j * 0.737) * 0.83 + 7,
)
const error = time.map((_, i) => 1 + (i % 4) / 8)
for (const eccentricity of [0, 0.001, 0.08, 0.4, 0.7, 0.84, 0.85]) {
  for (const phase of [-1.43, 0.23, 2.87]) {
    const truth = {
      period: 11.823,
      eccentricity,
      phase,
      amplitude: 35,
      offset: -4567.8,
      omega: -0.39,
    }
    const rv = time.map((t) => radial(truth, t))
    const data = { time, rv, error, starMass: 1.2 }
    const full = search(data, { eccentric: true }).model
    const fixed = fit(data, truth.period, { eccentric: true })
    assert.equal(fixed.period, truth.period)
    for (const m of [full, fixed]) {
      close(m.period, truth.period, 1e-7)
      close(m.rms, 0, 1e-6)
      close(m.eccentricity, eccentricity, 1e-7)
      close(m.amplitude, truth.amplitude, 1e-5)
      close(m.offset, truth.offset, 1e-5)
      for (const t of [-83.35, 0, 112.1, 378.2]) {
        close(predict(m, t), radial(truth, t), 1e-4)
        // Differentiate the reconstructed planet position. Its projected
        // motion must reproduce the stellar RV in the opposite direction.
        const h = 1e-5
        const dy = (orbit(m, t + h).y - orbit(m, t - h).y) / (2 * h)
        const q = (m.mass * 1.2668653e17) / (data.starMass * 1.3271244e20)
        const speed = (((dy * m.axis * 149597870700) / 86400) * q) / (1 + q)
        close(speed, predict(m, t) - m.offset, 1e-5)
      }
    }
    const peri = orbit(full, (-full.phase * full.period) / tau)
    close(Math.hypot(peri.x, peri.y), 1 - eccentricity, 1e-7)
  }
}

// Include a massive companion for which neglecting q would visibly bias mass.
const gm = 1.3271244e20
const days = 32.5,
  q = 0.8
const axis = Math.cbrt(gm * (1 + q) * ((days * 86400) / tau) ** 2)
const k = (((tau * axis) / (days * 86400)) * q) / (1 + q)
const rv = time.map((t) => k * Math.cos((tau * t) / days))
const binary = { time, error, rv, starMass: 1 }
const massive = fit(binary, days)
close(massive.axis, axis / 149597870700, 1e-10)
close(massive.mass, (q * gm) / 1.2668653e17, 1e-8)
const lowWeight = { ...binary, error: error.slice(), rv: rv.slice() }
lowWeight.rv[0] += 1e5
lowWeight.error[0] = 1e6
close(fit(lowWeight, days).amplitude, massive.amplitude, 1e-6)

// Neither the catalog period nor measurements in the future decide the fit.
const blind = search(peg, { holdout: true })
assert.equal(blind.trainCount, 30)
close(blind.model.testRms, 3.43444, 0.0001)
close(blind.model.nullRms, 39.06535, 0.0001)
const future = structuredClone(peg)
future.period = 13
future.starMass = 0.07
for (let i = blind.trainCount; i < future.time.length; i++) {
  future.time[i] += 5000
  future.rv[i] += 300
  future.error[i] *= i
}
const changed = search(future, { holdout: true })
assert.deepEqual(changed.periods, blind.periods)
assert.deepEqual(changed.power, blind.power)
assert.deepEqual(changed.peaks, blind.peaks)
assert.equal(changed.model.rms, blind.model.rms)
assert.equal(changed.model.phase, blind.model.phase)
assert.ok(changed.model.testRms > 250)
assert.ok(changed.model.mass < blind.model.mass)
const hd = byId('hd-3651')
const hdCircle = search(hd, { holdout: true })
const hdEcc = search(hd, { holdout: true, eccentric: true })
assert.deepEqual(hdCircle.power, hdEcc.power)
close(hdCircle.model.testRms, 6.42186, 1e-4)
close(hdEcc.model.testRms, 2.44691, 1e-4)
close(hdEcc.model.eccentricity, 0.76148, 1e-4)
const gj = byId('gj-876')
const primary = search(gj).model
const secondary = search({ ...gj, rv: primary.residuals }).model
close(primary.period, 60.95238, 1e-4)
close(secondary.period, 30.20305, 1e-4)
assert.ok(secondary.rms < primary.rms / 2)
assert.ok(
  search(gj, { holdout: true, eccentric: true }).model.testRms >
    search(gj, { holdout: true }).model.testRms,
)

for (const patch of [
  { time: null },
  { time: [1] },
  { rv: [] },
  { starMass: 0 },
  { starMass: NaN },
  { rv: peg.rv.map(() => 1) },
  { error: peg.error.map(() => 0) },
  { error: peg.error.map(() => Infinity) },
  { rv: peg.rv.map(() => NaN) },
  { time: peg.time.map(() => 0) },
  { time: peg.time.map((t) => t * 1e-6) },
  { time: peg.time.toReversed() },
  { time: peg.time.map((t) => t + 1e9) },
])
  assert.throws(() => search({ ...peg, ...patch }), RangeError)
for (const opts of [{ min: 0 }, { min: Infinity }, { max: 1 }, { min: 3, max: 3 }, { max: 5001 }])
  assert.throws(() => search(peg, opts), RangeError)
for (const p of [0, -1, undefined, 0.499, 5001, NaN, Infinity])
  assert.throws(() => fit(peg, p), RangeError)
const daily = { ...peg, time: peg.time.map((_, i) => i) }
assert.throws(() => fit(daily, 1), /phases/)
assert.throws(() => fit(daily, 2), /phases/)
const wide = search({ ...daily, time: daily.time.map((t) => t * 1300) }, { min: 0.5, max: 5000 })
assert.equal(wide.periods.length, 160001)
assert.equal(wide.capped, true)
console.log(
  'Doppler verified weighted periodogram, 21 simulated orbits, mass function, holdout and three Keck series.',
)
