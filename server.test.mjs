import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { rarity } from './objects.mjs'
import { createServer } from './server.mjs'

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

// Exercise the public HTTP contract with independent rooms and a controlled clock.
async function game(t, count, settings = {}) {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  // Always draws an attribute prompt, or a letter prompt when set to 0.
  t.mock.method(Math, 'random', () => settings.random ?? 0.99)
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api'
  async function move(player, action, options = {}, status = 200) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action,
        code: player?.code,
        token: player?.token,
        object: action === 'submit' ? 'mug' : undefined,
        ...options,
      }),
    })
    const result = await response.json()
    assert.equal(response.status, status, result.error)
    if (status !== 200) assert.ok(result.error)
    return result
  }
  const host = await move(null, 'create', {
    name: 'Host',
    seconds: 60,
    rounds: 1,
    solo: count === 1,
    ...settings,
  })
  const players = [host]
  for (let i = 1; i < count; i++) {
    players.push(
      await move({ code: host.code }, 'join', { name: 'Player ' + i })
    )
  }
  return {
    players,
    move,
    elapse(seconds) {
      now += seconds * 1000
    },
  }
}

test('solo awards one find and rejects photos from skipped or previous hunts', async (t) => {
  const {
    players: [a],
    move,
  } = await game(t, 1, { rounds: 3 })
  await move(a, 'join', { name: 'Visitor' }, 409)
  const first = await move(a, 'start')
  const skipped = await move(a, 'skip')
  assert.ok(first.huntId)
  assert.notEqual(skipped.huntId, first.huntId)
  assert.notEqual(skipped.prompt, first.prompt)
  await move(a, 'submit', { photo, huntId: first.huntId }, 409)
  const result = await move(a, 'submit', { photo, huntId: skipped.huntId })
  assert.equal(result.phase, 'results')
  assert.equal(result.players[0].score, rarity('mug'))
  assert.equal(result.entries[0].object, 'mug')
  assert.equal(result.entries[0].photo, photo)
  const second = await move(a, 'next')
  assert.equal(second.round, 2)
  assert.notEqual(second.huntId, skipped.huntId)
  await move(a, 'submit', { photo, huntId: skipped.huntId }, 409)
})

test('letter prompts and blank names are checked before a photo counts', async (t) => {
  const {
    players: [a],
    move,
  } = await game(t, 1, { random: 0 })
  assert.equal((await move(a, 'start')).prompt, 'Starts with A')
  await move(a, 'submit', { photo, object: ' ' }, 400)
  await move(a, 'submit', { photo, object: 'a mug' }, 400)
  const result = await move(a, 'submit', { photo, object: ' An  abacus ' })
  assert.equal(result.phase, 'results')
  assert.equal(result.entries[0].object, 'An abacus')
})

test('two players score by rarity, anyone continues and replay resets scores', async (t) => {
  const {
    players: [a, b],
    move,
  } = await game(t, 2)
  await move(b, 'start', {}, 403)
  const hunt = await move(a, 'start')
  await move(b, 'submit', { photo, object: 'slide rule' })
  await move(b, 'submit', { photo }, 409)
  await move(a, 'skip', {}, 409)
  const result = await move(a, 'submit', { photo })
  assert.equal(result.phase, 'results')
  assert.deepEqual(
    result.players.map((p) => p.score),
    [rarity('mug'), rarity('slide rule')]
  )
  assert.ok(rarity('slide rule') > rarity('mug'))
  const from = 'results1'
  assert.equal((await move(b, 'next', { from })).phase, 'end')
  assert.equal((await move(a, 'next', { from })).phase, 'end')
  const again = await move(b, 'next', { from: 'end1' })
  assert.equal(again.phase, 'hunt')
  assert.equal(again.round, 1)
  assert.deepEqual(
    again.players.map((p) => p.score),
    [0, 0]
  )
  assert.deepEqual(again.entries, [])
})

test('group voting hides names, blocks self and repeat votes, then reveals scores', async (t) => {
  const {
    players: [a, b, c],
    move,
  } = await game(t, 3)
  await move(a, 'start')
  await move(a, 'submit', { photo })
  assert.deepEqual((await move(b, 'state')).entries, [])
  await move(b, 'submit', { photo })
  const vote = await move(c, 'submit', { photo })
  assert.equal(vote.phase, 'vote')
  assert.ok(
    vote.entries.every(
      (e) =>
        !e.name &&
        !e.playerId &&
        e.votes === undefined &&
        e.points === undefined &&
        e.object &&
        e.photo
    )
  )
  assert.ok(vote.players.every((p) => !p.token))
  const cached = await move(a, 'state', {
    have: vote.entries.map((e) => e.id),
  })
  assert.ok(cached.entries.every((e) => !e.photo))
  const target = cached.entries.find((e) => e.mine).id
  await move(a, 'vote', { target }, 400)
  await move(b, 'vote', { target })
  await move(b, 'vote', { target }, 409)
  await move(c, 'vote', { target })
  const result = await move(a, 'vote', {
    target: vote.entries.find((e) => e.mine).id,
  })
  assert.equal(result.phase, 'results')
  assert.deepEqual(
    result.players.map((p) => p.score),
    [200, 0, 100]
  )
  assert.equal(result.entries.find((e) => e.id === target).votes, 2)
  assert.equal(result.entries.find((e) => e.id === target).name, 'Host')
  assert.deepEqual((await move(a, 'state')).players, result.players)
})

test('deadlines advance without all players and leaving transfers control', async (t) => {
  const {
    players: [a, b, c],
    move,
    elapse,
  } = await game(t, 3, { rounds: 3 })
  await move(a, 'start')
  await move(a, 'submit', { photo })
  await move(b, 'submit', { photo })
  elapse(65)
  await move(c, 'submit', { photo }, 409)
  const vote = await move(c, 'state')
  assert.equal(vote.phase, 'vote')
  assert.equal(vote.remaining, 29)
  await move(c, 'vote', { target: vote.entries[0].id })
  elapse(30)
  const results = await move(a, 'state')
  assert.equal(results.phase, 'results')
  assert.equal(results.entries[0].votes, 1)
  await move(a, 'leave')
  await move(a, 'state', {}, 404)
  assert.equal((await move(b, 'state')).host, b.me)
  await move(b, 'next')
  elapse(64)
  const empty = await move(c, 'state')
  assert.equal(empty.phase, 'results')
  assert.deepEqual(empty.entries, [])
  await move(b, 'leave')
  await move(c, 'leave')
  await move(c, 'state', {}, 404)
})

test('latecomers join a running game by three-number code', async (t) => {
  const {
    players: [a, b],
    move,
  } = await game(t, 2)
  assert.match(a.code, /^[1-9]\d\d$/)
  await move(a, 'start')
  await move(a, 'submit', { photo })
  const c = await move({ code: a.code }, 'join', { name: 'Late' })
  assert.equal(c.phase, 'hunt')
  await move(b, 'submit', { photo })
  const vote = await move(c, 'submit', { photo })
  assert.equal(vote.phase, 'vote')
  const d = await move({ code: a.code }, 'join', { name: 'Later' })
  assert.equal(d.entries.length, 3)
  for (const p of [a, b, c, d]) {
    const target = vote.entries.find((e) => p !== c || !e.mine).id
    const own = (await move(p, 'state')).entries.find((e) => e.mine)?.id
    await move(p, 'vote', {
      target: own === target ? vote.entries.find((e) => e.id !== own).id : target,
    })
  }
  assert.equal((await move(d, 'state')).phase, 'results')
  await move({ code: '000' }, 'join', { name: 'Lost' }, 404)
})

test('a crowd votes on fair samples and follows its host', async (t) => {
  const { players, move, elapse } = await game(t, 60)
  const [host, guest] = players
  await move(host, 'start')
  const finders = players.slice(0, 41)
  for (const p of finders) await move(p, 'submit', { photo })
  elapse(65)
  const seen = {}
  for (const p of players) {
    const view = await move(p, 'state')
    assert.equal(view.total, 60)
    assert.ok(view.players.length <= 10)
    assert.ok(view.entries.length >= 5 && view.entries.length <= 6)
    assert.ok(view.entries.every((e) => !e.mine && e.photo))
    for (const e of view.entries) seen[e.id] = (seen[e.id] || 0) + 1
    await move(p, 'vote', { target: view.entries[0].id })
  }
  const counts = Object.values(seen)
  assert.equal(counts.length, 41)
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 5, counts.join())
  const from = 'results1'
  const stay = await move(guest, 'next', { from })
  assert.equal(stay.phase, 'results')
  assert.equal(stay.canNext, false)
  elapse(31)
  assert.equal((await move(guest, 'state')).canNext, true)
  assert.equal((await move(host, 'next', { from })).phase, 'end')
})

test('the host can lock the room and remove a player by photo', async (t) => {
  const {
    players: [a, b, c],
    move,
    elapse,
  } = await game(t, 3)
  await move(b, 'lock', { locked: true }, 403)
  await move(a, 'lock', { locked: true })
  await move({ code: a.code }, 'join', { name: 'Stranger' }, 409)
  // Someone already in the room can still come back.
  const back = await move({ code: a.code }, 'join', { name: 'x', key: c.token })
  assert.equal(back.me, c.me)
  await move(a, 'start')
  await move(a, 'submit', { photo })
  await move(b, 'submit', { photo, object: 'bad thing' })
  elapse(62)
  // Inside the grace period, so a slow upload still counts.
  const vote = await move(c, 'submit', { photo })
  assert.equal(vote.phase, 'vote')
  const target = vote.entries.find((e) => e.object === 'bad thing').id
  await move(c, 'remove', { target }, 403)
  const after = await move(a, 'remove', { target })
  assert.equal(after.total, 2)
  assert.ok(after.entries.every((e) => e.id !== target))
  await move(b, 'state', {}, 404)
})
