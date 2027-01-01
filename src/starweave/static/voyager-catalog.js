// Keep all derived positions and distances in light-years. The map and route
// planner use the same Earth-centred equatorial frame and epoch as the snapshot.
const LY = 3.261563777
const DEG = Math.PI / 180
const palette = ['#ff996e', '#ffc482', '#ffe6a3', '#f6f5ec', '#b3d7ff', '#86adff']
const methods = {
  Transit: '#70cfff',
  'Radial Velocity': '#f5b272',
  Microlensing: '#cf9cff',
  Imaging: '#ff91b4',
}
function position(ra, dec, distance) {
  const r = distance * Math.cos(dec * DEG)
  return [r * Math.cos(ra * DEG), r * Math.sin(ra * DEG), distance * Math.sin(dec * DEG)]
}

function separation(a, b) {
  const [x, y, z] = a?.xyz ?? [0, 0, 0]
  return Math.hypot(x - b.xyz[0], y - b.xyz[1], z - b.xyz[2])
}

// Held–Karp with a fixed origin and a free end. Each state is a visited
// subset and its last waypoint. Stable iteration resolves equal-cost ties.
function shortest(stops) {
  const n = stops.length
  if (n > 8) throw new RangeError('A route can have up to eight stops')
  if (n < 2) return stops.slice()
  const cost = Array.from({ length: 1 << n }, () => new Float64Array(n).fill(Infinity))
  const prev = cost.map(() => new Int8Array(n).fill(-1))
  const legs = stops.map((a) => stops.map((b) => separation(a, b)))
  for (let i = 0; i < n; i++) cost[1 << i][i] = separation(null, stops[i])
  for (let mask = 1; mask < cost.length; mask++) {
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue
      for (let j = 0; j < n; j++) {
        if (mask & (1 << j)) continue
        const next = mask | (1 << j)
        const candidate = cost[mask][i] + legs[i][j]
        if (candidate < cost[next][j]) {
          cost[next][j] = candidate
          prev[next][j] = i
        }
      }
    }
  }
  let mask = cost.length - 1
  let i = cost[mask].indexOf(Math.min(...cost[mask]))
  const result = []
  while (mask) {
    result.push(stops[i])
    const previous = prev[mask][i]
    mask ^= 1 << i
    i = previous
  }
  return result.reverse()
}

const normal = (s) => s.toLowerCase().replace(/[^a-z0-9+]/g, '')
const matchSizes = {
  small: (p) => p.radius > 0 && p.radius <= 1.25,
  medium: (p) => p.radius > 1.25 && p.radius <= 4,
  large: (p) => p.radius > 4,
}
const aliases = new Map([
  ['TrES-2', 'kepler1'],
  ['Proxima Cen', 'proximacentauri'],
  ['KOI-351', 'kepler90'],
])

export function voyagerCatalog(data) {
  if (data.version !== 1) throw new Error('Unsupported Voyager catalog')
  const planets = [],
    byName = new Map(),
    hosts = new Map()
  for (const row of data.rows) {
    const [
      name,
      host,
      ra,
      dec,
      pc,
      year,
      method,
      period,
      radius,
      mass,
      provenance,
      axis,
      temp,
      temperature,
      starRadius,
      starMass,
      flux,
    ] = row
    if (!(pc > 0) || !Number.isFinite(ra) || !Number.isFinite(dec)) continue
    const distance = pc * LY
    const p = {
      name,
      host,
      ra,
      dec,
      distance,
      year,
      method,
      period,
      radius,
      mass,
      provenance,
      axis,
      temp,
      temperature,
      starRadius,
      starMass,
      flux,
      row,
      alias: aliases.has(host) ? aliases.get(host) + normal(name).slice(-1) : null,
      key: normal(name),
      hostKey: normal(host),
      xyz: position(ra, dec, distance),
      color: methods[method] ?? '#76dfbb',
    }
    planets.push(p)
    byName.set(name, p)
    if (!hosts.has(host)) hosts.set(host, [])
    hosts.get(host).push(p)
  }
  planets.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name, 'en'))
  for (const group of hosts.values())
    group.sort((a, b) => (a.period ?? Infinity) - (b.period ?? Infinity))
  const years = planets.map((p) => p.year)
  const min = Math.min(...years),
    max = Math.max(...years),
    extent = Math.ceil(planets.at(-1).distance)
  const modes = Array.from(new Set(planets.map((p) => p.method)))
  const defaults = { within: 100, year: max, method: '', size: '' }

  function filter({ within, year, method, size }) {
    const bins = new Array(max - min + 1).fill(0)
    const visible = [],
      systems = new Map()
    for (const p of planets) {
      if (p.distance > within) break
      if ((method && p.method !== method) || (size && !matchSizes[size](p))) continue
      bins[p.year - min]++
      if (p.year > year) continue
      visible.push(p)
      if (!systems.has(p.host)) {
        const temperature = hosts.get(p.host).find((x) => x.temperature)?.temperature ?? null
        const color = temperature
          ? palette[[3500, 5000, 6000, 7500, 10000, Infinity].findIndex((t) => temperature < t)]
          : '#aaaac1'
        systems.set(p.host, {
          name: p.host,
          ra: p.ra,
          dec: p.dec,
          distance: p.distance,
          temperature,
          color,
          count: 0,
          planets: [],
        })
      }
      const h = systems.get(p.host)
      h.count++
      h.planets.push(p)
    }
    return { visible, bins, systems }
  }

  function search(text) {
    const q = normal(text)
    const score = (p) =>
      p.key === q || p.alias === q
        ? 0
        : p.hostKey === q || aliases.get(p.host) === q
          ? 1
          : p.key.startsWith(q) || p.alias?.startsWith(q)
            ? 2
            : 3
    return planets
      .filter((p) => p.key.includes(q) || p.hostKey.includes(q) || p.alias?.includes(q))
      .sort((a, b) => score(a) - score(b))
  }
  function csv(rows) {
    const cell = (s) => (typeof s === 'string' ? '"' + s.replaceAll('"', '""') + '"' : (s ?? ''))
    return (
      [
        [...data.columns, 'distance_ly'].join(','),
        ...rows.map((p) => [...p.row, p.distance].map(cell).join(',')),
      ].join('\r\n') + '\r\n'
    )
  }
  // Links can only refer to entries and filters in this snapshot.
  function parse(params) {
    const within = Number(params.get('within')),
      year = Number(params.get('year')),
      method = params.get('method'),
      size = params.get('size')
    const stops = [],
      seen = new Set()
    for (const name of params.getAll('stop')) {
      const p = byName.get(name)
      if (p && !seen.has(p.host) && stops.length < 8) {
        stops.push(p)
        seen.add(p.host)
      }
    }
    return {
      within: Number.isFinite(within) && within > 0 ? Math.min(extent, within) : defaults.within,
      year: Number.isInteger(year) && year >= min && year <= max ? year : max,
      method: modes.includes(method) ? method : '',
      size: Object.hasOwn(matchSizes, size) ? size : '',
      planet: byName.get(params.get('planet')),
      stops,
      view: ['system', 'gravity', 'doppler', 'prism', 'plot', 'list'].includes(params.get('view'))
        ? params.get('view')
        : 'map',
    }
  }
  return {
    planets,
    byName,
    hosts,
    methods,
    modes,
    min,
    max,
    extent,
    defaults,
    filter,
    search,
    csv,
    parse,
    separation,
    shortest,
  }
}
