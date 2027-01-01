import { beacon, counter, limitEnds, listen, newKey, reasonFor, send } from '/net.js'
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
// krillionirl.com/?test fills your room with pretend players, see test.js.
const testing = new URLSearchParams(location.search).has('test')
const invited = (new URLSearchParams(location.search).get('join') || '').trim().toUpperCase()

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
let moving = null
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

const fresh = () => ({ photo: null, objectName: '', renaming: false, board: false, votedFor: null, warned: {}, autoSent: false, lesson: false, boardDue: 0, boardAt: 0, nameError: '' })
ui = fresh()

const canShare = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches
const say = (text) => ($('#live').textContent = text)
const me = () => state.players.find((p) => p.id === state.me)
const play = (name) => {
  try {
    // One phone plays the music. A room full of them would only be noise.
    if (name === 'scene') {
      const scene = state && { end: 'results' }[state.phase] || (state && state.phase)
      sound.musicOn = Boolean(state) && state.me === state.host
      sound.music(scene || null)
    } else sound.play(name)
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
  const step = ui.photo ? 'photo' : ui.renaming ? 'name' : state.mine ? 'sent' : ''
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

async function enter(body, { fallback }) {
  const mine = ++entry
  const { code } = body
  counts.start(code)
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
      accept(data)
      play('join')
      if (!saved.picked) standOut()
      return data
    }
    if (status === 404 && code) {
      clearInterval(slow)
      counts.trouble('refused', 'code')
      counts.stop()
      forget(code)
      history.replaceState(null, '', '/')
      show('join', { error: `No game with the code ${code}. Check the host’s screen and type it again.` })
      return
    }
    if (status === 400) {
      clearInterval(slow)
      counts.trouble('refused', 'other')
      counts.stop()
      fallback(data.error)
      return
    }
    // Locked or full can change, so say so and keep the place in line.
    const blocked = status > 400 && status < 500 && status !== 408 && status !== 429
    if (blocked) began = Date.now()
    if (blocked) counts.trouble('refused', /unlock/.test(data.error) ? 'locked' : /full/.test(data.error) ? 'full' : /removed/.test(data.error) ? 'removed' : 'other')
    else counts.trouble('failed', reasonFor(reply))
    if (refused(reply)) {
      clearInterval(slow)
      counts.stop()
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
const enterRoom = (code, name) => {
  remember({ name })
  return enter(
    { action: 'join', code, name, avatar: saved.avatar, key: seatFor(code) },
    { fallback: (error) => show('join', { code, error }) }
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
    { action: 'create', ...choices, ...(prompts.length && { prompts }), name, avatar: saved.avatar, solo, key, ...(testing && { test: true }) },
    { fallback: (error) => show('setup', { type, error, prompts: typed }) }
  )
  if (!s) return
  remember({ creating: null })
  if (solo && state && state.phase === 'lobby') move('start')
}

/* ---- Snapshots */

function accept(s) {
  const { version } = state || {}
  if (state && state.code === s.code && s.version < version) return
  const moved = !state || gameKey(state) !== gameKey(s)
  const before = state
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
  $('#link').textContent = !lost
    ? ''
    : limited
    ? limitText(true)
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
// A move keeps trying until the room answers or the moment for it has passed.
async function move(action, extra = {}) {
  if (moving && action !== 'leave') return
  const seat = credentials
  const moment = state && gameKey(state)
  const current = (moving = {})
  order = Math.max(Date.now(), order + 1, ((state && state.order) || 0) + 1)
  const body = { action, ...seat, order, ...extra }
  let why = ''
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
        connected()
        // The answer to your own tap shows at once.
        if (data.phase) accept(data)
        return data
      }
      if (refused(reply)) return void removed(seat.code, data.error)
      if (status === 404) return void removed(seat.code, gone)
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        if (extra.photo) counts.add('photo', status === 410 ? 'late' : 'other')
        toast(data.error || 'That didn’t work. Try once more.', true)
        refresh()
        return
      }
      if (action === 'leave') return {}
      failures = Math.max(2, failures + 1)
      limited = reply.limit
      why = reasonFor(reply)
      connection()
      await pause((limited ? 30000 : Math.min(4000, 800 * tries)) + Math.random() * 400)
      if (seat !== credentials) return
      if (gameKey(state) !== moment) {
        if (extra.photo && ['vote', 'results'].includes(state.phase) && !me().submitted) counts.add('photo', why)
        if (extra.photo && !state.crowd && !state.entries.some((e) => e.mine)) toast('Time ran out before your photo was sent.')
        return
      }
    }
  } finally {
    if (moving === current) moving = null
  }
}
// Shows progress on the tapped button, then puts its label back.
async function act(b, label, ...args) {
  if (moving) return
  const before = b.innerHTML
  b.textContent = label
  b.setAttribute('aria-busy', 'true')
  const s = await move(...args)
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
function watchCamera() {
  const screen = $('#krl-camera')
  if (!screen) return
  const look = () => {
    if (screen.dataset.stage !== 'fallback') return
    const able = navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    counts.once('camera', !window.isSecureContext ? 'insecure' : able ? 'blocked' : 'unsupported')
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
    return toast('The camera didn’t load. Check your signal and tap again.', true)
  }
  if (!state || state.huntId !== huntId) return
  camera.openCamera({
    title: prompt,
    note: 'Objects, not people.',
    facing: 'environment',
    // Hundreds of phones share the venue's Wi-Fi, so crowds get smaller photos.
    size: crowd ? 560 : 900,
    quality: crowd ? 0.65 : 0.78,
    endsAt,
    onShutter: () => play('shutter'),
    onPhoto(photo) {
      if (!state || state.phase !== 'hunt' || state.huntId !== huntId)
        return toast('That prompt is over, so the photo wasn’t used.')
      ui.photo = photo
      ui.renaming = false
      ui.objectName = ui.objectName || (state.mine ? state.mine.object : '')
      keepDraft(photo)
      paint()
    },
    onClose() {},
  })
  watchCamera()
}
async function takeSelfie() {
  try {
    await loadCamera(1)
  } catch {
    counts.once('camera', 'load')
    return toast('The camera didn’t load. Pick a creature, or tap again.', true)
  }
  closeDialog()
  camera.openCamera({
    title: 'Your picture',
    facing: 'user',
    size: 128,
    square: true,
    quality: 0.8,
    onShutter: () => play('shutter'),
    onPhoto(photo) {
      remember({ picked: true })
      changePicture(photo)
    },
    onClose() {},
  })
  watchCamera()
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
  link = { code, url: url.href, svg: '' }
  try {
    if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      const { host } = await (await fetch('/invite-host')).json()
      if (host) url.hostname = host
    }
  } catch {}
  try {
    const { renderSVG } = await import('/qr.js')
    if (link.code !== code) return
    link = { code, url: url.href, svg: renderSVG(url.href, { ecc: 'M', border: 2 }) }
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
  return: () => enterRoom(saved.code, saved.name),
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
    ui.objectName = state.mine.object
    paint()
  },
  keep() {
    ui.photo = null
    dropDraft()
    ui.renaming = false
    paint()
  },
  swap: () => modal(screens.confirmSwap()),
  skip(b) {
    closeDialog()
    move('skip')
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
    const s = await act(b, 'Voting', 'vote', { target })
    if (!s) return
    play('vote')
    if (state.phase === 'vote') ui.votedFor = target
    if (inDialog && dialog.open) closeDialog()
    paint()
  },
  start: (b) => act(b, 'Starting', 'start'),
  next(b) {
    // A tap meant for "Leaderboard" must not start the next round.
    if (Date.now() - ui.boardAt < 700) return
    return act(b, 'Loading', 'next', { from: state.phase + state.round })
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
    if (ui.nameError) {
      ui.nameError = ''
      paint()
    }
  }
  if (target.name === 'code') target.value = target.value.replace(/\D/g, '').slice(0, 4)
  if (target.name === 'name' || target.name === 'prompts') form[target.name] = target.value
})
function submitFind(b, timeUp) {
  const object = ui.objectName.trim() || (timeUp && state.mine ? state.mine.object : '')
  if (!object && !timeUp) {
    ui.nameError = 'Type what it is, then send.'
    play('error')
    paint()
    return pointAt($('#object'))
  }
  const extra = { object, huntId: state.huntId }
  if (ui.photo) extra.photo = ui.photo
  const sent = ui.photo
  return act(b, 'Sending', 'submit', extra).then((s) => {
    if (!s || !state || state.huntId !== extra.huntId) return
    if (ui.photo === sent) {
      ui.photo = null
      dropDraft()
    }
    ui.renaming = false
    play('sent')
    paint()
  })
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
    return saved.name ? enterRoom(value, saved.name) : show('join', { code: value })
  }
  if (type !== 'solo' && !value) return again('Type a nickname first. Anything works.')
  return type === 'join' ? enterRoom(form.code, value) : createRoom(type, value)
})

/* ---- Time */

function warn(text, at) {
  if (ui.warned[at]) return
  ui.warned[at] = true
  $('#warning').innerHTML = `<p class="${at <= 10 ? 'last' : ''}"><b class="display">${text}</b><button type="button" class="icon" data-do="dismiss" aria-label="Dismiss">✕</button></p>`
  say(text)
  play('hurry')
}
let lastSecond
function tick() {
  const clock = $('#clock')
  const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
  const timed = Boolean(clock)
  const hunting = timed && state.phase === 'hunt'
  const busy = timed && (hunting ? state.canHunt !== false && !(state.mine && !ui.photo && !ui.renaming) : state.canVote !== false && !me().voted)
  document.body.classList.toggle('urgent', timed && left <= 10)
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
  lastSecond = left
  if (sound.urgency) sound.urgency(left < 30 ? 1 - left / 30 : 0)
  // Out of time: send what there is rather than lose it, even without a name.
  // Only a letter prompt with one or two players can't go without one.
  if (left || !hunting || ui.autoSent || moving) return
  const named = Boolean(ui.objectName.trim() || (state.mine && state.mine.object))
  const letter = state.total < 3 && /^Starts with [A-Z]$/.test(state.prompt)
  if (ui.photo ? named || !letter : ui.renaming && ui.objectName.trim()) {
    ui.autoSent = true
    submitFind(main.querySelector('.compose .primary'), true)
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
  counts.wake()
  if (!document.hidden) refresh()
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return back()
  counts.leaving()
  // The phone's own camera hides the page too. That isn't leaving.
  if (credentials && !(camera && camera.isPicking())) beacon({ action: 'away', ...credentials })
})
addEventListener('pageshow', back)
addEventListener('pagehide', counts.leaving)
addEventListener('online', back)
addEventListener('offline', () => {
  failures = Math.max(failures, 2)
  connection()
})

/* ---- Begin. A link with a code goes straight in when this phone knows a name. */

if (invited && (saved.name || (saved.seats || {})[invited])) enterRoom(invited, saved.name || 'Player')
else if (invited) show('join', { code: invited })
else show('home')
