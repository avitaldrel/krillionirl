import { askAfter, beacon, counter, limitEnds, linkedRoom, listen, newKey, phoneType, reasonFor, robot, send } from '/net.js'
import * as screens from '/screens.js'

// Browsers only open the camera on a secure page, and a seat taken on the other
// one would be left behind. So nothing may start before the move.
if (location.protocol === 'http:' && /^(test\.)?krillionirl\.com$/.test(location.hostname)) {
  location.replace('https:' + location.href.slice(5))
  throw Error('Moving to the secure page')
}

const $ = (s) => document.querySelector(s)
const main = $('main')
const query = new URLSearchParams(location.search)
// krillionirl.com/?test, or any room you host on test.krillionirl.com, fills with
// pretend players, see test.js.
const testing = query.has('test') || location.hostname === 'test.krillionirl.com'
// A test is never counted: not a room with pretend players, not anybody who joins
// one, and not a browser run by a program.
const uncounted = () => testing || robot || Boolean(state && state.test)
const invited = linkedRoom(location.search)

/* ---- What this phone remembers. Storage can be blocked, so memory backs it up. */

const read = (store, key, empty) => {
  try {
    return JSON.parse(window[store].getItem(key)) || empty
  } catch {
    return empty
  }
}
const write = (store, key, value) => {
  try {
    window[store].setItem(key, JSON.stringify(value))
  } catch {}
}
const saved = read('localStorage', 'krillionirl', {})
// Another tab may have taken a seat since, so always start from what is stored now.
const recall = () => Object.assign(saved, read('localStorage', 'krillionirl', {}))
const remember = (values) => write('localStorage', 'krillionirl', Object.assign(recall(), values))

// The seat is made and saved before the first request, and every retry uses the
// same one. A lost reply can then never lose a player or seat them twice.
function seatFor(code) {
  const seats = recall().seats || {}
  const key = seats[code] || (saved.code === code && saved.token) || newKey()
  const recent = Object.entries(seats).filter(([c]) => c !== code)
  remember({ seats: Object.fromEntries([...recent.slice(-9), [code, key]]) })
  return key
}
function forget(code) {
  const { [code]: _, ...seats } = recall().seats || {}
  remember({ seats, ...(saved.code === code && { code: null, token: null }) })
}
// A removed player keeps the old key. With a new one they could walk back in.
function dismiss(code) {
  if (recall().code === code) remember({ code: null, token: null })
}

// Anonymous stats are on until somebody turns them off in the menu. Avi chose that a
// browser asking not to be tracked doesn’t turn them off.
const counted = () => (saved.settings || {}).stats !== false
// Only the link people send each other says so. The QR code has no room to spare.
const openedBy = !invited ? 'direct' : (saved.seats || {})[invited] ? 'return' : query.has('link') ? 'link' : 'qr'

/* ---- Extras. The game works without them, so none may stop it from loading. */

const silent = { play() {}, music() {}, muted: false }
let sound = silent
import('/sound.js').then((m) => {
  sound = m.sound
  play('scene')
  if (state) paint()
}, console.warn)
// The home screen's picture.
let scene = () => {}
const drawScenes = () => scene(document.querySelectorAll('.scene'))
import('/scene.js').then((m) => ((scene = m.scene), drawScenes()), console.warn)
let camera
async function loadCamera(attempt = 0) {
  // A failed import is remembered by the browser, so each retry needs a new address.
  camera = camera || (await import('/camera.js' + (attempt ? '?' + Date.now() : '')))
  return camera
}
loadCamera().catch(console.warn)
// Which phone this is, and what breaks on it. boot.js has loaded it already.
let crash
import('/crash.js').then((m) => (crash = m), console.warn)
addEventListener('krl-trouble', ({ detail: { kind, place } }) =>
  kind === 'error' ? track('code_failed', { place }) : track('page_crashed', { place, playing: kind === 'crashed' }))
// Anonymous counts, see stats.js. The game never waits for them.
let stats
const early = []
import('/stats.js').then((m) => {
  m.allow(counted(), phoneType())
  for (const item of early.splice(0)) m.track(...item)
  stats = m
}, console.warn)
function track(name, details) {
  if (uncounted()) return
  if (stats) stats.track(name, details)
  else if (early.length < 20) early.push([name, details, Date.now()])
}
// People walk around without touching the phone, and one that locks misses the vote
// and hands the room to somebody else. So it stays lit while they are in a room, but
// not all night: after 15 minutes without a tap, an arrival or a new screen it may sleep.
const lit = { lock: null, busy: false, askedAt: 0, usedAt: 0 }
async function stayLit() {
  const now = Date.now()
  const want = view === 'game' && !document.hidden && now - Math.max(lit.usedAt, pressedAt) < 900000
  if (!want) {
    if (lit.lock) lit.lock.release().catch(() => {})
    lit.lock = null
    return
  }
  // A phone on low battery says no. Ask again now and then.
  if (lit.lock || lit.busy || !navigator.wakeLock || now - lit.askedAt < 10000) return
  lit.busy = true
  lit.askedAt = now
  try {
    const lock = (lit.lock = await navigator.wakeLock.request('screen'))
    // The browser takes it back whenever the page is hidden.
    lock.addEventListener('release', () => {
      if (lit.lock === lock) lit.lock = null
    })
  } catch {}
  lit.busy = false
}
function buzz(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern)
  } catch {}
}

/* ---- State */

// Nobody has to choose a picture: an odd emoji is waiting until they do.
const faces = Object.keys(screens.emojis).map((e) => 'emoji:' + e)
const anyOf = (items) => items[Math.floor(Math.random() * items.length)]
if (!/^(data:|emoji:)/.test(saved.avatar || '')) remember({ avatar: anyOf(faces), picked: false })

let view = 'home' // home | join | name | entering | out | game
let form = {} // what the screens before a game show
let state = null
let credentials = null
let socket = null
let link = {}
let build
let replay // the room whose last game this phone saw end
let endsAt = 0
let order = 0
let polling = false
let moving = null // the move under way
let slow = null // what it is doing, once it takes too long
let joining = null // the attempt to get in, for the counts
let polledAt = 0
let pressedAt = 0
let failures = 0
let lostAt = 0 // when the failures began
let limited = false // the free requests of the day are used up
let entry = 0 // grows to cancel an older attempt to get in
let wake = () => {}
let held // a snapshot waiting for a finger to lift
let ui = {}
let keepsakes = read('sessionStorage', 'krillionirl-photos', { photos: [] })

const counts = counter({ off: testing || robot })

// `panel` is the menu or something behind it, `open` a photo tapped while voting,
// and `step` how much of the results is showing.
const fresh = () => ({ photo: null, objectName: '', renaming: false, panel: '', open: null, step: 2, votedFor: null, warned: {}, autoSent: false, starting: false, late: 0, nameError: '', shots: 0, sentOff: null, ticking: false, burst: false })
ui = fresh()

const canShare = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches
const say = (text) => ($('#live').textContent = text)
const me = () => state.players.find((p) => p.id === state.me)
const play = (name, left) => {
  try {
    // One phone plays the music. A room full of them would only be noise.
    if (name === 'scene') {
      const scene = state && { end: 'results' }[state.phase] || (state && state.phase)
      sound.musicOn = Boolean(state) && state.me === state.host
      sound.music(scene || null, state && state.total > 1)
    } else sound.play(name, left)
  } catch (err) {
    console.warn(err)
  }
}
let noticeTimer
function toast(text, bad) {
  $('#notice').textContent = text
  if (bad) play('error')
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('#notice').textContent = ''), 4800)
}
// The menu and what is behind it cover the screen, and go when the game moves on.
function panel(name, values = {}) {
  Object.assign(ui, { panel: name, ...values })
  paint()
}

/* ---- Painting. Screens are plain HTML, and only what changed touches the page,
   so photos don't flicker and nobody loses the keyboard. */

function morph(from, to) {
  const before = [...from.childNodes]
  const after = [...to.childNodes]
  after.forEach((next, i) => {
    const old = before[i]
    if (!old) return from.append(next)
    const same =
      old.nodeName === next.nodeName &&
      (old.nodeType !== 1 || (old.dataset.k === next.dataset.k && old.dataset.do === next.dataset.do))
    if (!same) return old.replaceWith(next)
    if (old.nodeType !== 1) {
      if (old.data !== next.data) old.data = next.data
      return
    }
    for (const { name } of [...old.attributes])
      if (!next.hasAttribute(name) && !['tabindex', 'style', 'data-load', 'width', 'height'].includes(name)) old.removeAttribute(name)
    for (const { name, value } of next.attributes)
      if (old.getAttribute(name) !== value) old.setAttribute(name, value)
    // The local countdown owns its text; snapshots must not redraw old digits.
    if (!old.classList.contains('clock')) morph(old, next)
  })
  for (const extra of before.slice(after.length)) extra.remove()
}

const gameKey = (s) => [s.phase, s.round, s.huntId, Boolean(s.tiebreak)].join()
function gameHtml() {
  const s = { ...state, muted: sound.muted, canShare }
  if (s.phase === 'hunt') s.remaining = Math.min(s.remaining, s.seconds)
  if (ui.starting) return screens.starting(s, ui.late)
  if (ui.panel === 'menu') return screens.menuPanel(s, { muted: sound.muted, stats: counted() })
  if (ui.panel === 'players') return screens.playersPanel(s, link, location.host)
  if (ui.panel === 'code') return screens.codePanel(s, link, location.host)
  if (ui.panel === 'options') return screens.optionsPanel(ui)
  if (ui.panel === 'emoji') return screens.emojiPanel(s, { camera: !ui.blocked })
  if (ui.panel === 'leave') return screens.leavePanel(s)
  if (ui.panel === 'kick') return screens.kickPanel(s, ui.target)
  if (s.phase === 'lobby') return screens.lobby(s, link, { site: location.host })
  if (s.phase === 'hunt') return screens.hunt(s, ui)
  if (s.phase === 'vote') return screens.vote(s, ui)
  if (s.phase === 'end') return screens.end(s, ui, keepsakes.photos)
  return screens.results(s, ui)
}
function screenKey() {
  if (view !== 'game') return view + (view === 'home' || view === 'join' ? '' : form.code || '')
  if (ui.starting) return gameKey(state) + 'starting'
  if (ui.panel) return 'panel' + ui.panel
  // One step, so a photo that lands while its name is typed never closes the keyboard.
  const step = ui.photo || ui.renaming ? 'edit' : state.mine ? 'sent' : ''
  return gameKey(state) + (state.phase === 'hunt' ? step : '') + (state.phase === 'vote' ? (me().voted ? 'voted' : ui.open || '') : '')
}
let painted
let paintedView
const calm = matchMedia('(prefers-reduced-motion: reduce)')
// From the home screen to the name and into the room, the last screen slides up and the
// next comes up under it, like a floor of the same house. Back goes down again. The old
// screen only moves: nothing waits for it, and a keyboard opening doesn't squeeze it.
const asking = (view) => view === 'join' || view === 'name'
const moves = (from, to) =>
  to === 'game' ? from === 'home' || asking(from) : (from === 'home' && asking(to)) || (asking(from) && to === 'home')
let sliding
function slide(down) {
  const old = main.firstElementChild
  const top = old.scrollTop
  old.style.height = old.offsetHeight + 'px'
  old.classList.add('leaving')
  document.body.classList.toggle('down', down)
  old.inert = true
  document.body.append(old)
  old.scrollTop = top
  main.classList.add('arriving')
  const done = () => {
    clearTimeout(timer)
    old.remove()
    main.classList.remove('arriving')
    sliding = null
  }
  const timer = setTimeout(done, 500)
  sliding = done
}
function paint() {
  const key = screenKey()
  const html =
    view === 'game'
      ? gameHtml()
      : view === 'home'
      ? screens.home({ name: saved.name || '', ...form, last: form.last || (saved.code && Date.now() - saved.at < 3600_000 && saved.code) })
      : screens[view]({ name: saved.name || '', ...form })
  // Only a room that answered can put a phone in one of its phases.
  document.body.dataset.scene = view === 'game' ? state.phase : view
  document.documentElement.toggleAttribute('data-test', uncounted())
  if (key === painted) {
    // A template is inert. Anywhere else, every repaint would fetch the photos again.
    const next = document.createElement('template')
    next.innerHTML = html
    morph(main, next.content)
  } else {
    const had = main.contains(document.activeElement)
    const first = painted === undefined
    painted = key
    if (sliding) sliding()
    if (moves(paintedView, view) && !calm.matches && !document.hidden) slide(view === 'home')
    main.innerHTML = html
    // The first one still empty. With a name this phone remembers, nothing is left to type.
    const field = [...main.querySelectorAll('.ask input, .compose input')].find((input) => !input.value || input.id === 'object')
    const title = main.querySelector('h1')
    if (field && !first) field.focus({ preventScroll: true })
    else if (had && title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
  }
  paintedView = view
  fitAll()
  drawScenes()
  tick()
}
// Long prompts and names get smaller instead of spilling out of their box.
let lettering = 0
// The box can also change under the text, when a font arrives or a line is added.
const boxes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitAll()) : null
function fitAll() {
  for (const box of document.querySelectorAll('[data-fit]')) {
    const text = box.firstElementChild
    if (boxes) boxes.observe(box)
    const { clientWidth: width, clientHeight: height } = box
    const print = [text.textContent, width, height, lettering].join()
    if (!height || (box.fitted === print && text.style.fontSize)) continue
    text.style.overflowWrap = 'normal'
    let low = 14
    let high = 400
    while (high - low > 1) {
      const size = (low + high) / 2
      text.style.fontSize = size + 'px'
      if (text.offsetHeight <= height && text.offsetWidth <= width) low = size
      else high = size
    }
    text.style.fontSize = Math.floor(low) + 'px'
    if (low === 14) text.style.overflowWrap = 'anywhere'
    box.fitted = print
  }
}
addEventListener('resize', fitAll)
if (document.fonts)
  Promise.all([document.fonts.load('20px Departure'), document.fonts.load('800 20px Atkinson')]).then(() => {
    lettering = lettering || 1
    fitAll()
  }, console.warn)
// Lettering that comes late is wider or narrower than what stood in for it.
if (document.fonts && document.fonts.addEventListener)
  document.fonts.addEventListener('loadingdone', () => {
    lettering++
    fitAll()
  })

function show(next, values = {}) {
  view = next
  form = values
  paint()
}
function home() {
  entry++
  joinFailed(null, true)
  slow = null
  counts.stop()
  wake()
  if (socket) socket.close()
  socket = state = credentials = held = null
  failures = 0
  ui = fresh()
  dropDraft()
  keepsakes = { photos: [] }
  write('sessionStorage', 'krillionirl-photos', keepsakes)
  history.replaceState(null, '', '/')
  if (camera) camera.closeCamera()
  connection()
  show('home')
  play('scene')
}

/* ---- Getting in. Only a clear answer from the room ends the wait. */

const pause = (ms) =>
  new Promise((done) => {
    const timer = setTimeout(done, ms)
    wake = () => {
      clearTimeout(timer)
      done()
    }
  })

// Waiting changes nothing after one of these.
const refused = ({ status, data }) => status === 403 && /removed you/.test(data.error)
const gone = 'That game is over, or the host removed you.'
// A message that has to be read stays on the page. A toast would be gone.
function removed(code, message) {
  if (/removed you from/.test(message)) dismiss(code)
  else forget(code)
  home()
  show('out', { error: message })
}

const limitText = (seat) =>
  `Today’s free limit is used up. The game opens again around ${limitEnds().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.${seat ? ' Your place is saved.' : ''}`

// How the attempt to get in ended, when it didn't work.
function joinFailed(reason, quit = false) {
  if (!joining) return
  const { at, ...rest } = joining
  track('join_failed', { ...rest, reason: reason || joining.reason, quit, seconds: (Date.now() - at) / 1000 })
  joining = null
}
async function enter(body, { fallback, via }) {
  const mine = ++entry
  const { code } = body
  // Whoever just sent a name. A scan with a remembered one goes straight in.
  const typed = !code || view !== 'home'
  counts.start(code)
  const pass = () => {
    const mine = counts.pass()
    return mine && Object.assign(mine, crash && { device: crash.device })
  }
  const attempt = (joining = { goal: code ? 'join' : 'room', via, at: Date.now(), tries: 0, reason: 'none' })
  track('join_started', attempt)
  // The screen with the button stays until the room answers. A page in between would
  // only flash by. After a reload there is no such screen, so say what is going on.
  if (['home', 'join', 'name'].includes(view) && painted) {
    if (document.activeElement) document.activeElement.blur()
    show(view, { ...form, error: '', busy: via === 'return' ? 'return' : 'go' })
  } else show('entering', { code })
  import('/qr.js').catch(() => {}) // so the QR code is there when the room is
  if (code) history.replaceState(null, '', '/?join=' + encodeURIComponent(code))
  // Slow at first. A server that stays silent is out of reach, so say that instead.
  let began = Date.now()
  const report = (error) =>
    show('entering', { code, slow: true, error, dead: !error && Date.now() - began >= 10000 })
  // Half a minute without any answer, and they are better off at home, one tap from
  // trying again. Only time in front of the page counts, not a phone in a pocket.
  let silent = 0
  const slow = setInterval(() => {
    if (mine !== entry || view === 'game' || form.error) return
    if (!document.hidden && ++silent >= 60) {
      joinFailed()
      home()
      show('home', { last: code })
      return toast(code ? `Room ${code} didn’t answer. Your place is saved.` : 'Your room didn’t open. Try again.', true)
    }
    const waited = Date.now() - began
    if ((waited >= 3500 && !form.slow) || (waited >= 10000 && !form.dead)) report()
  }, 500)
  for (let tries = 1; mine === entry; tries++) {
    let reply
    attempt.tries = tries
    try {
      reply = await send({ ...body, attempt: pass() }, { timeout: 10000 })
    } catch (error) {
      reply = { status: 0, data: {}, error }
    }
    if (mine !== entry) break
    const { status, data } = reply
    limited = Boolean(reply.limit)
    if (status === 200 && data.phase) {
      clearInterval(slow)
      counts.done(data.code, data.test)
      const seconds = (Date.now() - attempt.at) / 1000
      track('join_finished', { ...attempt, seconds })
      if (seconds >= 4) track('request_slow', { kind: 'join', seconds, result: 'ok' })
      joining = null
      accept(data)
      play('join')
      if (!saved.picked) standOut()
      // The seat is taken. Now they can become somebody. Asked once for each room, and
      // never a host who refreshed: that would cover the code people are scanning.
      if ((typed || (!saved.picked && state.me !== state.host)) && state.phase === 'lobby' && saved.asked !== state.code) {
        remember({ asked: state.code })
        takeSelfie(true)
      }
      return data
    }
    if (status === 404 && code) {
      clearInterval(slow)
      counts.trouble('refused', 'code')
      counts.stop()
      joinFailed('code')
      forget(code)
      history.replaceState(null, '', '/')
      show('join', { code, error: `No room ${code}. Check the host’s screen.` })
      pointAt(main.querySelector('input'))
      return
    }
    if (status === 400) {
      clearInterval(slow)
      counts.trouble('refused', 'other')
      counts.stop()
      joinFailed('other')
      fallback(data.error)
      pointAt(main.querySelector('input'))
      return
    }
    // Locked or full can change, so say so and keep the place in line.
    const blocked = status > 400 && status < 500 && status !== 408 && status !== 429
    if (blocked) began = Date.now()
    if (blocked || limited) silent = 0
    if (blocked) counts.trouble('refused', /unlock/.test(data.error) ? 'locked' : /full/.test(data.error) ? 'full' : /removed/.test(data.error) ? 'removed' : 'other')
    else counts.trouble('failed', reasonFor(reply))
    attempt.reason = !blocked ? reasonFor(reply) : /unlock/.test(data.error) ? 'locked' : /full/.test(data.error) ? 'full' : /removed/.test(data.error) ? 'removed' : 'other'
    if (refused(reply)) {
      clearInterval(slow)
      counts.stop()
      joinFailed()
      if (/removed you from/.test(data.error)) dismiss(code)
      else forget(code)
      history.replaceState(null, '', '/')
      show('out', { error: data.error })
      return
    }
    report(limited ? limitText(code) : blocked && data.error)
    await pause((limited ? 30000 : Math.min(5000, 1000 * tries)) + Math.random() * 500)
  }
  clearInterval(slow)
}
const enterRoom = (code, name, via) => {
  remember({ name })
  return enter(
    { action: 'join', code, name, avatar: saved.avatar, key: seatFor(code) },
    { via, fallback: (error) => show('name', { code, error }) }
  )
}
// Turns the textarea into prompts, or says exactly which line to fix.
function readPrompts(text) {
  const prompts = []
  const seen = new Set()
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim().replace(/\s+/g, ' ')
    if (!line || seen.has(line.toLowerCase())) continue
    if (line.length > 60) return { error: `Line ${i + 1} is ${line.length} characters. Shorten it to 60: “${line.slice(0, 30)}…”` }
    if (line.length < 3) return { error: `Line ${i + 1} is too short: “${line}”. Use at least 3 characters.` }
    seen.add(line.toLowerCase())
    prompts.push(line)
  }
  if (prompts.length > 30) return { error: `That’s ${prompts.length} prompts. Remove ${prompts.length - 30} to get down to 30.` }
  return { prompts }
}
async function createRoom(name) {
  remember({ name })
  // A reload right after a lost reply finds the room that was already made.
  const last = saved.creating
  const key = last && Date.now() - last.at < 120000 ? last.key : newKey()
  remember({ creating: { key, at: Date.now() } })
  const s = await enter(
    { action: 'create', name, avatar: saved.avatar, key, ...((testing || robot) && { test: true }) },
    { via: 'direct', fallback: (error) => show('name', { name, error }) }
  )
  if (!s) return
  track('room_created')
  remember({ creating: null })
}

/* ---- Snapshots */

function accept(s) {
  const { version } = state || {}
  if (state && state.code === s.code && s.version < version) return
  const moved = !state || gameKey(state) !== gameKey(s)
  const before = state
  // The room can move on a moment before this phone's own clock gets to zero.
  const over = Math.abs(endsAt - Date.now()) < 900
  if (moved && over && before && ui.ticking) burst()
  const ends = Date.now() + s.remaining * 1000
  // The wait after a round starts over for whoever comes back to an empty room.
  const again = s.phase === 'results' && ends - endsAt > 3000
  endsAt = moved || again ? ends : Math.min(endsAt, ends)
  if (!before || before.code !== s.code) {
    credentials = { code: s.code, token: s.token }
    remember({
      code: s.code,
      token: s.token,
      at: Date.now(),
      seats: { ...saved.seats, [s.code]: s.token },
    })
    history.replaceState(null, '', '/?join=' + s.code)
    loadLink(s.code)
    if (testing && s.host === s.me)
      import('/test.js').then((m) => m.fill(s.code, () => state && state.code === s.code)).catch(() => {})
  } else if (Date.now() - (saved.at || 0) > 60000) remember({ at: Date.now() })
  if (moved) {
    // While a photo is still being sent, move() knows better whether it landed.
    const late = before && before.phase === 'hunt' && ui.photo && !before.mine && s.phase !== 'hunt' && !moving
    ui = fresh()
    if (before && camera) camera.closeCamera()
    if (late) toast('Time ran out before your photo was sent.')
    if (before && before.huntId !== s.huntId && s.phase === 'hunt' && s.round === before.round && !s.tiebreak && before.phase === 'hunt')
      toast('New prompt. The clock restarted.')
    restoreDraft(s)
    // The clock waits for the start, and the start ends on time even between ticks.
    const start = s.phase === 'hunt' ? s.remaining - s.seconds : 0
    ui.starting = start > 0
    ui.late = Math.max(0, s.intro - start)
    if (ui.starting) setTimeout(tick, start * 1000 + 5)
    // Its pictures and lettering load while people are still joining.
    if (s.phase === 'lobby') {
      for (const src of screens.demo) new Image().src = src
      if (document.fonts) document.fonts.load('800 20px Grandstander').catch(console.warn)
    }
    // Someone who reloads has seen it already, so they get the scores at once.
    if (before && screens.hasReveal(s)) ui.step = -1
    if (before && before.phase === 'end' && s.phase === 'lobby') replay = s.code
    if (before && before.phase === 'lobby' && s.phase === 'hunt' && !saved.picked && replay !== s.code) track('picture_chosen', { how: 'skipped' })
  }
  const first = view !== 'game'
  view = 'game'
  state = s
  if (s.phase === 'hunt' && s.round === 1 && moved && !s.tiebreak) saveKeepsakes([])
  if (s.phase === 'results' && moved) keepWinners(s)
  if (moved || s.total !== before.total) lit.usedAt = Date.now()
  paint()
  inherit(before)
  if (moved || first) arrive(before)
  else if (s.phase === 'lobby' && s.total > before.total) {
    play('scene')
    play('join')
  }
  if (s.live && !socket) connectLive()
  if (!s.live && socket) {
    socket.close()
    socket = null
  }
  if (build === undefined) build = s.build
  // Pick up a new version between rounds. The seat survives a reload.
  if (s.build !== build && s.phase !== 'hunt' && s.phase !== 'vote' && ui.step === 2 && !ui.panel && !$('#krl-camera')) location.reload()
}
// Whoever is handed the room is told, or a Start button appears out of nowhere.
// During a round there is nothing for a host to do, and the next button says enough.
function inherit(before) {
  if (!before || before.code !== state.code || before.host === state.host || !hosting() || ['hunt', 'vote'].includes(state.phase)) return
  const old = before.players.find((p) => p.id === before.host)
  const gone = !state.players.some((p) => p.id === before.host && !p.left)
  toast(`${old ? old.name : 'The host'} ${gone ? 'left' : 'stepped away'}. You’re the host now.`)
}
// The prompt, the photo alone, the name, and then the scores, on every phone at once.
// The next round follows by itself, when the clock under the scores runs out.
async function unveil() {
  const mine = ui
  const final = state.phase === 'end'
  const on = () => ui === mine && view === 'game'
  const show = (step) => {
    ui.step = step
    ui.steppedAt = Date.now()
    paint()
  }
  const rest = (ms) => new Promise((done) => setTimeout(done, ms))
  play('drums')
  // The drums go on until there is something to look at.
  const photo = main.querySelector('.won img')
  await rest(1700)
  if (on() && photo && !photo.complete)
    await Promise.race([new Promise((done) => photo.addEventListener('load', done, { once: true })), rest(2500)])
  if (!on()) return
  show(0)
  play('flash')
  buzz(40)
  await rest(final ? 2000 : 1700)
  if (!on()) return
  show(1)
  play(final ? 'champ' : state.entries.filter((e) => e.winner).length > 1 ? 'tie' : 'win')
  buzz([60, 50, 160])
  announce()
  await rest(final ? 2400 : 1700)
  if (on()) show(2)
}
function announce() {
  const winners = state.entries.filter((e) => e.winner)
  const names = winners.map((e) => e.name).join(' and ')
  say(state.phase === 'end'
    ? $('.winner h1').textContent
    : !names
    ? 'Nobody won this round.'
    : `${names} won the round with ${winners.map((e) => e.object || 'a photo without a name').join(' and ')}`)
}
// Sound and announcements when a scene begins.
function arrive(before) {
  const s = state
  play('scene')
  countScene(s, before)
  if (s.phase === 'hunt') {
    if (before) play(s.tiebreak ? 'tie' : 'start')
    say(`${s.tiebreak ? 'Sudden death' : 'Round ' + s.round}. ${s.prompt.replace(/\.$/, '')}. ${Math.min(s.remaining, s.seconds)} seconds.`)
  } else if (s.phase === 'vote') {
    ui.steppedAt = Date.now()
    if (before) play(s.tiebreak ? 'tie' : 'reveal')
    say(s.tiebreak ? 'It’s a tie. Vote again.' : `Time to vote. ${s.prompt}`)
  } else if (s.phase === 'results' || s.phase === 'end') {
    if (ui.step < 0) unveil()
    else if (screens.hasReveal(s)) announce()
    else say($('main h1').textContent)
  } else say(`You’re in room ${s.code}`)
}
const hosting = () => state.me === state.host
// How far into the hunt or the vote it is, in seconds.
const spent = () => Math.max(0, (state.phase === 'vote' ? state.voteSeconds : state.seconds) - (endsAt - Date.now()) / 1000)
function countScene(s, before) {
  const { round, rounds, seconds, prompt, total: players, tiebreak: sudden } = s
  // Coming back after a refresh is not a new hunt.
  if (s.phase === 'hunt' && (before || openedBy !== 'return'))
    track('hunt_started', { round, rounds, seconds, prompt, players, sudden, host: hosting() })
  if (!before || !hosting()) return
  if (s.phase === 'results')
    track('round_finished', { round, rounds, prompt, players, sudden, photos: s.submits, votes: s.votes })
  if (s.phase === 'end') track('game_finished', { rounds, players })
}
// Changing the screen under a finger would swallow the tap, so wait for it.
function receive(s) {
  if (!credentials || !s || !s.phase || s.code !== credentials.code) return
  const wait = 450 - (Date.now() - pressedAt)
  if (wait > 0 && state && gameKey(state) !== gameKey(s)) {
    if (!held) setTimeout(() => {
      const latest = held
      held = null
      if (latest) receive(latest)
    }, wait)
    if (!held || !(s.version < held.version)) held = s
  } else accept(s)
}
function connectLive() {
  let worked = false
  const mine = (socket = listen(credentials, {
    onState: receive,
    onStatus: () => {
      if (socket && socket.open) worked = connected()
      else polledAt = 0
    },
  }))
  setTimeout(() => {
    if (socket === mine && !worked && !failures && !document.hidden)
      counts.once('live', typeof WebSocket === 'function' ? 'blocked' : 'unsupported')
  }, 45000)
}
let linkRoom = '0px'
function connection() {
  const lost = view === 'game' && (failures > 1 || limited)
  lostAt = failures ? lostAt || Date.now() : 0
  const still = slow && view === 'game' ? `Still ${doing[slow][0]}. Your place is saved.` : ''
  $('#link').textContent = !lost && !still
    ? ''
    : limited
    ? limitText(true)
    : still
    ? (failures && Date.now() - lostAt >= 10000 ? 'No answer yet. ' : '') + still
    : Date.now() - lostAt < 10000
    ? 'Reconnecting. Your place is saved.'
    : 'The game can’t be reached right now. Your place is saved, and this page keeps trying.'
  const room = $('#link').offsetHeight + 'px'
  if (room === linkRoom) return
  linkRoom = room
  document.documentElement.style.setProperty('--note', room)
  fitAll()
}
function connected() {
  failures = 0
  limited = false
  connection()
  return true
}

/* ---- Talking to the room */

async function refresh() {
  if (!credentials || polling) return
  polling = true
  polledAt = Date.now()
  const seat = credentials
  try {
    const reply = await send({ action: 'state', ...seat }, { timeout: 8000 })
    if (seat !== credentials) return
    const { status, data, limit } = reply
    limited = limit
    if (refused(reply)) return removed(seat.code, data.error)
    if (status === 404) return removed(seat.code, gone)
    if (status === 200) {
      connected()
      receive(data)
    } else failures++
  } catch {
    failures++
  } finally {
    polling = false
    connection()
  }
}
// Each kind of move in words: what is taking so long, and that it worked.
const doing = {
  photo: ['sending your photo', 'Your photo got through.'],
  name: ['saving the name', 'The name got through.'],
  vote: ['sending your vote', 'Your vote got through.'],
  start: ['starting the game', 'That got through. The game is on.'],
  next: ['moving the game on', 'That got through.'],
  skip: ['swapping the prompt', 'That got through. New prompt.'],
  picture: ['changing your picture', 'Your new picture got through.'],
  lock: ['changing the lock', 'That got through.'],
  remove: ['removing that player', 'That got through.'],
  options: ['saving the options', 'That got through.'],
}
// After four seconds, say what is happening. Nobody should wait in silence.
function watchMove(kind) {
  const began = Date.now()
  const timer = setTimeout(() => {
    slow = kind
    connection()
  }, 4000)
  return (result) => {
    clearTimeout(timer)
    const seconds = (Date.now() - began) / 1000
    if (seconds >= 4) track('request_slow', { kind, seconds, result })
    if (slow !== kind) return
    slow = null
    connection()
    if (result === 'ok') toast(doing[kind][1])
    else if (kind === 'vote' && result !== 'refused' && result !== 'left') toast('Voting ended while your vote was still on its way.')
  }
}
const nextOrder = () => (order = Math.max(Date.now(), order + 1, ((state && state.order) || 0) + 1))
// A move keeps trying until the room answers or the moment for it has passed. A
// quiet one saves work in the background, so its errors stay quiet too.
async function move(action, extra = {}, quiet = false) {
  if (moving && action !== 'leave') return
  const seat = credentials
  const moment = state && gameKey(state)
  const kind = action === 'submit' ? (extra.photo ? 'photo' : 'name') : action === 'join' ? 'picture' : action
  const current = (moving = { quiet, kind, began: Date.now() })
  const settled = doing[kind] ? watchMove(kind) : () => {}
  const replaces = Boolean(extra.photo && state.mine)
  const body = { action, ...seat, order: nextOrder(), ...extra }
  let why = ''
  let result = 'left'
  try {
    for (let tries = 1; ; tries++) {
      let reply
      try {
        reply = await send(body, { timeout: extra.photo ? 30000 : 10000 })
      } catch (error) {
        reply = { status: 0, data: {}, error }
      }
      if (seat !== credentials) return
      const { status, data } = reply
      if (status === 200) {
        result = 'ok'
        connected()
        // The answer to your own tap shows at once.
        if (data.phase) accept(data)
        return data
      }
      if (status >= 400 && status < 500) result = 'refused'
      if (refused(reply)) return void removed(seat.code, data.error)
      if (status === 404) return void removed(seat.code, gone)
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        if (status === 410) result = 'late'
        if (extra.photo && !replaces) counts.add('photo', status === 410 ? 'late' : 'other')
        if (replaces && status === 410) toast(keptFirst)
        else if (!quiet || extra.photo) toast(data.error || 'That didn’t work. Try once more.', true)
        refresh()
        return
      }
      if (action === 'leave') return {}
      failures = Math.max(2, failures + 1)
      limited = reply.limit
      why = result = reasonFor(reply)
      connection()
      await pause((limited ? 30000 : Math.min(4000, 800 * tries)) + Math.random() * 400)
      if (seat !== credentials) return
      if (gameKey(state) !== moment) {
        if (extra.photo && ['vote', 'results'].includes(state.phase) && !me().submitted) counts.add('photo', why)
        if (extra.photo && !state.crowd && !state.entries.some((e) => e.mine)) toast('Time ran out before your photo was sent.')
        else if (replaces) toast(keptFirst)
        return
      }
    }
  } finally {
    if (moving === current) moving = null
    settled(result)
  }
}
const keptFirst = 'The hunt ended before your new photo arrived. Your first one counts.'
const idle = async () => {
  while (moving) await new Promise((done) => setTimeout(done, 60))
}
// Shows progress on the tapped button, then puts its label back.
async function act(b, label, action, extra) {
  if (b.getAttribute('aria-busy') === 'true' || (moving && !moving.quiet)) return
  const before = b.innerHTML
  const moment = gameKey(state)
  b.textContent = label
  b.setAttribute('aria-busy', 'true')
  await idle()
  let s
  if (state && gameKey(state) === moment) {
    // A quiet save may just have sent everything there was to send.
    const details = typeof extra === 'function' ? extra() : extra
    s = details === null ? state : await move(action, details)
  }
  if (b.isConnected && b.textContent === label) {
    b.innerHTML = before
    b.removeAttribute('aria-busy')
  }
  return s
}
async function leave() {
  const { code } = credentials
  const gone = move('leave')
  forget(code)
  home()
  await gone
}

/* ---- Photos */

// A photo that isn't sent yet outlives a refresh, for its own hunt only. The name
// has its own slot, so typing never rewrites the photo.
const DRAFT = 'krillionirl-draft'
function dropDraft() {
  try {
    sessionStorage.removeItem(DRAFT)
    sessionStorage.removeItem(DRAFT + '-name')
  } catch {}
}
function keepDraft(photo) {
  if (!ui.photo || !state) return
  try {
    if (photo) sessionStorage.setItem(DRAFT, JSON.stringify({ huntId: state.huntId, photo }))
    sessionStorage.setItem(DRAFT + '-name', JSON.stringify(ui.objectName))
  } catch {
    // Full or blocked. An older photo must not come back in its place.
    if (photo) dropDraft()
  }
}
function restoreDraft(s) {
  const draft = read('sessionStorage', DRAFT, {})
  if (s.phase !== 'hunt' || s.canHunt === false || !draft.photo || draft.huntId !== s.huntId) return dropDraft()
  ui.photo = draft.photo
  ui.objectName = String(read('sessionStorage', DRAFT + '-name', ''))
}

// What is on the screen but not in the room yet: a new photo, or a name being
// changed. A half-written name counts, and an empty one never replaces a good one.
function unsent() {
  if (view !== 'game' || state.phase !== 'hunt' || state.canHunt === false || !(ui.photo || ui.renaming)) return null
  const old = state.mine ? state.mine.object : ''
  const object = ui.objectName.trim() || old
  if (!ui.photo && object === old) return null
  return { object, huntId: state.huntId, ...(ui.photo && { photo: ui.photo }) }
}
// The room has it now. `stay` leaves the name open, because nobody tapped Save.
function landed(sent, stay) {
  if (!state || state.huntId !== sent.huntId) return
  const typed = ui.objectName.trim()
  const open = state.phase === 'hunt' && (ui.photo || ui.renaming) && (stay || Boolean(typed && typed !== sent.object))
  if (sent.photo && ui.photo === sent.photo) {
    ui.photo = null
    dropDraft()
  }
  ui.renaming = Boolean(open)
  // They kept typing while it was on its way.
  if (open && unsent()) saveSoon()
  paint()
}
function countPhoto(sent, began, replaced, auto, shots) {
  if (!sent.photo) return
  track('photo_sent', { seconds: state.phase === 'hunt' ? spent() : state.seconds, upload: (Date.now() - began) / 1000, kilobytes: (sent.photo.length * 0.75) / 1024, shots, named: Boolean(sent.object), replaced, auto })
}
// Others can end the hunt at any moment once this player is in. So changes to a
// find that was sent already go out by themselves, a moment after each pause.
let saveTimer
function saveSoon(ms = 1000) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(quietSave, ms)
}
async function quietSave() {
  clearTimeout(saveTimer)
  const extra = unsent()
  if (!extra) return
  if (moving) return saveSoon(200)
  const began = Date.now()
  const replaced = Boolean(state.mine)
  const { shots } = ui
  if (!(await move('submit', extra, true))) return
  if (state) countPhoto(extra, began, replaced, document.hidden, shots)
  landed(extra, true)
}
// The phone is being locked or put away, and may not run again before time is up.
async function sendOff() {
  if (!state || state.phase !== 'hunt') return
  const extra = unsent()
  if (!extra || ui.sentOff === extra.object + Boolean(extra.photo)) return
  ui.sentOff = extra.object + Boolean(extra.photo)
  track('auto_sent', { when: 'hidden', named: Boolean(extra.object), photo: Boolean(extra.photo) })
  // This request outlives the page, but it's too small for a photo and must not
  // overtake one. A beacon won't do, because the room wants moves as JSON.
  if (!extra.photo && !(moving && moving.kind === 'photo'))
    return void fetch('/api?room=' + encodeURIComponent(credentials.code), {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit', ...credentials, order: nextOrder(), ...extra }),
    }).catch(() => {})
  await idle()
  await quietSave()
  if (credentials && document.hidden) beacon({ action: 'away', ...credentials })
}

// A photo that fails to load tries again by itself, then waits for a tap. The
// state sits on the frame around it, where a repaint leaves it alone.
const frameOf = (img) => img.closest('.frame')
function loadAgain(img) {
  if (img.isConnected) img.setAttribute('src', img.getAttribute('src'))
}
function retryPhoto(frame) {
  const img = frame.querySelector('img')
  img.failed = 0
  frame.dataset.load = 'wait'
  loadAgain(img)
}
document.addEventListener(
  'error',
  ({ target: img }) => {
    if (img.nodeName !== 'IMG' || img.src.startsWith('data:')) return
    const frame = frameOf(img)
    img.failed = (img.failed || 0) + 1
    const last = img.failed > 4
    ;(frame || img).dataset.load = last && frame ? 'lost' : 'wait'
    if (!last) setTimeout(loadAgain, 600 * 2 ** (img.failed - 1), img)
  },
  true
)
document.addEventListener(
  'load',
  ({ target: img }) => {
    if (img.nodeName !== 'IMG') return
    img.failed = 0
    for (const el of [img, frameOf(img)]) if (el) el.removeAttribute('data-load')
  },
  true
)
addEventListener('online', () => document.querySelectorAll('[data-load=lost]').forEach(retryPhoto))

// Counts how the camera screen went, once for each time it opens.
function watchStage(use) {
  let told = false
  return (stage) => {
    if (told || stage === 'starting') return
    told = true
    if (stage === 'live') return track('camera_opened', { for: use })
    const able = navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    const reason = !window.isSecureContext ? 'insecure' : able ? 'blocked' : 'unsupported'
    counts.once('camera', reason)
    track('camera_blocked', { for: use, reason })
  }
}
function openCamera(options) {
  camera.openCamera(options)
  // The clock first: the prompt fits itself to the room the clock leaves.
  tick()
  fitAll()
}
async function takePhoto() {
  const { huntId, prompt, crowd } = state
  try {
    await loadCamera(1)
  } catch {
    counts.once('camera', 'load')
    track('camera_blocked', { for: 'find', reason: 'load' })
    return toast('The camera didn’t load. Check your signal and tap again.', true)
  }
  if (!state || state.huntId !== huntId) return
  const shot = () => {
    const seconds = spent()
    if (++ui.shots === 1) track('photo_taken', { seconds })
    else track('photo_retaken', { seconds, shots: ui.shots })
  }
  let snapped = false
  openCamera({
    title: prompt,
    // Hundreds of phones share the venue's Wi-Fi, so crowds get smaller photos.
    size: crowd ? 560 : 900,
    quality: crowd ? 0.65 : 0.78,
    endsAt,
    onStage: watchStage('find'),
    onShutter() {
      snapped = true
      play('shutter')
      buzz(15)
      shot()
    },
    onPhoto(photo) {
      if (!state || state.phase !== 'hunt' || state.huntId !== huntId)
        return toast('That prompt is over, so the photo wasn’t used.')
      // Photos from the phone's own camera never press this shutter.
      if (!snapped) shot()
      ui.photo = photo
      ui.photoAt = Date.now()
      ui.renaming = false
      ui.objectName = ui.objectName || (state.mine ? state.mine.object : '')
      keepDraft(photo)
      paint()
      if (state.mine) quietSave()
    },
  })
}
// A picture of you. `offered` when it opens by itself: without a live camera nothing
// happens then, because they are in already and have an emoji. Whoever asked for it
// gets to pick one instead.
async function takeSelfie(offered) {
  const instead = (blocked) => () => state && !(offered && blocked) && panel('emoji', { blocked })
  const { phase, code } = state
  const asked = Date.now()
  try {
    await loadCamera(1)
  } catch {
    counts.once('camera', 'load')
    track('camera_blocked', { for: 'picture', reason: 'load' })
    return instead(true)()
  }
  // The game may have started while the camera was loading.
  if (!state || state.phase !== phase || state.code !== code) return
  // Too late to interrupt: they are looking at the lobby, or at something they opened.
  if (offered && (ui.panel || Date.now() - asked > 3000)) return
  openCamera({
    title: 'Take a selfie to be you',
    selfie: true,
    size: 320,
    quality: 0.8,
    limit: 29999,
    onStage: watchStage('picture'),
    onShutter() {
      play('shutter')
      buzz(15)
    },
    onPhoto: (photo) => changePicture(photo, 'selfie'),
    onBlocked: instead(true),
    onOther: instead(false),
  })
}
// Nobody picked these faces, so two players shouldn't be handed the same one.
function standOut() {
  const taken = state.players.filter((p) => p.id !== state.me).map((p) => p.avatar)
  if (state.phase !== 'lobby' || !taken.includes(saved.avatar)) return
  const free = faces.filter((f) => !taken.includes(f))
  if (free.length) changePicture(anyOf(free))
}
// Joining again with the same seat updates the picture and nothing else. `how` is
// missing when nobody chose it.
function changePicture(avatar, how) {
  remember({ avatar, ...(how && { picked: true }) })
  if (how) track('picture_chosen', { how })
  if (how && state) panel('')
  const seat = credentials
  const change = () => {
    if (!state || seat !== credentials || saved.avatar !== avatar) return
    // One move at a time: let a photo or a vote finish first.
    if (moving) return setTimeout(change, 300)
    move('join', { avatar, name: me().name, key: credentials.token })
  }
  change()
}
async function asData(src) {
  const blob = await (await fetch(src)).blob()
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result)
    reader.onerror = fail
    reader.readAsDataURL(blob)
  })
}
function saveKeepsakes(photos) {
  keepsakes = { photos }
  write('sessionStorage', 'krillionirl-photos', keepsakes)
}
// The room forgets photos after each round, so keep the winners for the end.
async function keepWinners(s) {
  for (const e of s.entries.filter((e) => e.winner).slice(0, 3)) {
    try {
      const src = await asData(e.src)
      if (!state || state.code !== s.code || keepsakes.photos.some((k) => k.id === e.id)) continue
      saveKeepsakes([...keepsakes.photos, { id: e.id, src, object: e.object, player: e.playerId }])
    } catch (err) {
      console.warn(err)
    }
  }
}
async function loadLink(code) {
  if (link.code === code && link.svg) return
  const url = new URL('/?join=' + code, location.origin)
  link = { code, url: url.href + '&link', svg: '' }
  try {
    if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      const { host } = await (await fetch('/invite-host')).json()
      if (host) url.hostname = host
    }
  } catch {}
  try {
    const { renderSVG } = await import('/qr.js')
    if (link.code !== code) return
    link = { code, url: url.href + '&link', svg: renderSVG(url.href, { ecc: 'M', border: 2 }) }
    if (view === 'game') paint()
  } catch (err) {
    // The code and the link still work without a picture.
    console.warn(err)
  }
}

/* ---- Taps and forms */

// An error and its field must never hide behind the button bar or the keyboard.
let faulty
function pointAt(field) {
  faulty = field
  field.focus({ preventScroll: true })
  reveal()
}
function reveal() {
  if (!faulty || !faulty.isConnected || document.activeElement !== faulty) return
  const seen = window.visualViewport || { offsetTop: 0, height: innerHeight }
  const box = faulty.getBoundingClientRect()
  if (box.top < seen.offsetTop + 60 || box.bottom > seen.offsetTop + seen.height - 60) faulty.scrollIntoView({ block: 'center' })
}
// Chrome before 108, the last one for Android 6 and older, puts the bottom of the page
// behind its address bar, and the big button with it.
if (!window.CSS || !CSS.supports('height', '100dvh')) {
  const fill = () => document.documentElement.style.setProperty('--full', innerHeight + 'px')
  fill()
  addEventListener('resize', fill)
}
if (window.visualViewport) {
  // The keyboard covers the page instead of shrinking it. So the screen takes the
  // part that is left, and the button stays above the keys.
  const { style, classList } = document.documentElement
  const follow = () => {
    const open = visualViewport.scale < 1.05 && innerHeight - visualViewport.height > 120
    classList.toggle('keys', open)
    if (open) style.setProperty('--h', visualViewport.height + 'px')
    else style.removeProperty('--h')
    style.setProperty('--seen', (open ? visualViewport.offsetTop : 0) + 'px')
    fitAll()
    reveal()
  }
  visualViewport.addEventListener('scroll', follow)
  visualViewport.addEventListener('resize', follow)
}

const glide = () => (calm.matches ? 'auto' : 'smooth')
const actions = {
  home: () => home(),
  host: () => show('name'),
  join: () => show('join'),
  how: () => $('.floors').scrollIntoView({ behavior: glide() }),
  play() {
    $('.front').scrollTo({ top: 0, behavior: glide() })
    $('.home .host').focus({ preventScroll: true })
  },
  return: () => enterRoom(form.last || saved.code, saved.name, 'return'),
  menu: () => panel('menu'),
  // The big code goes back to where it was opened.
  close: () => panel(ui.panel === 'code' ? ui.from : ''),
  enlarge: () => panel('code', { from: ui.panel }),
  players: () => panel('players'),
  options() {
    // Prompts sent earlier are in the room, and this phone still has the text.
    const own = read('sessionStorage', OWN, {})
    const prompts = own.code === state.code ? own.text : ''
    panel('options', { rounds: state.rounds, seconds: state.seconds, prompts, sentPrompts: prompts, error: '' })
  },
  pick(b) {
    ui[b.dataset.key] = Number(b.dataset.value)
    paint()
  },
  sound() {
    sound.muted = !sound.muted
    play('scene')
    play('tap')
    paint()
    track('settings_changed', { setting: 'sound', on: !sound.muted })
  },
  stats() {
    const on = !counted()
    remember({ settings: { stats: on } })
    if (stats) stats.allow(on, phoneType())
    track('settings_changed', { setting: 'stats', on })
    paint()
  },
  emoji: (b) => changePicture('emoji:' + b.dataset.value, 'emoji'),
  selfie() {
    ui.panel = ''
    paint()
    takeSelfie()
  },
  camera: takePhoto,
  rename() {
    ui.renaming = true
    ui.objectName = state.mine.object
    paint()
  },
  async skip() {
    panel('')
    const { huntId } = state
    const swapped = { prompt: state.prompt, seconds: spent() }
    // One move at a time, and a tap must never be lost to one still on its way.
    await idle()
    if (!state || state.huntId !== huntId) return
    if (await move('skip')) track('prompt_swapped', swapped)
  },
  leave: () => (state.phase === 'end' ? leave() : panel('leave')),
  exit: leave,
  open(b) {
    ui.open = b.dataset.target
    paint()
  },
  shut() {
    ui.open = null
    paint()
  },
  async vote(b) {
    // A vote is final, so a tap meant for the screen before must not be one.
    if (Date.now() - ui.steppedAt < 700) return
    const { target } = b.dataset
    const voted = { seconds: spent(), sudden: state.tiebreak }
    const s = await act(b, 'Voting', 'vote', { target })
    if (!s) return
    track('vote_cast', voted)
    play('vote')
    buzz(15)
    if (state.phase === 'vote') ui.votedFor = target
    paint()
  },
  async start(b) {
    if (state.total < 3) return toast(state.total < 2 ? 'Two more people have to join first.' : 'One more person has to join first.')
    const s = await act(b, 'Starting', 'start')
    if (s && replay === s.code) track('play_again', { players: s.total })
  },
  async next(b) {
    // A tap meant for the photo must not start the next round.
    if (Date.now() - ui.steppedAt < 700) return
    const { phase, round } = state
    await act(b, 'Loading', 'next', { from: phase + round })
  },
  kick(b) {
    const { target } = b.dataset
    const player = state.players.find((p) => p.id === target)
    panel('kick', { target: { id: target, name: player && player.name } })
  },
  async remove(b) {
    const { target } = b.dataset
    const seat = credentials
    Object.assign(ui, { panel: '', open: null })
    paint()
    await idle()
    if (seat === credentials) move('remove', { target })
  },
  lock: (b) => act(b, 'Saving', 'lock', { locked: !state.locked }),
  async share() {
    if (!canShare) return actions.copy()
    try {
      await navigator.share({
        title: 'KRILLIONIRL',
        text: `Join my KRILLIONIRL game. Room ${state.code}`,
        url: link.url,
      })
    } catch (err) {
      if (err.name !== 'AbortError') actions.copy()
    }
  },
  async copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      toast('Link copied')
    } catch {
      toast('Send them this: ' + link.url)
    }
  },
}
addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || view !== 'game' || $('#krl-camera')) return
  if (ui.panel) actions.close()
  else if (ui.open) actions.shut()
})
document.addEventListener('pointerdown', () => (pressedAt = Date.now()))
document.addEventListener('click', (event) => {
  const lost = event.target.closest('[data-load=lost]')
  if (lost) return retryPhoto(lost)
  const b = event.target.closest('[data-do]')
  if (!b || (view !== 'game' && form.busy && b.dataset.do !== 'home')) return
  if (!['vote', 'start', 'skip', 'sound'].includes(b.dataset.do)) play('tap')
  actions[b.dataset.do](b)
})
document.addEventListener('input', ({ target }) => {
  if (target.name === 'name' && target.value.trim()) target.removeAttribute('aria-invalid')
  if (target.id === 'object') {
    ui.objectName = target.value
    keepDraft()
    if (state && state.mine) saveSoon(endsAt - Date.now() < 1500 ? 250 : 1000)
    if (ui.nameError) {
      ui.nameError = ''
      paint()
    }
  }
  if (target.name === 'name') form.name = target.value
  // The field shows capitals by style. Writing them back while an Android
  // keyboard is still composing a word can double the letters.
  if (target.name === 'code') {
    const typed = target.value.replace(/[^a-z\d]/gi, '')
    if (typed !== target.value) target.value = typed
    form.code = typed.toUpperCase()
  }
  if (target.name === 'prompts') ui.prompts = target.value
  // The button always says what it will do: start a game, or join that room.
  if (target.name === 'code') paint()
})
async function submitFind(b, timeUp) {
  // The second half of a double tap on the shutter lands on Send.
  if (!timeUp && !ui.objectName.trim() && Date.now() - ui.photoAt < 500) return
  if (!ui.objectName.trim() && !timeUp && !(state.mine && state.mine.object)) {
    ui.nameError = 'Type in the name, then continue.'
    play('error')
    paint()
    return pointAt($('#object'))
  }
  const began = Date.now()
  const { huntId } = state
  const replaced = Boolean(state.mine)
  const { shots } = ui
  let sent = { object: ui.objectName.trim(), huntId }
  const s = await act(b || document.createElement('button'), 'Continuing', 'submit', () => {
    clearTimeout(saveTimer)
    const extra = unsent()
    if (extra) sent = extra
    return extra
  })
  if (!s || !state || state.huntId !== huntId) return
  countPhoto(sent, began, replaced, Boolean(timeUp), shots)
  play('sent')
  landed(sent)
}
const OWN = 'krillionirl-own'
async function saveOptions(b) {
  const { rounds, seconds, prompts: text, sentPrompts } = ui
  const { prompts, error } = readPrompts(text)
  ui.error = error || ''
  paint()
  if (error) return pointAt($('textarea'))
  // Text that didn't change stays out, so a phone that lost it can't clear it.
  const s = await act(b, 'Saving', 'options', { rounds, seconds, ...(text !== sentPrompts && { prompts }) })
  if (!s) return
  write('sessionStorage', OWN, { code: s.code, text })
  track('options_changed', { rounds, seconds, own_prompts: prompts.length })
  if (ui.panel === 'options') panel('')
}
main.addEventListener('submit', (event) => {
  event.preventDefault()
  if (view !== 'game' && form.busy) return
  const { type } = event.target.dataset
  const b = event.target.querySelector('.slab')
  if (type === 'find') return submitFind(b)
  if (type === 'options') return saveOptions(b)
  const field = (name) => event.target.querySelector(`[name=${name}]`)
  const again = (name, error) => {
    form.error = error
    paint()
    const input = main.querySelector(`[name=${name}]`)
    if (name === 'name') { input.setAttribute('aria-invalid', 'true'); say('Name is required') }
    pointAt(input)
  }
  const name = field('name').value.trim()
  if (type === 'join') {
    const code = field('code').value.trim().toUpperCase()
    if (!screens.isCode(code)) return again('code', 'Type the code on the host’s screen, like KF3.')
    // The Go key under the code is the way to the name, not a mistake.
    if (!name && document.activeElement === field('code')) return field('name').focus()
    return name ? enterRoom(code, name, 'code') : again('name', '')
  }
  if (!name) return again('name', '')
  return form.code ? enterRoom(form.code, name, form.code === invited ? openedBy : 'code') : createRoom(name)
})

/* ---- Time */

// The clock shows it. This is for ears.
function warn(text, at) {
  if (ui.warned[at]) return
  ui.warned[at] = true
  say(text)
  play('hurry')
}
/* At zero the clock bursts. It is drawn beside the page, takes no taps, and stops
   short of every button, so it can't get in the way. */
function burst() {
  if (ui.burst) return
  ui.burst = true
  if (document.hidden) return
  play('burst')
  buzz([35, 40, 140])
  const face = Array.from(document.querySelectorAll('.clock')).pop()
  if (calm.matches || !face) return
  const box = face.getBoundingClientRect()
  if ( !box.height || box.bottom < 0 || box.top > innerHeight) return
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const gaps = Array.from(main.querySelectorAll('.slab, .go, .gallery button, input'), (el) => {
    const r = el.getBoundingClientRect()
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
  })
  const reach = Math.round(Math.min(130, ...gaps))
  const el = document.createElement('div')
  el.className = 'burst'
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = `left:${x}px;top:${y}px;--reach:${reach}px`
  // One ring only. Flying pieces made a slow phone drop frames.
  el.innerHTML = '<b></b>'
  document.body.append(el)
  setTimeout(() => el.remove(), 700)
}
let lastSecond
let wasUrgent = false
let fuse
function tick() {
  const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
  const timed = view === 'game' && ['hunt', 'vote'].includes(state.phase)
  const hunting = timed && state.phase === 'hunt'
  const busy = timed && (hunting ? state.canHunt !== false && !(state.mine && !ui.photo && !ui.renaming) : state.canVote !== false && !me().voted)
  const urgent = timed && left <= 10
  if (document.body.classList.toggle('urgent', urgent) !== wasUrgent) {
    wasUrgent = urgent
    fitAll()
  }
  const resting = view === 'game' && state.phase === 'results'
  if (!timed && !resting) return
  if (ui.starting) {
    if (endsAt - Date.now() > state.seconds * 1000) return
    ui.starting = false
    play('reveal')
    buzz(60)
    return paint()
  }
  const total = hunting ? state.seconds : state.voteSeconds
  const text = left > 99 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : String(left)
  for (const el of document.querySelectorAll('.clock'))
    if (el.textContent !== text || el.childNodes.length !== 1) el.textContent = text
  if (resting) return
  if (busy && hunting && left <= 30 && left > 20 && total > 45) warn('30 seconds left', 30)
  if (busy && left <= 10 && left) {
    warn('10 seconds left', 10)
    if (left !== lastSecond) play('tick', left)
  }
  if (left) ui.ticking = true
  if (left === 1 && lastSecond !== 1) {
    clearTimeout(fuse)
    fuse = setTimeout(tick, endsAt - Date.now() + 4)
  }
  lastSecond = left
  if (left) return
  // Out of time: send what there is rather than lose it, even without a name. This
  // goes first, and the burst only after the request is on its way.
  const extra = hunting && !ui.autoSent && !(moving && !moving.quiet) && unsent()
  if (extra) {
    ui.autoSent = true
    track('auto_sent', { when: 'zero', named: Boolean(extra.object), photo: Boolean(extra.photo) })
    submitFind(main.querySelector('.compose .slab'), true)
  } else if (hunting && ui.renaming && !ui.autoSent && !moving && Date.now() - endsAt > 2500) {
    // The room waits four seconds for late letters. After that, typing changes nothing.
    ui.autoSent = true
    ui.renaming = false
    paint()
  }
  if (ui.ticking && !ui.burst && Date.now() - endsAt < 1500) burst()
}
function pollDelay() {
  return askAfter(state, { left: endsAt - Date.now(), limited, live: Boolean(socket && socket.open), failures })
}
setInterval(() => {
  tick()
  stayLit()
  if (credentials && !document.hidden && Date.now() - polledAt > pollDelay()) refresh()
}, 250)
const back = () => {
  wake()
  lit.askedAt = 0
  ui.sentOff = null
  counts.wake()
  if (!document.hidden) refresh()
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return back()
  counts.leaving()
  // The phone's own camera hides the page too. That isn't leaving.
  if (!credentials || (camera && camera.isPicking())) return
  sendOff()
  beacon({ action: 'away', ...credentials })
})
addEventListener('pageshow', back)
addEventListener('pagehide', () => {
  counts.leaving()
  sendOff()
  joinFailed(null, true)
  if (moving && Date.now() - moving.began >= 4000)
    track('request_slow', { kind: moving.kind, seconds: (Date.now() - moving.began) / 1000, result: 'left' })
})
addEventListener('online', back)
addEventListener('offline', () => {
  failures = Math.max(failures, 2)
  connection()
})

/* ---- Begin. A link with a code goes straight in when this phone knows a name. */

track('page_opened', { via: openedBy })
if (invited && !screens.isCode(invited)) show('join', { error: 'That link has no room code. Type the one on the host’s screen.' })
else if (invited && (saved.name || (saved.seats || {})[invited])) enterRoom(invited, saved.name || 'Player', openedBy)
else if (invited) show('name', { code: invited })
else show('home')
