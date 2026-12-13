// Shared by the editor, frame encoder, and single-file HTML screenings.
// No imports. The portable build inlines this module and the artwork together.
export const sizes = { wide: [1280, 720], portrait: [720, 1280], square: [960, 960] }
export const rate = 48000
const limit = (x) => Math.max(0, Math.min(1, x))
function smooth(x) {
  const t = limit(x)
  return t * t * (3 - 2 * t)
}

function randomFor(recipe) {
  let value = 2166136261
  for (const ch of JSON.stringify([recipe.seed, recipe.palette, recipe.variant, recipe.style])) {
    value = Math.imul(value ^ ch.codePointAt(0), 16777619)
  }
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0
    return value / 4294967296
  }
}

export function timeline(project) {
  let cursor = 0
  const shots = project.shots.map((shot, index) => {
    const start = cursor
    cursor += shot.seconds
    // Dissolve over the end of the outgoing shot. The incoming camera gets
    // a matching pre-roll so movement is continuous across the edit.
    const previous = project.shots[index - 1]
    const lead = previous?.transition === 'dissolve' ? 0.9 : 0
    return { ...shot, index, start, end: cursor, lead }
  })
  return {
    shots,
    seconds: cursor,
    indexAt: (time) => {
      const index = shots.findIndex((s) => s.end > time)
      return index < 0 ? shots.length - 1 : index
    },
  }
}

function surface(width, height) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return el
}

async function decode(svg, width, height, signal) {
  signal?.throwIfAborted()
  const image = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    image.src = url
    await image.decode()
    signal?.throwIfAborted()
    const bitmap = surface(width, height)
    bitmap.getContext('2d').drawImage(image, 0, 0, width, height)
    return bitmap
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Decode just the moving vehicles into tightly cropped sprites. The rail
// bed and towers stay in place, under the same camera as their passengers.
async function prepareTraffic(svg, width, height, signal) {
  if (!svg.includes('data-travel=')) return null
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const transit = xml.querySelector('svg[data-layer="transit"]')
  // Respect custom stacks where another layer was painted over transit.
  if (!transit || transit.nextElementSibling) return null
  const serialize = (node) => new XMLSerializer().serializeToString(node)
  const unitX = width / Number(transit.getAttribute('viewBox').split(' ')[2])
  const unitY = height / 1000
  const vehicles = []
  for (const node of transit.querySelectorAll('[data-travel]')) {
    const bounds = node.getAttribute('data-travel').split(' ').map(Number)
    const [x, y, w, h, speed] = bounds
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      w +
      '" height="' +
      h +
      '" viewBox="' +
      bounds.slice(0, 4).join(' ') +
      '">' +
      serialize(node) +
      '</svg>'
    const sprite = await decode(source, w, h, signal)
    vehicles.push({ sprite, x, y, w, h, speed })
    node.remove()
  }
  return {
    svg: serialize(xml),
    draw(ctx, time) {
      for (const { sprite, x, y, w, h, speed } of vehicles) {
        ctx.drawImage(sprite, (x + speed * time) * unitX, y * unitY, w * unitX, h * unitY)
      }
    },
  }
}

// Tidal batches facets of one colour into a compound path. Cache short bands
// by distance, splitting specular reflections into independent phase groups.
function tidalRipplePath(node, index, horizon, bottom) {
  const d = node.getAttribute('d')
  const glint = node.getAttribute('data-ripple') === 'glint'
  const groups = new Map()
  for (const [, facet, x, y] of d.matchAll(/(M(-?\d+) (\d+)l[^Z]*Z)/g)) {
    const lane = Math.floor((16 * (y - horizon)) / (bottom - horizon))
    const key = lane * 4 + (glint ? Math.abs(x % 4) : 0)
    if (!groups.has(key)) {
      const depth = Math.min(1, (lane + 0.5) / 16)
      const phase = key * 2.41 + index * 1.77
      groups.set(key, { depth, phase, path: new Path2D() })
    }
    groups.get(key).path.addPath(new Path2D(facet))
  }
  return {
    fill: node.getAttribute('fill'),
    alpha: Number(node.getAttribute('opacity')),
    still: new Path2D(d),
    groups: [...groups.values()],
    glint,
  }
}

async function prepareWater(svg, width, height) {
  if (!svg.includes('data-ripple=')) return null
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const sea = document.querySelector('[data-layer="sea"]')
  if (!sea || sea.nextElementSibling) return null
  const paths = [...sea.querySelectorAll('path[data-ripple]')]
  const [, , w, h] = sea.getAttribute('viewBox').split(' ').map(Number)
  const horizon = Number(sea.querySelector('rect').getAttribute('y'))
  const layers = paths.map((node, i) => tidalRipplePath(node, i, horizon, h))
  for (const path of paths) path.remove()
  return {
    svg: new XMLSerializer().serializeToString(document),
    draw(ctx, time) {
      ctx.save()
      ctx.scale(width / w, height / h)
      ctx.beginPath()
      ctx.rect(0, horizon, w, h - horizon)
      ctx.clip()
      const alpha = ctx.globalAlpha
      for (const layer of layers) {
        ctx.fillStyle = layer.fill
        ctx.globalAlpha = alpha * layer.alpha
        if (time === null) {
          ctx.fill(layer.still)
          continue
        }
        for (const { path, depth, phase } of layer.groups) {
          // Orbital wave displacement projects to a flatter ellipse near
          // the horizon. Sample absolute time so a seek reproduces the frame.
          const radius = 1 + 9 * depth
          const angle = phase + time * (1.8 + depth)
          const dx = radius * (Math.sin(angle) - Math.sin(phase))
          const dy = radius * depth * 0.36 * (Math.cos(angle) - Math.cos(phase))
          ctx.save()
          ctx.translate(dx, dy)
          if (layer.glint) ctx.globalAlpha *= 0.66 + 0.34 * Math.cos(time * 5 + phase)
          ctx.fill(path)
          ctx.restore()
        }
      }
      ctx.restore()
    },
  }
}

export async function rasterize(planes, width, height, signal) {
  const result = []
  for (const { depth, svg } of planes) {
    const motion =
      (await prepareTraffic(svg, width, height, signal)) || (await prepareWater(svg, width, height))
    const bitmap = await decode(motion?.svg || svg, width, height, signal)
    result.push({ depth, bitmap, draw: motion?.draw })
  }
  return result
}

// Orthogonal scene layers in a perspective camera. Depth is inverse distance.
// Bound lateral movement by the overscan of each projected plane.
function paintShot(ctx, shot, planes, time) {
  const { width: w, height: h } = ctx.canvas
  const u = smooth((time - shot.start + shot.lead) / (shot.seconds + shot.lead))
  const side = shot.motion === 'left' ? -1 : shot.motion === 'right' ? 1 : 0
  const dolly = shot.motion === 'push' ? u : shot.motion === 'pull' ? 1 - u : side ? 0.55 : 0
  ctx.fillStyle = '#050610'
  ctx.fillRect(0, 0, w, h)
  for (const { depth, bitmap, draw } of planes) {
    const distance = depth < 0 ? 0 : 0.26 + 0.74 * depth
    const scale = 1 / (1 - 0.195 * dolly * distance)
    const x = (w - w * scale) * (0.5 + side * (u - 0.5) * 0.94)
    const y = (h - h * scale) * 0.49
    ctx.drawImage(bitmap, x, y, w * scale, h * scale)
    if (draw) {
      ctx.save()
      ctx.translate(x, y)
      ctx.scale((w * scale) / bitmap.width, (h * scale) / bitmap.height)
      draw(ctx, shot.motion === 'still' ? null : time - shot.start - shot.seconds / 2)
      ctx.restore()
    }
  }
  if (shot.motion !== 'still' && shot.recipe.layers.includes('stars')) {
    // Derive each particle from its index, then project its current position.
    // A random seek and a linear playback pass sample identical geometry.
    const rng = randomFor(shot.recipe)
    ctx.fillStyle = '#fff6dd'
    for (let i = 0; i < 64; i++) {
      const x = rng() - 0.5,
        y = rng() - 0.5
      const z = 0.45 + rng() * 0.92 - dolly * 0.14
      const phase = rng() * 6.28
      const drift = (time - shot.start) * 0.005
      const sx = (0.5 + (x - side * drift * 2) / z) * w
      const sy = (0.5 + (y - drift) / z) * h
      ctx.globalAlpha = (0.24 + 0.205 * Math.sin(phase + 2 * time)) * limit((0.95 - sy / h) * 4)
      ctx.beginPath()
      ctx.arc(sx, sy, (Math.min(w, h) * 0.0011) / z, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  if (shot.label) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fffcf4'
    ctx.globalAlpha = smooth((time - shot.start) / 0.55) * smooth((shot.end - time) / 0.65)
    ctx.shadowColor = '#000'
    ctx.shadowBlur = h * 0.009
    ctx.font = '500 ' + Math.round(Math.min(w, h) * 0.04) + 'px system-ui, sans-serif'
    ctx.letterSpacing = Math.round(w * 0.003) + 'px'
    ctx.fillText(shot.label.toUpperCase(), w * 0.5, h * 0.89, w * 0.86)
    ctx.restore()
  }
}

export function painter(project, scenes) {
  const { shots, seconds, indexAt } = timeline(project)
  let scratch
  return (ctx, time) => {
    time = Math.max(0, Math.min(seconds, time))
    const i = indexAt(time),
      shot = shots[i]
    const { width: w, height: h } = ctx.canvas
    paintShot(ctx, shot, scenes[i], time)
    const remaining = shot.end - time
    if (shot.transition === 'dissolve' && shots[i + 1] && remaining < 0.9) {
      // Flatten the second scene first. Alpha on each plane individually would
      // double-count the sky behind translucent edges.
      if (!scratch || scratch.width !== w || scratch.height !== h) scratch = surface(w, h)
      paintShot(scratch.getContext('2d'), shots[i + 1], scenes[i + 1], time)
      ctx.globalAlpha = smooth(1 - remaining / 0.9)
      ctx.drawImage(scratch, 0, 0)
      ctx.globalAlpha = 1
    }
    const fadeIn = shots[i - 1]?.transition === 'fade' ? 1 - smooth((time - shot.start) / 0.52) : 0
    const fadeOut = shot.transition === 'fade' ? 1 - smooth(remaining / 0.52) : 0
    if (fadeIn || fadeOut) {
      ctx.fillStyle = '#03040b'
      ctx.globalAlpha = Math.max(fadeIn, fadeOut)
      ctx.fillRect(0, 0, w, h)
      ctx.globalAlpha = 1
    }
  }
}

// A stereo score at 48 kHz. Shared tuning and sustained release tails keep
// adjacent shots harmonically connected. Each world scores its own melody.
export function score(project) {
  if (project.score === 'silent') return null
  const { shots, seconds } = timeline(project)
  const n = seconds * rate,
    left = new Float32Array(n),
    right = new Float32Array(n)
  const wave = new Float32Array(16384)
  for (let j = 0; j < wave.length; j++) wave[j] = Math.sin((j * Math.PI * 2) / wave.length)
  function note(at, duration, key, amplitude, pan, attack, decay) {
    const first = Math.round(at * rate)
    const count = Math.round(duration * rate)
    const len = Math.min(n - first, count)
    const step = (440 * 2 ** ((key - 69) / 12) * wave.length) / rate
    const gl = amplitude * Math.sqrt(1 - pan),
      gr = amplitude * Math.sqrt(pan)
    const fall = Math.exp(-decay / count)
    let volume = 1
    for (let j = 0; j < len; j++) {
      const env = Math.min(1, j / (rate * attack), (count - j) / (count * 0.36))
      const v = wave[(j * step) & 16383] * env * volume
      left[first + j] += v * gl
      right[first + j] += v * gr
      volume *= fall
    }
  }
  const pulse = project.score === 'pulse'
  const chords = [
    [38, 45, 50, 53, 64],
    [34, 41, 48, 53, 62],
    [41, 48, 52, 57, 60],
    [36, 43, 50, 52, 55],
  ]
  for (const shot of shots) {
    const rng = randomFor(shot.recipe)
    const chord = chords[(shot.index + Math.floor(rng() * 2)) % chords.length]
    for (const [i, tone] of chord.entries()) {
      const length = shot.seconds + 1.25
      note(shot.start, length, tone, 0.135, 0.18 + rng() * 0.64, 0.65, 0.4)
      note(shot.start, length, tone + 0.055, 0.085, rng(), 0.85, 0.55)
    }
    const interval = pulse ? 0.25 : 0.75
    for (let t = 0; t < shot.seconds - 0.1; t += interval) {
      const pitch = chord[1 + Math.floor(rng() * 4)] + (rng() < 0.4 ? 24 : 12)
      note(shot.start + t, 1.9, pitch, 0.105, rng() * 0.75 + 0.12, 0.018, 5.5)
      note(shot.start + t, 0.95, pitch + 12.025, 0.026, rng(), 0.01, 6)
      if (pulse && t % 0.5 === 0) note(shot.start + t, 0.45, chord[0] - 12, 0.32, 0.5, 0.015, 3.8)
    }
  }
  // Cross-channel feedback delay, followed by a soft limiter and master fade.
  const delay = Math.round(rate * 0.375)
  for (let i = 0; i < n; i++) {
    if (i >= delay) {
      left[i] += right[i - delay] * 0.34
      right[i] += left[i - delay] * 0.34
    }
    const gain = 0.89 * Math.min(1, i / (0.09 * rate), (n - 1 - i) / (0.72 * rate))
    left[i] = Math.tanh(left[i] * 1.7) * gain
    right[i] = Math.tanh(right[i] * 1.7) * gain
  }
  return { left, right, sampleRate: rate }
}

export function timecode(time) {
  const seconds = Math.floor(time)
  return (
    Math.floor(seconds / 60) +
    ':' +
    String(seconds % 60).padStart(2, '0') +
    '.' +
    Math.floor((time * 10) % 10)
  )
}

// AudioContext is the master playback clock when a soundtrack exists.
// Muting changes gain only. Seeking always creates a new one-shot source.
export function player(canvas, update) {
  const ctx = canvas.getContext('2d', { alpha: false })
  let audio,
    buffer,
    gain,
    source,
    start,
    raf,
    paint,
    track,
    seconds,
    running = false,
    time = 0,
    muted = false
  const now = () => (track && audio ? audio.currentTime : performance.now() / 1000)
  function draw() {
    paint?.(ctx, time)
    update(time, running)
  }
  function pause() {
    running = false
    cancelAnimationFrame(raf)
    source?.stop()
    source = null
    update(time, false)
  }
  function tick() {
    if (!running) return
    time = Math.min(seconds, Math.max(0, now() - start))
    draw()
    if (time >= seconds) pause()
    else raf = requestAnimationFrame(tick)
  }
  function play() {
    if (!paint || running) return
    if (time >= seconds) time = 0
    if (track && typeof AudioContext !== 'undefined') {
      if (!audio) {
        audio = new AudioContext()
        gain = audio.createGain()
        gain.connect(audio.destination)
      }
      gain.gain.value = muted ? 0 : 1
      audio.resume()
      if (!buffer) {
        buffer = audio.createBuffer(2, track.left.length, track.sampleRate)
        buffer.copyToChannel(track.left, 0)
        buffer.copyToChannel(track.right, 1)
      }
      source = audio.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      source.start(0, time)
    }
    start = now() - time
    running = true
    tick()
  }
  function seek(t) {
    const resume = running
    if (running) pause()
    time = Math.max(0, Math.min(seconds, t))
    draw()
    if (resume && time < seconds) play()
  }
  return {
    play,
    pause,
    seek,
    load(project, scenes, score, at = 0) {
      pause()
      seconds = timeline(project).seconds
      paint = painter(project, scenes)
      if (score !== track) buffer = null
      track = score
      seek(at)
    },
    mute(value) {
      muted = value
      if (gain) gain.gain.value = muted ? 0 : 1
    },
    get playing() {
      return running
    },
    get time() {
      return time
    },
  }
}
