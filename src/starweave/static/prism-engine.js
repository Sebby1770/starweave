// Windows in µm are exploratory measurements, not molecular templates.
// The continuum can include other features. Keep the endpoints editable.
const bands = [
  ['CO₂', 'Carbon dioxide', [3.75, 3.96, 4.22, 4.46, 4.55, 4.75]],
  ['SO₂', 'Sulfur dioxide', [3.9, 3.99, 4.01, 4.1, 4.11, 4.16]],
  ['H₂O', 'Water vapor', [1.12, 1.28, 1.34, 1.48, 1.55, 1.66]],
  ['3.3', 'Reference region', [3, 3.12, 3.2, 3.4, 3.55, 3.7]],
]
// A band is measured relative to two local continuum windows. Keep this
// module independent of the DOM so the same estimator runs in Node.
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
function parse(text) {
  if (new TextEncoder().encode(text).length > 2 ** 21) throw Error('Choose a CSV up to 2 MiB.')
  const lines = text.split(/\r\n?|\n/).filter((l) => l.trim())
  const cells = (line) => line.split(',', 4).map((c) => c.trim())
  if (!lines.length || cells(lines[0]).join(',') !== 'wavelength_um,depth_ppm,error_ppm')
    throw Error('Use the header wavelength_um,depth_ppm,error_ppm.')
  if (lines.length < 7 || lines.length > 5001) throw Error('Use 6 to 5,000 measurements.')
  const rows = []
  for (const line of lines.slice(1)) {
    const values = cells(line)
    const [x, y, s] = values.map(Number)
    if (
      values.length !== 3 ||
      !values.every((v) => number.test(v)) ||
      !(x >= 0.1 && x <= 100 && y >= -1e5 && y <= 1e6 && s >= 0.01 && s <= 1e6)
    )
      throw Error(
        'Check measurement ' +
          (rows.length + 1) +
          '. Use wavelength 0.1–100 µm, depth −100,000 to 1,000,000 ppm and uncertainty 0.01–1,000,000 ppm.',
      )
    if (rows.length && x <= rows.at(-1)[0])
      throw Error('Wavelengths must increase without duplicates.')
    rows.push([x, y, s])
  }
  return { id: 'local', planet: 'Local CSV', instrument: 'Imported', rows }
}

const inside = (x, w) =>
  x >= w[0] && x <= w[1] ? 0 : x >= w[2] && x <= w[3] ? 1 : x >= w[4] && x <= w[5] ? 2 : -1
const precision = (row) => 1 / (row[2] * row[2])
const sum = (rows, term) => rows.reduce((a, r) => a + term(r), 0)
function mean(rows) {
  const origin = rows.reduce((a, r) => (r[2] < a[2] ? r : a))
  const weight = sum(rows, precision)
  const shift = (i) => sum(rows, (r) => precision(r) * (r[i] - origin[i])) / weight
  return { weight, origin, x: shift(0), y: shift(1) }
}
function fit({ rows }, w, baseline) {
  if (!['linear', 'flat'].includes(baseline)) throw Error('Choose a flat or linear continuum.')
  if (
    !Array.isArray(w) ||
    w.length !== 6 ||
    !w.every((x, i) => Number.isFinite(x) && x >= 0.1 && x <= 100 && (!i || x > w[i - 1]))
  )
    throw Error('Enter six increasing boundaries between 0.1 and 100 µm.')
  const groups = [[], [], []]
  for (const r of rows) groups[inside(r[0], w)]?.push(r)
  const counts = groups.map((g) => g.length)
  if (counts.some((n) => n < 2))
    throw Error(
      'Include at least two measurements in each window. Currently ' + counts.join(' / ') + '.',
    )
  const sides = groups[0].concat(groups[2]),
    ref = mean(sides),
    band = mean(groups[1])
  const dx = (x) => x - ref.origin[0] - ref.x
  const dy = (y) => y - ref.origin[1] - ref.y
  const spread = sum(sides, (r) => precision(r) * dx(r[0]) ** 2)
  const inverse = baseline === 'flat' ? 0 : 1 / spread
  const slope = inverse * sum(sides, (r) => precision(r) * dx(r[0]) * dy(r[1]))
  const level = ref.origin[1] + ref.y + slope * dx((w[2] + w[3]) / 2)
  const offset = dx(band.origin[0]) + band.x
  const excess = dy(band.origin[1]) + band.y - slope * offset
  const error = Math.sqrt(1 / band.weight + 1 / ref.weight + offset ** 2 * inverse)
  // Multiplying a vector of independent standard normals by these
  // coefficients gives the noise contribution to excess / error.
  function coefficient(r) {
    const g = inside(r[0], w)
    if (g === -1) return 0
    return (
      (g === 1 ? 1 / band.weight : -(1 / ref.weight + offset * dx(r[0]) * inverse)) / (r[2] * error)
    )
  }
  return { result: { counts, level, slope, excess, error }, coefficient }
}
function analyze(spectrum, windows, baseline = 'linear') {
  const { result } = fit(spectrum, windows, baseline)
  const report = { schema: 'starweave.prism.v1', source: spectrum.id, windows, baseline, result }
  if (spectrum.id === 'local') report.rows = spectrum.rows
  return report
}
function supported(spectrum, w) {
  try {
    fit(spectrum, w, 'linear')
    return true
  } catch {
    return false
  }
}
function split(rows) {
  // A neutral starting point for arbitrary local spectra, even six-bin tables.
  const n = rows.length,
    k = Math.floor(n / 3)
  return [0, k - 1, k, n - k - 1, n - k, n - 1].map((i) => rows[i][0])
}
function nearest(rows, x) {
  let lo = 0,
    hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid][0] < x) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && x - rows[lo - 1][0] < rows[lo][0] - x ? lo - 1 : lo
}
// Never display a supplied fit. Rebuild it from the archive or validate
// the complete embedded table through the same numeric path as a CSV.
function replay(text, spectra) {
  const raw = JSON.parse(text)
  const bad = () => {
    throw Error('Invalid Prism report. Export a fresh report JSON.')
  }
  if (
    raw?.schema !== 'starweave.prism.v1' ||
    !raw.result ||
    !['flat', 'linear'].includes(raw.baseline)
  )
    bad()
  let source = spectra.find((s) => s.id === raw.source)
  if (raw.source === 'local') {
    if (
      !Array.isArray(raw.rows) ||
      raw.rows.length > 5000 ||
      !raw.rows.every((row) => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite))
    )
      bad()
    source = parse(
      ['wavelength_um,depth_ppm,error_ppm', ...raw.rows.map((r) => r.join(','))].join('\n'),
    )
  } else if (!source || Object.hasOwn(raw, 'rows')) bad()
  const report = analyze(source, raw.windows, raw.baseline)
  const { result: r } = report
  if (JSON.stringify(raw.result.counts) !== JSON.stringify(r.counts)) bad()
  for (const key of ['level', 'slope', 'excess', 'error']) {
    const value = raw.result[key]
    if (
      !Number.isFinite(value) ||
      Math.abs(value - r[key]) > Math.max(1e-6, 1e-8 * Math.abs(r[key]))
    )
      throw Error('The saved ' + key + ' does not match the measurements.')
  }
  return { source, report }
}
// Distinct translated placements for the visual editor and the null scan.
// Keep the selected band first. Duplicate bin memberships give identical tests.
function placements(source, windows) {
  const rows = source.rows
  const lo = rows[0][0] - windows[0],
    hi = rows.at(-1)[0] - windows[5]
  const seen = new Set(),
    list = []
  function add(w) {
    const key = rows.map((r) => inside(r[0], w) + 1).join('')
    if (seen.has(key)) return
    seen.add(key)
    list.push(w)
  }
  add(windows)
  if (hi > lo)
    for (let i = 0; i <= 32; i++) {
      const w = windows.map((x) => x + (lo + ((hi - lo) * i) / 32))
      w[0] = Math.max(w[0], rows[0][0])
      w[5] = Math.min(w[5], rows.at(-1)[0])
      if (supported(source, w)) add(w)
    }
  return list
}
export const prismEngine = {
  bands,
  parse,
  replay,
  placements,
  inside,
  analyze,
  supported,
  split,
  nearest,
  fit,
}
