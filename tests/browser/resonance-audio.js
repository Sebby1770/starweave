// Exercise the offline encoder and capture the exact buffers and timestamps
// handed to Web Audio. No browser, server or audio device is needed.
import assert from 'node:assert/strict'
import { createResonanceAudio } from '../../src/starweave/static/resonance-audio.js'
import { resonanceModel } from '../../src/starweave/static/resonance-model.js'

const hz = 44100
const model = resonanceModel(
  [1, 2, 5, null].map((period, i) => ({ host: 'Test', name: 'Test ' + i, period })),
)
const audio = createResonanceAudio()
const all = [0, 1, 2, 3]
assert.equal(await audio.enable(), false)
audio.sync(model, 0, 1, all)

const wav = audio.wav(model, 0, 1, all)
const view = new DataView(wav.buffer)
const u32 = (at) => view.getUint32(at, true)
const u16 = (at) => view.getUint16(at, true)
const text = (at, length) => new TextDecoder().decode(wav.slice(at, at + length))
assert.equal(wav.length, 44 + 20 * hz * 4)
assert.equal(text(0, 4), 'RIFF')
assert.equal(u32(4), wav.length - 8)
assert.equal(text(8, 8), 'WAVEfmt ')
assert.deepEqual([u32(16), u16(20), u16(22)], [16, 1, 2])
assert.deepEqual([u32(24), u32(28), u16(32), u16(34)], [hz, hz * 4, 4, 16])
assert.equal(text(36, 4), 'data')
assert.equal(u32(40), wav.length - 44)
assert.deepEqual(wav, audio.wav(model, 0, 1, [2, 0, 1, 0]))
assert.equal(u32(wav.length - 4), 0)
for (const duration of [-1, 0, NaN, Infinity, 61]) {
  assert.throws(() => audio.wav(model, 0, 1, all, duration), RangeError)
  assert.throws(() => audio.score(model, 0, 1, all, duration), RangeError)
}

// A known silent introduction followed by the first crossing at 1/4 s.
// Both channels start at zero and then take different values.
const first = model.beats(0, 1)[0].day
const single = audio.wav(model, first - 0.5, 2, [0], 1)
const intro = 44 + 4 * (hz / 4)
assert.ok(single.subarray(44, intro + 4).every((x) => x === 0))
assert.ok(single.subarray(intro + 4, intro + 16).some((x) => x !== 0))
const stereo = new DataView(single.buffer)
assert.notEqual(stereo.getInt16(intro + 40, true), stereo.getInt16(intro + 42, true))

// Film and WAV sample times coincide every 160 and 147 frames respectively.
// Compare both channels before the first echo (its delay rounds to a sample).
const film = audio.score(model, first - 0.5, 2, [0])
assert.equal(film.sampleRate, 48000)
const clip = audio.score(model, first - 0.5, 2, [0, 3], 0.4)
for (const [c, name] of ['left', 'right'].entries()) {
  const channel = film[name]
  assert.ok(channel instanceof Float32Array)
  assert.equal(channel.length, 20 * film.sampleRate)
  assert.ok(channel.subarray(0, 12001).every((sample) => sample === 0))
  for (let i = 0; i <= 50; i++) {
    const pcm = stereo.getInt16(intro + 4 * i * 147 + 2 * c, true)
    assert.ok(Math.abs(channel[12000 + i * 160] * 32767 - pcm) < 1)
  }
  assert.equal(clip[name].length, 19200)
  for (let i = 15360; i < 19200; i++) {
    const expected = channel[i] * ((19199 - i) / 3840)
    assert.ok(Math.abs(clip[name][i] - expected) < 1e-7)
  }
}

for (const indices of [[], [3], [2]])
  assert.ok(
    audio
      .wav(model, 0, 1, indices, 1)
      .subarray(44)
      .every((x) => x === 0),
  )
const crowded = resonanceModel(
  Array.from({ length: 8 }, (_, i) => ({
    host: 'Dense',
    name: 'Dense ' + i,
    period: 1,
  })),
)
const loud = new DataView(audio.wav(crowded, 0, 4, [0, 1, 2, 3, 4, 5, 6, 7], 4).buffer)
let peak = 0
for (let i = 44; i < loud.byteLength; i += 2)
  peak = Math.max(peak, Math.abs(loud.getInt16(i, true)))
assert.ok(peak > 8000 && peak < 32000)

let ctx
class CaptureContext {
  constructor() {
    ctx = this
    this.currentTime = 0
    this.state = 'suspended'
    this.sources = []
    this.fades = []
    this.disconnects = 0
  }
  async resume() {
    this.state = 'running'
  }
  async close() {
    this.state = 'closed'
  }
  createBuffer(channels, frames, sampleRate) {
    assert.equal(channels, 2)
    assert.equal(sampleRate, hz)
    const data = [new Float32Array(frames), new Float32Array(frames)]
    return {
      data,
      copyToChannel(channel, i) {
        data[i].set(channel)
      },
    }
  }
  createGain() {
    return {
      connect() {},
      disconnect: () => this.disconnects++,
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime: (value, at) => this.fades.push([value, at]),
      },
    }
  }
  createWaveShaper() {
    return { connect() {}, disconnect: () => this.disconnects++ }
  }
  createBufferSource() {
    const source = {
      connect(node) {
        this.shaper = node
      },
      start(at) {
        this.startAt = at
      },
      stop(at) {
        this.stopAt = at
      },
    }
    this.sources.push(source)
    return source
  }
}
try {
  globalThis.AudioContext = class {
    constructor() {
      throw new Error('Unavailable')
    }
  }
  assert.equal(await audio.enable(), false)
  globalThis.AudioContext = CaptureContext
  assert.equal(await audio.enable(), true)
  assert.equal(await audio.enable(), true)
  // Start at a conjunction. A second sync at the same instant must never
  // schedule another note. Later frames deliberately use irregular intervals.
  for (const now of [0, 0, 0.01, 0.081, 0.2, 0.34, 0.42, 0.5, 0.63, 0.77, 0.79, 0.88, 1, 1.12]) {
    ctx.currentTime = now
    audio.sync(model, first + 2 * now, 2, [0, 3])
  }
  assert.deepEqual(
    ctx.sources.map((s) => s.startAt),
    [0, 0.5, 1],
  )
  const { buffer, shaper } = ctx.sources[0]
  assert.equal(ctx.sources[1].buffer, buffer)
  // Compare the exported attack against the captured live samples, including
  // the interpolation performed by a WaveShaperNode on the stereo mix.
  for (let j = 0; j < hz / 3; j += 17)
    for (let c = 0; c < 2; c++) {
      const pos = ((buffer.data[c][j] + 1) * (shaper.curve.length - 1)) / 2
      const k = Math.floor(pos)
      const expected = shaper.curve[k] + (shaper.curve[k + 1] - shaper.curve[k]) * (pos - k)
      const pcm = stereo.getInt16(intro + 4 * j + c * 2, true)
      assert.ok(Math.abs(32767 * expected - pcm) < 1)
    }
  ctx.sources[0].onended()
  audio.stop()
  audio.stop()
  assert.equal(ctx.sources[0].stopAt, undefined)
  assert.deepEqual(ctx.fades, [[0, ctx.currentTime + 0.01]])
  assert.equal(ctx.sources[1].stopAt, ctx.fades[0][1])
  ctx.sources[1].onended()
  assert.equal(ctx.disconnects, 0)
  ctx.sources[2].onended()
  assert.equal(ctx.disconnects, 2)
  const last = () => ctx.sources.at(-1)
  // Jump a long way and change tempo. Only the new crossing should start.
  ctx.currentTime = 30
  audio.sync(model, first + 10, 1, [0])
  assert.equal(last().startAt, 30)
  ctx.currentTime = 50
  audio.sync(model, first + 50, 1, [0])
  assert.equal(ctx.sources.length, 5)
  assert.equal(last().startAt, 50)
  audio.sync(model, first, 4, [0])
  assert.equal(last().startAt, 50)
  audio.sync(model, first, 4, [])
  assert.equal(last().stopAt, 50.01)
  audio.destroy()
  assert.equal(ctx.state, 'closed')
} finally {
  delete globalThis.AudioContext
}
console.log('Verified stereo PCM, 48 kHz film scores, live note parity, timing and mute.')
