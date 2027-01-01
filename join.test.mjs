// The ways into a room that break before the game has loaded.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { linkedRoom } from './public/net.js'

// boot.js on a page that never gets past "Loading", with a clock that is turned by hand.
function boot({ search = '', name = '', stuck = true, readyState = 'complete', sheet = {} } = {}) {
  const link = { sheet, remove: () => page.removed++ }
  const page = { removed: 0, added: [], reloads: 0, notes: new Map(), timers: [], on: {} }
  const window = {
    name, URLSearchParams, Date, Number,
    location: { search, reload: () => page.reloads++, replace: (to) => (page.went = to) },
    localStorage: { setItem: (key, value) => page.notes.set(key, value) },
    document: { readyState, addEventListener: () => {}, documentElement: {}, querySelector: (s) => (s.startsWith('link') ? link : stuck ? {} : null),
      createElement: () => ({}), head: { append: (el) => page.added.push(el) } },
    getComputedStyle: () => ({ getPropertyValue: () => (sheet ? '#000' : '') }),
    addEventListener: (type, work) => (page.on[type] = work),
    setTimeout: (work, ms) => page.timers.push({ work, ms }),
  }
  window.window = window
  const code = readFileSync(new URL('public/boot.js', import.meta.url), 'utf8')
  vm.runInNewContext(code, window)
  page.wait = (ms) => page.timers.filter((t) => t.ms <= ms).forEach((t) => t.work())
  page.window = window
  return page
}

test('a page that will not load only counts as not getting in when it was an invitation', () => {
  for (const [search, notes] of [['', 0], ['?link', 0], ['?join=KF3', 1]]) {
    const page = boot({ search })
    page.on.load()
    page.wait(1500)
    assert.equal(page.reloads, 1)
    assert.equal(page.window.name, 'boot1')
    assert.equal(page.notes.size, notes, search)
  }
})

test('a file that hangs is fetched again, though the page never finishes loading', () => {
  for (const readyState of ['loading', 'interactive']) {
    const page = boot({ search: '?join=KF3', readyState })
    page.wait(11000)
    assert.equal(page.reloads, 0)
    page.wait(12000)
    assert.equal(page.reloads, 1)
  }
  const fine = boot({ search: '?join=KF3', stuck: false, name: 'boot2' })
  fine.on.load()
  fine.wait(60000)
  assert.equal(fine.reloads, 0)
  assert.equal(fine.notes.size, 0)
  assert.equal(fine.window.name, '')
  const hopeless = boot({ search: '?join=KF3', name: 'boot6' })
  hopeless.on.load()
  hopeless.wait(60000)
  assert.equal(hopeless.reloads, 0)
  assert.equal(hopeless.went, '/')
  const home = boot({ name: 'boot6' })
  home.wait(60000)
  assert.equal(home.reloads, 0)
  assert.equal(home.went, undefined, 'home has nowhere else to go')
})

test('a stylesheet that hangs is replaced, without losing the page', () => {
  const page = boot({ search: '?join=KF3', stuck: false, sheet: null })
  page.wait(6000)
  assert.equal(page.removed, 1)
  assert.equal(page.added.length, 1)
  assert.match(page.added[0].href, /^\/style\.css\?again=/)
  assert.equal(page.reloads, 0)
  const fine = boot({ stuck: false })
  fine.wait(6000)
  assert.equal(fine.removed + fine.added.length, 0)
})

test('a link still leads to its room when an app adds something to it', () => {
  for (const search of ['?join=KF3', '?join=kf3&link', '?join=KF3.', '?join=KF3)', '?join=%20KF3%20', '?join=%E2%80%9CKF3%E2%80%9D', '?join=KF3%20come%20play'])
    assert.equal(linkedRoom(search), 'KF3', search)
  for (const search of ['', '?join', '?join=...']) assert.equal(linkedRoom(search), '')
})

test('what gets the page out of a hang runs before anything that can hang', () => {
  const page = readFileSync(new URL('public/index.html', import.meta.url), 'utf8')
  const at = page.indexOf('<script src="/boot.js"></script>')
  assert.ok(at > 0, 'defer and async both wait for the other files')
  assert.ok(at < page.indexOf('rel="stylesheet"') && at < page.indexOf('type="module"'))
})
