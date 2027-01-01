// A scan shares noise between overlapping windows. Compress each linear
// contrast into coordinates on an orthonormal basis before drawing trials.
// This bounds the simulation cost even on a 5,000-bin local spectrum.
function project(vector, basis) {
  function dot(v) {
    let sum = 0
    for (let i = 0; i < vector.length; i++) sum += vector[i] * v[i]
    return sum
  }
  const projection = []
  for (const v of basis) {
    const a = dot(v)
    projection.push(a)
    for (let i = 0; i < vector.length; i++) vector[i] -= a * v[i]
  }
  const norm = Math.sqrt(dot(vector))
  if (norm > 1e-10) {
    projection.push(norm)
    basis.push(vector.map((x) => x / norm))
  }
  return projection
}
function normals() {
  let seed = 392023
  function uniform() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return ((seed >>> 0) + 0.5) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
}
export function prismTrials(engine, spectrum, { windows, baseline }, rho = 0) {
  if (!Number.isFinite(rho) || !(rho >= 0 && rho < 1)) throw Error('Choose a correlation in [0,1).')
  const rows = spectrum.rows
  const basis = [],
    tests = []
  for (const w of engine.placements(spectrum, windows)) {
    const { coefficient, result } = engine.fit(spectrum, w, baseline)
    const v = Float64Array.from(rows, coefficient)
    // For AR(1) noise, bin i = rho * bin i-1 + sqrt(1-rho²) * innovation i.
    // Re-express the sum in independent innovation coordinates, backwards.
    for (let i = v.length - 1; i > 0; i--) {
      v[i - 1] += rho * v[i]
      v[i] *= Math.sqrt(1 - rho * rho)
    }
    tests.push({ windows: w, z: result.excess / result.error, projection: project(v, basis) })
  }
  const normal = normals(),
    draws = new Float64Array(basis.length)
  const n = 4096,
    fixed = [],
    scan = [],
    threshold = Math.abs(tests[0].z)
  for (let t = 0; t < n; t++) {
    for (let i = 0; i < draws.length; i++) draws[i] = normal()
    let max = 0
    for (const test of tests) {
      let z = 0
      for (let j = 0; j < test.projection.length; j++) z += test.projection[j] * draws[j]
      if (test === tests[0]) fixed.push(Math.abs(z))
      max = Math.max(max, Math.abs(z))
    }
    scan.push(max)
  }
  function summary(values) {
    return { values, hits: values.filter((v) => v >= threshold).length }
  }
  return { n, rho, tests, threshold, fixed: summary(fixed), scan: summary(scan) }
}
