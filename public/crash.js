// What breaks on this phone, and which kind of phone it is. Totals are at /health.
//
// boot.js loads this, apart from the game, so it still works when the game doesn't.
// Two things are noticed:
//   A crash: the page closed by itself. While somebody looks at the page it leaves
//   a note every few seconds, and takes it back when they leave. A note that stays
//   behind without news is a page that died. Nobody can tell until the next visit.
//   An error: our own code failed. Only its type, file and line are sent, because
//   the message could hold something a player typed.
import { newKey, phoneType, robot } from './net.js'

const STORE = 'krillionirl-crashes'
const BEAT = 5000
const SILENCE = 4 * BEAT
const WEEK = 7 * 86400000
const games = ['lobby', 'hunt', 'vote', 'results', 'end']

/* ---- The phone */

// Model names everybody with that phone shares. Anything unusual stays "Android".
export function known(model = '') {
  const pixel = /^Pixel \d{1,2}[a-z]?(?: Pro)?(?: XL| Fold)?$/.exec(model)
  const samsung = /^SM-[A-Z]\d{3}/.exec(model)
  return pixel ? pixel[0] : samsung ? samsung[0] : /^moto/i.test(model) ? 'Motorola' : 'Android'
}
export function describe(nav = {}, screen = {}) {
  const ua = nav.userAgent || ''
  const type = phoneType(nav)
  const version = (pattern) => Number((pattern.exec(ua) || [])[1]) || 0
  const numbered = (name, n) => (n ? name + ' ' + n : name)
  const sides = [screen.width, screen.height].map(Math.round).sort((a, b) => a - b)
  let model = 'Computer'
  let os = /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other'
  if (type.startsWith('iphone')) {
    model = /iPhone|iPod/.test(ua) ? 'iPhone ' + sides.join('x') : 'iPad'
    // Since 26 Safari gives an old system version, and the real one as its own.
    const own = version(/Version\/(\d+)/)
    os = numbered('iOS', Math.max(version(/ OS (\d+)_/), own))
  } else if (type.startsWith('android')) {
    model = known((/Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua) || [])[1])
    os = numbered('Android', version(/Android (\d+)/))
  }
  const names = [
    ['Samsung', /SamsungBrowser\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
    ['Opera', /OPR\/(\d+)/], ['Chrome', /(?:CriOS|Chrome)\/(\d+)/], ['Safari', /Version\/(\d+).* Safari\//],
  ]
  const found = names.find(([, pattern]) => pattern.test(ua))
  const browser = type.endsWith('in-app') ? 'In-app' : found ? found[0] + ' ' + version(found[1]) : 'Other'
  return { model, os, browser }
}
export const device = describe(globalThis.navigator, globalThis.screen)

// Chrome on Android calls every phone "K" unless it is asked directly.
async function ask() {
  const more = await navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion'])
  if (!device.os.startsWith('Android')) return
  if (more.model) device.model = known(more.model)
  const version = parseInt(more.platformVersion, 10)
  if (version) device.os = 'Android ' + version
}

/* ---- Errors */

const types = ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError']
// Where our own code failed. Apps and extensions put their code in the page too,
// and what breaks there is not ours.
export function placeOf({ name, stack = '' } = {}, file = '', line = 0, origin = globalThis.location?.origin) {
  const own = (text) => {
    const at = text.indexOf(origin + '/')
    return at < 0 ? null : /^([a-z]+\.js)(?:\?\w+)?:(\d+)/.exec(text.slice(at + origin.length + 1))
  }
  const found = String(stack).split('\n').map(own).find(Boolean) || own(file + ':' + line)
  return found ? `${types.includes(name) ? name : 'Error'} ${found[1]}:${found[2]}` : null
}

/* ---- Noticing and telling */

function start() {
  const tab = newKey()
  const seen = new Set()
  let sending = false
  const read = () => {
    try {
      return { open: {}, list: [], ...JSON.parse(localStorage.getItem(STORE)) }
    } catch {
      return { open: {}, list: [] }
    }
  }
  // Another tab may write too, so every change starts from what is stored now.
  const change = (work) => {
    const all = read()
    work(all)
    try {
      localStorage.setItem(STORE, JSON.stringify(all))
    } catch {}
  }
  // app.js marks games that are only a test.
  const ignored = () => robot || new URLSearchParams(location.search).has('test') || 'test' in document.documentElement.dataset

  const scene = () => document.body.dataset.scene || 'loading'
  const inGame = () => games.includes(scene())
  const screen = () => (document.getElementById('krl-camera') ? 'camera' : document.querySelector('.boot') ? 'loading' : scene())
  // The number this phone got into the room with. A second crash in the same game
  // then changes nothing.
  const seat = () => {
    try {
      return JSON.parse(localStorage.getItem('krillionirl-counts')).seat || null
    } catch {
      return null
    }
  }

  function beat() {
    if (document.hidden) return
    change(({ open }) => {
      if (ignored()) delete open[tab]
      else open[tab] = { at: Date.now(), place: screen(), seat: inGame() ? seat() : null }
    })
  }
  const leave = () => change(({ open }) => delete open[tab])

  const report = (items) => ({
    phone: phoneType(), device,
    crashes: items.map(({ id, kind, place, at }) => ({ id, kind, place, ago: Math.min(WEEK, Math.max(0, Date.now() - at)) })),
  })
  function add(item) {
    change((all) => (all.list = [...all.list, item].filter(({ at }) => Date.now() - at < WEEK).slice(-20)))
    dispatchEvent(new CustomEvent('krl-trouble', { detail: { kind: item.kind, place: item.place } }))
    setTimeout(send, 2000)
  }
  async function send() {
    const { list } = read()
    if (sending || !list.length) return
    sending = true
    try {
      const { status } = await fetch('/count', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report(list)),
      })
      // A clear no will not become a yes. Anything else waits for the next visit.
      if (status === 200 || (status >= 400 && status < 500 && status !== 408 && status !== 429))
        change((all) => (all.list = all.list.filter(({ id }) => !list.some((sent) => sent.id === id))))
    } catch {}
    sending = false
  }

  function fault(event) {
    try {
      const error = event.reason || event.error || {}
      const place = ignored() ? null : placeOf(error, event.filename, event.lineno)
      if (!place || seen.has(place) || seen.size >= 10) return
      seen.add(place)
      add({ id: newKey(), kind: 'error', place, at: Date.now() })
    } catch {}
  }
  // What failed before this was loaded, see boot.js.
  const early = window.krlFaults || []
  for (const event of early) fault(event)
  early.length = 0
  early.push = fault

  // Another open window is still writing. A page that died is not.
  const before = read().open
  setTimeout(() => {
    const { open } = read()
    for (const [id, note] of Object.entries(before)) {
      if (id === tab || open[id]?.at !== note.at) continue
      change((all) => delete all.open[id])
      if (Date.now() - note.at > WEEK) continue
      const kind = games.includes(note.place) || (note.place === 'camera' && note.seat) ? 'crashed' : 'early'
      add({ id: note.seat || newKey(), kind, place: note.place, at: note.at })
    }
  }, SILENCE)

  beat()
  setInterval(beat, BEAT)
  // The screen it was on matters most, so note a new one at once.
  new MutationObserver(beat).observe(document.body, { attributes: true, attributeFilter: ['data-scene'], childList: true })
  document.addEventListener('visibilitychange', () => (document.hidden ? leave() : beat()))
  addEventListener('pagehide', leave)
  addEventListener('pageshow', beat)
  setTimeout(send, 5000)
  if (navigator.userAgentData?.getHighEntropyValues) ask().catch(() => {})
}
if (typeof document !== 'undefined') start()
