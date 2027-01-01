// The Worker in Cloudflare's own runtime, on this computer.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { local } from './local.mjs'
import { meter } from './shared.mjs'

const photo = (n = 0) => 'data:image/jpeg;base64,' +
  Buffer.from([0xff, 0xd8, 0xff, ...Array(3000).fill(n), 0xff, 0xd9]).toString('base64')

async function open(t, options) {
  const logs = []
  const host = local({ onLog: (text) => logs.push(text), ...options })
  const base = String(await host.ready).replace(/\/$/, '')
  let on = true
  const stop = async () => { if (on) { on = false; await host.dispose() } }
  t.after(stop)
  const move = async (seat, action, extra = {}, status = 200) => {
    const res = await fetch(base + '/api', { method: 'POST',
      body: JSON.stringify({ action, code: seat?.code, token: seat?.token, ...extra }) })
    const data = await res.json()
    assert.equal(res.status, status, `${action}: ${data.error}`)
    return data
  }
  const game = async (count, settings) => {
    const boss = await move(null, 'create', { key: crypto.randomUUID(), name: 'Host', rounds: 1, seconds: 60, ...settings })
    const rest = await Promise.all(Array.from({ length: count - 1 }, (_, i) =>
      move(boss, 'join', { key: crypto.randomUUID(), name: 'P' + i })))
    return [boss, ...rest]
  }
  const live = async (seat) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/live?code=${seat.code}&token=${seat.token}`)
    const phone = { ws, seen: [], closed: null }
      ws.onerror = (e) => (phone.error = e.message ?? 'error')
  ws.onmessage = ({ data }) => phone.seen.push(data === 'pong' || data === 'bye' ? data : JSON.parse(data))
    ws.onclose = ({ code }) => (phone.closed = code)
    await until(() => phone.seen.length, 15000).catch((e) => { throw Error(`no live update: ${phone.error} ${phone.closed} ${logs.join(' ')}`, { cause: e }) })
    return phone
  }
  return { host, base, logs, stop, move, game, live }
}
async function until(test, ms = 5000) {
  for (const end = Date.now() + ms; !(await test()); await sleep(20))
    assert.ok(Date.now() < end, 'waited too long for ' + test)
}

// One of these waits half a minute for a real alarm, so they overlap.
describe('the Worker', { concurrency: 3 }, () => {

test('a restart in the middle of a round loses nothing', async (t) => {
  const keep = mkdtempSync(join(tmpdir(), 'krillion-room-'))
  t.after(() => rmSync(keep, { recursive: true, force: true, maxRetries: 5 }))
  const one = await open(t, { keep })
  const [a, b, c] = await one.game(3)
  const hunt = await one.move(a, 'start', { order: 1 })
  const { mine } = await one.move(b, 'submit', { object: 'mug', photo: photo(1), huntId: hunt.huntId, order: 1 })
  const phone = await one.live(c)
  await one.stop()
  await until(() => phone.closed)

  const two = await open(t, { keep })
  const back = await two.live(c)
  assert.equal(back.seen[0].huntId, hunt.huntId)
  assert.equal(back.seen[0].submits, 1)
  assert.equal(back.seen[0].total, 3)
  assert.ok(back.seen[0].players.every((p) => !p.away))
  assert.equal((await fetch(two.base + mine.src)).status, 200)
  // The reply to this one was lost in the restart. The phone sends it again.
  assert.equal((await two.move(b, 'submit', { object: 'x', photo: photo(2), order: 1 })).mine.object, 'mug')
  for (const p of [a, c]) await two.move(p, 'submit', { object: 'cup', photo: photo(3), order: 2 })
  await until(() => back.seen.at(-1).phase === 'vote')
  await two.stop()
})

test('a room put to sleep keeps its phones, its clock and its seats', async (t) => {
  const { host, move, game, live } = await open(t)
  const [a, b] = await game(3)
  const phone = await live(b)
  const sleepNow = () => host.unsafeEvictDurableObject('krillionirl', 'Room', { name: a.code, webSockets: 'hibernate' })
  await sleepNow()
  await move(a, 'lock', { locked: true })
  await until(() => phone.seen.at(-1).locked)
  await sleepNow()
  phone.ws.send('ping')
  await until(() => phone.seen.includes('pong'))
  // Waking sends the room again, in case the last change was never delivered.
  assert.equal(phone.seen.findLast((s) => s.code).locked, true)
  // Half a minute once a game is on. The lobby waits longer.
  await move(a, 'start')
  await move(a, 'away')
  await sleepNow()
  // Nobody asks: only the room's own alarm can notice the host has left.
  await until(() => phone.seen.at(-1).host === b.me, 40_000)
  assert.equal(phone.closed, null)
})

test('the host changes the options, and nobody can send a made-up move', async (t) => {
  const { move, game } = await open(t)
  const [a, b] = await game(2)
  assert.equal((await move(a, 'options', { rounds: 5, seconds: 120 })).rounds, 5)
  assert.equal((await move(b, 'state')).seconds, 120)
  await move(b, 'options', { rounds: 1 }, 403)
  for (const made of ['dance', 'constructor', 7]) await move(a, made, {}, 400)
})

test('the host goes on from the results, and a second tap changes nothing', async (t) => {
  const { move, game } = await open(t)
  const [a, b, c] = await game(3, { rounds: 3 })
  await move(a, 'start')
  for (const p of [a, b, c]) await move(p, 'submit', { object: 'mug ' + p.me, photo: photo(1) })
  const { entries } = await move(a, 'state')
  const of = (p) => entries.find((e) => e.object === 'mug ' + p.me).id
  for (const [p, target] of [[a, b], [b, a], [c, a]]) await move(p, 'vote', { target: of(target) })
  for (let i = 0; i < 2; i++) {
    const { phase, round } = await move(a, 'next', { from: 'results1' })
    assert.deepEqual([phase, round], ['hunt', 2])
  }
})

test('one broken move in a burst costs nobody else theirs', async (t) => {
  const { move, game, logs } = await open(t)
  const [a] = await game(1)
  const names = Array.from({ length: 30 }, (_, i) => i)
  const replies = await Promise.all(names.map((i) => i === 7
    ? move(a, 'submit', { object: { toString: 1 }, photo: 7 }, 410)
    : move(a, 'join', { key: crypto.randomUUID(), name: 'Sam', avatar: i % 2 ? photo(i) : 'creature:3' })))
  assert.equal(new Set(replies.filter((r) => r.me).map((r) => r.me)).size, 29)
  assert.equal((await move(a, 'state')).total, 30)
  assert.ok(logs.some((l) => l.includes('"refused"')))
  assert.ok(!logs.join().includes(a.code) && !logs.join().includes(a.token) && !logs.join().includes('Sam'))
})

test('one address can only flood a room so fast, and nobody seated notices', async (t) => {
  const { host, game, move } = await open(t)
  const [a, b] = await game(2)
  const ns = await host.getDurableObjectNamespace('ROOMS')
  const room = ns.get(ns.idFromName(a.code))
  const join = async (address, key = crypto.randomUUID()) =>
    (await room.receive(a.code, new TextEncoder().encode(JSON.stringify({ action: 'join', key, name: 'P' })).buffer, address)).status
  // A whole venue on one Wi-Fi, twice over.
  const many = await Promise.all(Array.from({ length: 500 }, () => join('venue')))
  assert.ok(many.every((status) => status === 200))
  assert.equal(await join('venue'), 429)
  assert.equal(await join('venue', b.token), 200)
  assert.equal(await join('home'), 200)
  assert.equal((await move(a, 'state')).total, 503)
})

test('a meter starts over every minute', () => {
  const m = meter(2)
  const began = Date.now()
  m.add('a', began)
  m.add('a', began + 1000)
  assert.deepEqual([m.full('a', began + 2000), m.full('b', began + 2000), m.full('a', began + 59_999), m.full('a', began + 60_000)],
    [true, false, true, false])
})

test('two hosts can never hold one code, and a repeated create finds its room', async (t) => {
  const { host, game, move } = await open(t)
  const key = crypto.randomUUID()
  const rooms = await Promise.all([0, 1, 2].map(() => move(null, 'create', { key })))
  assert.equal(new Set(rooms.map((r) => r.code)).size, 1)
  const ns = await host.getDurableObjectNamespace('ROOMS')
  const claim = (key) => ns.get(ns.idFromName('555')).move({ action: 'create', code: '555', key })
  const claims = await Promise.all(Array.from({ length: 8 }, () => claim(crypto.randomUUID())))
  assert.equal(claims.filter((c) => c.status === 200).length, 1)
  assert.equal(claims.filter((c) => c.busy).length, 7)
  await game(2)
})

test('photos go when replaced, removed or over, and pictures can change', async (t) => {
  const { host, base, move, game, live } = await open(t)
  const [a, b, c] = await game(3)
  const get = async (src) => (await fetch(base + src + '?' + Math.random())).status
  const first = await move(b, 'join', { key: b.token, avatar: photo(1), order: 1 })
  const face = (s) => s.players.find((p) => p.id === b.me).avatar
  const second = await move(b, 'join', { key: b.token, avatar: photo(2), order: 2 })
  assert.equal(second.me, b.me)
  assert.equal(second.total, 3)
  assert.notEqual(face(first), face(second))
  await move(a, 'start')
  const one = await move(b, 'submit', { object: 'mug', photo: photo(3), order: 3 })
  const two = await move(b, 'submit', { object: 'mug', photo: photo(4), order: 4 })
  assert.notEqual(one.mine.src, two.mine.src)
  // Ask the room itself: nobody may have opened the old one, so no cache has it.
  assert.equal(await get(one.mine.src), 404)
  assert.equal(await get(two.mine.src), 200)
  // The first answer comes from the room, the next from this location's copy.
  const { default: cache } = await host.getCaches()
  const kept = () => cache.match(base + two.mine.src)
  for (let i = 0; i < 2; i++) {
    const res = await fetch(base + two.mine.src)
    assert.equal(Buffer.from(await res.arrayBuffer()).toString('base64'), photo(4).split(',')[1])
    assert.equal(res.headers.get('content-type'), 'image/jpeg')
    assert.match(res.headers.get('cache-control'), /^private, max-age=(600|59\d)$/)
    await until(kept)
  }
  assert.equal((await kept()).headers.get('cache-control'), 'public, max-age=60')
  const phone = await live(b)
  await move(a, 'remove', { target: b.me })
  await until(() => phone.seen.includes('bye'), 1500)
  await move(b, 'state', {}, 403)
  await move(b, 'join', { key: b.token }, 403)
  const again = new WebSocket(`${base.replace('http', 'ws')}/live?code=${b.code}&token=${b.token}`)
  assert.equal(await new Promise((done) => {
    again.onopen = () => done('opened')
    again.onerror = () => done('refused')
  }), 'refused')
  assert.equal((await move(a, 'state')).submits, 0)
  for (const p of [c, a]) await move(p, 'leave')
  await move(a, 'state', {}, 404)
  await move(a, 'join', { key: crypto.randomUUID() }, 404)
})

test('live phones: updates, dead sockets, the end', async (t) => {
  const { move, game, live } = await open(t)
  const [a, b] = await game(2)
  const phone = await live(b)
  await move(a, 'lock', { locked: true })
  await until(() => phone.seen.at(-1).locked)
  const before = phone.seen.length
  phone.ws.send('ping')
  await until(() => phone.seen.includes('pong'))
  await sleep(300)
  assert.equal(phone.seen.length, before + 1, 'nothing changed, so nothing is sent')
  const more = []
  for (let i = 0; i < 4; i++) more.push(await live(b))
  await until(() => phone.closed === 4000, 15000)
  assert.equal(more.at(-1).closed, null)
  more.at(-1).ws.close()
  await until(() => more.at(-1).closed)
  const left = more[2]
  await move(b, 'leave')
  await until(() => left.closed === 4004, 15000)
  await move(a, 'leave')
})

test('a connection that floods the room is closed, and the others stay', async (t) => {
  const { move, game, live } = await open(t)
  const [a, b] = await game(2)
  const [flood, calm] = [await live(a), await live(b)]
  for (let i = 0; i < 300; i++) flood.ws.send('ping')
  await until(() => flood.closed === 4000, 15000)
  assert.equal(flood.seen.filter((s) => s === 'pong').length, 12)
  // The seat is untouched: the same phone may connect again.
  const back = await live(a)
  for (const phone of [back, calm]) {
    phone.ws.send('ping')
    await until(() => phone.seen.includes('pong'))
    assert.equal(phone.closed, null)
  }
  assert.equal((await move(a, 'state')).total, 2)
})

test('answers reach D1 once, and a game never notices D1 is gone', async (t) => {
  const table = readFileSync(new URL('migrations/0001_answers.sql', import.meta.url), 'utf8')
  const play = async ({ move, game }, settings) => {
    const seats = await game(3, settings)
    await move(seats[0], 'start')
    for (const p of seats) await move(p, 'submit', { object: 'mug', photo: photo(5) })
    for (const p of seats) await move(p, 'vote', { target: (await move(p, 'state')).entries.find((e) => !e.mine).id })
    // Level votes may need the one who isn't tied to decide.
    for (const p of seats) {
      const s = await move(p, 'state')
      if (s.canVote) await move(p, 'vote', { target: s.entries.find((e) => !e.mine).id })
    }
    assert.equal((await move(seats[0], 'state')).phase, 'results')
  }
  const good = await open(t, { database: true })
  const db = await good.host.getD1Database('DB')
  await play(good)
  await until(() => good.logs.some((l) => l.includes('answers delayed')))
  await db.prepare(table.replace(/--.*/g, '')).run()
  await play(good)
  await play(good, { prompts: ['Something about Dave'] })
  const rows = async () => (await db.prepare('SELECT * FROM answers').all()).results
  await until(async () => (await rows()).length === 3)
  await sleep(200)
  const [row] = await rows()
  assert.equal((await rows()).length, 3)
  assert.deepEqual(Object.keys(row), ['batch', 'n', 'prompt', 'judge', 'object', 'votes', 'players', 'time'])
  await play(await open(t))
})

})
