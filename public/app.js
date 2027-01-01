import { beacon, counter, limitEnds, listen, newKey, phoneType, reasonFor, send } from '/net.js'
import * as screens from '/screens.js'

// Browsers only open the camera on a secure page, and a seat taken on the other
// one would be left behind. So nothing may start before the move.
if (location.protocol === 'http:' && location.hostname === 'krillionirl.com') {
  location.replace('https:' + location.href.slice(5))
  throw Error('Moving to the secure page')
}

const $ = (s) => document.querySelector(s)
const main = $('main')
const dialog = $('dialog')
const query = new URLSearchParams(location.search)
// krillionirl.com/?test fills your room with pretend players, see test.js.
const testing = query.has('test')
const invited = (query.get('join') || '').trim().toUpperCase()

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

// The switches in Settings. Each is on until somebody turns it off.
const setting = (key) => (saved.settings || {})[key] !== false
// Only the link people send each other says so. The QR code has no room to spare.
const openedBy = !invited ? 'direct' : (saved.seats || {})[invited] ? 'return' : query.has('link') ? 'link' : 'qr'

/* ---- Extras. The game works without them, so none may stop it from loading. */

const silent = { play() {}, music() {}, muted: false }
let sound = silent
import('/sound.js').then((m) => ((sound = m.sound), paintHeader(), play('scene')), console.warn)
import('/creatures.js').then((m) => ((screens.art.creature = m.creature), paint()), console.warn)
let camera
async function loadCamera(attempt = 0) {
  // A failed import is remembered by the browser, so each retry needs a new address.
  camera = camera || (await import('/camera.js' + (attempt ? '?' + Date.now() : '')))
  return camera
}
loadCamera().catch(console.warn)
// Anonymous counts, see stats.js. The game never waits for them.
let stats
const early = []
import('/stats.js').then((m) => {
  m.allow(setting('stats'), phoneType())
  for (const item of early.splice(0)) m.track(...item)
  stats = m
}, console.warn)
function track(name, details) {
  if (testing) return
  if (stats) stats.track(name, details)
  else if (early.length < 20) early.push([name, details, Date.now()])
}
function buzz(pattern) {
  try {
    if (setting('vibration') && navigator.vibrate) navigator.vibrate(pattern)
  } catch {}
}

/* ---- State */

const choices = { rounds: 3, seconds: 90, judge: 'mix' }
// Everyone starts with a face, so nobody has to choose one before joining.
if (!saved.avatar) remember({ avatar: 'creature:' + Math.floor(Math.random() * 12) })

let view = 'home' // home | join | setup | entering | game
let form = {} // what the join, setup and entering screens show
let state = null
let credentials = null
let socket = null
let link = {}
let build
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

const counts = counter()

const fresh = () => ({ photo: null, objectName: '', renaming: false, board: false, votedFor: null, warned: {}, autoSent: false, lesson: false, boardDue: 0, boardAt: 0, nameError: '', before: '', retaken: false, shots: 0, sentOff: null, ticking: false, burst: false })
ui = fresh()

const canShare = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches
const say = (text) => ($('#live').textContent = text)
const me = () => state.players.find((p) => p.id === state.me)
const play = (name) => {
  try {
    // One phone plays the music. A room full of them would only be noise.
    if (name === 'scene') {
      const scene = state && { end: 'results' }[state.phase] || (state && state.phase)
      sound.musicOn = Boolean(state) && state.me === state.host && setting('music')
      sound.music(scene || null)
    } else if (setting('effects')) sound.play(name)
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
function openDialog() {
  if (dialog.open) return
  if (dialog.showModal) dialog.showModal()
  else dialog.setAttribute('open', '')
}
function closeDialog() {
  if (dialog.close) dialog.close()
  else dialog.removeAttribute('open')
}
function modal(html, name = '') {
  $('#content').innerHTML = html
  dialog.dataset.view = name
  openDialog()
  dialog.scrollTop = 0
  fitAll()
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
      if (!next.hasAttribute(name) && !['tabindex', 'style', 'open', 'data-load'].includes(name)) old.removeAttribute(name)
    for (const { name, value } of next.attributes)
      if (old.getAttribute(name) !== value) old.setAttribute(name, value)
    morph(old, next)
  })
  for (const extra of before.slice(after.length)) extra.remove()
}

const gameKey = (s) => [s.phase, s.round, s.huntId, Boolean(s.tiebreak)].join()
function gameHtml() {
  const s = state
  if (s.phase === 'lobby') return screens.lobby(s, link, canShare)
  if (s.phase === 'hunt') return screens.hunt(s, ui)
  if (s.phase === 'vote') return screens.vote(s, ui)
  if (s.phase === 'end') return screens.end(s, keepsakes.photos)
  return ui.board ? screens.board(s) : screens.results(s, ui)
}
function screenKey() {
  if (view !== 'game') return view + (form.code || '') + (form.type || '')
  // One step, so a photo that lands while its name is typed never closes the keyboard.
  const step = ui.photo || ui.renaming ? 'edit' : state.mine ? 'sent' : ''
  return gameKey(state) + (state.phase === 'hunt' ? step : '') + ui.board
}
function paintHeader() {
  const html = document.createElement('div')
  html.innerHTML = screens.header(view === 'game' ? state : null, sound.muted)
  morph($('header'), html)
}
let painted
function paint() {
  const key = screenKey()
  const html =
    view === 'game'
      ? gameHtml()
      : view === 'home'
      ? screens.home(saved)
      : view === 'join'
      ? screens.join({ name: saved.name || '', ...form })
      : view === 'entering'
      ? screens.entering(form)
      : screens.setup({ name: saved.name || '', choices, ...form })
  const scene = view !== 'game' ? 'home' : state.phase
  document.body.dataset.scene = scene
  document.body.dataset.timed = scene === 'hunt' || scene === 'vote'
  paintHeader()
  if (key === painted) {
    // A template is inert. Anywhere else, every repaint would fetch the photos again.
    const next = document.createElement('template')
    next.innerHTML = html
    morph(main, next.content)
  } else {
    const had = main.contains(document.activeElement)
    const first = painted === undefined
    painted = key
    main.innerHTML = html
    window.scrollTo(0, 0)
    const field = main.querySelector('.join input, .compose input')
    const title = main.querySelector('h1, h2, h3')
    if (field && !first) field.focus({ preventScroll: true })
    else if (had && title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
  }
  fitAll()
  tick()
}
// The water squeezes big lettering to fit. Long prompts and names get smaller
// instead of spilling out.
let lettering = false
function fitAll() {
  for (const el of document.querySelectorAll('[data-fit]')) {
    const limit = (innerHeight * el.dataset.fit) / 100
    const print = [el.textContent, el.clientWidth, innerHeight, lettering].join()
    if (el.fitted === print && el.style.fontSize) continue
    el.style.overflowWrap = 'normal'
    let low = 24
    let high = Math.min(260, el.clientWidth * 0.62)
    while (high - low > 1) {
      const size = (low + high) / 2
      el.style.fontSize = size + 'px'
      if (el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= limit) low = size
      else high = size
    }
    el.style.fontSize = Math.floor(low) + 'px'
    if (low === 24) el.style.overflowWrap = ''
    el.fitted = print
  }
  // A short name can still be wide, and labels must never touch.
  for (const el of document.querySelectorAll('.soundings b')) {
    el.style.fontSize = ''
    if (el.scrollWidth > el.clientWidth)
      el.style.fontSize = Math.floor((parseFloat(getComputedStyle(el).fontSize) * el.clientWidth) / el.scrollWidth) + 'px'
  }
  pin()
}
addEventListener('resize', fitAll)
// While voting, a slim copy of the prompt takes over once the big one scrolls away.
function pin() {
  const big = $('.prompt.ballot')
  document.body.classList.toggle('pinned', Boolean(big) && big.getBoundingClientRect().bottom < 40)
}
addEventListener('scroll', pin, { passive: true })
if (document.fonts)
  document.fonts.load('900 20px Anybody').then(() => {
    lettering = true
    fitAll()
  }, console.warn)

function show(next, values = {}) {
  view = next
  form = values
  paint()
}
function home(message) {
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
  if (dialog.open) closeDialog()
  if (camera) camera.closeCamera()
  connection()
  show('home')
  play('scene')
  if (message) toast(message, true)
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
const refused = ({ status, data }) => status === 403 && /removed you|solo game/.test(data.error)
const gone = 'That game is over, or the host removed you.'
// A message that has to be read stays on the page. A toast would be gone.
function removed(code, message) {
  if (/removed you from/.test(message)) dismiss(code)
  else forget(code)
  home()
  show('join', { error: message })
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
  counts.start(code)
  const attempt = (joining = { goal: code ? 'join' : body.solo ? 'solo' : 'room', via, at: Date.now(), tries: 0, reason: 'none' })
  track('join_started', attempt)
  show('entering', { code })
  if (code) history.replaceState(null, '', '/?join=' + encodeURIComponent(code))
  // Slow at first. A server that stays silent is out of reach, so say that instead.
  let began = Date.now()
  const report = (error) =>
    show('entering', { code, slow: true, error, dead: !error && Date.now() - began >= 10000 })
  const slow = setInterval(() => {
    if (mine !== entry || view !== 'entering' || form.error) return
    const waited = Date.now() - began
    if ((waited >= 3500 && !form.slow) || (waited >= 10000 && !form.dead)) report()
  }, 500)
  for (let tries = 1; mine === entry; tries++) {
    let reply
    attempt.tries = tries
    try {
      reply = await send({ ...body, attempt: testing ? undefined : counts.pass() }, { timeout: 10000 })
    } catch (error) {
      reply = { status: 0, data: {}, error }
    }
    if (mine !== entry) break
    const { status, data } = reply
    limited = Boolean(reply.limit)
    if (status === 200 && data.phase) {
      clearInterval(slow)
      counts.done(data.code)
      const seconds = (Date.now() - attempt.at) / 1000
      track('join_finished', { ...attempt, seconds })
      if (seconds >= 4) track('request_slow', { kind: 'join', seconds, result: 'ok' })
      joining = null
      accept(data)
      play('join')
      if (!saved.picked) standOut()
      return data
    }
    if (status === 404 && code) {
      clearInterval(slow)
      counts.trouble('refused', 'code')
      counts.stop()
      joinFailed('code')
      forget(code)
      history.replaceState(null, '', '/')
      show('join', { error: `No game with the code ${code}. Check the host’s screen and type it again.` })
      return
    }
    if (status === 400) {
      clearInterval(slow)
      counts.trouble('refused', 'other')
      counts.stop()
      joinFailed('other')
      fallback(data.error)
      return
    }
    // Locked or full can change, so say so and keep the place in line.
    const blocked = status > 400 && status < 500 && status !== 408 && status !== 429
    if (blocked) began = Date.now()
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
      show('join', { error: data.error })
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
    { via, fallback: (error) => show('join', { code, error }) }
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
async function createRoom(type, name) {
  const solo = type === 'solo'
  const typed = form.prompts || ''
  const { prompts, error: promptError } = readPrompts(typed)
  form.error = ''
  form.promptError = promptError
  if (promptError) {
    paint()
    $('.own').open = true
    pointAt($('.own textarea'))
    return
  }
  if (!solo) remember({ name })
  // A reload right after a lost reply finds the room that was already made.
  const last = saved.creating
  const key = last && last.type === type && Date.now() - last.at < 120000 ? last.key : newKey()
  remember({ creating: { key, type, at: Date.now() } })
  const s = await enter(
    { action: 'create', ...choices, ...(prompts.length && { prompts }), name, avatar: saved.avatar, key, ...(testing && { test: true }) },
    { via: 'direct', fallback: (error) => show('setup', { type, error, prompts: typed }) }
  )
  if (!s) return
  track('room_created', { ...choices, solo, own_prompts: prompts.length })
  remember({ creating: null })
  if (solo && state && state.phase === 'lobby') move('start')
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
  endsAt = moved ? ends : Math.min(endsAt, ends)
  if (!before || before.code !== s.code) {
    credentials = { code: s.code, token: s.token }
    remember({
      code: s.solo ? saved.code : s.code,
      token: s.solo ? saved.token : s.token,
      at: Date.now(),
      seats: { ...saved.seats, [s.code]: s.token },
    })
    history.replaceState(null, '', '/?join=' + s.code)
    if (!s.solo) loadLink(s.code)
    if (testing && s.host === s.me)
      import('/test.js').then((m) => m.fill(s.code, () => state && state.code === s.code)).catch(() => {})
  } else if (Date.now() - (saved.at || 0) > 60000) remember({ at: Date.now() })
  if (moved) {
    // While a photo is still being sent, move() knows better whether it landed.
    const late = before && before.phase === 'hunt' && ui.photo && !before.mine && s.phase !== 'hunt' && !moving
    ui = fresh()
    if (before && camera) camera.closeCamera()
    if (before && before.phase !== s.phase && dialog.open) closeDialog()
    if (late) toast('Time ran out before your photo was sent.')
    if (before && before.huntId !== s.huntId && s.phase === 'hunt' && s.round === before.round && !s.tiebreak && before.phase === 'hunt')
      toast('New prompt. The clock restarted.')
    restoreDraft(s)
    if (screens.hasBoard(s)) ui.boardDue = Date.now() + 6000
  }
  teach(s)
  const first = view !== 'game'
  view = 'game'
  state = s
  if (s.phase === 'hunt' && s.round === 1 && moved && !s.tiebreak) saveKeepsakes([])
  if (s.phase === 'results' && moved) keepWinners(s)
  paint()
  if (dialog.open && dialog.dataset.view === 'room') $('#content').innerHTML = screens.room(s, link, canShare)
  if (moved || first) arrive(before)
  else if (s.phase === 'lobby' && s.total > before.total) play('join')
  if (s.live && !socket) connectLive()
  if (!s.live && socket) {
    socket.close()
    socket = null
  }
  if (build === undefined) build = s.build
  // Pick up a new version between rounds. The seat survives a reload.
  if (s.build !== build && s.phase !== 'hunt' && s.phase !== 'vote' && !dialog.open) location.reload()
}
// The lobby shows how to play. Whoever never saw one gets a short version once,
// for the whole of their first hunt.
function teach(s) {
  const here = s.code + ':' + s.round
  if (s.phase === 'hunt') {
    if (!saved.lesson && s.canHunt !== false && !s.tiebreak) remember({ lesson: here })
  } else if (saved.lesson ? saved.lesson !== 'done' : s.phase === 'lobby' && !s.solo) remember({ lesson: 'done' })
  ui.lesson = s.phase === 'hunt' && saved.lesson === here
}
// Every phone moves from the winner to the leaderboard by itself, but never from
// under a finger or an open photo.
function advance() {
  if (view !== 'game' || !ui.boardDue || ui.board || Date.now() < ui.boardDue) return
  if (dialog.open || Date.now() - pressedAt < 1500) return
  actions.board()
  say('Leaderboard')
}
// Sound, announcements and the full-screen shout when a scene begins.
function arrive(before) {
  const s = state
  play('scene')
  countScene(s, before)
  if (s.phase === 'hunt') {
    if (before) play(s.tiebreak ? 'tie' : 'start')
    say(`${s.tiebreak ? 'Sudden death' : 'Round ' + s.round}. ${s.prompt}. ${s.remaining} seconds.`)
  } else if (s.phase === 'vote') {
    if (before) play(s.tiebreak ? 'tie' : 'reveal')
    say(s.tiebreak ? 'It’s a tie. Vote again.' : `Time to vote. ${s.prompt}`)
  } else if (s.phase === 'results') {
    const winners = s.entries.filter((e) => e.winner)
    if (before) play(winners.some((e) => e.mine) ? 'win' : winners.length > 1 ? 'tie' : 'reveal')
    const names = winners.map((e) => e.name).join(' and ')
    say(!names ? 'Nobody won this round.' : s.solo ? `${winners[0].points} metres` : `${names} won the round with ${winners.map((e) => e.object || 'an unnamed object').join(' and ')}`)
  } else if (s.phase === 'end') {
    if (before) play('win')
    say($('main h2').textContent)
  } else say(s.solo ? 'Solo hunt' : `You’re in room ${s.code}`)
  const shout = before && s.tiebreak && (s.phase === 'hunt' ? 'Sudden death' : s.phase === 'vote' ? 'It’s a tie' : '')
  if (shout) {
    $('#stinger').innerHTML = `<b class="display">${shout}</b>`
    setTimeout(() => ($('#stinger').innerHTML = ''), 1700)
  }
}
const hosting = () => state.me === state.host
// How far into the hunt or the vote it is, in seconds.
const spent = () => (state.phase === 'vote' ? state.voteSeconds : state.seconds) - (endsAt - Date.now()) / 1000
function countScene(s, before) {
  const { round, rounds, seconds, solo, judge, prompt, total: players, tiebreak: sudden } = s
  // Coming back after a refresh is not a new hunt.
  if (s.phase === 'hunt' && (before || openedBy !== 'return'))
    track('hunt_started', { round, rounds, seconds, solo, judge, prompt, players, sudden, host: hosting() })
  if (!before || !hosting()) return
  if (s.phase === 'results')
    track('round_finished', { round, rounds, solo, judge, prompt, players, sudden, photos: s.submits, votes: s.votes })
  if (s.phase === 'end') track('game_finished', { rounds, solo, players })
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
}
// After four seconds, say what is happening. Nobody should wait in silence.
function watchMove(kind) {
  const began = Date.now()
  const timer = setTimeout(() => {
    slow = kind
    connection()
    // An open dialog hides the page, so it says it too.
    if (dialog.open) $('#content').insertAdjacentHTML('beforeend', `<p class="slow" role="status">${$('#link').textContent}</p>`)
  }, 4000)
  return (result) => {
    clearTimeout(timer)
    const seconds = (Date.now() - began) / 1000
    if (seconds >= 4) track('request_slow', { kind, seconds, result })
    if (slow !== kind) return
    slow = null
    connection()
    for (const el of document.querySelectorAll('.slow')) el.remove()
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
  // Only a letter prompt with one or two players can't go without a name.
  const needed = state.total < 3 && /^Starts with [A-Z]$/.test(state.prompt)
  if (ui.photo ? needed && !object : object === old) return null
  return { object, huntId: state.huntId, ...(ui.photo && { photo: ui.photo }) }
}
// The room has it now. `stay` leaves the name open, because nobody tapped Save.
function landed(sent, stay) {
  if (!state || state.huntId !== sent.huntId) return
  const typed = ui.objectName.trim()
  const open = state.phase === 'hunt' && (ui.photo || ui.renaming) && (stay || Boolean(typed && typed !== sent.object))
  if (sent.photo && ui.photo === sent.photo) {
    ui.photo = null
    ui.retaken = true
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
  // At zero, a photo that waits for "Use it" counts. Close to zero it counts here too.
  if (camera && endsAt - Date.now() < 30000) camera.usePhoto()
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
const frameOf = (img) => img.closest('.zoom, .frame')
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


// The camera screen offers another way to take the photo when it can't open.
function watchCamera(use) {
  const screen = $('#krl-camera')
  if (!screen) return
  let told = ''
  const look = () => {
    const { stage } = screen.dataset
    if (told || !['live', 'fallback'].includes(stage)) return
    told = stage
    if (stage === 'live') return track('camera_opened', { for: use })
    const able = navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    const reason = !window.isSecureContext ? 'insecure' : able ? 'blocked' : 'unsupported'
    counts.once('camera', reason)
    track('camera_blocked', { for: use, reason })
  }
  look()
  new MutationObserver(look).observe(screen, { attributes: true, attributeFilter: ['data-stage'] })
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
  camera.openCamera({
    title: prompt,
    note: 'Objects, not people.',
    facing: 'environment',
    // Hundreds of phones share the venue's Wi-Fi, so crowds get smaller photos.
    size: crowd ? 560 : 900,
    quality: crowd ? 0.65 : 0.78,
    endsAt,
    onShutter() {
      snapped = true
      play('shutter')
      buzz(15)
      shot()
    },
    onPhoto(photo) {
      if (!state || state.phase !== 'hunt' || state.huntId !== huntId)
        return toast('That prompt is over, so the photo wasn’t used.')
      // Photos from the phone's own camera or library never press this shutter.
      if (!snapped) shot()
      ui.photo = photo
      ui.renaming = false
      ui.objectName = ui.objectName || (state.mine ? state.mine.object : '')
      keepDraft(photo)
      paint()
      if (state.mine) quietSave()
    },
    onClose() {},
  })
  watchCamera('find')
}
async function takeSelfie() {
  try {
    await loadCamera(1)
  } catch {
    counts.once('camera', 'load')
    track('camera_blocked', { for: 'picture', reason: 'load' })
    return toast('The camera didn’t load. Pick a creature, or tap again.', true)
  }
  closeDialog()
  camera.openCamera({
    title: 'Your picture',
    facing: 'user',
    size: 128,
    square: true,
    quality: 0.8,
    onShutter() {
      play('shutter')
      buzz(15)
    },
    onPhoto(photo) {
      remember({ picked: true })
      changePicture(photo)
    },
    onClose() {},
  })
  watchCamera('picture')
}
// Nobody picked these faces, so two players shouldn't be handed the same one.
function standOut() {
  const taken = state.players.filter((p) => p.id !== state.me).map((p) => p.avatar)
  if (state.phase !== 'lobby' || !taken.includes(saved.avatar)) return
  const free = Array.from({ length: 12 }, (_, n) => 'creature:' + n).filter((c) => !taken.includes(c))
  if (free.length) changePicture(free[Math.floor(Math.random() * free.length)])
}
// Joining again with the same seat updates the picture and nothing else.
function changePicture(avatar) {
  remember({ avatar })
  if (dialog.open && dialog.dataset.view === 'picture') closeDialog()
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
      saveKeepsakes([...keepsakes.photos, { id: e.id, src, object: e.object, name: e.name, round: s.round }])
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
  const bar = main.querySelector('.dock')
  const bottom = Math.min(seen.offsetTop + seen.height, bar ? bar.getBoundingClientRect().top : Infinity)
  const box = faulty.closest('.field').getBoundingClientRect()
  if (box.top < seen.offsetTop + 8 || box.bottom > bottom - 8) window.scrollBy(0, box.top - seen.offsetTop - 12)
}
if (window.visualViewport) {
  // With the keyboard open, messages pinned to the top could sit out of sight.
  const follow = () => document.documentElement.style.setProperty('--seen', visualViewport.offsetTop + 'px')
  visualViewport.addEventListener('scroll', follow)
  visualViewport.addEventListener('resize', () => (follow(), reveal()))
}

const actions = {
  help: () => modal(screens.help(state)),
  home: () => home(),
  return: () => enterRoom(saved.code, saved.name, 'return'),
  solo: () => show('setup', { type: 'solo' }),
  create: () => show('setup', { type: 'create' }),
  join: () => show('join'),
  pick(b) {
    const { key, value } = b.dataset
    choices[key] = Number(value) || value
    paint()
  },
  sound() {
    sound.muted = !sound.muted
    paintHeader()
    toast(sound.muted ? 'Sound off' : 'Sound on')
    track('settings_changed', { setting: 'mute', on: Boolean(sound.muted) })
  },
  settings: () => modal(settingsHtml(), 'settings'),
  toggle(b) {
    const { key } = b.dataset
    const on = b.getAttribute('aria-checked') !== 'true'
    const settings = { ...recall().settings, [key]: on }
    remember({ settings })
    // Turning a sound on while the speaker is off means they want to hear it.
    if (on && audible.includes(key) && sound.muted) {
      sound.muted = false
      paintHeader()
    }
    if (key === 'stats' && stats) stats.allow(on, phoneType())
    track('settings_changed', { setting: key, on })
    if (key === 'music') play('scene')
    if (key === 'effects') play('tap')
    if (key === 'vibration') buzz(30)
    tick()
    const next = document.createElement('template')
    next.innerHTML = settingsHtml()
    morph($('#content'), next.content)
  },
  room: () => modal(screens.room(state, link, canShare), 'room'),
  picture: () => modal(screens.faces(saved.avatar), 'picture'),
  avatar(b) {
    remember({ picked: true })
    changePicture(b.dataset.value)
  },
  selfie: takeSelfie,
  camera: takePhoto,
  rename() {
    ui.renaming = true
    ui.retaken = false
    ui.objectName = ui.before = state.mine.object
    paint()
  },
  async keep() {
    clearTimeout(saveTimer)
    const { before } = ui
    const { huntId } = state
    ui.renaming = false
    ui.objectName = before
    paint()
    // Part of the new name may be in the room already.
    await idle()
    if (state && state.phase === 'hunt' && state.huntId === huntId && !ui.renaming && state.mine.object !== before)
      move('submit', { object: before, huntId }, true)
  },
  swap: () => modal(screens.confirmSwap()),
  async skip() {
    closeDialog()
    const swapped = { prompt: state.prompt, seconds: spent() }
    if (await move('skip')) track('prompt_swapped', swapped)
  },
  leave: () => (state.solo || state.phase === 'end' ? leave() : modal(screens.confirmLeave())),
  exit: leave,
  stay: closeDialog,
  board() {
    ui.board = true
    paint()
    // Counted from when the board shows, because a slow phone draws late.
    ui.boardAt = Date.now()
    play('reveal')
  },
  more: () =>
    $('.ranking').scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }),
  unboard() {
    ui.board = false
    ui.boardDue = 0
    paint()
  },
  zoom(b) {
    const { target } = b.dataset
    const found = target === 'mine' ? state.mine && { ...state.mine, mine: true } : state.entries.find((e) => e.id === target)
    if (found) modal(screens.zoomed(state, found))
  },
  async vote(b) {
    const { target } = b.dataset
    const inDialog = dialog.open
    const voted = { seconds: spent(), sudden: state.tiebreak }
    const s = await act(b, 'Voting', 'vote', { target })
    if (!s) return
    track('vote_cast', voted)
    play('vote')
    if (state.phase === 'vote') ui.votedFor = target
    if (inDialog && dialog.open) closeDialog()
    paint()
  },
  start: (b) => act(b, 'Starting', 'start'),
  async next(b) {
    // A tap meant for "Leaderboard" must not start the next round.
    if (Date.now() - ui.boardAt < 700) return
    const { phase, round, total, solo } = state
    const s = await act(b, 'Loading', 'next', { from: phase + round })
    if (s && phase === 'end') track('play_again', { players: total, solo })
  },
  async save(b) {
    const { src, name } = b.dataset
    try {
      await loadCamera(1)
      const result = await camera.savePhoto(src, name)
      if (result === 'saved') toast('Photo saved.')
      if (result === 'failed') toast('Couldn’t save it. Press and hold the photo instead.', true)
    } catch {
      toast('Couldn’t save it. Press and hold the photo instead.', true)
    }
  },
  kick(b) {
    const { target } = b.dataset
    const player = state.players.find((p) => p.id === target)
    modal(screens.confirmKick(player && player.name, target))
  },
  remove(b) {
    closeDialog()
    move('remove', { target: b.dataset.target })
  },
  lock: (b) => act(b, 'Saving', 'lock', { locked: !state.locked }),
  async share() {
    try {
      await navigator.share({
        title: 'KrillionIRL',
        text: `Join my KrillionIRL game. Room code: ${state.code}`,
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
      modal(`<label>Invite link<input readonly value="${screens.escape(link.url)}"></label>`)
      $('#content input').select()
    }
  },
  dismiss: () => ($('#warning').innerHTML = ''),
}
const audible = ['effects', 'music']
const settingsHtml = () => {
  const on = (key) => setting(key) && !(sound.muted && audible.includes(key))
  return screens.settings({
    on,
    muted: sound.muted,
    vibrates: Boolean(navigator.vibrate),
    private: Boolean(stats && stats.blocked),
  })
}
document.addEventListener('pointerdown', () => (pressedAt = Date.now()))
document.addEventListener('click', (event) => {
  const lost = event.target.closest('[data-load=lost]')
  if (lost) return retryPhoto(lost)
  const b = event.target.closest('[data-do]')
  if (!b) return
  if (!['vote', 'start', 'skip', 'sound'].includes(b.dataset.do)) play('tap')
  actions[b.dataset.do](b)
})
document.addEventListener('input', ({ target }) => {
  if (target.id === 'object') {
    ui.objectName = target.value
    keepDraft()
    if (state && state.mine) saveSoon(endsAt - Date.now() < 1500 ? 250 : 1000)
    if (ui.nameError) {
      ui.nameError = ''
      paint()
    }
  }
  if (target.name === 'code') target.value = target.value.replace(/\D/g, '').slice(0, 4)
  if (target.name === 'name' || target.name === 'prompts') form[target.name] = target.value
})
async function submitFind(b, timeUp) {
  if (!ui.objectName.trim() && !timeUp) {
    ui.nameError = 'Type what it is, then send.'
    play('error')
    paint()
    return pointAt($('#object'))
  }
  const began = Date.now()
  const { huntId } = state
  const replaced = Boolean(state.mine)
  const { shots } = ui
  let sent = { object: ui.objectName.trim(), huntId }
  const s = await act(b, 'Sending', 'submit', () => {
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
main.addEventListener('submit', (event) => {
  event.preventDefault()
  const { type } = event.target.dataset
  if (type === 'find') return submitFind(event.target.querySelector('.primary'))
  const field = event.target.querySelector('input')
  const value = field ? field.value.trim() : ''
  const again = (error) => {
    form.error = error
    paint()
    pointAt(field)
  }
  if (type === 'code') {
    if (!/^\d{3,4}$/.test(value)) return again('The code is three or four numbers. It’s on the host’s screen.')
    return saved.name ? enterRoom(value, saved.name, 'code') : show('join', { code: value })
  }
  if (type !== 'solo' && !value) return again('Type a nickname first. Anything works.')
  return type === 'join' ? enterRoom(form.code, value, form.code === invited ? openedBy : 'code') : createRoom(type, value)
})

/* ---- Time */

function warn(text, at) {
  if (ui.warned[at]) return
  ui.warned[at] = true
  $('#warning').innerHTML = `<p class="${at <= 10 ? 'last' : ''}"><b class="display">${text}</b><button type="button" class="icon" data-do="dismiss" aria-label="Dismiss">✕</button></p>`
  say(text)
  play('hurry')
}
/* At zero the clock bursts. It is drawn beside the page, takes no taps, and stops
   short of every button, so it can't get in the way. */
const calm = matchMedia('(prefers-reduced-motion: reduce)')
function burst() {
  if (ui.burst || !setting('burst')) return
  ui.burst = true
  if (document.hidden) return
  play('burst')
  buzz([35, 40, 140])
  const box = $(document.body.classList.contains('pinned') ? '.pin .clock' : '#clock').getBoundingClientRect()
  if (calm.matches || !box.height || box.bottom < 0 || box.top > innerHeight) return
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const gaps = Array.from(main.querySelectorAll('.primary, .pink, input'), (el) => {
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
let fuse
function tick() {
  const clock = $('#clock')
  const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
  const timed = Boolean(clock)
  const hunting = timed && state.phase === 'hunt'
  const busy = timed && (hunting ? state.canHunt !== false && !(state.mine && !ui.photo && !ui.renaming) : state.canVote !== false && !me().voted)
  document.body.classList.toggle('urgent', timed && left <= 10)
  document.body.classList.toggle('spent', timed && !left && ui.burst)
  if (!timed || !busy || left > 30 || !left || (left < 20 && left > 10)) $('#warning').innerHTML = ''
  if (!timed) return
  const total = hunting ? state.seconds : state.voteSeconds
  document.body.style.setProperty('--sunk', Math.min(1, Math.max(0, 1 - (endsAt - Date.now()) / 1000 / total)).toFixed(4))
  const text = left > 99 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : String(left)
  for (const el of document.querySelectorAll('#clock, .clock')) if (el.textContent !== text) el.textContent = text
  if (busy && hunting && left <= 30 && left > 20 && total > 45) warn('30 seconds left', 30)
  if (busy && left <= 10 && left) {
    warn('10 seconds left', 10)
    if (left !== lastSecond) play('tick')
  }
  if (left) ui.ticking = true
  if (left === 1 && lastSecond !== 1) {
    clearTimeout(fuse)
    fuse = setTimeout(tick, endsAt - Date.now() + 4)
  }
  lastSecond = left
  if (sound.urgency) sound.urgency(left < 30 ? 1 - left / 30 : 0)
  if (left) return
  // Out of time: send what there is rather than lose it, even without a name. This
  // goes first, and the burst only after the request is on its way.
  const extra = hunting && !ui.autoSent && !(moving && !moving.quiet) && unsent()
  if (extra) {
    ui.autoSent = true
    track('auto_sent', { when: 'zero', named: Boolean(extra.object), photo: Boolean(extra.photo) })
    submitFind(main.querySelector('.compose .primary'), true)
  } else if (hunting && ui.renaming && !ui.autoSent && !moving && Date.now() - endsAt > 2500) {
    // The room waits four seconds for late letters. After that, typing changes nothing.
    ui.autoSent = true
    ui.renaming = false
    paint()
  }
  if (ui.ticking && !ui.burst && Date.now() - endsAt < 1500) {
    burst()
    document.body.classList.toggle('spent', ui.burst)
  }
}
function pollDelay() {
  const timed = state && ['hunt', 'vote'].includes(state.phase)
  const late = Date.now() - endsAt
  if (limited) return 30000
  // The socket brings every change and checks itself. Ask only when a deadline
  // passes quietly, because requests are limited and messages hardly are.
  if (socket && socket.open) return timed && late > 5500 ? 3000 : Infinity
  if (!state || failures) return 2500
  if (timed && late >= 0) return 900
  if (state.solo) return 20000
  if (state.phase === 'hunt') return state.crowd ? 8000 : state.mine ? 1500 : 3000
  if (state.phase === 'vote') return state.crowd ? 6000 : 1500
  return state.crowd ? 3000 : 2200
}
setInterval(() => {
  tick()
  advance()
  if (credentials && !document.hidden && Date.now() - polledAt > pollDelay()) refresh()
}, 250)
const back = () => {
  wake()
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
if (invited && (saved.name || (saved.seats || {})[invited])) enterRoom(invited, saved.name || 'Player', openedBy)
else if (invited) show('join', { code: invited })
else show('home')
