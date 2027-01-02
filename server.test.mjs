import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { rarity } from './objects.mjs'
import { letterPrompts, pickPrompt, prompts } from './prompts.mjs'
import * as screens from './public/screens.js'
import { play } from './rules.mjs'
import { createServer } from './server.mjs'

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

// Exercise the public HTTP contract with independent rooms and a controlled clock.
async function game(t, count, settings = {}) {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  t.mock.method(Math, 'random', () => settings.random ?? 0.99)
  const answers = []
  const rooms = new Map()
  const server = createServer(answers, rooms).listen(0, '127.0.0.1')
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
    rounds: settings.rounds ?? 3,
    ...settings,
  })
  // Existing single-round rooms remain supported. Seed this legacy fixture directly
  // rather than allowing new hosts to select an obsolete duration.
  if (settings.rounds === undefined) rooms.get(host.code).rounds = 1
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

// Everyone sends a photo and votes for the first player, who votes for the second.
async function playRound(move, players) {
  for (const [i, p] of players.entries()) await move(p, 'submit', { photo, object: 'find ' + i })
  const ids = []
  for (const p of players) ids.push((await move(p, 'state')).entries.find((e) => e.mine).id)
  let last
  for (const [i, p] of players.entries()) last = await move(p, 'vote', { target: ids[i ? 0 : 1] })
  return last
}

test('a round awards one find each and rejects photos from skipped or previous hunts', async (t) => {
  const { players, move } = await game(t, 3, { rounds: 3 })
  const [a] = players
  const first = await move(a, 'start')
  const skipped = await move(a, 'skip')
  assert.ok(first.huntId)
  assert.notEqual(skipped.huntId, first.huntId)
  assert.notEqual(skipped.prompt, first.prompt)
  await move(a, 'submit', { photo, huntId: first.huntId }, 410)
  await move(a, 'submit', { photo, huntId: skipped.huntId })
  const result = await playRound(move, players)
  assert.equal(result.phase, 'results')
  assert.equal(result.entries.length, 3)
  assert.deepEqual(result.players.map((p) => p.score), [200, 100, 0])
  assert.equal(result.entries[0].src, '/p/' + result.entries[0].id)
  assert.equal(result.live, false)
  assert.ok(!JSON.stringify(result).includes('data:image'))
  const second = await move(a, 'next')
  assert.equal(second.round, 2)
  assert.notEqual(second.huntId, skipped.huntId)
  await move(a, 'submit', { photo, huntId: skipped.huntId }, 410)
})

test('names are tidied and long ones are refused', async (t) => {
  const { players: [a], move } = await game(t, 3)
  await move(a, 'start')
  await move(a, 'submit', { photo, object: 'x'.repeat(61) }, 400)
  assert.equal((await move(a, 'submit', { photo, object: ' An  abacus ' })).mine.object, 'An abacus')
})

test('only a real, rare object gets the top score, never nonsense or a typo', () => {
  for (const name of ['asdf', 'qwerty', 'idk', 'idk lol', 'stuff', 'a weird thing', 'zzz', 'dfkjhdf', '123', '???', 'x', 'mug asdf', 'a mug lol'])
    assert.equal(rarity(name), 10, name)
  for (const [typo, meant] of [['mugg', 'mug'], ['toothbrsh', 'toothbrush'], ['pillwo', 'pillow'], ['vacum cleaner', 'vacuum cleaner'], ['metronme', 'metronome']])
    assert.equal(rarity(typo), rarity(meant), typo)
  // Meant something rare, yet a typo is never certain.
  assert.equal(rarity('astrolab'), 70)
  for (const name of ['Astrolabe', 'an old sextant', 'bust of Lincoln', 'sombreros', 'slide rule']) assert.equal(rarity(name), 100, name)
  // Brands and other languages are not nonsense, just not certain.
  for (const name of ['Labubu', 'PS5', 'рука']) assert.equal(rarity(name), 40, name)
})

test('a tie that votes cannot settle goes to the rarer object, without bonus points', async (t) => {
  const g = await game(t, 3)
  const { players, move } = g
  const names = ['mug', 'sextant', 'stapler']
  const circle = async () => {
    for (const [i, p] of players.entries()) await move(p, 'submit', { photo, object: names[i] })
    const { entries } = await move(players[0], 'state')
    let last
    for (const [i, p] of players.entries())
      last = await move(p, 'vote', { target: entries.find((e) => e.object === names[(i + 1) % 3]).id })
    return last
  }
  await move(players[0], 'start')
  const result = await circle()
  assert.equal(result.phase, 'results')
  assert.deepEqual(result.entries.filter((e) => e.winner).map((e) => [e.object, e.votes, e.points, e.rarer]), [['sextant', 1, 100, true]])
  assert.deepEqual(result.players.map((p) => p.score), [100, 100, 100])
  assert.equal((await move(players[0], 'next')).tiebreak, true)
})

test('a revote that ends level goes to the rarer object', async (t) => {
  const { players, move } = await game(t, 4)
  const names = ['mug', 'sextant', 'pen', 'pan']
  await move(players[0], 'start')
  for (const [i, p] of players.entries()) await move(p, 'submit', { photo, object: names[i] })
  const { entries } = await move(players[0], 'state')
  const id = (i) => entries.find((e) => e.object === names[i]).id
  for (const [i, to] of [1, 0, 0, 1].entries()) await move(players[i], 'vote', { target: id(to) })
  const again = await move(players[2], 'vote', { target: id(0) })
  assert.equal(again.tiebreak, true)
  const result = await move(players[3], 'vote', { target: id(1) })
  assert.deepEqual(result.entries.filter((e) => e.winner).map((e) => [e.object, e.points, e.rarer]), [['sextant', 300, true]])
})

test('three players vote, the host continues and replay resets scores', async (t) => {
  const { players, move } = await game(t, 3)
  const [a, b] = players
  await move(b, 'start', {}, 403)
  await move(a, 'start')
  await move(b, 'submit', { photo, object: 'slide rule' })
  const edited = await move(b, 'submit', { object: 'slide rule' })
  assert.equal(edited.mine.object, 'slide rule')
  await move(a, 'skip', {}, 403)
  const result = await playRound(move, players)
  assert.equal(result.phase, 'results')
  assert.deepEqual(result.players.map((p) => p.score), [200, 100, 0])
  const from = 'results1'
  assert.equal((await move(b, 'next', { from })).phase, 'results')
  assert.equal((await move(a, 'next', { from })).phase, 'end')
  assert.equal((await move(b, 'next', { from: 'end1' })).phase, 'end')
  const again = await move(a, 'next', { from: 'end1' })
  assert.equal(again.phase, 'lobby')
  assert.equal(again.round, 0)
  assert.deepEqual(
    again.players.map((p) => p.score),
    [0, 0, 0]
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
  await move(b, 'vote', { target }, 410)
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
    players: [a, b, c, d],
    move,
    elapse,
  } = await game(t, 4, { rounds: 3 })
  await move(a, 'start')
  await move(a, 'submit', { photo })
  await move(b, 'submit', { photo })
  elapse(79)
  await move(c, 'submit', { photo }, 410)
  const vote = await move(c, 'state')
  assert.equal(vote.phase, 'vote')
  assert.equal(vote.remaining, 42)
  await move(c, 'vote', { target: vote.entries[0].id })
  elapse(45)
  const results = await move(a, 'state')
  assert.equal(results.phase, 'results')
  assert.equal(results.entries[0].votes, 1)
  await move(a, 'leave')
  await move(a, 'state', {}, 404)
  assert.equal((await move(b, 'state')).host, b.me)
  await move(b, 'next')
  elapse(66)
  const empty = await move(c, 'state')
  assert.equal(empty.phase, 'results')
  assert.deepEqual(empty.entries, [])
  for (const p of [b, c, d]) await move(p, 'leave')
  await move(c, 'state', {}, 404)
})

test('latecomers join a running game by room code, in capitals or not', async (t) => {
  const {
    players: [a, b, e],
    move,
  } = await game(t, 3)
  assert.match(a.code, /^[A-Z]{2}[2-9]$/)
  await move(a, 'start')
  await move(a, 'submit', { photo })
  const c = await move({ code: a.code.toLowerCase() }, 'join', { name: 'Late' })
  assert.equal(c.phase, 'hunt')
  await move(b, 'submit', { photo })
  await move(e, 'submit', { photo })
  const vote = await move(c, 'submit', { photo })
  assert.equal(vote.phase, 'vote')
  const d = await move({ code: a.code }, 'join', { name: 'Later' })
  assert.equal(d.entries.length, 4)
  for (const p of [a, b, e, c, d]) {
    const target = vote.entries.find((e) => p !== c || !e.mine).id
    const own = (await move(p, 'state')).entries.find((e) => e.mine)?.id
    await move(p, 'vote', {
      target: own === target ? vote.entries.find((e) => e.id !== own).id : target,
    })
  }
  assert.equal((await move(d, 'state')).phase, 'results')
  await move({ code: '000' }, 'join', { name: 'Lost' }, 404)
})

test('somebody new gets in at every moment of a game, and the end leads back to the lobby', async (t) => {
  const { players: [a, b, c, d], move } = await game(t, 4)
  const { code } = a
  let people = 4
  const arrive = async (phase, tiebreak = false) => {
    const s = await move({ code }, 'join', { name: 'New ' + phase })
    assert.deepEqual([s.phase, s.tiebreak, s.total], [phase, tiebreak, ++people])
    assert.ok(s.players.some((p) => p.id === s.me))
    return s
  }
  const find = (s, p) => s.entries.find((e) => e.object === 'find ' + p.me).id
  const submit = (p) => move(p, 'submit', { photo, object: 'find ' + p.me })

  const early = await arrive('lobby')
  await move(a, 'start')
  // In the hunt: a photo of their own, in the same round.
  const hunter = await arrive('hunt')
  assert.equal(hunter.canHunt, true)
  for (const p of [a, b, c, d, early]) await submit(p)
  const vote = await submit(hunter)
  assert.equal(vote.phase, 'vote')
  // In the vote: a vote. Theirs makes it three each, which is a tie.
  const voter = await arrive('vote')
  assert.equal(voter.canVote, true)
  for (const [p, rival] of [[a, b], [c, b], [d, b], [b, a], [early, a], [hunter, a]])
    await move(p, 'vote', { target: find(vote, rival) })
  const tie = await move(voter, 'vote', { target: find(vote, c) })
  assert.deepEqual([tie.phase, tie.tiebreak], ['vote', true])
  const second = await arrive('vote', true)
  assert.equal(second.canVote, true)
  const others = [c, d, early, hunter, voter, second]
  for (const [i, p] of others.entries()) await move(p, 'vote', { target: find(vote, i % 2 ? a : b) })
  const watcher = await arrive('results')
  assert.equal(watcher.entries.filter((e) => e.winner).length, 2)

  // Level after the last round. Newcomers watch sudden death and vote in it.
  assert.equal((await move(a, 'next', { from: 'results1' })).phase, 'hunt')
  const late = await arrive('hunt', true)
  assert.equal(late.canHunt, false)
  await submit(a)
  const last = await submit(b)
  for (const p of [...others, watcher, late]) await move(p, 'vote', { target: find(last, b) })
  assert.equal((await move(a, 'next', { from: 'results2' })).phase, 'end')
  const end = await arrive('end')
  assert.deepEqual(end.champions, [b.me])

  // Back in the same room: everyone is there, and the door is open.
  const lobby = await move(a, 'next', { from: 'end2' })
  assert.deepEqual([lobby.phase, lobby.code, lobby.host, lobby.round, lobby.total], ['lobby', code, a.me, 0, people])
  assert.deepEqual([lobby.prompt, lobby.entries, lobby.tied], ['', [], []])
  assert.ok(lobby.players.every((p) => p.score === 0 && !p.left))
  // A second tap on the last screen does not start anything.
  assert.equal((await move(a, 'next', { from: 'end2' })).phase, 'lobby')
  const friend = await arrive('lobby')
  await move(friend, 'start', {}, 403)
  const again = await move(a, 'start')
  assert.deepEqual([again.phase, again.round, again.total], ['hunt', 1, people])
  assert.equal((await move(friend, 'state')).canHunt, true)
})

test('a crowd votes on fair samples and follows its host', async (t) => {
  const { players, move, elapse } = await game(t, 250)
  const [host, guest] = players
  await move(host, 'start')
  await move(host, 'join', { name: 'Extra' }, 403)
  const finders = players.slice(0, 200)
  for (const p of finders) await move(p, 'submit', { photo })
  elapse(79)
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
  await move({ code: a.code }, 'join', { name: 'Stranger' }, 403)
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
  await move(b, 'state', {}, 403)
})


test('lost replies and out-of-order edits keep one seat and the newest answer', async (t) => {
  const key = crypto.randomUUID()
  const { players: [a, b], move, get } = await game(t, 3, { key, avatar: photo, order: 1 })
  const back = await move(null, 'create', { key, order: 1 })
  assert.equal(back.code, a.code)
  assert.equal(back.me, a.me)
  assert.equal(back.total, 3)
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
  assert.equal(changed.me, a.me)
  assert.equal(changed.total, 3)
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
  const { players: [a, b], move, get, elapse } = await game(t, 3, { avatar: 'creature:11' })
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
  // Two minutes in the lobby, where the host is often away sending the invite.
  elapse(119)
  assert.equal((await move(b, 'state')).host, a.me)
  elapse(2)
  const away = await move(b, 'state')
  assert.equal(away.host, b.me)
  assert.equal(away.players[0].away, true)
  await move(c, 'state')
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
  assert.equal(hunt.remaining, 192)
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
  assert.deepEqual(revote.tied, [], 'names would reveal whose photos these are')
  assert.equal(revote.voteSeconds, 20)
  assert.equal(revote.remaining, 20)
  assert.equal(revote.canVote, false)
  assert.deepEqual(revote.entries.map((e) => e.id).sort(), [id(0), id(1)].sort())
  await move(players[0], 'vote', { target: id(1) }, 410)
  await move(players[2], 'vote', { target: id(3) }, 400)
  return { ...g, id }
}

test('a revote awards 100 points for each real vote', async (t) => {
  const { players: [a, b, c, d], move, id, answers } = await tiedRound(t)
  await move(c, 'vote', { target: id(1) })
  const win = await move(d, 'vote', { target: id(1) })
  assert.equal(win.phase, 'results')
  assert.deepEqual(win.players.map((p) => p.score), [200, 400, 0, 0])
  assert.deepEqual(win.entries.filter((e) => e.winner).map((e) => e.id), [id(1)])
  assert.equal(win.entries.find((e) => e.winner).votes, 4)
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
  assert.deepEqual(sudden.tied, [a.me, b.me])
  assert.equal(sudden.canHunt, true)
  assert.equal((await move(c, 'state')).canHunt, false)
  await move(c, 'submit', { photo }, 410)
  await move(a, 'submit', { photo })
  const vote = await move(b, 'submit', { photo })
  assert.equal(vote.canVote, false)
  assert.equal(vote.phase, 'vote')
  await move(a, 'vote', { target: vote.entries[0].id }, 410)
  await move(c, 'vote', { target: vote.entries[0].id })
  const shared = await move(d, 'vote', { target: vote.entries[1].id })
  assert.equal(shared.phase, 'results')
  assert.ok(shared.entries.every((e) => e.winner))
  const end = await move(a, 'next', { order: 12 })
  assert.deepEqual(end.champions, [a.me, b.me])
  assert.deepEqual(await move(a, 'next', { order: 12 }), end)
})

// `rivals` players draw level on votes. Anyone after them never votes.
async function level(t, rivals, others = 0) {
  const g = await game(t, rivals + others)
  const { players, move, elapse } = g
  await move(players[0], 'start')
  for (const [i, p] of players.entries()) await move(p, 'submit', { photo, object: 'find ' + i })
  const { entries } = await move(players[0], 'state')
  const id = (i) => entries.find((e) => e.object === 'find ' + i).id
  for (let i = 0; i < rivals; i++) await move(players[i], 'vote', { target: id((i + 1) % rivals) })
  if (others) elapse(46)
  return g
}
const other = (s, n = 0) => s.entries.filter((e) => !e.mine)[n].id

test('sudden death between everyone lets everyone vote, but never for themselves', async (t) => {
  const { players: [a, b, c], move } = await level(t, 3)
  const sudden = await move(a, 'next')
  assert.deepEqual(sudden.tied, [a.me, b.me, c.me])
  for (const p of [a, b, c]) await move(p, 'submit', { photo, object: 'last ' + p.me })
  const views = []
  for (const p of [a, b, c]) views.push(await move(p, 'state'))
  assert.ok(views.every((s) => s.phase === 'vote' && s.canVote && s.voters === 3))
  await move(a, 'vote', { target: views[0].entries.find((e) => e.mine).id }, 400)
  const forB = views[0].entries.find((e) => e.object === 'last ' + b.me).id
  await move(a, 'vote', { target: forB })
  await move(b, 'vote', { target: other(views[1]) })
  const result = await move(c, 'vote', { target: forB })
  assert.equal(result.phase, 'results')
  assert.deepEqual(result.entries.filter((e) => e.winner).map((e) => e.playerId), [b.me])
  assert.deepEqual((await move(a, 'next')).champions, [b.me])
})

test('sudden death that ends level again is shared at once', async (t) => {
  const { players, move } = await level(t, 3)
  await move(players[0], 'next')
  for (const p of players) await move(p, 'submit', { photo, object: 'last ' + p.me })
  const { entries } = await move(players[0], 'state')
  let last
  for (const [i, p] of players.entries())
    last = await move(p, 'vote', { target: entries.find((e) => e.object === 'last ' + players[(i + 1) % 3].me).id })
  assert.equal(last.phase, 'results')
  assert.equal(last.entries.filter((e) => e.winner).length, 3)
  const end = await move(players[0], 'next')
  assert.equal(end.phase, 'end')
  assert.equal(end.champions.length, 3)
})

test('when the only voter leaves a tie, three rivals vote and two share the win', async (t) => {
  for (const count of [3, 2])
    for (const scene of ['revote', 'sudden death'])
      for (const exit of ['away', 'leave']) await t.test(`${count} rivals, ${scene}, ${exit}`, async (t) => {
        const { players, move, elapse } = await level(t, count, 1)
        const rivals = players.slice(0, count)
        const voter = players[count]
        let view = await move(rivals[0], 'state')
        assert.equal(view.phase, 'vote')
        assert.equal(view.tiebreak, true)
        if (scene === 'sudden death') {
          elapse(21)
          assert.equal((await move(rivals[0], 'state')).phase, 'results')
          assert.equal((await move(rivals[0], 'next')).tied.length, count)
          for (const p of rivals) view = await move(p, 'submit', { photo })
          assert.equal(view.phase, 'vote')
        }
        assert.equal(view.canVote, false)
        assert.equal(view.voters, 1)
        assert.equal((await move(voter, 'state')).canVote, true)
        await move(voter, exit)
        // A revote lasts 20 seconds, so a phone that is merely away outlasts it.
        if (exit === 'away') elapse(scene === 'revote' ? 19 : 31)
        view = await move(rivals[0], 'state')
        if (exit === 'away' && scene === 'revote') return assert.equal(view.canVote, false)
        // Two are not enough to go on.
        if (count === 2 && exit === 'leave') {
          assert.equal(view.phase, 'end')
          // Nobody has a point yet while the only round is still in a revote.
          return assert.deepEqual(view.champions, scene === 'revote' ? [] : rivals.map((p) => p.me))
        }
        if (count === 2) {
          assert.equal(view.phase, 'results')
          return assert.equal(view.entries.filter((e) => e.winner).length, 2)
        }
        assert.equal(view.phase, 'vote')
        assert.equal(view.canVote, true)
        view = await move(rivals[0], 'vote', { target: other(view) })
        // Somebody coming back does not take the vote away from the others.
        if (exit === 'away') assert.equal((await move(voter, 'state')).canVote, true)
        assert.equal((await move(rivals[1], 'state')).canVote, true)
        if (exit === 'leave') {
          await move(rivals[2], 'leave')
          assert.equal((await move(rivals[0], 'state')).phase, 'end')
        }
      })
})

test('sudden death starts by itself, and a guest can play again after a minute', async (t) => {
  const { players, move, elapse } = await level(t, 3)
  const [a, b] = players
  elapse(18)
  const sudden = await move(b, 'state')
  assert.equal(sudden.tiebreak, true)
  await playRound(move, players)
  const end = await move(a, 'next')
  assert.deepEqual(end.champions, [a.me])
  elapse(59)
  assert.equal((await move(b, 'next')).phase, 'end')
  elapse(1)
  assert.equal((await move(b, 'next')).phase, 'lobby')
})

test('a game that drops to two ends with the points so far', async (t) => {
  for (const phase of ['hunt', 'vote', 'results']) for (const exit of ['leave', 'remove']) await t.test(`${phase}, ${exit}`, async (t) => {
    const { players, move, answers } = await game(t, 3, { rounds: 3 })
    const [a, b, c] = players
    await move(a, 'start')
    await playRound(move, players)
    if (phase !== 'results') await move(a, 'next')
    if (phase === 'vote') for (const p of players) await move(p, 'submit', { photo })
    assert.equal((await move(a, 'state')).phase, phase)
    await (exit === 'leave' ? move(c, 'leave') : move(a, 'remove', { target: c.me }))
    // The scores stay up when somebody leaves during them, and no round follows.
    const s = phase === 'results' && exit === 'leave' ? await move(a, 'next') : await move(a, 'state')
    assert.equal(s.phase, 'end')
    assert.deepEqual(s.champions, [a.me])
    assert.deepEqual(s.players.map((p) => p.score), [200, 100])
    assert.equal(answers.length, 3)
    assert.equal((await move(a, 'next')).phase, 'lobby')
    await move(a, 'start', {}, 403)
    await move({ code: a.code }, 'join', { name: 'Third' })
    assert.equal((await move(b, 'state')).phase, 'lobby')
    assert.equal((await move(a, 'start')).phase, 'hunt')
  })
})

test('nobody wins a round that nobody voted in', async (t) => {
  const { players, move, elapse } = await game(t, 3)
  const [a] = players
  await move(a, 'start')
  for (const p of players) await move(p, 'submit', { photo, object: 'mug' })
  elapse(300)
  const s = await move(a, 'state')
  assert.equal(s.phase, 'results')
  assert.ok(s.entries.every((e) => !e.winner && e.points === 0))
  assert.ok(s.players.every((p) => p.score === 0))
})

test('the normal set of short non-letter prompts does not repeat before exhausted', () => {
  assert.ok(prompts.length >= 40)
  assert.equal(new Set(prompts.map((p) => p.toLowerCase())).size, prompts.length)
  for (const p of prompts) {
    assert.ok(p.split(' ').length <= 6 && p.length <= 40, p)
    assert.doesNotMatch(p, /^(starts|ends) with/i)
  }
  const used = []
  while (used.length < prompts.length) {
    const prompt = pickPrompt(used)
    assert.ok(!used.includes(prompt), prompt)
    used.push(prompt)
  }
  const last = used.at(-1)
  for (let i = 0; i < 50; i++) {
    const again = [...used]
    assert.notEqual(pickPrompt(again), last)
    assert.deepEqual(again, [last])
  }
})

test('the host’s own prompts come first, never twice, and are never recorded', async (t) => {
  const own = [' Smells   like rain ', 'Older than Dave', '', 'older than dave', 'Made of rubber']
  const { players, move, answers } = await game(t, 3, { prompts: own, location: 'school', rounds: 5 })
  const [a] = players
  assert.equal('location' in a, false)
  const seen = [(await move(a, 'start')).prompt]
  for (let i = 0; i < prompts.length; i++) seen.push((await move(a, 'skip')).prompt)
  assert.deepEqual(seen.slice(0, 3).sort(), ['Made of rubber', 'Older than Dave', 'Smells like rain'])
  assert.equal(new Set(seen).size, seen.length)
  await playRound(move, players)
  assert.equal(answers.length, 3)
  // Neither are games with the host's own prompts, or test games.
  for (const settings of [{ prompts: ['Older than Dave'] }, { test: true }]) {
    const c = await move(null, 'create', settings)
    const guests = []
    for (const name of ['D', 'E']) guests.push(await move({ code: c.code }, 'join', { name }))
    await move(c, 'start')
    assert.equal((await playRound(move, [c, ...guests])).phase, 'results')
  }
  assert.equal(answers.length, 3)
  for (const bad of ['text', [7], ['no'], ['x'.repeat(61)], Array.from({ length: 31 }, (_, i) => 'prompt ' + i)])
    await move(null, 'create', { prompts: bad }, 400)
})

test('rounds follow each other by themselves, and the host can go sooner', async (t) => {
  const { players, move, elapse } = await game(t, 3, { rounds: 3 })
  const [a, b, c] = players
  const play = async () => {
    for (const p of players) await move(p, 'submit', { photo, object: 'mug' })
    const mine = (await move(b, 'state')).entries.find((e) => e.mine).id
    await move(a, 'vote', { target: mine })
    await move(c, 'vote', { target: mine })
    return move(b, 'vote', { target: (await move(a, 'state')).entries.find((e) => e.mine).id })
  }
  await move(a, 'start')
  const first = await play()
  assert.equal(first.phase, 'results')
  // The winner's photo and name, and then twelve seconds of scores.
  assert.equal(first.remaining, 18)
  assert.equal((await move(b, 'next', { from: 'results1' })).phase, 'results')
  elapse(17)
  assert.equal((await move(b, 'state')).phase, 'results')
  elapse(1)
  const second = await move(b, 'state')
  assert.deepEqual([second.phase, second.round], ['hunt', 2])
  // The host's tap crosses the clock: it must not skip a round.
  assert.equal((await move(a, 'next', { from: 'results1' })).round, 2)
  await play()
  assert.equal((await move(a, 'next', { from: 'results2' })).round, 3)
  await play()
  elapse(18)
  assert.deepEqual((await move(b, 'state')).champions, [b.me])
})

test('no round starts in an empty room, and whoever comes back gets the whole wait', async (t) => {
  const { players, move, elapse } = await game(t, 3, { rounds: 3 })
  const [a] = players
  await move(a, 'start')
  await playRound(move, players)
  for (const p of players) await move(p, 'away')
  // Nobody asks for anything while the phones are in pockets, so the clock has run out.
  elapse(600)
  const back = await move(a, 'state')
  assert.deepEqual([back.phase, back.round, back.remaining], ['results', 1, 12])
  elapse(12)
  assert.equal((await move(a, 'state')).round, 2)
})

test('a game that starts without someone who left the lobby does not wait for them', async (t) => {
  const { players: [a, b, c], move, elapse } = await game(t, 3)
  await move(c, 'away')
  elapse(40)
  assert.equal((await move(a, 'state')).players[2].away, false)
  await move(b, 'state')
  assert.equal((await move(a, 'start')).hunters, 2)
  await move(a, 'submit', { photo })
  assert.equal((await move(b, 'submit', { photo })).phase, 'vote')
})

test('the clock waits for the start of a round, longest the first time', async (t) => {
  const { players: [a, b], move, elapse } = await game(t, 3, { rounds: 3, seconds: 60 })
  const first = await move(a, 'start')
  assert.deepEqual([first.intro, first.remaining], [12, 72])
  const swapped = await move(a, 'skip')
  assert.deepEqual([swapped.intro, swapped.remaining], [0, 60])
  elapse(65)
  assert.deepEqual([(await move(b, 'state')).phase, (await move(b, 'state')).intro], ['results', 0])
  const second = await move(a, 'next')
  assert.deepEqual([second.intro, second.remaining], [2, 62])
})

test('a round waits for its clock when every phone is locked', async (t) => {
  const { players: [a, b, c], move, elapse } = await game(t, 3, { seconds: 180 })
  await move(a, 'start')
  for (const p of [a, b, c]) await move(p, 'away')
  elapse(107)
  const hunt = await move(a, 'state')
  assert.equal(hunt.phase, 'hunt')
  assert.equal(hunt.remaining, 85)
})

test('a thousand fit when the host allows it, and presence is not a change', (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const rooms = new Map()
  const options = { maxPlayers: 1000 }
  const host = play(rooms, { action: 'create', key: crypto.randomUUID() }, options)
  const join = () => play(rooms, { action: 'join', code: host.code, key: crypto.randomUUID() }, options)
  for (let i = 1; i < 1000; i++) join()
  assert.throws(join, /full/)
  const state = () => play(rooms, { action: 'state', code: host.code, token: host.token }, options)
  const before = state()
  assert.equal(before.total, 1000)
  assert.ok(JSON.stringify(before).length < 4000)
  now += 50_000
  assert.equal(state().version, before.version)
})

test('a photo without a name counts and is never recorded', async (t) => {
  const { players: [a, b, c], move, answers } = await game(t, 3)
  await move(a, 'start')
  await move(a, 'submit', { photo, object: '' })
  await move(b, 'submit', { photo, object: '  ' })
  const { entries } = await move(c, 'submit', { photo, object: 'mug' })
  assert.equal(entries.filter((e) => e.object === '').length, 2)
  const nameless = (s) => s.entries.find((e) => !e.object && !e.mine).id
  await move(a, 'vote', { target: nameless(await move(a, 'state')) })
  await move(c, 'vote', { target: nameless(await move(c, 'state')) })
  await move(b, 'vote', { target: nameless(await move(b, 'state')) })
  const done = await move(a, 'state')
  assert.equal(done.phase, 'results')
  assert.ok(done.entries.some((e) => !e.object && e.votes > 0))
  assert.deepEqual(answers.map((x) => x.object), ['mug'])
})

test('the only photo wins 100 points without inventing votes', async (t) => {
  const { players: [a, b], move, elapse, answers } = await game(t, 3)
  await move(a, 'start')
  await move(b, 'submit', { photo, object: 'astrolabe' })
  elapse(79)
  const result = await move(a, 'state')
  assert.equal(result.phase, 'results')
  assert.deepEqual(result.entries.map((e) => [e.playerId, e.winner, e.votes, e.points]), [[b.me, true, null, 100]])
  assert.deepEqual(result.players.map((p) => p.score), [0, 100, 0])
  assert.deepEqual(answers.map((x) => x.object), ['astrolabe'])
})

test('a removed player stays out of that room, and a stranger still gets in', async (t) => {
  const { players: [a, b], move } = await game(t, 3)
  const key = crypto.randomUUID()
  const c = await move({ code: a.code }, 'join', { name: 'Pest', key })
  await move(a, 'remove', { target: c.me })
  await move(a, 'remove', { target: b.me })
  for (const again of [key, b.token]) for (let i = 0; i < 2; i++) {
    const seat = { code: a.code, token: again }
    const answers = [await move(seat, 'state', {}, 403), await move(seat, 'submit', { photo }, 403),
      await move(seat, 'join', { name: 'Pest', key: again }, 403)]
    for (const { error } of answers) assert.equal(error, 'The host removed you from this room.')
    assert.deepEqual(await move(seat, 'leave'), { ok: true })
  }
  await move({ code: a.code }, 'join', { name: 'Fresh', key: crypto.randomUUID() })
  assert.equal((await move(a, 'state')).total, 3)
  await move(a, 'state')
})

test('whoever opened the room can never be removed from it', async (t) => {
  const { players: [a, b, c], move, elapse } = await game(t, 3)
  await move(a, 'start')
  await move(a, 'submit', { photo })
  await move(a, 'away')
  elapse(31)
  const view = await move(b, 'state')
  assert.equal(view.host, b.me)
  assert.deepEqual(view.players.filter((p) => p.creator).map((p) => p.id), [a.me])
  for (const target of [a.me, (await move(a, 'state')).mine.src.slice(3)]) {
    await move(a, 'away')
    elapse(31)
    assert.match((await move(b, 'remove', { target }, 403)).error, /opened this room/)
    const back = await move(a, 'state')
    assert.deepEqual([back.host, back.total, back.submits], [a.me, 3, 1])
  }
  // Everybody else still can be, and a creator may leave by themselves.
  await move(a, 'remove', { target: c.me })
  await move(a, 'leave')
  assert.equal((await move(b, 'state')).total, 1)
})

test('a winner who leaves stays on the screen until the round changes', async (t) => {
  const { players: [a, b, c], move, get } = await game(t, 3, { rounds: 3 })
  await move(b, 'join', { key: b.token, avatar: photo, order: 1 })
  await move(a, 'start')
  for (const p of [a, b, c]) await move(p, 'submit', { photo, object: 'find ' + p.me })
  const card = async (p, owner) => (await move(p, 'state')).entries.find((e) => e.object === 'find ' + owner.me).id
  const forB = await card(a, b)
  for (const [p, target] of [[a, forB], [c, forB], [b, await card(b, a)]]) await move(p, 'vote', { target })
  await move(b, 'leave')
  const results = await move(a, 'state')
  assert.equal(results.phase, 'results')
  assert.equal(results.total, 2)
  const won = results.entries.find((e) => e.winner)
  assert.equal(won.playerId, b.me)
  const row = results.players.find((p) => p.id === b.me)
  assert.deepEqual([row.left, row.away, row.score], [true, true, 200])
  assert.equal(results.place, 2)
  for (const src of [won.src, row.avatar]) assert.equal((await get(src)).status, 200)
  const next = await move(a, 'next')
  assert.equal(next.phase, 'end')
  assert.ok(!next.players.some((p) => p.id === b.me))
  assert.equal((await get(row.avatar)).status, 404)
})

test('a champion who leaves is still the champion, unless the host removed them', async (t) => {
  for (const exit of ['leave', 'remove']) await t.test(exit, async (t) => {
    const { players: [a, b, c], move } = await game(t, 3)
    await move(a, 'start')
    for (const p of [a, b, c]) await move(p, 'submit', { photo, object: 'find ' + p.me })
    const { entries } = await move(a, 'state')
    const id = (p) => entries.find((e) => e.object === 'find ' + p.me).id
    for (const [p, target] of [[a, id(b)], [c, id(b)], [b, id(a)]]) await move(p, 'vote', { target })
    assert.deepEqual((await move(a, 'next')).champions, [b.me])
    await (exit === 'leave' ? move(b, 'leave') : move(a, 'remove', { target: b.me }))
    await move(c, 'leave')
    const end = await move(a, 'state')
    assert.equal(end.phase, 'end')
    assert.deepEqual(end.champions, [exit === 'leave' ? b.me : a.me])
    assert.ok(end.players.some((p) => p.id === end.champions[0]))
  })
})

test('the hunt still waits for players who lock their phones after it starts', async (t) => {
  const { players: [a, b, c, d], move, elapse } = await game(t, 4, { seconds: 180 })
  await move(a, 'start')
  assert.equal((await move(a, 'state')).hunters, 4)
  await move(d, 'submit', { photo })
  await move(d, 'away')
  await move(c, 'away')
  elapse(31)
  let view = await move(a, 'state')
  // d is gone but done; c must still be counted.
  assert.deepEqual([view.submits, view.hunters, view.total], [1, 4, 4])
  await move(a, 'submit', { photo })
  view = await move(b, 'submit', { photo })
  assert.equal(view.phase, 'hunt')
  assert.equal(view.players.find(p => p.id === c.me).hunting, true)
  view = await move(c, 'submit', { photo })
  assert.equal(view.phase, 'vote')
})

test('the local server counts who got in, as the Worker does', async (t) => {
  const { players: [a], move, get } = await game(t, 1)
  const attempt = { id: crypto.randomUUID(), step: 1, bumpy: true, phone: 'android-chrome' }
  for (let i = 0; i < 2; i++) await move({ code: a.code }, 'join', { name: 'B', key: a.token.replace(/^./, '0'), attempt })
  const report = { phone: 'iphone-safari', list: [{ id: crypto.randomUUID(), step: 1, kind: 'refused', reason: 'code', ago: 0 }] }
  const { url } = await get('/count')
  const post = (type, body) => fetch(url, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) })
  for (const type of ['application/json', 'text/plain']) assert.equal((await post(type, report)).status, 200)
  assert.equal((await post('application/json', { ...report, phone: 'Sam' })).status, 400)
  const html = await (await get('/health')).text()
  assert.match(html, /50%[^]*1 of 2 people got in\. 1 of them[^]*No room with that code/)
})

test('the host changes the game from the lobby, and between games', async (t) => {
  const { players, move } = await game(t, 3, { rounds: 3 })
  const [a, b] = players
  await move(b, 'options', { rounds: 1 }, 403)
  await move(a, 'options', { rounds: 2 }, 400)
  await move(a, 'options', { prompts: ['no'] }, 400)
  await move(a, 'options', { rounds: 1 }, 400)
  const set = await move(a, 'options', { rounds: 3, seconds: 120, prompts: ['Older than Dave'] })
  assert.deepEqual([set.rounds, set.seconds], [3, 120])
  const hunt = await move(a, 'start')
  assert.equal(hunt.prompt, 'Older than Dave')
  assert.equal(hunt.remaining, 132)
  await move(a, 'options', { rounds: 5 }, 403)
  await playRound(move, players)
  for (let round = 2; round <= 3; round++) { await move(a, 'next'); await playRound(move, players) }
  const end = await move(a, 'next')
  assert.equal(end.phase, 'end')
  assert.equal((await move(a, 'options', { rounds: 5 })).rounds, 5)
  assert.equal((await move(a, 'next')).rounds, 5)
})

test('it takes three to start, even from an old page that asks to play alone', async (t) => {
  const { players: [a], move } = await game(t, 1, { solo: true })
  assert.match(a.code, /^[A-Z]{2}[2-9]+$/)
  for (const name of ['Friend', 'Another']) {
    await move(a, 'start', {}, 403)
    await move({ code: a.code }, 'join', { name })
  }
  assert.equal((await move(a, 'start')).phase, 'hunt')
})

test('a picture can be one emoji and nothing else', async (t) => {
  const { move } = await game(t, 1)
  const faceOf = async (avatar) => (await move(null, 'create', { avatar })).players[0].avatar
  for (const good of ['emoji:🦝', 'emoji:🗿', 'emoji:🕵️']) assert.equal(await faceOf(good), good)
  for (const bad of ['emoji:', 'emoji:🦝🦝', 'emoji:hi', 'emoji:<b>', '🦝']) assert.equal(await faceOf(bad), null)
})

test('a shared link shows a picture, and search engines find both pages', async (t) => {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const get = (path) => fetch('http://127.0.0.1:' + server.address().port + path)
  const page = await (await get('/')).text()
  const image = /property="og:image" content="https:\/\/krillionirl\.com(.+?)"/.exec(page)[1]
  const picture = await get(image)
  assert.equal(picture.headers.get('content-type'), 'image/png')
  const bytes = Buffer.from(await picture.arrayBuffer())
  assert.equal(bytes.readUInt32BE(16), 1200)
  assert.equal(bytes.readUInt32BE(20), 630)
  // WhatsApp drops larger pictures.
  assert.ok(bytes.length < 300_000)
  // Either one would make a shared ?join= link lose its room.
  assert.doesNotMatch(page, /rel="canonical"|property="og:url"/)
  assert.match(page, /<title>[^<]*photo party game[^<]*<\/title>/)
  const guide = await get('/how-to-play.html')
  assert.equal(guide.status, 200)
  assert.ok((await guide.text()).includes(`property="og:image" content="https://krillionirl.com${image}"`))
})

test('the stats know every built-in prompt and no others', async () => {
  const { readFile } = await import('node:fs/promises')
  const source = await readFile(new URL('./public/stats.js', import.meta.url), 'utf8')
  const list = /const known = new Set\((\[[\s\S]*?\])\)/.exec(source)[1]
  assert.deepEqual(new Function(`return ${list}`)(), prompts)
})

test('host photo cannot finish the hunt while three original guests have locked their phones', async (t) => {
  const { players: [host, ...guests], move, elapse } = await game(t, 4, { seconds: 90 })
  const start = await move(host, 'start')
  assert.match(start.prompt, /^Find something that starts with [A-Z]$/)
  for (const p of guests) await move(p, 'away')
  elapse(31)
  const state = await move(host, 'submit', { photo })
  assert.equal(state.phase, 'hunt')
  assert.equal(state.hunters, 4)
  assert.equal(state.submits, 1)
  for (const p of guests.slice(0,2)) await move(p, 'submit', { photo })
  assert.equal((await move(guests[2], 'submit', { photo })).phase, 'vote')
})

test('first prompt is always a letter and later letter prompts have a ten-percent threshold', async (t) => {
  for (const [random, letter] of [[0.099, true], [0.1, false]]) {
    await t.test('random = ' + random, async (t) => {
      const { players, move } = await game(t, 3, { rounds: 3, random })
      const first = await move(players[0], 'start')
      assert.match(first.prompt, /^Find something that starts with [A-Z]$/)
      await playRound(move, players)
      const second = await move(players[0], 'next')
      assert.equal(/^Find something that starts with [A-Z]$/.test(second.prompt), letter)
      assert.notEqual(second.prompt, first.prompt)
    })
  }
})

test('existing rooms migrate the old score unit once without changing votes', () => {
  const rooms = new Map()
  const player = play(rooms, { action: 'create', name: 'Host', key: crypto.randomUUID() })
  const room = rooms.get(player.code)
  delete room.scoreScale
  room.players[0].score = 3
  room.entries = [{playerId: room.players[0].id, id: crypto.randomUUID(), object: 'mug', votes: 2, points: 2}]
  const next = () => play(rooms, { action: 'state', code: player.code, token: player.token })
  assert.equal(next().players[0].score, 300)
  assert.equal(room.entries[0].points, 200)
  assert.equal(room.entries[0].votes, 2)
  assert.equal(next().players[0].score, 300)
})

test('every new room defaults to five rounds of ninety seconds unless the host chooses otherwise', () => {
  const rooms = new Map()
  const first = play(rooms, { action: 'create', name: 'Host', key: crypto.randomUUID() })
  const second = play(rooms, { action: 'create', name: 'Other host', key: crypto.randomUUID(), rounds: 8 })
  assert.deepEqual([first.rounds, first.seconds], [5, 90])
  assert.deepEqual([second.rounds, second.seconds], [8, 90])
})

test('the new room choices are 3, 5 and 8, and an eight-round game ends on round eight', async (t) => {
  const { players, move } = await game(t, 3, { rounds: 8 })
  const [host] = players
  for (const rounds of [1, 2, 4, 7, 9]) await move(null, 'create', { name: 'Invalid', rounds }, 400)
  const first = await move(host, 'start')
  assert.equal(first.rounds, 8)
  for (let round = 1; round <= 8; round++) {
    const result = await playRound(move, players)
    assert.equal(result.round, round)
    const next = await move(host, 'next')
    assert.equal(next.phase, round === 8 ? 'end' : 'hunt')
  }
})
test('legacy one-round room may retain its setting or move to the new choices', async (t) => {
  const { players: [host], move } = await game(t, 3)
  assert.equal((await move(host, 'options', { rounds: 1, seconds: 90 })).rounds, 1)
  assert.equal((await move(host, 'options', { rounds: 5 })).rounds, 5)
  await move(host, 'options', { rounds: 1 }, 400)
})

// Two of `count` players tie. Nobody votes in sudden death, so the rarer object wins,
// which is worth no points.
async function rarerFinal(t, count = 4) {
  const g = await game(t, count)
  const { players, move, elapse } = g
  const [a, b] = players
  await move(a, 'start')
  for (const [i, p] of players.entries()) await move(p, 'submit', { photo, object: 'zzq ' + i })
  await move(a, 'vote', { target: (await move(a, 'state')).entries.find((e) => e.object === 'zzq 1').id })
  await move(b, 'vote', { target: (await move(b, 'state')).entries.find((e) => e.object === 'zzq 0').id })
  for (let i = 0; i < 2 && (await move(a, 'state')).phase === 'vote'; i++) elapse(61)
  for (const p of players) await move(p, 'state')
  assert.deepEqual((await move(a, 'next')).tied, [a.me, b.me])
  await move(a, 'submit', { photo, object: 'mug' })
  assert.equal((await move(b, 'submit', { photo, object: 'astrolabe' })).phase, 'vote')
  elapse(46)
  const result = await move(a, 'state')
  assert.equal(result.phase, 'results')
  assert.deepEqual(result.entries.filter((e) => e.winner).map((e) => e.playerId), [b.me])
  return g
}

test('the winner of sudden death is first, over a rival with as many points', async (t) => {
  const { players: [a, b, c, d], move } = await rarerFinal(t)
  const end = await move(a, 'next')
  assert.deepEqual(end.champions, [b.me])
  assert.equal(end.players.find((p) => p.id === a.me).score, end.players.find((p) => p.id === b.me).score)
  assert.equal(end.place, 2)
  assert.equal((await move(b, 'state')).place, 1)
  // Removing somebody who only watched changes nothing.
  assert.deepEqual((await move(a, 'remove', { target: d.me })).champions, [b.me])
  const html = screens.end(await move(c, 'state'))
  assert.match(html, /Player 1 wins/)
})

test('a game always has a champion when the winner of sudden death leaves first', async (t) => {
  const { players: [a, b], move } = await rarerFinal(t)
  await move(b, 'leave')
  assert.deepEqual((await move(a, 'next')).champions, [a.me])
})

test('a winner without any points is still shown, and nobody wins when nobody did anything', async (t) => {
  for (const sends of [true, false]) await t.test(String(sends), async (t) => {
    const { players: [a, b], move, elapse } = await game(t, 3)
    await move(a, 'start')
    elapse(90)
    assert.equal((await move(a, 'next')).tiebreak, true)
    if (sends) {
      await move(a, 'submit', { photo, object: 'mug' })
      await move(b, 'submit', { photo, object: 'astrolabe' })
    }
    // Two rivals could only vote for each other, so there is no vote.
    elapse(67)
    assert.equal((await move(a, 'state')).phase, 'results')
    const end = await move(a, 'next')
    assert.equal(end.phase, 'end')
    assert.deepEqual(end.champions, sends ? [b.me] : [])
    const says = sends ? /Player 1 wins/ : /Nobody wins/
    assert.match(screens.end(end), says)
    // Who comes or goes afterwards changes nothing.
    await move({ code: a.code }, 'join', { name: 'Late' })
    assert.match(screens.end(await move(a, 'state')), says)
    if (sends) {
      await move(a, 'leave')
      assert.match(screens.end(await move(b, 'state')), says)
    }
  })
})

test('a crowd sees its champion, whoever tied', async (t) => {
  const { players, move, elapse } = await game(t, 10)
  const last = players.at(-1)
  await move(players[0], 'start')
  elapse(90)
  await move(players[0], 'next')
  await move(last, 'submit', { photo })
  elapse(90)
  await move(players[0], 'state')
  const end = await move(players[0], 'next')
  assert.deepEqual(end.champions, [last.me])
  assert.ok(end.players.some((p) => p.id === last.me))
  assert.equal(end.place, 2)
})

test('a crowd counts every champion and gives everyone the same places', async (t) => {
  const { players, move, elapse } = await game(t, 10)
  const [host, second] = players
  await move(host, 'start')
  for (const [i, p] of players.entries()) if (i) await move(p, 'submit', { photo, object: 'find ' + i })
  await move(host, 'submit', { photo, object: 'zzq' })
  // Everybody but the host gets one vote.
  const open = new Set(players.slice(1).map((p) => 'find ' + players.indexOf(p)))
  const pick = async (i) => {
    if (i === players.length) return open.size === 0
    const view = await move(players[i], 'state')
    views.set(i, view.entries.filter((e) => !e.mine && e.object !== 'zzq'))
    return pick(i + 1)
  }
  const views = new Map()
  await pick(0)
  const match = (i, used) => {
    if (used.size === open.size) return []
    if (i === players.length) return null
    for (const e of views.get(i)) if (!used.has(e.object)) {
      const rest = match(i + 1, new Set([...used, e.object]))
      if (rest) return [[i, e.id], ...rest]
    }
    return match(i + 1, used)
  }
  for (const [i, target] of match(0, new Set())) await move(players[i], 'vote', { target })
  for (let i = 0; i < 2 && (await move(host, 'state')).phase === 'vote'; i++) elapse(61)
  assert.equal((await move(host, 'next')).tied.length, 9)
  elapse(90)
  // The rivals' phones are all asleep, so sudden death is over without a photo.
  const end = await move(host, 'state')
  assert.equal(end.phase, 'end')
  assert.equal(end.champions.length, 9)
  assert.match(screens.end(end), /9 winners/)
  for (const view of [end, await move(second, 'state')])
    assert.equal(view.players.find((p) => p.id === host.me).place, 10)
})

test('the hunt waits for somebody who comes back in the middle of it, while they are back', async (t) => {
  for (const stays of [true, false]) await t.test(String(stays), async (t) => {
    const { players: [a, b, c, d], move, elapse } = await game(t, 4, { seconds: 180 })
    await move(d, 'away')
    elapse(100)
    for (const p of [a, b, c]) await move(p, 'state')
    elapse(21)
    assert.equal((await move(a, 'start')).hunters, 3)
    assert.equal((await move(d, 'state')).hunters, 4)
    if (!stays) {
      await move(d, 'away')
      elapse(31)
    }
    for (const p of [a, b]) await move(p, 'submit', { photo })
    assert.equal((await move(c, 'submit', { photo })).phase, stays ? 'hunt' : 'vote')
    if (stays) assert.equal((await move(d, 'submit', { photo })).phase, 'vote')
  })
})

test('a game opens with a letter even after every letter was used', () => {
  const used = [...letterPrompts, 'Worst pillow']
  assert.ok(letterPrompts.includes(pickPrompt(used, true)))
  assert.deepEqual(used, ['Worst pillow'])
  const all = [...letterPrompts]
  const last = all.at(-1)
  assert.notEqual(pickPrompt(all, true), last)
  assert.deepEqual(all, [last])
})
