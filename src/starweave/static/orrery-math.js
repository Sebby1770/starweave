// Independent two-body orbits around a fixed star. Lengths are in AU,
// time in days, velocities in km/s. The observer is on the positive y axis.
const tau = 2 * Math.PI
const degree = Math.PI / 180
const AU = 149597870.7
const sun = 695700
const earth = 6371
const signedAngle = (angle) => angle - tau * Math.round(angle / tau)

function period(project, planet) {
  // Match the Python multiplication order even on platforms with a different pow().
  const a = planet.axis
  return 365.25 * Math.sqrt((a * a * a) / project.mass)
}

function state(project, planet, day) {
  const { axis: a, eccentricity: e } = planet
  const days = period(project, planet)
  const n = tau / days
  // Reduce elapsed time first to keep the phase precise on short-period orbits.
  const mean = signedAngle(planet.phase * degree + n * (day % days))
  let E = mean
  if (e) {
    for (let i = 0; i < 10; i++) {
      const step = (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E))
      E -= step
      if (Math.abs(step) < 1e-14) break
    }
  }

  // Differentiate the eccentric anomaly analytically, then rotate the
  // position and velocity by the same periapsis and inclination angles.
  const c = Math.cos(E)
  const s = Math.sin(E)
  const b = a * Math.sqrt(1 - e * e)
  const rate = (n * AU) / (86400 * (1 - e * c))
  const u = a * (c - e),
    v = b * s
  const du = -a * s * rate,
    dv = b * c * rate
  const cw = Math.cos(planet.periapsis * degree),
    sw = Math.sin(planet.periapsis * degree)
  const ci = Math.cos(planet.inclination * degree),
    si = Math.sin(planet.inclination * degree)
  const along = u * sw + v * cw,
    velocity = du * sw + dv * cw
  return {
    x: u * cw - v * sw,
    y: along * ci,
    z: along * si,
    vx: du * cw - dv * sw,
    vy: velocity * ci,
    vz: velocity * si,
    distance: a * (1 - e * c),
    speed: Math.hypot(du, dv),
  }
}

// Area of a circular segment of a unit disk, given its half-angle.
// A series avoids subtracting two almost equal quantities at grazing contact.
function segment(angle) {
  if (angle >= 0.01) return angle - 0.5 * Math.sin(2 * angle)
  const square = angle * angle
  return angle * square * (2 / 3 - square * (2 / 15 - (4 * square) / 315))
}

// Fraction of a uniformly bright star hidden by a smaller, opaque planet.
// Use the triangle's area to get both half-angles without acos near ±1.
function overlap(d, r) {
  if (d >= 1 + r) return 0
  if (d <= 1 - r) return r * r
  const area4 = Math.sqrt((1 + r - d) * (1 + r + d) * (d - 1 + r) * (d + 1 - r))
  const starAngle = Math.atan2(area4, d * d + 1 - r * r)
  const planetAngle = Math.atan2(area4, d * d + r * r - 1)
  return Math.min(r * r, (segment(starAngle) + r * r * segment(planetAngle)) / Math.PI)
}

function transit(project, planet, day) {
  const position = state(project, planet, day)
  const radius = project.radius * sun
  const x = (position.x * AU) / radius
  const z = (position.z * AU) / radius
  const front = position.y > 0
  const ratio = (planet.radius * earth) / radius
  const flux = front ? 1 - overlap(Math.hypot(x, z), ratio) : 1
  return { x, z, front, flux, ratio }
}

function event(project, planet, day) {
  const e = planet.eccentricity
  const cw = Math.cos(planet.periapsis * degree),
    sw = Math.sin(planet.periapsis * degree)
  const alpha = e * cw,
    beta = e * sw
  const k2 = Math.sin(planet.inclination * degree) ** 2
  const scale = (planet.axis * (1 - e * e) * AU) / (project.radius * sun)
  const ratio = (planet.radius * earth) / (project.radius * sun)

  // Parameterize the whole front half by c = cos(true anomaly + periapsis).
  // c falls from +1 to -1. Minimize the projected distance, since x = 0
  // alone misses closest approach on an inclined, eccentric orbit.
  const sine = (c) => Math.sqrt(1 - c * c)
  const separation = (c) =>
    (scale * Math.sqrt(k2 + (1 - k2) * c * c)) / (1 + alpha * c + beta * sine(c))
  function meanAt(c) {
    const s = sine(c)
    const E = Math.atan2(Math.sqrt(1 - e * e) * (s * cw - c * sw), e + c * cw + s * sw)
    return E - e * Math.sin(E)
  }

  // The stationary point satisfies c(1-k²+β/s) = αk². For e ≤ .5 and
  // |inclination| ≤ 10°, the minimum lies at |c| < .04, with derivative > .46.
  let center = 0
  for (let i = 0; i < 6; i++) {
    const s = sine(center)
    const step = (center * (1 - k2 + beta / s) - alpha * k2) / (1 - k2 + beta / (s * s * s))
    center -= step
    if (Math.abs(step) < 1e-15) break
  }

  const days = period(project, planet)
  const mean = meanAt(center)
  const delta = signedAngle(mean - planet.phase * degree)
  const epoch = Math.abs(delta) < 1e-14 ? 0 : days * (delta / tau)
  const cycle = Math.round((day - epoch) / days)
  let mid = epoch + cycle * days
  // Calling event at an exact mid-transit should include that same event,
  // even after rounding between angular and time coordinates.
  const tolerance = 8 * Number.EPSILON * Math.max(days, Math.abs(day))
  if (mid < day - tolerance) mid = epoch + (cycle + 1) * days
  mid = Math.max(mid, day)

  const impact = separation(center)
  const limb = 1 + ratio
  if (impact >= limb - 1e-14) {
    return { mid, start: null, end: null, depth: 0, impact, transits: false }
  }

  // The orbital nodes at c = ±1 are always clear of the star. Bisect
  // separately on either side so that ingress and egress may be asymmetric.
  function contact(outside) {
    let inside = center
    for (let i = 0; i < 56; i++) {
      const c = (inside + outside) / 2
      if (separation(c) < limb) inside = c
      else outside = c
    }
    return mid + days * (signedAngle(meanAt((inside + outside) / 2) - mean) / tau)
  }
  return {
    mid,
    start: contact(1),
    end: contact(-1),
    depth: overlap(impact, ratio),
    impact,
    transits: true,
  }
}

export const dynamics = { period, state, transit, event, overlap }
