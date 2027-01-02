// Who got in, and why others could not: from the phone's own code to D1.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, known, placeOf } from '../public/crash.js'
import { askAfter, counter, limitEnds, phoneType, reasonFor, send } from '../public/net.js'
import { create } from './create.mjs'
import { local } from './local.mjs'

const real = globalThis.fetch
const phone = 'iphone-safari'
const memory = (data = new Map()) => ({
  getItem: (key) => data.get(key) ?? null,
  setItem: (key, value) => void data.set(key, String(value)),
  removeItem: (key) => void data.delete(key),
})
async function until(test, ms = 5000) {
  for (const end = Date.now() + ms; !(await test()); await sleep(20))
    assert.ok(Date.now() < end, 'waited too long for ' + test)
}

// The phone's code runs here, so its requests are sent on to the Worker.
// `net.mode`: on, off (nothing gets through) or deaf (every answer is lost).
async function open(t, { database = true } = {}) {
  const logs = []
  const host = local({ database, onLog: (text) => logs.push(text) })
  t.after(() => host.dispose())
  const base = await host.ready
  const net = { mode: 'on', sent: [] }
  // A phone from an earlier test may still be trying. It must not reach this one.
  const address = { toString: () => '/count' }
  globalThis.fetch = async (url, init) => {
    if (typeof url === 'object' && url !== address) throw new TypeError('Failed to fetch')
    net.sent.push(String(url))
    if (net.mode === 'off') throw new TypeError('Failed to fetch')
    const response = await real(new URL(url, base), init)
    if (net.mode === 'deaf') throw new TypeError('Failed to fetch')
    return response
  }
  t.after(() => (globalThis.fetch = real))
  const db = database && await host.getD1Database('DB')
  if (db) {
    for (const file of ['0002_counts', '0003_devices']) {
      const sql = readFileSync(new URL(`migrations/${file}.sql`, import.meta.url), 'utf8').replace(/--.*/g, '').replace(/\r/g, '')
      for (const part of sql.split(/;\s*\n(?=\s*\n|$)/)) if (part.trim()) await db.prepare(part).run()
    }
  }
  const totals = async () => Object.fromEntries((await db.prepare(
    'SELECT kind, reason, sum(n) n FROM totals GROUP BY 1, 2 HAVING sum(n) > 0 ORDER BY 1, 2'
  ).all()).results.map(({ kind, reason, n }) => [`${kind} ${reason}`, n]))
  // `from`: another address, because each has its own limit.
  const post = (body, from) => real(new URL('/count', base), { method: 'POST', body: JSON.stringify(body),
    headers: from ? { 'CF-Connecting-IP': from } : {} })
  const make = () => send({ action: 'create', key: crypto.randomUUID(), name: 'Host' })
  const counts = (store = memory()) => counter({ phone, storage: () => store, pace: 1, address })
  const join = (counts, code, key = crypto.randomUUID()) =>
    send({ action: 'join', code, name: 'Sam', key, attempt: counts.pass() })
  return { base, logs, net, db, totals, post, make, counts, join }
}
const item = (kind, reason, more) => ({ id: crypto.randomUUID(), step: 1, kind, reason, ago: 0, ...more })

test('every reason is counted once, however often it is sent', async (t) => {
  const { post, totals, net, counts } = await open(t)
  const list = [
    ...['code', 'locked', 'full', 'other'].map((r) => item('refused', r)),
    ...['offline', 'timeout', 'server', 'busy', 'limit', 'quit', 'load'].map((r) => item('failed', r)),
    ...['server', 'limit'].map((r) => item('unopened', r)),
    ...['offline', 'late'].map((r) => item('photo', r)),
    ...['blocked', 'insecure', 'unsupported', 'load'].map((r) => item('camera', r)),
    item('live', 'blocked'),
  ]
  for (let i = 0; i < 3; i++) assert.equal((await post({ phone, list })).status, 200)
  const expected = Object.fromEntries(list.map(({ kind, reason }) => [`${kind} ${reason}`, 1]))
  assert.deepEqual(await totals(), expected)
  // The same from a real phone that hears no answer the first times.
  net.mode = 'deaf'
  counts().add('photo', 'server')
  await until(() => net.sent.filter((url) => url === '/count').length >= 2)
  net.mode = 'on'
  await until(async () => (await totals())['photo server'] === 1)
  await sleep(300)
  assert.deepEqual(await totals(), { ...expected, 'photo server': 1 })
})

test('failures without a connection arrive later, even after the page was closed', async (t) => {
  const { net, totals, counts, make, join } = await open(t)
  net.mode = 'off'
  const store = memory()
  const first = counts(store)
  first.start('123')
  first.trouble('failed', 'offline')
  first.stop()
  first.add('photo', 'offline')
  const blocked = counter({ phone, pace: 1, storage: () => { throw Error('Storage is blocked') } })
  blocked.add('camera', 'blocked')
  await until(() => net.sent.length >= 3)
  assert.deepEqual(await totals(), {})
  // The page opens again, and finds a note that it once would not load.
  store.setItem('krillionirl-boot', Date.now())
  net.mode = 'on'
  counts(store)
  await until(async () => Object.keys(await totals()).length === 3)
  assert.deepEqual(await totals(), { 'camera blocked': 1, 'failed offline': 1, 'photo offline': 1 })
  const other = memory()
  other.setItem('krillionirl-boot', Date.now())
  counts(other)
  await until(async () => (await totals())['failed load'] === 1)
  // boot.js gave up and told the server itself. The same person then gets in.
  const gaveUp = memory()
  const id = crypto.randomUUID()
  await globalThis.fetch('/count', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, list: [{ id, step: 1, kind: 'failed', reason: 'load', ago: 0 }] }) })
  await until(async () => (await totals())['failed load'] === 2)
  gaveUp.setItem('krillionirl-boot', Date.now() + ' ' + id)
  const back = counts(gaveUp)
  const { data: { code } } = await make()
  back.start(code)
  assert.equal((await join(back, code)).status, 200)
  back.done(code)
  await until(async () => (await totals())['in bumpy'] === 1)
  assert.equal((await totals())['failed load'], 1)
})

test('one person is one attempt, whatever happens on the way in', async (t) => {
  const { net, totals, counts, make, join, db } = await open(t)
  const { data: { code } } = await make()
  const smooth = counts()
  smooth.start(code)
  assert.equal((await join(smooth, code)).status, 200)
  smooth.done(code)
  await until(async () => (await totals())['in smooth'] === 1)
  // Coming back to the same room is not another person.
  smooth.start(code)
  assert.equal(smooth.pass(), undefined)
  smooth.done(code)

  // Wrong code, told to the server, then a lost answer, then in.
  const late = counts()
  late.start('999')
  assert.equal((await join(late, '999')).status, 404)
  late.trouble('refused', 'code')
  late.stop()
  await until(async () => (await totals())['refused code'] === 1)
  late.start(code)
  net.mode = 'deaf'
  const key = crypto.randomUUID()
  await assert.rejects(join(late, code, key))
  late.trouble('failed', 'offline')
  net.mode = 'on'
  assert.equal((await join(late, code, key)).status, 200)
  late.done(code)
  await until(async () => (await totals())['in bumpy'] === 1)
  await sleep(200)
  assert.deepEqual(await totals(), { 'in smooth': 1, 'in bumpy': 1 })
  const rows = (await db.prepare('SELECT * FROM outcomes').all()).results
  assert.equal(rows.length, 2)
  assert.ok(!JSON.stringify(rows).includes(key) && !JSON.stringify(rows).includes('Sam'))
  // A success needed no request of its own.
  assert.equal(net.sent.filter((url) => url === '/count').length, 1)
})

test('unknown kinds, reasons, phones and floods are refused', async (t) => {
  const { post, totals, db } = await open(t)
  const good = item('failed', 'server')
  let n = 0
  for (const body of [
    { phone, list: [item('hacked', 'server')] }, { phone, list: [item('constructor', 'name')] },
    { phone, list: [item('failed', 'Sam could not join 123')] }, { phone, list: [good, item('in', 'code')] },
    { phone: 'nokia-opera', list: [good] }, { phone, list: [{ ...good, id: 'Sam' }] },
    { phone, list: [{ ...good, ago: -5 }] }, { phone, list: [null] }, { phone, list: [] }, { phone },
    { phone, list: Array(21).fill(good) }, null, 'hi',
  ]) assert.equal((await post(body, '192.0.2.' + ++n)).status, 400, JSON.stringify(body))
  assert.deepEqual(await totals(), {})
  const answers = await Promise.all(Array.from({ length: 30 }, () => post({ phone, list: [item('live', 'blocked')] })))
  assert.ok(answers.some((r) => r.status === 429))
  assert.equal((await totals())['live blocked'], answers.filter((r) => r.status === 200).length)
  // The live site, the test copy and these tests all have the same limits.
  const limits = (file) => /"ratelimits": (\[[^\]]+\])/.exec(readFileSync(new URL(file, import.meta.url), 'utf8'))[1].replace(/\s/g, '')
  assert.match(limits('wrangler.jsonc'), /"COUNTS".*"limit":10,"period":60/)
  assert.equal(limits('wrangler.jsonc'), limits('wrangler.test.jsonc'))
  await db.prepare('UPDATE totals SET n = 20000').run()
  const { results: [{ day }] } = await db.prepare('SELECT day FROM totals').all()
  assert.match(day, /^\d{4}-\d\d-\d\d$/)
})

test('without a working database the game plays on, and phones keep their counts', async (t) => {
  const { post, make, join, counts, net, base, logs } = await open(t, { database: false })
  const { status, data: { code } } = await make()
  assert.equal(status, 200)
  const store = memory()
  const c = counts(store)
  c.start(code)
  const began = Date.now()
  assert.equal((await join(c, code)).status, 200)
  assert.ok(Date.now() - began < 1000)
  c.done(code)
  assert.equal((await post({ phone, list: [item('failed', 'server')] })).status, 503)
  c.add('photo', 'server')
  await until(() => net.sent.includes('/count'))
  await sleep(100)
  assert.equal(JSON.parse(store.getItem('krillionirl-counts')).list.length, 1)
  const page = await real(new URL('/health', base))
  assert.equal(page.status, 503)
  assert.match(await page.text(), /Games still work/)
  await until(() => logs.some((l) => l.includes('count lost')), 9000)
  assert.ok(!logs.join().includes(code))
})

test('the health page says how many got in and why others did not', async (t) => {
  const { post, base } = await open(t)
  await post({ phone, list: [...Array.from({ length: 9 }, () => item('in', 'smooth')), item('in', 'bumpy')] })
  await post({ phone: 'android-in-app', list: [item('failed', 'timeout'), item('refused', 'code', { ago: 3 * 86400e3 }), item('camera', 'blocked')] })
  const page = await real(new URL('/health', base))
  assert.equal(page.status, 200)
  const [, today, week] = (await page.text()).split('<section>')
  assert.match(today, /90\.9%[^]*10 of 11 people got in\. 1 of them/)
  assert.match(today, /Took too long<\/span> <b>1</)
  assert.doesNotMatch(today, /No room with that code/)
  assert.match(week, /83\.3%[^]*No room with that code<\/span> <b>1<[^]*Android, inside an app<\/span> <b>2</)
})

test('the day’s free limit is recognised, and an ordinary 429 is not', async (t) => {
  t.after(() => (globalThis.fetch = real))
  const answer = async (status, body) => {
    globalThis.fetch = async (url, { headers }) => {
      assert.equal(headers.Accept, 'application/json')
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    }
    const reply = await send({ action: 'state', code: '123' })
    return reasonFor(reply)
  }
  assert.equal(await answer(429, { cloudflare_error: true, error_code: 1027, status: 429 }), 'limit')
  assert.equal(await answer(429, '<title>Error 1027</title>'), 'limit')
  assert.equal(await answer(429, 'error code: 1027'), 'limit')
  assert.equal(await answer(429, { error: 'x', limit: true }), 'limit')
  assert.equal(await answer(429, { cloudflare_error: true, error_code: 1015 }), 'busy')
  assert.equal(await answer(429, 'Too many requests'), 'busy')
  assert.equal(await answer(503, { error: 'x' }), 'server')
  assert.equal(limitEnds(Date.UTC(2026, 11, 31, 23, 59)).toISOString(), '2027-01-01T00:00:00.000Z')
  // Every room shares the limit, so one refusal is enough.
  t.mock.method(console, 'warn', () => {})
  let asked = 0
  const env = { ROOMS: { getByName: () => ({ async move() {
    asked++
    throw Error('Exceeded allowed rows written in Durable Objects free tier.')
  } }) } }
  await assert.rejects(create(env, { action: 'create' }), /free tier/)
  assert.equal(asked, 1)
})

test('a phone without a live connection asks less often, and never misses a deadline', () => {
  const ask = (state, left, more) => askAfter(state, { left, limited: false, live: false, failures: 0, ...more })
  // The page looks four times a second whether it is time to ask.
  const play = (state, seconds) => {
    const asked = []
    for (let now = 0, last = 0; now <= (seconds + 2) * 1000; now += 250)
      if (now - last > ask(state, seconds * 1000 - now)) asked.push(last = now)
    return asked
  }
  for (const [phase, seconds] of [['hunt', 60], ['hunt', 180], ['vote', 45], ['vote', 20], ['results', 12.5], ['results', 7]])
    for (const crowd of [false, true]) {
      const asked = play({ phase, crowd }, seconds)
      const first = asked.find((at) => at >= seconds * 1000)
      assert.ok(first - seconds * 1000 <= 1000, `${phase} of ${seconds} s: asked ${first - seconds * 1000} ms late`)
      assert.ok(asked.filter((at) => at < seconds * 1000).length <= seconds / 5, `${phase} of ${seconds} s: ${asked}`)
    }
  const hunt = { phase: 'hunt' }
  assert.equal(ask({ phase: 'lobby' }, 0), 5000)
  assert.equal(ask(hunt, 30000, { live: true }), Infinity)
  assert.equal(ask(hunt, -6000, { live: true }), 3000)
  assert.equal(ask(hunt, 30000, { failures: 1 }), 2500)
  assert.equal(ask(hunt, -6000, { limited: true }), 30000)
})

test('phone types', () => {
  const type = (userAgent, more) => phoneType({ userAgent, ...more })
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
  const droid = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko)'
  assert.equal(type(ios + ' Version/18.5 Mobile/15E148 Safari/604.1'), 'iphone-safari')
  assert.equal(type(ios + ' CriOS/130.0 Mobile/15E148 Safari/604.1'), 'iphone-chrome')
  assert.equal(type(ios + ' Mobile/15E148 Instagram 300.0'), 'iphone-in-app')
  assert.equal(type('Mozilla/5.0 (Macintosh) Version/18.5 Safari/605.1.15', { platform: 'MacIntel', maxTouchPoints: 5 }), 'iphone-safari')
  assert.equal(type(droid + ' Chrome/130.0 Mobile Safari/537.36'), 'android-chrome')
  assert.equal(type(droid + ' Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A]'), 'android-in-app')
  assert.equal(type(droid + ' SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36'), 'android-other')
  assert.equal(type(''), 'other-other')
})

const pixel = { model: 'Pixel 8', os: 'Android 15', browser: 'Chrome 143' }
const iphone = { model: 'iPhone 393x852', os: 'iOS 18', browser: 'Safari 18' }
const broke = (kind, place, more) => ({ id: crypto.randomUUID(), kind, place, ago: 0, ...more })

test('crashes are compared with the people who played, by phone', async (t) => {
  const { base, post, make, db } = await open(t)
  const { data: { code } } = await make()
  const ids = Array.from({ length: 4 }, () => crypto.randomUUID())
  for (const [i, id] of ids.entries())
    assert.equal((await send({ action: 'join', code, name: 'Sam' + i, key: crypto.randomUUID(),
      attempt: { id, step: 1, phone, device: i ? iphone : pixel } })).status, 200)
  await until(async () => (await db.prepare('SELECT count(*) n FROM devices').first()).n === 4)
  // The same phone dies twice in one game, and its report arrives twice.
  for (let i = 0; i < 2; i++) {
    const answer = await post({ phone, device: pixel, crashes: [broke('crashed', 'camera', { id: ids[0] }), broke('crashed', 'vote', { id: ids[0] })] })
    assert.equal(answer.status, 200)
  }
  assert.equal((await post({ phone, device: iphone, crashes: [broke('error', 'TypeError app.js:845'), broke('early', 'home')] })).status, 200)
  const html = await (await real(new URL('/health', base))).text()
  const month = html.split('<section>').find((part) => part.includes('last 30 days'))
  assert.match(month, />25%<[^]*crashed for 1 of 4 players[^]*crashed 1 time before/)
  assert.match(month, /With the camera open<\/span> <b>1</)
  assert.match(month, /TypeError app\.js:845<\/span> <b>1</)
  assert.match(month, /<td>Pixel 8<\/td><td>1<\/td><td>1<\/td><td>0</)
  assert.match(month, /<td>iPhone 14 Pro, 15 or 16<\/td><td>3<\/td><td>1<\/td><td>1</)
  assert.match(month, /<td>iOS 18, Safari 18<\/td>/)
  assert.ok(!html.includes('Sam'))
})

test('nothing anybody writes themselves reaches the crash page', async (t) => {
  const { base, post, db } = await open(t)
  let n = 0
  for (const item of [
    broke('error', 'TypeError: Sam is not defined'), broke('error', 'TypeError evil.js:1'), broke('crashed', '<b>hi</b>'),
    broke('crashed', 'home'), broke('played', ''), broke('constructor', 'x'), broke('error', null), { ...broke('early', 'home'), id: 'Sam' }, null,
  ]) assert.equal((await post({ phone, device: pixel, crashes: [item] }, '192.0.2.' + ++n)).status, 400, JSON.stringify(item))
  assert.equal((await post({ phone, device: pixel, crashes: [] })).status, 400)
  assert.equal((await post({ phone, device: { model: '<script>', os: 'Sam', browser: 7 }, crashes: [broke('early', 'home')] })).status, 200)
  assert.deepEqual((await db.prepare('SELECT model, os, browser FROM devices').all()).results, [{ model: 'Other', os: 'Other', browser: 'Other' }])
  assert.doesNotMatch(await (await real(new URL('/health', base))).text(), /<script>|Sam/)
})

test('a test is never counted, nor anybody who joins one', async (t) => {
  const { totals, db, counts } = await open(t)
  const attempt = () => ({ id: crypto.randomUUID(), step: 1, phone, device: pixel })
  const { data } = await send({ action: 'create', key: crypto.randomUUID(), name: 'Host', test: true, attempt: attempt() })
  assert.equal(data.test, true)
  const guest = counts()
  guest.start(data.code)
  const joined = await send({ action: 'join', code: data.code, name: 'Sam', key: crypto.randomUUID(), attempt: guest.pass() })
  assert.equal(joined.data.test, true)
  guest.done(data.code, joined.data.test)
  guest.add('photo', 'server')
  // A browser run by a program counts nothing at all.
  const robot = counter({ phone, off: true, storage: () => memory(), pace: 1 })
  robot.start(data.code)
  assert.equal(robot.pass(), undefined)
  robot.stop()
  robot.add('photo', 'server')
  await sleep(300)
  assert.deepEqual(await totals(), {})
  assert.equal((await db.prepare('SELECT count(*) n FROM devices').first()).n, 0)
})

test('which phone it is, and where our own code failed', () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
  const droid = (model) => `Mozilla/5.0 (Linux; Android 15; ${model}) AppleWebKit/537.36 (KHTML, like Gecko)`
  const is = (userAgent, width, height, more) => Object.values(describe({ userAgent, ...more }, { width, height })).join(', ')
  assert.equal(is(ios + ' Version/18.6 Mobile/15E148 Safari/604.1', 393, 852), 'iPhone 393x852, iOS 18, Safari 18')
  assert.equal(is(ios + ' Version/26.1 Mobile/15E148 Safari/604.1', 874, 402), 'iPhone 402x874, iOS 26, Safari 26')
  assert.equal(is(ios + ' Mobile/15E148 Instagram 300.0', 390, 844), 'iPhone 390x844, iOS 18, In-app')
  assert.equal(is(droid('Pixel 9 Pro') + ' Chrome/143.0.0.0 Mobile Safari/537.36', 1, 1), 'Pixel 9 Pro, Android 15, Chrome 143')
  assert.equal(is(droid('SM-S921U Build/AP3A') + ' SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36', 1, 1), 'SM-S921, Android 15, Samsung 27')
  assert.equal(is(droid('K') + ' Chrome/143.0.0.0 Mobile Safari/537.36', 1, 1), 'Android, Android 15, Chrome 143')
  assert.equal(is('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36 Edg/143.0', 1, 1), 'Computer, Windows, Edge 143')
  assert.equal(known('Sam’s phone'), 'Android')
  const at = (stack, name = 'TypeError', ...rest) => placeOf({ name, stack }, ...rest, ...Array(2 - rest.length).fill(undefined), 'https://krillionirl.com')
  assert.equal(at('TypeError: Sam broke it\n    at paint (https://krillionirl.com/app.js:212:9)'), 'TypeError app.js:212')
  assert.equal(at('open@https://krillionirl.com/camera.js?17672:40:3', 'Sam'), 'Error camera.js:40')
  assert.equal(at('at x (chrome-extension://abc/app.js:1:1)'), null)
  assert.equal(at('at x (https://krillionirl.com/:1:1)'), null)
  assert.equal(at('', undefined, 'https://krillionirl.com/app.js', 9), 'TypeError app.js:9')
})
