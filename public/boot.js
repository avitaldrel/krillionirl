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
  if (document.readyState !== 'loading' && !document.querySelector('.boot')) return void (name = '')
  // net.js counts this once the game loads. Without an invitation nobody was kept
  // out of a room, so that must not count as somebody who could not join.
  try {
    if (new URLSearchParams(location.search).get('join')) localStorage.setItem('krillionirl-boot', Date.now())
  } catch {}
  if (tries >= 6) {
    // The invitation never opened. The home screen is the last thing left to try.
    name = ''
    if (location.search) location.replace('/')
    return
  }
  name = 'boot' + (tries + 1)
  location.reload()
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
