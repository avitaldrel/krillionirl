// One file lost on a bad connection would leave the page on "Loading" for good, or
// without its styles.

// What breaks before crash.js is ready waits for it here.
const faults = (window.krlFaults = [])
addEventListener('error', (event) => faults.push(event))
addEventListener('unhandledrejection', (event) => faults.push(event))
import('/crash.js').catch(() => {})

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
addEventListener('load', () => {
  restyle()
  const tries = Number(/^boot(\d)$/.exec(name)?.[1] ?? 0)
  setTimeout(() => {
    if (!document.querySelector('.boot')) return void (name = '')
    // net.js counts this once the game loads.
    try {
      localStorage.setItem('krillionirl-boot', Date.now())
    } catch {}
    if (tries >= 6) return
    name = 'boot' + (tries + 1)
    location.reload()
  }, 1500 * (tries + 1))
})
