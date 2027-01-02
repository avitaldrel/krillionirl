// The ways into a room that break before the game has loaded.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { linkedRoom } from './public/net.js'
import { outcomes } from './worker/count.mjs'

// boot.js on a page that never gets past "Loading", with a clock that is turned by hand.
function boot({ search = '', name = '', stuck = true, readyState = 'complete', sheet = {}, notes = new Map(), hostname = 'krillionirl.com' } = {}) {
  const link = { sheet, remove: () => page.removed++ }
  const box = { said: '', setAttribute: () => {}, set textContent(text) { box.said = text },
    append: (...all) => (box.said += all.map((a) => a.textContent ? `[${a.textContent}](${a.href})` : a).join('')) }
  const page = { box, online: true, stuck, sent: [], removed: 0, added: [], reloads: 0, notes, timers: [], on: {} }
  const window = {
    name, URLSearchParams, Date, Number, crypto, Uint8Array,
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)' },
    fetch: async (url, { body }) => {
      if (body) return page.sent.push([url, JSON.parse(body)])
      if (!page.online) throw TypeError('Load failed')
      return { ok: page.online !== 'broken' }
    },
    location: { search, hostname, href: 'https://krillionirl.com/' + search, reload: () => page.reloads++, replace: (to) => (page.went = to) },
    localStorage: { getItem: (key) => page.notes.get(key) ?? null, setItem: (key, value) => page.notes.set(key, value) },
    document: { readyState, addEventListener: () => {}, documentElement: {}, querySelector: (s) => (s.startsWith('link') ? link : page.stuck ? box : null),
      createElement: () => ({}), head: { append: (el) => page.added.push(el) } },
    getComputedStyle: () => ({ getPropertyValue: () => (sheet ? '#000' : '') }),
    addEventListener: (type, work) => (page.on[type] = work),
    setTimeout: (work, ms) => page.timers.push({ work, ms }),
  }
  window.window = window
  const code = readFileSync(new URL('public/boot.js', import.meta.url), 'utf8')
  vm.runInNewContext(code, window)
  page.wait = async (ms) => {
    page.timers.filter((t) => t.ms <= ms).forEach((t) => t.work())
    await new Promise((done) => setImmediate(done))
  }
  page.window = window
  return page
}

test('a page that will not load only counts as not getting in when it was an invitation', async () => {
  for (const [search, notes] of [['', 0], ['?link', 0], ['?join=KF3', 1]]) {
    const page = boot({ search })
    page.on.load()
    await page.wait(1500)
    assert.equal(page.reloads, 1)
    assert.equal(page.window.name, 'boot1')
    assert.equal(page.notes.size, notes, search)
  }
})

test('a file that hangs is fetched again, though the page never finishes loading', async () => {
  for (const readyState of ['loading', 'interactive']) {
    const page = boot({ search: '?join=KF3', readyState })
    await page.wait(11000)
    assert.equal(page.reloads, 0)
    await page.wait(12000)
    assert.equal(page.reloads, 1)
  }
  const fine = boot({ search: '?join=KF3', stuck: false, name: 'boot2' })
  fine.on.load()
  await fine.wait(60000)
  assert.equal(fine.reloads, 0)
  assert.equal(fine.notes.size, 0)
  assert.equal(fine.window.name, '')
})

test('a game that can’t be downloaded keeps the invitation, says so, and is counted once', async () => {
  const notes = new Map()
  for (let i = 0; i < 6; i++) await boot({ search: '?join=KF3', name: i ? 'boot' + i : '', notes }).wait(60000)
  const page = boot({ search: '?join=KF3', name: 'boot6', notes })
  page.on.load()
  await page.wait(60000)
  assert.equal(page.reloads, 0)
  assert.equal(page.went, undefined, 'the home page needs the same files and has no room')
  assert.match(page.box.said, /didn’t download.*\[try again\]\(https:\/\/krillionirl\.com\/\?join=KF3\).*KF3/)
  assert.equal(page.window.name, '', 'trying again starts from the beginning')
  for (let i = 0; i < 100 && !page.sent.length; i++) await new Promise((done) => setTimeout(done, 10))
  assert.equal(page.sent.length, 1)
  const [url, { phone, list: [item] }] = page.sent[0]
  assert.equal(url, '/count')
  // The server takes it, and net.js goes on with the same id once the game loads.
  assert.deepEqual(outcomes(phone, [item]).map(({ kind, reason, phone }) => [kind, reason, phone]), [['failed', 'load', 'android-other']])
  assert.equal(notes.get('krillionirl-boot').split(' ')[1], item.id)
  page.on.online()
  await new Promise((done) => setImmediate(done))
  assert.equal(page.reloads, 1, 'signal is back')

  for (const quiet of [{ name: 'boot6' }, { name: 'boot6', search: '?join=KF3', hostname: 'test.krillionirl.com' }, { name: 'boot6', search: '?join=KF3&test' }]) {
    const page = boot(quiet)
    await page.wait(60000)
    await new Promise((done) => setTimeout(done, 50))
    assert.match(page.box.said, /didn’t download/)
    assert.equal(page.sent.length, 0, 'nobody was kept out of a room, or it is only a test')
  }
})

// Safari stays on its own error page, without the invitation, when a reload finds no connection.
test('the page only reloads once it can be had again', async () => {
  for (const online of [false, 'broken']) {
    const page = boot({ search: '?join=KF3' })
    page.online = online
    page.on.load()
    const next = async () => {
      const due = page.timers.splice(0)
      for (const { work } of due) work()
      await new Promise((done) => setImmediate(done))
    }
    page.timers = page.timers.filter((t) => t.ms === 1500)
    await next()
    // The 5 seconds after which an answer counts as hanging, and the next try.
    assert.deepEqual(page.timers.map((t) => t.ms), [5000, 1500])
    await next()
    assert.equal(page.reloads, 0)
    page.online = true
    await next()
    assert.equal(page.reloads, 1, 'the connection is back')

    const never = boot({ search: '?join=KF3' })
    never.online = online
    never.on.load()
    for (let i = 0; i < 8; i++) {
      const due = never.timers.splice(0)
      for (const { work } of due) work()
      await new Promise((done) => setImmediate(done))
    }
    assert.equal(never.reloads, 0)
    assert.match(never.box.said, /didn’t download.*KF3/)
  }
  const late = boot({ search: '?join=KF3' })
  late.on.load()
  late.timers.filter((t) => t.ms === 1500).forEach((t) => t.work())
  late.stuck = false
  await new Promise((done) => setImmediate(done))
  assert.equal(late.reloads, 0, 'the game arrived while it asked')
  assert.equal(late.window.name, '')
})

test('a stylesheet that hangs is replaced, without losing the page', async () => {
  const page = boot({ search: '?join=KF3', stuck: false, sheet: null })
  await page.wait(6000)
  assert.equal(page.removed, 1)
  assert.equal(page.added.length, 1)
  assert.match(page.added[0].href, /^\/style\.css\?again=/)
  assert.equal(page.reloads, 0)
  const fine = boot({ stuck: false })
  await fine.wait(6000)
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
