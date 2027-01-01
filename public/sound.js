// Every sound is made here with Web Audio, so there is nothing to download.
//
// sound.play(name)     tap join start tick hurry burst shutter sent vote reveal win tie error
// sound.music(scene)   'lobby' | 'hunt' | 'vote' | 'results' | null
// sound.urgency(0..1)  tightens the hunt and vote loops as time runs out
// sound.muted          silences everything, remembered on this phone
// sound.musicOn        off until set. Turn it on for the host only, so twenty phones
//                      in one room don't play twenty loops
// sound.render(...)    the same sounds into a buffer, for tests

const KEY = 'krillionirl-muted'
const LEVEL = 0.75
const MUSIC = 0.3

// D minor pentatonic across three octaves. Everything is built from it, so a cue
// always agrees with the music under it, and with the phone next to it.
const scale = [146.83, 174.61, 196, 220, 261.63, 293.66, 349.23, 392, 440, 523.25, 587.33, 698.46, 783.99, 880]

// ---- Instruments

// One output chain: cues and music into a limiter, with a soft murky echo beside it.
function rig(ctx) {
  const node = (type, values) => {
    const n = ctx['create' + type]()
    for (const [key, value] of Object.entries(values)) {
      if (n[key] instanceof AudioParam) n[key].value = value
      else n[key] = value
    }
    return n
  }
  const master = node('Gain', { gain: LEVEL })
  const limit = node('DynamicsCompressor', { threshold: -14, knee: 10, ratio: 8, attack: 0.004, release: 0.18 })
  // Takes the edge off small phone speakers.
  const soft = node('BiquadFilter', { type: 'lowpass', frequency: 5200 })
  const cues = node('Gain', { gain: 1 })
  const music = node('Gain', { gain: MUSIC })
  const send = node('Gain', { gain: 1 })
  const delay = ctx.createDelay(1)
  delay.delayTime.value = 0.27
  const dark = node('BiquadFilter', { type: 'lowpass', frequency: 1500 })
  const again = node('Gain', { gain: 0.42 })
  cues.connect(master)
  music.connect(master)
  send.connect(delay).connect(dark).connect(again).connect(delay)
  dark.connect(master)
  master.connect(soft).connect(limit).connect(ctx.destination)

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

  // Shapes one note, then takes its nodes apart when it ends.
  function shape(source, { t, dur, gain, attack = 0.005, echo = 0, out = cues }, ...chain) {
    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02))
    const nodes = [source, ...chain, amp]
    nodes.reduce((a, b) => a.connect(b))
    amp.connect(out)
    if (echo) {
      const wet = ctx.createGain()
      wet.gain.value = echo
      amp.connect(wet).connect(send)
      nodes.push(wet)
    }
    source.onended = () => nodes.forEach((n) => n.disconnect())
    source.start(t)
    source.stop(t + Math.max(dur, attack + 0.02) + 0.03)
  }
  const kit = {
    ctx, master, cues, music,
    tone({ f, to, glide, type = 'sine', lp, ...rest }) {
      const osc = node('Oscillator', { type })
      osc.frequency.setValueAtTime(f, rest.t)
      if (to) osc.frequency.exponentialRampToValueAtTime(to, rest.t + (glide ?? rest.dur))
      shape(osc, rest, ...(lp ? [node('BiquadFilter', { type: 'lowpass', frequency: lp })] : []))
    },
    hiss({ f, to, q = 1, type = 'bandpass', ...rest }) {
      const source = node('BufferSource', { buffer: noise, loop: true })
      const filter = node('BiquadFilter', { type, Q: q })
      filter.frequency.setValueAtTime(f, rest.t)
      if (to) filter.frequency.exponentialRampToValueAtTime(to, rest.t + rest.dur)
      shape(source, rest, filter)
    },
    // A bubble is a short note that bends upward as it shrinks.
    bubble: (t, f, gain, rest) => kit.tone({ t, f, to: f * 1.9, dur: 0.085, gain, ...rest }),
    // The sonar ping: a clean note, a faint octave, and the echo.
    ping(t, f, gain, rest) {
      kit.tone({ t, f: f * 1.012, to: f, glide: 0.05, dur: 0.75, gain, echo: 0.5, ...rest })
      kit.tone({ t, f: f * 2, dur: 0.22, gain: gain * 0.16, ...rest })
    },
    // Low enough to feel, with overtones so a phone speaker can still say it.
    pulse(t, f, gain, rest) {
      kit.tone({ t, f: f * 1.5, to: f, glide: 0.06, dur: 0.3, type: 'triangle', gain, ...rest })
      kit.tone({ t, f: f * 3, dur: 0.14, type: 'triangle', gain: gain * 0.3, lp: 900, ...rest })
    },
  }
  return kit
}

// ---- Cues

const cues = {
  tap: (k, t) => k.bubble(t, 430, 0.34, { dur: 0.07 }),
  join(k, t) {
    k.bubble(t, 330, 0.24)
    k.bubble(t + 0.08, 440, 0.26)
    k.ping(t + 0.16, 587.33, 0.2, { dur: 0.5 })
  },
  start(k, t) {
    k.hiss({ t, f: 1400, to: 260, q: 1.2, dur: 0.55, gain: 0.3, attack: 0.08 })
    k.pulse(t, 110, 0.5)
    k.pulse(t + 0.26, 110, 0.5)
    k.ping(t + 0.52, 440, 0.34)
    k.ping(t + 0.52, 587.33, 0.3, { dur: 1 })
  },
  tick: (k, t) => k.tone({ t, f: 698, to: 622, dur: 0.09, gain: 0.36, attack: 0.002, type: 'triangle', lp: 1800 }),
  hurry(k, t) {
    for (const [at, f] of [[0, 146.83], [0.17, 155.56], [0.5, 146.83], [0.67, 155.56]]) k.pulse(t + at, f, 0.5)
    k.ping(t, 622.25, 0.18, { dur: 0.45 })
    k.ping(t + 0.5, 622.25, 0.2, { dur: 0.45 })
  },
  // A hull giving way: it caves in, the sea hits, then glass and bubbles
  burst(k, t) {
    k.hiss({ t, f: 500, to: 3200, q: 0.9, dur: 0.1, gain: 0.3, attack: 0.08 })
    const hit = t + 0.1
    k.tone({ t: hit, f: 196, to: 49, dur: 0.55, type: 'triangle', gain: 0.8, attack: 0.003, lp: 900 })
    k.hiss({ t: hit, f: 2600, to: 240, q: 0.6, dur: 0.6, gain: 0.6, attack: 0.002, echo: 0.3 })
    for (const [at, f] of [[0.02, 1174.66], [0.07, 1567.98], [0.13, 1396.91], [0.2, 1760]])
      k.tone({ t: hit + at, f, dur: 0.16, type: 'triangle', gain: 0.12, attack: 0.002, echo: 0.4 })
    for (let i = 0; i < 7; i++) k.bubble(hit + 0.22 + i * 0.07, scale[3 + ((i * 4) % 8)], 0.15)
  },
  shutter(k, t) {
    k.hiss({ t, f: 2300, q: 0.8, dur: 0.035, gain: 0.6, attack: 0.001 })
    k.tone({ t, f: 240, to: 120, dur: 0.06, type: 'triangle', gain: 0.35, attack: 0.002 })
    k.hiss({ t: t + 0.085, f: 1500, q: 0.8, dur: 0.055, gain: 0.5, attack: 0.001 })
    k.bubble(t + 0.13, 520, 0.16)
  },
  sent(k, t) {
    k.hiss({ t, f: 420, to: 1900, q: 1.5, dur: 0.3, gain: 0.26, attack: 0.1 })
    ;[293.66, 392, 523.25].forEach((f, i) => k.bubble(t + i * 0.065, f, 0.2))
    k.ping(t + 0.22, 880, 0.18, { dur: 0.6 })
  },
  vote(k, t) {
    k.tone({ t, f: 520, to: 196, dur: 0.16, gain: 0.42, attack: 0.003 })
    k.tone({ t, f: 196, dur: 0.24, type: 'triangle', gain: 0.26, lp: 1200 })
    k.bubble(t + 0.13, 440, 0.16)
  },
  reveal(k, t) {
    k.hiss({ t, f: 240, to: 1500, q: 1.1, dur: 0.72, gain: 0.34, attack: 0.6 })
    k.tone({ t, f: 110, to: 220, dur: 0.72, type: 'triangle', gain: 0.28, attack: 0.55, lp: 900 })
    k.pulse(t + 0.7, 146.83, 0.5)
    for (const f of [293.66, 440, 698.46]) k.ping(t + 0.7, f, 0.2, { dur: 1.1 })
  },
  // A roll that tightens while everyone reads the prompt again, and the hit that
  // lands with the photo.
  drums(k, t) {
    for (let at = 0, i = 0; at < 1.62; at += 0.15 - 0.06 * (at / 1.62), i++) {
      const rise = at / 1.62
      k.hiss({ t: t + at, f: 900 + 900 * rise, q: 0.8, dur: 0.07, gain: (i % 2 ? 0.16 : 0.24) * (0.5 + rise), attack: 0.002 })
      k.tone({ t: t + at, f: 185, to: 140, dur: 0.08, type: 'triangle', gain: (i % 2 ? 0.16 : 0.26) * (0.5 + rise), attack: 0.002, lp: 1200 })
    }
    k.tone({ t, f: 110, to: 220, dur: 1.65, type: 'triangle', gain: 0.2, attack: 1.4, lp: 900 })
  },
  flash(k, t) {
    k.tone({ t, f: 220, to: 55, dur: 0.5, type: 'triangle', gain: 0.8, attack: 0.002, lp: 1000 })
    k.hiss({ t, f: 5200, to: 1800, q: 0.5, dur: 0.9, gain: 0.3, attack: 0.002, echo: 0.3 })
    for (const f of [293.66, 440, 698.46]) k.ping(t + 0.02, f, 0.22, { dur: 1.1 })
  },
  win(k, t) {
    // Down into the deep, then up through a bright major chord.
    k.tone({ t, f: 293.66, to: 73.4, dur: 0.42, type: 'triangle', gain: 0.5, lp: 900 })
    ;[293.66, 369.99, 440, 587.33, 739.99].forEach((f, i) => {
      k.tone({ t: t + 0.2 + i * 0.085, f, dur: 0.3, type: 'triangle', gain: 0.3, echo: 0.3, lp: 2600 })
    })
    const land = t + 0.66
    k.pulse(land, 146.83, 0.6)
    k.hiss({ t: land, f: 1800, to: 420, q: 0.7, dur: 0.5, gain: 0.2 })
    for (const f of [293.66, 440, 587.33, 739.99])
      k.tone({ t: land, f, dur: 1.5, type: 'sawtooth', gain: 0.13, attack: 0.012, echo: 0.35, lp: 1700 })
    k.ping(land + 0.02, 880, 0.24, { dur: 1.3 })
    for (let i = 0; i < 7; i++) k.bubble(land + 0.3 + i * 0.1, scale[7 + ((i * 3) % 7)], 0.1)
  },
  tie(k, t) {
    // Two neighbours that refuse to settle.
    for (let i = 0; i < 4; i++)
      k.tone({ t: t + i * 0.17, f: i % 2 ? 466.16 : 440, dur: 0.26, type: 'triangle', gain: 0.32, echo: 0.3, lp: 2000 })
    k.ping(t + 0.7, 440, 0.24, { dur: 0.9 })
    k.ping(t + 0.7, 466.16, 0.22, { dur: 0.9 })
  },
  error(k, t) {
    k.tone({ t, f: 392, to: 349.23, dur: 0.16, type: 'triangle', gain: 0.4, lp: 1400 })
    k.tone({ t: t + 0.16, f: 277.18, to: 233, dur: 0.3, type: 'triangle', gain: 0.45, lp: 1400 })
    k.pulse(t + 0.16, 138.59, 0.25)
  },
}

// ---- Music. Each scene is asked for one eighth note at a time.

const chance = (p) => Math.random() < p
const any = (list) => list[Math.floor(Math.random() * list.length)]
// Root notes, one per bar, so a loop takes eight bars to come round.
const scenes = {
  lobby: {
    bpm: () => 72,
    step(k, t, n, out) {
      const bar = n >> 3
      if (n % 8 === 0) k.pulse(t, any([73.42, 73.42, 87.31]) * 2, 0.42, { out, dur: 0.6 })
      if (n % 16 === 6) k.ping(t, [587.33, 440, 523.25, 392][(bar >> 1) % 4], 0.24, { out, dur: 1.4 })
      if (chance(0.16)) k.bubble(t + Math.random() * 0.2, any(scale.slice(4, 9)), 0.16, { out })
      if (n % 32 === 0) pad(k, t, 13, [146.83, 220, 293.66], 0.16, out)
    },
  },
  hunt: {
    bpm: (u) => 92 + 32 * u,
    step(k, t, n, out, u) {
      const root = [146.83, 146.83, 174.61, 130.81][(n >> 4) % 4]
      const hits = u > 0.6 ? [0, 2, 3, 4, 6, 7] : u > 0.25 ? [0, 3, 4, 6] : [0, 3, 6]
      if (hits.includes(n % 8)) k.pulse(t, root, n % 8 ? 0.34 : 0.48, { out, dur: 0.24 })
      if (n % 2) k.hiss({ t, f: 2600, q: 1.4, dur: 0.03, gain: 0.05 + 0.1 * u, attack: 0.002, out })
      if (n % 16 === 4) k.ping(t, u > 0.6 ? 622.25 : 587.33, 0.2, { out, dur: 1 })
      if (u > 0.4 && n % 4 === 2) k.tone({ t, f: [293.66, 311.13][(n >> 3) % 2], dur: 0.16, type: 'triangle', gain: 0.22 * u, lp: 1400, out })
      if (chance(0.1)) k.bubble(t, any(scale.slice(5, 11)), 0.13, { out })
    },
  },
  vote: {
    bpm: (u) => 84 + 20 * u,
    step(k, t, n, out, u) {
      // A sly walking line with a raised eyebrow.
      const line = [146.83, 0, 220, 207.65, 196, 0, 174.61, 0, 146.83, 0, 261.63, 220, 233.08, 0, 220, 0][n % 16]
      if (line) {
        k.tone({ t, f: line, dur: 0.26, type: 'triangle', gain: 0.24, lp: 1100, out })
        k.tone({ t, f: line * 2, dur: 0.2, type: 'triangle', gain: 0.22, lp: 1600, out })
      }
      if (n % 8 === 4) k.hiss({ t, f: 1900, q: 1.2, dur: 0.05, gain: 0.13, attack: 0.002, out })
      if (n % 32 === 14) k.ping(t, 698.46, 0.16, { out })
      if (u > 0.5 && n % 2) k.tone({ t, f: 587.33, dur: 0.05, gain: 0.12 * u, type: 'triangle', out })
    },
  },
  results: {
    bpm: () => 80,
    step(k, t, n, out) {
      const chord = [[146.83, 293.66, 369.99, 440], [196, 293.66, 392, 493.88]][(n >> 4) % 2]
      if (n % 8 === 0) k.pulse(t, chord[0], 0.4, { out, dur: 0.5 })
      if ([1, 3, 4, 6].includes(n % 8)) k.tone({ t, f: any(chord.slice(1)), dur: 0.5, type: 'triangle', gain: 0.17, echo: 0.3, lp: 1800, out })
      if (n % 16 === 10) k.ping(t, 880, 0.12, { out })
      if (chance(0.08)) k.bubble(t, any(chord.slice(1)), 0.14, { out })
    },
  },
}
function pad(k, t, dur, notes, gain, out) {
  for (const f of notes)
    for (const bend of [0.997, 1.003])
      k.tone({ t, f: f * bend, dur, type: 'triangle', gain: gain / notes.length, attack: dur * 0.45, lp: 700, out })
}

// Fills the time from `from` to `until` with a scene's notes. Returns where it stopped.
function compose(kit, track, until, urgency) {
  const scene = scenes[track.name]
  while (track.at < until) {
    scene.step(kit, track.at, track.n++, track.out, urgency)
    track.at += 30 / scene.bpm(urgency)
  }
}

// ---- Playing

const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
let kit = null
let track = null
let timer = 0
let wanted = null
let urgency = 0
let musicOn = false
let touchedAt = -Infinity
let muted = false
try {
  muted = localStorage.getItem(KEY) === '1'
} catch {}

const running = () => kit?.ctx.state === 'running'

// Browsers only allow sound after a tap. Kept for good, because a phone call or
// another app can silence the page again at any time.
function wake() {
  touchedAt = performance.now()
  if (!Context || muted || document.hidden) return
  if (!kit) {
    try {
      // Respects the silent switch and mixes with the host's own music on iPhone.
      if (navigator.audioSession) navigator.audioSession.type = 'ambient'
      kit = rig(new Context({ latencyHint: 'interactive' }))
      kit.ctx.onstatechange = conduct
    } catch {
      return
    }
  }
  if (!running()) kit.ctx.resume().catch(() => {})
  conduct()
}
function fade(old) {
  const { ctx } = kit
  const { gain } = old.out
  gain.cancelScheduledValues(ctx.currentTime)
  gain.setTargetAtTime(0, ctx.currentTime, 0.25)
  // The echo and a long pad may still be going, so give them time to finish.
  const end = ctx.createConstantSource()
  end.onended = () => old.out.disconnect()
  end.start()
  end.stop(ctx.currentTime + 2)
}
// Starts, changes or stops the loop to match what is wanted right now.
function conduct() {
  if (!kit) return
  const name = musicOn && !muted && !document.hidden ? wanted : null
  if (track && track.name !== name) {
    fade(track)
    track = null
  }
  if (name && !track && running()) {
    const out = kit.ctx.createGain()
    out.gain.value = 0.0001
    out.gain.setTargetAtTime(1, kit.ctx.currentTime, 0.5)
    out.connect(kit.music)
    track = { name, out, n: 0, at: kit.ctx.currentTime + 0.1 }
  }
  if (track && !timer) timer = setInterval(ahead, 120)
  if (!track) timer = clearInterval(timer) ?? 0
  if (track) ahead()
}
function ahead() {
  if (!track || !running()) return
  const now = kit.ctx.currentTime
  // After a stall, carry on from now rather than rushing to catch up.
  if (track.at < now) track.at = now + 0.05
  compose(kit, track, now + 0.4, urgency)
}

if (globalThis.document) {
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'])
    addEventListener(type, () => !running() && wake(), { capture: true, passive: true })
  const sleep = () => {
    conduct()
    kit?.ctx.suspend().catch(() => {})
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sleep()
    else if (kit && !muted) kit.ctx.resume().then(conduct, () => {})
  })
  addEventListener('pagehide', sleep)
}

export const sound = {
  play(name) {
    if (!cues[name] || muted || !kit || document.hidden) return
    // While the browser still holds sound back, only a cue from this very tap may wait.
    if (!running() && performance.now() - touchedAt > 400) return
    const t = kit.ctx.currentTime + 0.01
    cues[name](kit, t)
    if (['start', 'reveal', 'drums', 'flash', 'win', 'tie', 'burst'].includes(name)) {
      // The music steps back for the big moments.
      const { gain } = kit.music
      gain.cancelScheduledValues(t)
      gain.setTargetAtTime(MUSIC * 0.25, t, 0.06)
      gain.setTargetAtTime(MUSIC, t + 1.5, 0.5)
    }
  },
  music(scene) {
    wanted = scenes[scene] ? scene : null
    if (!wanted) urgency = 0
    conduct()
  },
  urgency(value) {
    urgency = Math.min(1, Math.max(0, Number(value) || 0))
  },
  get muted() {
    return muted
  },
  set muted(value) {
    muted = !!value
    try {
      localStorage.setItem(KEY, muted ? '1' : '0')
    } catch {}
    if (!muted) return wake()
    conduct()
    kit?.ctx.suspend().catch(() => {})
  },
  get musicOn() {
    return musicOn
  },
  set musicOn(value) {
    musicOn = !!value
    conduct()
  },
  cues: Object.keys(cues),
  async render(name, seconds = 4, { scene = false, urgency: u = 0 } = {}) {
    const ctx = new OfflineAudioContext(1, Math.ceil(seconds * 44100), 44100)
    const k = rig(ctx)
    if (!scene) cues[name](k, 0.01)
    else compose(k, { name, out: k.music, n: 0, at: 0 }, seconds, u)
    return ctx.startRendering()
  },
}
