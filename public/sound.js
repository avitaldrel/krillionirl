// Sound effects come from sounds.mp3: real horns, drums and hand percussion, mixed by
// docs/sound/build.py. The music is two recordings by HoliznaCC0. Everything is CC0:
// "Make Funk" everywhere but the hunt, and the quicker "Breath" for the hunt.
//
// sound.play(name, left)  tap join start tick hurry burst shutter sent vote reveal drums
//                         flash win champ tie error. `left` is the seconds left, for tick
// sound.music(scene, others)  'lobby' | 'hunt' | 'vote' | 'results' | null, and whether
//                         anyone else is here, because only then is the hunt's song needed
// sound.muted             silences everything, remembered on this phone
// sound.musicOn           off until set. Turn it on for the host only, so twenty phones
//                         in one room don't play twenty loops, or download them

const KEY = 'krillionirl-muted'
const MUSIC = 0.5

// ---- Cues

// Where each one is in the file, [start, seconds] after the click that marks zero.
// docs/sound/build.py writes this table.
const places = {
  tap0: [0.1, 0.171],
  tap1: [0.351, 0.152],
  tap2: [0.583, 0.184],
  join0: [0.847, 0.7],
  join1: [1.627, 0.7],
  join2: [2.407, 0.651],
  join3: [3.138, 0.684],
  join4: [3.902, 0.7],
  join5: [4.682, 0.7],
  start: [5.462, 0.939],
  tick: [6.481, 0.199],
  tock: [6.76, 0.2],
  last: [7.04, 0.421],
  hurry: [7.541, 1.042],
  burst: [8.663, 0.685],
  shutter: [9.428, 0.371],
  sent: [9.879, 0.98],
  vote: [10.939, 0.5],
  reveal: [11.519, 0.941],
  drums: [12.54, 3.7],
  flash: [16.32, 1.562],
  win: [17.962, 2.106],
  champ: [20.148, 3.836],
  tie: [24.063, 1.647],
  error: [25.79, 0.622],
}
// These come in several takes, so nothing repeats like a machine. Each player who
// joins lands a step higher than the last.
const takes = { tap: 3, join: 6 }
const turn = { tap: 0, join: 0 }
// The music steps back for the big moments, and each of them ends the drum roll.
const big = ['start', 'reveal', 'drums', 'flash', 'win', 'champ', 'tie', 'burst']

let cues = null // the decoded file
let zero = 0
let asked = false
let rolling = null
// Decoded ahead of the first tap, so that tap already has its sound.
function fetchCues() {
  const Offline = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext
  if (asked || muted || !Offline) return
  asked = true
  fetch('/sounds.mp3')
    .then((reply) => (reply.ok ? reply.arrayBuffer() : Promise.reject(Error('Sounds ' + reply.status))))
    .then((data) => new Promise((done, fail) => new Offline(1, 1, 44100).decodeAudioData(data, done, fail)))
    .then((buffer) => {
      // Browsers disagree about the silence at the start of an MP3. The click settles it.
      const at = buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.3)
      if (at < 0) throw Error('Sounds without a mark')
      zero = at / buffer.sampleRate
      cues = buffer
    })
    .catch(() => setTimeout(() => ((asked = false), fetchCues()), 15000))
}
function pick(name, left) {
  if (name === 'tick') return left <= 3 ? 'last' : left % 2 ? 'tock' : 'tick'
  return takes[name] ? name + (turn[name]++ % takes[name]) : name
}
function endRoll() {
  if (!rolling) return
  const { source, out } = rolling
  const now = kit.ctx.currentTime
  rolling = null
  out.gain.setTargetAtTime(0, now, 0.015)
  source.stop(now + 0.1)
}

// One output chain: cues and music into a limiter.
function rig(ctx) {
  const limit = ctx.createDynamicsCompressor()
  for (const [key, value] of Object.entries({ threshold: -10, knee: 8, ratio: 8, attack: 0.004, release: 0.18 })) limit[key].value = value
  const music = ctx.createGain()
  music.gain.value = MUSIC
  music.connect(limit)
  limit.connect(ctx.destination)
  return { ctx, music, out: limit }
}

// ---- Music

const songs = { lobby: 'funk', hunt: 'breath', vote: 'funk', results: 'funk' }
// Each file is one loop with a little spare at both ends, because some browsers add a
// moment of silence to an MP3. Playing from START for `length` always joins up.
const START = 0.3
const length = { funk: 77.57576, breath: 73.58491 }
const clips = {}
function load(name) {
  if (clips[name]) return
  const { ctx } = kit
  clips[name] = fetch(`/music/${name}.mp3`)
    .then((reply) => (reply.ok ? reply.arrayBuffer() : Promise.reject(Error('Music ' + reply.status))))
    .then((data) => new Promise((done, fail) => ctx.decodeAudioData(data, done, fail)))
    .then((buffer) => {
      clips[name] = buffer
      conduct()
    })
    .catch(() => {
      // A game without music is still a game. Try again later.
      delete clips[name]
      setTimeout(conduct, 15000)
    })
}

// ---- Playing

const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
let kit = null
let track = null
let wanted = null
let company = false
// Where each song was left, so the lobby's carries on after a hunt.
const left = {}
let musicOn = false
let touchedAt = -Infinity
let muted = false
try {
  muted = localStorage.getItem(KEY) === '1'
} catch {}

fetchCues()

const running = () => kit?.ctx.state === 'running'

// Browsers only allow sound after a tap. Kept for good, because a phone call or
// another app can silence the page again at any time.
function wake() {
  touchedAt = performance.now()
  if (!Context || muted || document.hidden) return
  if (!kit) {
    try {
      // Plays from an iPhone's speaker with the silent switch on. It also pauses
      // whatever the host was listening to.
      if (navigator.audioSession) navigator.audioSession.type = 'playback'
      kit = rig(new Context({ latencyHint: 'interactive' }))
      kit.ctx.onstatechange = conduct
    } catch {
      return
    }
  }
  if (!running()) kit.ctx.resume().catch(() => {})
  conduct()
}
function fade({ name, source, out, began }) {
  const now = kit.ctx.currentTime
  left[name] = (now - began) % length[name]
  out.gain.cancelScheduledValues(now)
  out.gain.setTargetAtTime(0, now, 0.25)
  source.onended = () => out.disconnect()
  source.stop(now + 2)
}
// Starts, changes or stops the song to match what is wanted right now.
function conduct() {
  if (!kit) return
  const name = (musicOn && !muted && !document.hidden && songs[wanted]) || null
  if (track && track.name !== name) {
    fade(track)
    track = null
  }
  if (!name || !running()) return
  load(name)
  // The hunt starts at once, so its song has to be here already. A host who is still
  // alone can't start one, and the guests need the Wi-Fi more.
  if (company) load('breath')
  const buffer = clips[name]
  if (track || !(buffer instanceof AudioBuffer)) return
  const { ctx } = kit
  const now = ctx.currentTime
  const out = ctx.createGain()
  out.gain.value = 0.0001
  out.gain.setTargetAtTime(1, now, 0.3)
  out.connect(kit.music)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = true
  source.loopStart = START
  source.loopEnd = START + length[name]
  source.connect(out)
  source.start(now, START + (left[name] || 0))
  track = { name, source, out, began: now - (left[name] || 0) }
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
  play(name, left) {
    if (muted || !kit || !cues || document.hidden) return
    // While the browser still holds sound back, only a cue from this very tap may wait.
    if (!running() && performance.now() - touchedAt > 400) return
    const place = places[pick(name, left)]
    if (!place) return
    const { ctx } = kit
    const t = ctx.currentTime + 0.01
    const source = ctx.createBufferSource()
    const out = ctx.createGain()
    source.buffer = cues
    source.connect(out).connect(kit.out)
    source.onended = () => out.disconnect()
    source.start(t, zero + place[0], place[1])
    if (!big.includes(name)) return
    endRoll()
    if (name === 'drums') rolling = { source, out }
    const { gain } = kit.music
    gain.cancelScheduledValues(t)
    gain.setTargetAtTime(MUSIC * 0.25, t, 0.06)
    gain.setTargetAtTime(MUSIC, t + Math.max(1.5, place[1] - 0.4), 0.5)
  },
  music(scene, others) {
    wanted = songs[scene] ? scene : null
    company = Boolean(others)
    conduct()
  },
  get muted() {
    return muted
  },
  set muted(value) {
    muted = !!value
    try {
      localStorage.setItem(KEY, muted ? '1' : '0')
    } catch {}
    if (!muted) {
      fetchCues()
      return wake()
    }
    if (kit) endRoll()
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
}
