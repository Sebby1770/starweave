// Run with node tests/browser/voyager-catalog.js. No server or network required.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { voyagerCatalog } from '../../src/starweave/static/voyager-catalog.js'

const file = new URL('../../src/starweave/static/voyager-data.json', import.meta.url)
const data = JSON.parse(readFileSync(file, 'utf8'))
const catalog = voyagerCatalog(data)
const { byName, hosts, defaults, filter, search, shortest, separation } = catalog
const names = (planets) => planets.map((p) => p.name)
const get = (name) => {
  assert.ok(byName.has(name), name)
  return byName.get(name)
}
function near(value, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(value - expected) < tolerance, value + ' expected near ' + expected)
}

assert.throws(() => voyagerCatalog({ version: 0 }), /Unsupported/)
assert.equal(catalog.planets.length, 6460)
assert.equal(byName.size, 6460)
assert.equal(hosts.size, 4849)
assert.equal(byName.has('Kepler-1676 b'), false) // no distance
assert.equal(search('Kepler-1')[0].name, 'TrES-2 b')
assert.equal(search('KEPLER 1 b')[0].name, 'TrES-2 b')
assert.equal(search('PROXIMA centauri d')[0].name, 'Proxima Cen d')
assert.equal(search('Kepler-90 b')[0].name, 'KOI-351 b')
assert.deepEqual(names(search('Barnards star')), [
  'Barnard b',
  'Barnard c',
  'Barnard d',
  'Barnard e',
])
assert.deepEqual(names(hosts.get('KOI-351')), [
  'KOI-351 b',
  'KOI-351 c',
  'Kepler-90 i',
  'KOI-351 d',
  'KOI-351 e',
  'KOI-351 f',
  'KOI-351 g',
  'KOI-351 h',
])
for (const key of ['Kepler 90', 'KOI-351']) {
  assert.deepEqual(new Set(search(key).slice(0, 8)), new Set(hosts.get('KOI-351')))
}

// The histogram covers all years within the distance, method and radius
// filters, even when the map stops at a particular year.
const local = filter({ ...defaults, within: 100 })
assert.equal(local.visible.length, 543)
assert.equal(local.systems.size, 329)
assert.equal(local.systems.get('TRAPPIST-1').count, 7)
const early = filter({ ...defaults, within: 100, year: 2015 })
assert.equal(early.visible.length, 188)
assert.deepEqual(early.bins, local.bins)
assert.equal(
  early.bins.reduce((a, b) => a + b),
  543,
)
assert.equal(early.systems.has('TRAPPIST-1'), false)
const small = filter({ within: 100, year: 2015, size: 'small', method: 'Transit' })
assert.deepEqual(names(small.visible), ['GJ 1132 b'])
assert.equal(small.systems.get('GJ 1132').count, 1)
const boundary = get('Proxima Cen b').distance
assert.equal(filter({ ...defaults, within: boundary - 1e-6 }).visible.length, 0)
assert.deepEqual(names(filter({ ...defaults, within: boundary }).visible), [
  'Proxima Cen b',
  'Proxima Cen d',
])
const bySize = ['small', 'medium', 'large'].flatMap(
  (size) => filter({ ...defaults, within: catalog.extent, size }).visible,
)
assert.equal(bySize.length, 6406)
assert.deepEqual(new Set(bySize), new Set(catalog.planets.filter((p) => p.radius !== null)))

const csv = catalog.csv([get('TRAPPIST-1 e'), get('HD 219134 d')]).split('\r\n')
assert.equal(csv[0], [...data.columns, 'distance_ly'].join(','))
assert.match(
  csv[1],
  /^"TRAPPIST-1 e","TRAPPIST-1",346\.6263919,-5\.0434618,12\.42988881,2017,"Transit",6\.101013,0\.92,/,
)
near(Number(csv[1].split(',').at(-1)), 40.5408750948)
assert.ok(csv[2].includes('"Radial Velocity",46.859,,,"Mass"')) // radius and mass absent
assert.equal(csv[3], '')
assert.ok(
  catalog
    .csv([{ row: ['a, "quoted" label'], distance: 0 }])
    .endsWith('"a, ""quoted"" label",0\r\n'),
)

// Round-trip every cell through a separate CSV reader and the Python query.
// CI supplies an installed wheel. Local runs use the checkout by default.
const python = process.env.VERIFY_PYTHON
execFileSync(
  python || 'python3',
  [
    '-c',
    `
import csv, sys
from starweave.voyager import query_voyager

table = query_voyager()
reader = csv.reader(sys.stdin)
assert next(reader) == table["columns"]
for actual, expected in zip(reader, table["rows"], strict=True):
    for cell, value in zip(actual, expected, strict=True):
        if isinstance(value, (int, float)):
            assert float(cell) == value, (expected[0], cell, value)
        else:
            assert cell == ("" if value is None else value), (expected[0], cell, value)
`,
  ],
  {
    input: catalog.csv(catalog.planets),
    env: python
      ? process.env
      : { ...process.env, PYTHONPATH: fileURLToPath(new URL('../../src/', import.meta.url)) },
  },
)

// Recover the source angles from Cartesian coordinates, and compute the
// scale independently using the AU, a Julian year and the speed of light.
const radians = Math.PI / 180
const lyPerPc = (149597870700 * 648000) / (Math.PI * 299792458 * 365.25 * 86400)
for (const p of catalog.planets) {
  const [x, y, z] = p.xyz
  near((Math.atan2(y, x) / radians + 360) % 360, p.row[2])
  near(Math.atan2(z, Math.hypot(x, y)) / radians, p.row[3])
  near(separation(null, p), p.row[4] * lyPerPc, 2e-6)
}
const targets = [
  'TRAPPIST-1 e',
  'Ross 128 b',
  'Barnard b',
  '55 Cnc e',
  '51 Peg b',
  'eps Eri b',
  'Proxima Cen b',
  'GJ 876 b',
]
const stops = targets.map(get)
for (const a of stops) {
  for (const b of stops) {
    if (a === b) continue
    const d1 = a.dec * radians,
      d2 = b.dec * radians
    const cosine =
      Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos((a.ra - b.ra) * radians)
    near(
      separation(a, b),
      Math.sqrt(a.distance ** 2 + b.distance ** 2 - 2 * a.distance * b.distance * cosine),
    )
  }
}
assert.equal(separation(get('Proxima Cen b'), get('Proxima Cen d')), 0)

// Independently enumerate every open route from the origin. The end is
// free, so no return leg is added. Check all stop counts up to 8! orders.
function length(path) {
  let total = 0
  let previous = [0, 0, 0]
  for (const { xyz } of path) {
    total += Math.sqrt(xyz.reduce((sum, v, i) => sum + (v - previous[i]) ** 2, 0))
    previous = xyz
  }
  return total
}
function bruteForce(remaining, path = []) {
  if (!remaining.length) return length(path)
  return Math.min(
    ...remaining.map((item, i) =>
      bruteForce(
        remaining.filter((_, j) => j !== i),
        [...path, item],
      ),
    ),
  )
}
function checkRoute(waypoints) {
  const route = shortest(Object.freeze(waypoints))
  assert.equal(route.length, waypoints.length)
  assert.deepEqual(new Set(route), new Set(waypoints))
  near(length(route), bruteForce(waypoints))
  assert.deepEqual(shortest(waypoints), route)
}
for (let n = 0; n <= 8; n++) checkRoute(stops.slice(0, n))
checkRoute(
  [
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0, -1, 0],
  ].map((xyz) => ({ xyz })),
)
assert.throws(() => shortest([...stops, get('GJ 887 b')]), RangeError)

// Share links refer to exact names. Drop unknown, unmappable and duplicate
// hosts before applying the stop cap. Never accept inherited object keys.
const parse = (query) => catalog.parse(new URLSearchParams(query))
for (const query of [
  'within=-1&year=1991&size=__proto__&method=bogus&view=bad&planet=Kepler-1676+b',
  'within=Infinity&year=2011.3&size=toString&planet=constructor&stop=bad',
  'within=NaN&year=99999&size=nope&method=constructor&view=__proto__',
])
  assert.deepEqual(parse(query), parse(''))
assert.equal(parse('within=1e9').within, catalog.extent)
const params = new URLSearchParams(
  'planet=Barnard+b&year=2024&method=Radial+Velocity&within=30&size=small&view=plot',
)
for (const name of ['bad', 'Kepler-1676 b', targets[0], 'TRAPPIST-1 b', ...targets, 'GJ 887 b']) {
  params.append('stop', name)
}
const parsed = catalog.parse(params)
assert.deepEqual(names(parsed.stops), targets)
assert.equal(parsed.planet, get('Barnard b'))
assert.equal(parsed.view, 'plot')
assert.equal(parsed.method, 'Radial Velocity')
assert.equal(parsed.year, 2024)
assert.equal(parsed.within, 30)
assert.equal(parsed.size, 'small')
console.log('Voyager catalogue, coordinates, CSV, share links and exact routes verified.')
