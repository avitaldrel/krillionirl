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
  const answers = []
  const server = createServer(answers).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api'
  async function move(player, action, options = {}, status = 200) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': action === 'away' ? 'text/plain;charset=UTF-8' : 'application/json' },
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
    answers,
    get: (path) => fetch(new URL(path, endpoint)),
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
  assert.equal(result.entries[0].src, '/p/' + result.entries[0].id)
  assert.equal(result.live, false)
  assert.ok(!JSON.stringify(result).includes('data:image'))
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

test('two players score by rarity, host continues and replay resets scores', async (t) => {
  const {
    players: [a, b],
    move,
  } = await game(t, 2)
  await move(b, 'start', {}, 403)
  const hunt = await move(a, 'start')
  await move(b, 'submit', { photo, object: 'slide rule' })
  const edited = await move(b, 'submit', { object: 'slide rule' })
  assert.equal(edited.mine.object, 'slide rule')
  await move(a, 'skip', {}, 409)
  const result = await move(a, 'submit', { photo })
  assert.equal(result.phase, 'results')
  assert.deepEqual(
    result.players.map((p) => p.score),
    [rarity('mug'), rarity('slide rule')]
  )
  assert.ok(rarity('slide rule') > rarity('mug'))
  const from = 'results1'
  assert.equal((await move(b, 'next', { from })).phase, 'results')
  assert.equal((await move(a, 'next', { from })).phase, 'end')
  assert.equal((await move(b, 'next', { from: 'end1' })).phase, 'end')
  const again = await move(a, 'next', { from: 'end1' })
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
        e.src && !e.photo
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
  assert.equal(vote.remaining, 44)
  await move(c, 'vote', { target: vote.entries[0].id })
  elapse(45)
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
  const { players, move, elapse } = await game(t, 250)
  const [host, guest] = players
  await move(host, 'start')
  await move(host, 'join', { name: 'Extra' }, 409)
  const finders = players.slice(0, 200)
  for (const p of finders) await move(p, 'submit', { photo })
  elapse(65)
  const seen = {}
  for (const p of players) {
    const view = await move(p, 'state')
    assert.equal(view.total, 250)
    assert.equal(view.voteSeconds, 60)
    assert.ok(view.players.length <= 10)
    assert.ok(view.entries.length >= 5 && view.entries.length <= 6)
    assert.ok(view.entries.every((e) => !e.mine && e.src))
    for (const e of view.entries) seen[e.id] = (seen[e.id] || 0) + 1
    await move(p, 'vote', { target: view.entries[0].id })
  }
  const counts = Object.values(seen)
  assert.equal(counts.length, 200)
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 5, counts.join())
  const current = await move(host, 'state')
  if (current.phase === 'vote') {
    assert.equal(current.tiebreak, true)
    assert.ok(current.entries.length <= 6)
    assert.equal(current.voteSeconds, 20)
    await move(players.at(-1), 'vote', { target: current.entries[0].id })
    elapse(21)
    await move(host, 'state')
  }
  const from = 'results1'
  const stay = await move(guest, 'next', { from })
  assert.equal(stay.phase, 'results')
  assert.equal(stay.canNext, false)
  elapse(59)
  assert.equal((await move(guest, 'state')).canNext, false)
  elapse(1)
  assert.equal((await move(guest, 'state')).canNext, true)
  assert.equal((await move(host, 'next', { from })).phase, 'end')
  elapse(61)
  await move(host, 'state')
  assert.equal((await move(guest, 'next')).phase, 'end')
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


test('lost replies and out-of-order edits keep one seat and the newest answer', async (t) => {
  const key = crypto.randomUUID()
  const { players: [a, b], move, get } = await game(t, 2, { key, avatar: photo, order: 1 })
  const back = await move(null, 'create', { key, order: 1 })
  assert.equal(back.code, a.code)
  assert.equal(back.me, a.me)
  assert.equal(back.total, 2)
  await move(a, 'lock', { locked: true, order: 2 })
  const rejoin = await move(a, 'join', { name: 'Guest', key: b.token })
  assert.equal(rejoin.me, b.me)
  const hunt = await move(a, 'start', { order: 3 })
  assert.deepEqual(await move(a, 'start', { order: 3 }), hunt)
  const first = await move(a, 'submit', { order: 4, photo })
  const edited = await move(a, 'submit', { order: 6, object: 'x'.repeat(60) })
  assert.equal(edited.mine.src, first.mine.src)
  assert.equal(edited.mine.object.length, 60)
  await move(a, 'submit', { order: 7, object: 'x'.repeat(61) }, 400)
  const latest = await move(a, 'submit', { order: 7, object: 'new', photo })
  assert.notEqual(latest.mine.src, first.mine.src)
  assert.deepEqual(await move(a, 'submit', { order: 5, photo }), latest)
  assert.deepEqual(await move(a, 'submit', { order: 7, photo }), latest)
  assert.equal((await get(first.mine.src)).status, 404)
  assert.equal(latest.submits, 1)
  for (const path of [a.players[0].avatar, latest.mine.src]) {
    assert.match(path, /^\/p\/[a-f0-9-]{36}$/)
    const file = await get(path)
    assert.equal(file.headers.get('content-type'), 'image/png')
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff')
    assert.match(file.headers.get('cache-control'), /max-age=600/)
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), photo.split(',')[1])
  }
  const picture = { key, avatar: photo, order: 8 }
  const changed = await move(a, 'join', picture)
  assert.notEqual(changed.players[0].avatar, a.players[0].avatar)
  assert.deepEqual(await move(a, 'join', picture), changed)
  assert.equal((await get(a.players[0].avatar)).status, 404)
  await move(a, 'leave', { order: 9 })
  await move(a, 'leave', { order: 9 })
  assert.equal((await get(latest.mine.src)).status, 404)
  assert.equal((await get(a.players[0].avatar)).status, 404)
  await move(b, 'leave', { order: 1 })
  await move(b, 'leave', { order: 1 })
})

test('rooms last a day, photos one hour. Bad image encodings are rejected', async (t) => {
  const { players: [a, b], move, get, elapse } = await game(t, 2, { avatar: 'creature:11' })
  assert.equal(a.players[0].avatar, 'creature:11')
  for (const avatar of ['creature:12', 'x'.repeat(30_001), photo.replace('png', 'jpeg')]) {
    const visitor = await move(a, 'join', { avatar, name: 'Z' })
    assert.equal(visitor.players.at(-1).avatar, null)
    await move(visitor, 'leave')
  }
  await move(a, 'start')
  for (const bad of [null, '', 'data:image/jpeg;base64,AAAA', photo.replace('png', 'jpeg'),
    photo.replace('png', 'svg+xml'), photo + '=', photo.slice(0, -1), photo + '\n'])
    await move(a, 'submit', { photo: bad }, 400)
  const { mine } = await move(a, 'submit', { photo })
  elapse(3601)
  assert.equal((await get(mine.src)).status, 404)
  elapse(22 * 3600)
  assert.equal((await move(b, 'state')).code, a.code)
  elapse(24 * 3600)
  await move(b, 'state', {}, 404)
})

test('beacons have a grace period, presence transfers the host and releases voting', async (t) => {
  const { players: [a, b, c], move, elapse } = await game(t, 3)
  await move(a, 'away')
  elapse(29)
  assert.equal((await move(b, 'state')).host, a.me)
  elapse(2)
  const away = await move(b, 'state')
  assert.equal(away.host, b.me)
  assert.equal(away.players[0].away, true)
  await move(b, 'start')
  assert.equal((await move(a, 'state')).host, a.me)
  await move(a, 'away')
  await move(b, 'submit', { photo })
  await move(c, 'submit', { photo })
  elapse(31)
  const vote = await move(b, 'state')
  assert.equal(vote.phase, 'vote')
  assert.equal(vote.remaining, 45)
  for (const p of [b, c]) {
    const view = await move(p, 'state')
    await move(p, 'vote', { target: view.entries.find((e) => !e.mine).id })
  }
  const result = await move(b, 'state')
  assert.equal(result.phase, 'results')
  assert.ok(result.entries.every((e) => e.winner))
  elapse(121)
  assert.equal((await move(c, 'state')).host, c.me)
  assert.equal((await move(a, 'state')).host, a.me)
})

async function tiedRound(t) {
  const g = await game(t, 4, { seconds: 180, random: 0 })
  const { move, players } = g
  const hunt = await move(players[0], 'start')
  assert.equal(hunt.remaining, 180)
  assert.equal(hunt.judge, 'niche')
  assert.equal(hunt.prompt, 'Starts with A')
  for (const [i, p] of players.entries())
    await move(p, 'submit', { photo, object: 'find ' + i })
  const first = await move(players[0], 'state')
  const id = (i) => first.entries.find((e) => e.object === 'find ' + i).id
  for (const [i, p] of players.entries()) {
    const vote = { target: id([1, 0, 0, 1][i]), order: 10 }
    const result = await move(p, 'vote', vote)
    assert.deepEqual(await move(p, 'vote', vote), result)
  }
  const revote = await move(players[0], 'state')
  assert.equal(revote.tiebreak, true)
  assert.equal(revote.voteSeconds, 20)
  assert.equal(revote.remaining, 20)
  assert.equal(revote.canVote, false)
  assert.deepEqual(revote.entries.map((e) => e.id).sort(), [id(0), id(1)].sort())
  await move(players[0], 'vote', { target: id(1) }, 409)
  await move(players[2], 'vote', { target: id(3) }, 400)
  return { ...g, id }
}

test('one revote awards only a 50 point bonus and keeps original votes', async (t) => {
  const { players: [a, b, c, d], move, id, answers } = await tiedRound(t)
  await move(c, 'vote', { target: id(1) })
  const win = await move(d, 'vote', { target: id(1) })
  assert.equal(win.phase, 'results')
  assert.deepEqual(win.players.map((p) => p.score), [200, 250, 0, 0])
  assert.deepEqual(win.entries.filter((e) => e.winner).map((e) => e.id), [id(1)])
  assert.equal(win.entries.find((e) => e.winner).votes, 2)
  assert.equal(answers.length, 4)
  assert.deepEqual((await move(a, 'next')).champions, [b.me])
})

test('a shared round leads to exactly one sudden death, with outsiders voting', async (t) => {
  const { players: [a, b, c, d], move, id } = await tiedRound(t)
  await move(c, 'vote', { target: id(0) })
  const result = await move(d, 'vote', { target: id(1) })
  assert.equal(result.phase, 'results')
  assert.equal(result.entries.filter((e) => e.winner).length, 2)
  const sudden = await move(a, 'next', { from: 'results1', order: 11 })
  assert.equal(sudden.tiebreak, true)
  assert.equal(sudden.judge, 'funny')
  assert.equal(sudden.canHunt, true)
  assert.equal((await move(c, 'state')).canHunt, false)
  await move(c, 'submit', { photo }, 409)
  await move(a, 'submit', { photo })
  const vote = await move(b, 'submit', { photo })
  assert.equal(vote.canVote, false)
  assert.equal(vote.phase, 'vote')
  await move(a, 'vote', { target: vote.entries[0].id }, 409)
  await move(c, 'vote', { target: vote.entries[0].id })
  const shared = await move(d, 'vote', { target: vote.entries[1].id })
  assert.equal(shared.phase, 'results')
  assert.ok(shared.entries.every((e) => e.winner))
  const end = await move(a, 'next', { order: 12 })
  assert.deepEqual(end.champions, [a.me, b.me])
  assert.deepEqual(await move(a, 'next', { order: 12 }), end)
})

test('pairs always use rarity and can continue after a minute on each screen', async (t) => {
  const { players: [a, b], move, elapse } = await game(t, 2, { judge: 'weird' })
  const hunt = await move(a, 'start')
  assert.equal(hunt.judgeMode, 'weird')
  assert.equal(hunt.judge, 'niche')
  await move(a, 'submit', { photo })
  await move(b, 'submit', { photo })
  elapse(60)
  const sudden = await move(b, 'next')
  assert.equal(sudden.tiebreak, true)
  await move(a, 'submit', { photo })
  await move(b, 'submit', { object: 'abacus', photo })
  const end = await move(a, 'next')
  assert.deepEqual(end.champions, [b.me])
  elapse(59)
  assert.equal((await move(b, 'next')).phase, 'end')
  elapse(1)
  assert.equal((await move(b, 'next')).phase, 'hunt')
})
