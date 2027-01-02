// One file lost on a bad connection would leave the page on "Loading" for good, or
// without its styles.

// What breaks before crash.js is ready waits for it here.
const faults = (window.krlFaults = [])
addEventListener('error', (event) => faults.push(event))
addEventListener('unhandledrejection', (event) => faults.push(event))
// It needs the page's body, which comes after this script.
document.addEventListener('readystatechange', () => import('/crash.js').catch(() => {}), { once: true })

// Lost styles are fetched again on their own, so a half-typed name stays put.
function restyle(tries = 1) {
  if (getComputedStyle(document.documentElement).getPropertyValue('--bg') || tries > 8) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = '/style.css?again=' + tries
  // The game sizes its headlines again when the window changes.
  link.onload = () => dispatchEvent(new Event('resize'))
  link.onerror = () => {
    link.remove()
    setTimeout(restyle, 500 * tries, tries + 1)
  }
  document.head.append(link)
}

// Lost scripts need the whole page again, a little later each time. `name` outlives
// a reload even when storage is blocked.
const tries = Number(/^boot(\d)$/.exec(name)?.[1] ?? 0)
let checked = false
function check() {
  if (checked) return
  checked = true
  again(tries)
}
const loaded = () => document.readyState !== 'loading' && !document.querySelector('.boot')
// Without a connection, reloading would trade this page for the browser's own error, and
// Safari never leaves that by itself. So leave only once the page can be had again. An
// answer that hangs is fine: then this page stays up while the next one is on its way.
const reachable = () => new Promise((yes, no) => {
  setTimeout(yes, 5000)
  fetch(location.href, { cache: 'no-store' }).then((r) => (r.ok ? yes() : no()), no)
})
function again(tries) {
  if (loaded()) return void (name = '')
  // net.js counts this once the game loads. Without an invitation nobody was kept
  // out of a room, so that must not count as somebody who could not join.
  const note = invited ? remember() : null
  const box = document.querySelector('.boot')
  if (tries >= 6 && box) return giveUp(box, note)
  name = 'boot' + Math.min(6, tries + 1)
  reachable().then(
    // It may have loaded after all in the meantime.
    () => (loaded() ? (name = '') : location.reload()),
    () => setTimeout(() => again(tries + 1), 1500 * (tries + 1)))
}

const query = new URLSearchParams(location.search)
const invited = query.get('join')
// The id stays the same until the game loads, so one person is counted once.
function remember() {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  let id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
  try {
    id = (localStorage.getItem('krillionirl-boot') || '').split(' ')[1] || id
    localStorage.setItem('krillionirl-boot', Date.now() + ' ' + id)
  } catch {}
  return id
}

// The home page needs the same files, so going there would only lose the invitation.
function giveUp(box, id) {
  name = ''
  const link = (text, href) => Object.assign(document.createElement('a'), { textContent: text, href })
  box.setAttribute('role', 'alert')
  // replaceChildren would leave out Chrome before 86.
  box.textContent = ''
  box.append('The game didn’t download. Check your signal, then ', link('try again', location.href), '.')
  if (invited) box.append(' Or ', link('start from the home page', '/'), ' and type the room code, ' + invited.replace(/\W/g, '').slice(0, 5) + '.')
  addEventListener('online', () => reachable().then(() => location.reload(), () => {}))
  // The game may never load here, and then nothing else would tell /health.
  const test = query.has('test') || location.hostname === 'test.krillionirl.com' ||
    (navigator.webdriver && location.hostname === 'krillionirl.com')
  if (!id || test) return
  const ua = navigator.userAgent
  const rough = (/Android/.test(ua) ? 'android' : /iPhone|iPad/.test(ua) ? 'iphone' : 'other') + '-other'
  import('/net.js').then((net) => net.phoneType(), () => rough).then((phone) =>
    fetch('/count', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, list: [{ id, step: 1, kind: 'failed', reason: 'load', ago: 0 }] }),
    })).catch(() => {})
}
addEventListener('load', () => {
  restyle()
  setTimeout(check, 1500 * (tries + 1))
})
// A file that hangs, neither arriving nor failing, holds back `load` for minutes.
// While it is the stylesheet, the phone draws nothing at all, so that one goes first.
setTimeout(() => {
  const link = document.querySelector('link[rel=stylesheet]')
  if (!link || link.sheet) return
  link.remove()
  restyle()
}, 6000)
setTimeout(check, 12000 + 4000 * tries)
