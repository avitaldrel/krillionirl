import test from 'node:test'
import assert from 'node:assert/strict'
import handler, { move, moves } from './api/game.mjs'
import { getPhoto } from './api/photo.mjs'
import { store } from './db.mjs'

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function stub() {
  const data = new Map()
  const creators = new Map()
  const answers = []
  const db = {
    commits: 0, conflicts: 0, data, answers,
    sweep: async () => 0,
    created: async (key) => creators.get(key),
    record: async (batch) => answers.push(...batch),
    get: async (code) => data.get(code),
    photos: async (ids) =>
      new Map(ids.filter((id) => data.has(id)).map((id) => [id, data.get(id)])),
    async commit({ code, old, next, photos, drop, creator }) {
      if (data.get(code) !== (old ?? undefined) || (!old && creator && creators.has(creator))) {
        db.conflicts++
        return false
      }
      db.commits++
      if (creator) creators.set(creator, code)
      next ? data.set(code, next) : data.delete(code)
      for (const p of photos) data.set(p.id, p.data)
      for (const id of drop) data.delete(id)
      return true
    },
  }
  return db
}

test('shared rooms survive concurrent updates and clear photos after reveal', async () => {
  const db = stub()
  const { data } = db
  const host = await move({ action: 'create', name: 'A', rounds: 1 }, db)
  const code = host.code
  const join = (name, key) => move({ action: 'join', name, code, key }, db)
  const key = '00000000-0000-4000-8000-000000000000'
  const players = [host, ...(await Promise.all([join('B', key), join('C')]))]
  // Retrying a join whose reply was lost must not add a second player.
  assert.equal((await join('B', key)).players.length, 3)
  const act = (player, action, extra) =>
    move({ code, token: player.token, action, ...extra }, db)
  const { huntId, prompt } = await act(host, 'start')
  const letter = / with ([A-Z])$/.exec(prompt)?.[1] || ''
  const object = letter + 'mug' + letter
  await Promise.all(players.map((p) => act(p, 'submit', { huntId, photo, object })))
  assert.ok(db.conflicts > 0)
  assert.ok(!data.get(code).includes(photo))
  const gallery = await act(host, 'state')
  assert.equal(gallery.phase, 'vote')
  assert.equal(gallery.entries.length, 3)
  assert.ok(gallery.entries.every((e) => !e.photo && e.src === '/p/' + e.id && !e.name))
  await Promise.all(
    players.map(async (p) => {
      const view = await act(p, 'state', { have: gallery.entries.map((e) => e.id) })
      assert.ok(view.entries.every((e) => e.photo === undefined))
      return act(p, 'vote', { target: view.entries.find((e) => !e.mine).id })
    })
  )
  assert.equal((await act(host, 'state')).phase, 'results')
  assert.equal(db.answers.length, 3)
  for (const a of db.answers) {
    assert.deepEqual(Object.keys(a).sort(), ['judge', 'object', 'players', 'prompt', 'time', 'votes'])
    assert.equal(a.object, object)
    assert.equal(a.players, 3)
  }
  assert.equal(db.answers.reduce((n, a) => n + a.votes, 0), 3)
  await act(host, 'next')
  assert.equal(data.size, 1)
  await Promise.all(players.map((p) => act(p, 'leave')))
  assert.equal(data.size, 0)
})


test('concurrent creates, grouped duplicate joins, 4-digit codes and throttled state writes', async (t) => {
  const db = stub()
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  db.sweep = async () => 700
  const request = { action: 'create', key: crypto.randomUUID(), name: 'Sam', avatar: photo, order: 1 }
  const [a, b] = await Promise.all([move(request, db), move(request, db)])
  assert.equal(a.me, b.me)
  assert.equal(a.code, b.code)
  assert.match(a.code, /^\d{4}$/)
  assert.equal(db.data.size, 2)
  const code = a.code
  const join = { action: 'join', name: 'Sam', key: crypto.randomUUID(), order: 1, code }
  const [guest, again] = await moves([join, join], db)
  assert.deepEqual(guest, again)
  assert.equal(guest.players[1].name, 'Sam 2')
  const state = { code, token: guest.token, action: 'state' }
  const writes = db.commits
  for (let i = 0; i < 45; i++) {
    now += 1000
    await move(state, db)
  }
  assert.equal(db.commits, writes)
  now++
  const newer = await move(state, db)
  assert.ok(newer.version > again.version)
  assert.equal(db.commits, writes + 1)
  await move({ ...state, action: 'away' }, db)
  await move(state, db)
  assert.equal(db.commits, writes + 3)
  const row = JSON.parse(db.data.get(code))
  delete row.version
  delete row.judgeMode
  for (const p of row.players) {
    delete p.seen
    delete p.away
  }
  db.data.set(code, JSON.stringify(row))
  assert.equal((await move(state, db)).judgeMode, 'mix')
  assert.ok(!db.data.get(code).includes('base64'))
})

test('hosted image route, replaced photos and answer storage failure', async (t) => {
  const db = stub()
  const a = await move({ action: 'create', name: 'A', avatar: photo }, db)
  const code = a.code
  const b = await move({ action: 'join', code, name: 'B' }, db)
  const { prompt } = await move({ action: 'start', code, token: a.token }, db)
  const object = (/^Starts with (.)$/.exec(prompt)?.[1] ?? '') + 'mug'
  const send = { action: 'submit', code, token: a.token, object, photo }
  const first = await move(send, db)
  const last = await move(send, db)
  assert.ok(!db.data.has(first.mine.src.slice(3)))
  assert.ok(!db.data.get(code).includes('base64'))
  const headers = {}
  const res = {
    status(n) { this.code = n; return this },
    setHeader(key, value) { headers[key] = value },
    end(bytes) { return bytes },
  }
  for (const src of [last.mine.src, a.players[0].avatar]) {
    const bytes = await getPhoto({ method: 'GET', query: { id: src.slice(3) } }, res, db)
    assert.equal(res.code, 200)
    assert.equal(headers['X-Content-Type-Options'], 'nosniff')
    assert.equal(headers['Content-Type'], 'image/png')
    assert.equal(Buffer.from(bytes).toString('base64'), photo.split(',')[1])
  }
  db.record = async () => { throw Error('offline') }
  t.mock.method(console, 'warn', () => {})
  assert.equal((await move({ ...send, token: b.token }, db)).phase, 'results')
  assert.equal(console.warn.mock.callCount(), 1)
})

test('a wrong-code limit never blocks real joins, even during a burst', async (t) => {
  const db = stub()
  const attempts = []
  db.allow = async (ip, action) => { attempts.push(action); return action === 'create' }
  for (const [key, fn] of Object.entries(db))
    if (typeof fn === 'function') t.mock.method(store, key, fn)
  const send = async (body, type = 'application/json') => {
    const req = { method: 'POST', headers: { 'content-type': type }, body }
    return handler(req, {
      setHeader() {},
      status(n) { this.code = n; return this },
      json(data) { return { status: this.code, ...data } },
    })
  }
  const key = crypto.randomUUID()
  const a = await send({ action: 'create', name: 'A', key, order: 1 })
  assert.equal((await send({ action: 'create', key, order: 1 })).code, a.code)
  assert.equal((await send({ action: 'join', code: '000', name: 'B' })).status, 429)
  const join = { action: 'join', code: a.code, name: 'B' }
  const guests = await Promise.all(Array.from({ length: 45 }, () => send({ ...join, key: crypto.randomUUID() })))
  assert.ok(guests.every((p) => p.status === 200))
  assert.equal(guests.at(-1).total, 46)
  assert.ok(db.commits < 10)
  assert.deepEqual(attempts, ['create', 'join'])
  assert.equal((await send(JSON.stringify({ action: 'away', code: a.code, token: a.token }), 'text/plain')).status, 200)
})
