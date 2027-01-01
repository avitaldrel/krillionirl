// One file lost on a bad connection would leave the page on "Loading" for good.
// Load it again, a little later each time. `name` outlives a reload even when
// storage is blocked.
addEventListener('load', () => {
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
