// Run with node tests/browser/flight.js. No browser, server or GPU needed.
import { strict as assert } from 'node:assert'
import {
  camera,
  flightAt,
  flightAudio,
  interpolate,
  locationAt,
} from '../../src/starweave/static/planet-flight.js'

const rad = Math.PI / 180
const point = (lon, lat, zoom = 1) => ({ lon, lat, zoom })
function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' should be near ' + expected)
}

// Independent haversine distance in degrees. Comparing directions avoids
// assigning a unique longitude to the poles or splitting the date line.
function distance(a, b) {
  const s =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2
  return (2 * Math.asin(Math.min(1, Math.sqrt(s)))) / rad
}

function checkCamera(view) {
  assert.ok(view.lon >= -180 && view.lon < 180)
  assert.ok(view.lat >= -90 && view.lat <= 90)
  assert.ok(view.zoom >= 0.5 && view.zoom <= 4)
}

assert.deepEqual(camera(point(540, 95, 9)), point(-180, 90, 4))
assert.deepEqual(camera(point(-721, -91, 0.2)), point(-1, -90, 0.5))

// Without easing, the interpolator must travel at constant angular speed
// along the shorter arc. Zoom follows a geometric progression.
const routes = [
  [point(20, 18), point(123, -12, 1.65)],
  [point(170, 0, 0.5), point(-170, 0, 4)],
  [point(-179, -62), point(169, -47)],
  [point(0, 80), point(180, 80)],
  [point(45, -90), point(-67, 22)],
  [point(40, 20, 0.5), point(40, 20, 4)],
  [point(-75, 15), point(104.999, -15)],
]
for (const [a, b] of routes) {
  assert.deepEqual(interpolate(a, b, -1), camera(a))
  assert.deepEqual(interpolate(a, b, 1), camera(b))
  const arc = distance(a, b)
  for (let i = 0; i <= 32; i++) {
    const t = i / 32
    const view = interpolate(a, b, t)
    checkCamera(view)
    close(distance(a, view), arc * t, 2e-6)
    close(distance(view, b), arc * (1 - t), 2e-6)
    close(distance(view, interpolate(b, a, 1 - t)), 0, 2e-6)
    close(Math.log(view.zoom), Math.log(a.zoom) * (1 - t) + Math.log(b.zoom) * t)
  }
}
close(distance(interpolate(point(170, 0), point(-170, 0), 0.5), point(180, 0)), 0)
// A pure change in zoom must not introduce even a small lateral camera drift.
close(distance(interpolate(point(40, 20, 0.5), point(40, 20, 4), 0.5), point(40, 20)), 0)
close(interpolate(point(0, 80), point(180, 80), 0.5).lat, 90)

// Opposite endpoints admit infinitely many shortest routes. Orbit breaks
// the tie by departing due east, even from a user-defined polar meridian.
for (const a of [point(0, 0), point(20, 18), point(55, 90), point(-170, -90)]) {
  const b = camera(point(a.lon + 180, -a.lat))
  const halfway = interpolate(a, b, 0.5)
  close(distance(halfway, point(a.lon + 90, 0)), 0, 2e-6)
  for (let i = 0; i <= 8; i++) {
    const view = interpolate(a, b, i / 8)
    checkCamera(view)
    close(distance(view, a), (180 * i) / 8, 3e-6)
  }
}

// Forward-project visible targets independently. Screen coordinates measure
// planet radii from the centre, so zoom is preserved and screen Y points down.
function project(view, tilt, target) {
  const d = (target.lon - view.lon) * rad
  const lat = target.lat * rad,
    phi = view.lat * rad
  const side = Math.cos(lat) * Math.cos(d)
  const depth = Math.cos(phi) * side + Math.sin(phi) * Math.sin(lat)
  if (depth <= 0.001) return null
  const east = Math.cos(lat) * Math.sin(d)
  const north = Math.cos(phi) * Math.sin(lat) - Math.sin(phi) * side
  const c = Math.cos(tilt * rad),
    s = Math.sin(tilt * rad)
  return [east * c + north * s, east * s - north * c]
}

const origin = point(0, 0)
assert.equal(locationAt(origin, 0, 0.8, 0.8), null)
close(locationAt(origin, 0, 1, 0).lon, 90)
close(locationAt(origin, 0, 0, 1).lat, -90)
let hits = 0
for (const view of [origin, point(179, 20, 4), point(70, 90), point(-155, -90, 0.5)]) {
  for (const tilt of [-45, -18, 0, 32, 45]) {
    close(distance(locationAt(view, tilt, 0, 0), view), 0)
    for (let lon = -180; lon < 180; lon += 15) {
      for (let lat = -90; lat <= 90; lat += 15) {
        const target = point(lon, lat)
        const screen = project(view, tilt, target)
        if (!screen) continue
        const picked = locationAt(view, tilt, ...screen)
        checkCamera(picked)
        close(distance(target, picked), 0, 2e-6)
        assert.equal(picked.zoom, view.zoom)
        hits++
      }
    }
  }
}
assert.ok(hits > 2000)

// Each stop owns one whole leg, including the return to the first stop.
// At one quarter of a leg the smooth start has covered 5/32 of the arc.
for (const count of [2, 3, 8]) {
  const waypoints = Array.from({ length: count }, (_, i) => ({
    ...point(177 - i * 43, i * 20 - 65, 0.5 + i / 2),
    name: 'Stop ' + i,
  }))
  const seconds = count === 8 ? 6 : 2
  const project = { seconds, waypoints, score: 'pulse', seed: 'Aurelia', biome: 'ocean' }
  const end = count * seconds
  const sample = (t) => flightAt(project, t)
  const midway = sample(end / 2)
  assert.deepEqual(sample(-1), camera(waypoints[0]))
  for (let i = 0; i < count; ++i) {
    const stop = waypoints[i],
      next = waypoints[(i + 1) % count]
    const start = i * seconds
    assert.deepEqual(sample(start), camera(stop))
    const quarter = sample(start + seconds / 4)
    close(distance(stop, quarter), (distance(stop, next) * 5) / 32)
    close(sample(start + seconds / 2).zoom, Math.sqrt(stop.zoom * next.zoom))
    close(distance(sample(start - 0.0001), sample(start + 0.0001)), 0, 0.00001)
  }
  assert.deepEqual(sample(end), sample(0))
  assert.deepEqual(sample(end + 1), sample(0))
  assert.deepEqual(sample(end / 2), midway, 'Seeking must not accumulate timing drift')
  const music = flightAudio(project, (score) => score)
  assert.equal(music.score, project.score)
  assert.equal(music.shots.length, count)
  assert.equal(
    music.shots.reduce((total, shot) => total + shot.seconds, 0),
    end,
  )
}
console.log(
  'Orbit flights passed arc, zoom, stop timing and ' + hits + ' inverse projection checks.',
)
