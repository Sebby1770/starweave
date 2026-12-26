import assert from 'node:assert/strict'
import { dopplerAudio } from '../../src/starweave/static/doppler-audio.js'

const audio = dopplerAudio()
const hz = 48000,
  tau = 2 * Math.PI
const center = () => ({ velocity: 0, x: 0 })
for (const length of [-1, 0, 61, Infinity, NaN])
  assert.throws(() => audio.score(center, length), RangeError)
assert.throws(() => audio.wav(() => ({ velocity: NaN, x: 0 })), RangeError)
assert.throws(() => audio.score(() => ({ velocity: 1, x: Infinity })), RangeError)

// Check the actual spectrum, including the sign of the shift. Exclude the
// fades and measure power at the three candidate fundamental frequencies.
function power(samples, hertz) {
  const step = (tau * hertz) / hz
  let real = 0,
    imag = 0
  for (let i = hz / 10; i < 0.8 * hz; i++) {
    real += samples[i] * Math.cos(i * step)
    imag += samples[i] * Math.sin(i * step)
  }
  return (real ** 2 + imag ** 2) / hz ** 2
}
const pitch = [220 * 2 ** 0.25, 220, 220 * 2 ** -0.25]
for (const [index, velocity] of [-1, 0, 1].entries()) {
  const { left, right, sampleRate } = audio.score(() => ({ velocity, x: velocity }), 1)
  assert.equal(sampleRate, hz)
  assert.equal(left.length, hz)
  assert.equal(right.length, hz)
  const levels = pitch.map((hz) => power(left, hz))
  assert.ok(levels[index] > 1e-5)
  for (const [i, p] of levels.entries()) if (i !== index) assert.ok(levels[index] > p * 100)
  const balance = levels[index] / power(right, pitch[index])
  if (velocity === 0) assert.deepEqual(left, right)
  else assert.ok(velocity < 0 ? balance > 5 : balance < 0.2)
}

// A 12 s render should need a single orbital solve per 200 audio frames,
// plus one endpoint. PCM must reproduce the 48 kHz movie score exactly.
let calls = 0
function sample(t) {
  calls++
  assert.ok(t >= 0 && t <= 12)
  return { x: 1.85 * Math.cos((tau * t) / 12), velocity: 1.85 * Math.sin((tau * t) / 12) }
}
const { left, right } = audio.score(sample)
assert.equal(calls, 12 * 240 + 1)
for (const samples of [left, right]) {
  assert.equal(samples.length, 12 * hz)
  assert.ok(samples[0] === 0 && samples.at(-1) === 0)
  for (let i = 1; i < samples.length; i++) {
    assert.ok(Math.abs(samples[i]) < 0.34)
    assert.ok(Math.abs(samples[i] - samples[i - 1]) < 0.03)
  }
}
const bytes = audio.wav(sample, 12)
assert.equal(bytes.length, 44 + hz * 12 * 4)
const v = new DataView(bytes.buffer)
const u32 = (i) => v.getUint32(i, true)
const u16 = (i) => v.getUint16(i, true)
const text = (i, n) => new TextDecoder().decode(bytes.subarray(i, i + n))
assert.equal(text(0, 4), 'RIFF')
assert.equal(u32(4), bytes.length - 8)
assert.equal(text(8, 8), 'WAVEfmt ')
assert.deepEqual(
  [u32(16), u16(20), u16(22), u32(24), u32(28), u16(32), u16(34)],
  [16, 1, 2, hz, hz * 4, 4, 16],
)
assert.equal(text(36, 4), 'data')
assert.equal(u32(40), bytes.length - 44)
for (let i = 0; i < left.length; i += 31) {
  assert.ok(Math.abs(v.getInt16(44 + 4 * i, true) - 32767 * left[i]) <= 0.5)
  assert.ok(Math.abs(v.getInt16(46 + 4 * i, true) - 32767 * right[i]) <= 0.5)
}

// Exercise live oscillator reuse and cancellation, including a rapid pause
// during the attack, with no browser or audio device.
assert.equal(await audio.enable(), false)
audio.sync(-1, 0)
const nodes = []
const parameter = () => ({
  setValueAtTime(v, t) {
    this.start = [v, t]
  },
  setTargetAtTime(v, t, s) {
    this.target = [v, t, s]
  },
  linearRampToValueAtTime(v, t) {
    this.end = [v, t]
  },
  cancelScheduledValues(t) {
    this.cancel = t
  },
})
function node(kind) {
  const item = {
    kind,
    connect() {},
    disconnect() {
      this.disconnected = true
    },
  }
  nodes.push(item)
  return item
}
let context
class MockContext {
  constructor() {
    context = this
    this.state = 'suspended'
    this.currentTime = 1
  }
  async resume() {
    this.state = 'running'
  }
  createStereoPanner() {
    return Object.assign(node('pan'), { pan: parameter() })
  }
  createGain() {
    return Object.assign(node('gain'), { gain: parameter() })
  }
  createOscillator() {
    return Object.assign(node('tone'), {
      frequency: parameter(),
      start(t) {
        this.startAt = t
      },
      stop(t) {
        this.stopAt = t
      },
    })
  }
}
try {
  globalThis.AudioContext = MockContext
  assert.equal(await audio.enable(), true)
  audio.sync(-1, -1)
  const panner = nodes.find((n) => n.kind === 'pan')
  const bus = nodes.find((n) => n.kind === 'gain')
  const voices = nodes.filter((n) => n.kind === 'tone')
  assert.ok(voices.length > 1)
  assert.equal(voices[0].frequency.value, pitch[0])
  assert.ok(panner.pan.value < 0)
  context.currentTime = 1.02
  audio.sync(1, 1)
  assert.equal(nodes.filter((n) => n.kind === 'tone').length, voices.length)
  assert.equal(voices[0].frequency.target[0], pitch[2])
  assert.ok(panner.pan.target[0] > 0)
  audio.stop()
  audio.stop()
  assert.ok(bus.gain.start[0] > 0 && bus.gain.start[0] < 1)
  assert.equal(bus.gain.end[0], 0)
  assert.ok(bus.gain.end[1] > context.currentTime)
  for (const voice of voices) assert.equal(voice.stopAt, bus.gain.end[1])
  audio.sync(0, 0)
  voices[0].onended()
  assert.ok(bus.disconnected && panner.disconnected)
  assert.equal(nodes.filter((n) => n.disconnected).length, 2)
  audio.stop()
} finally {
  delete globalThis.AudioContext
}
console.log('Doppler audio verified pitch, pan, timing, PCM, continuity and live release.')
