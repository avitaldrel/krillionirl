import test from 'node:test'
import assert from 'node:assert/strict'
import { move } from './api/game.mjs'

test('shared rooms survive concurrent updates and clear photos after reveal', async () => {
  const data = new Map()
  let conflicts = 0
  async function db(op, ...args) {
    if (op === 'GET') return data.get(args[0])
    if (op === 'MGET') return args.map((k) => data.get(k))
    assert.equal(op, 'EVAL')
    const [, n, ...rest] = args
    const keys = rest.slice(0, n)
    const [prev, ...values] = rest.slice(n)
    if ((data.get(keys[0]) || '') !== prev) {
      conflicts++
      return 0
    }
    keys.forEach((k, i) =>
      values[i] ? data.set(k, values[i]) : data.delete(k)
    )
    return 1
  }
  const host = await move({ action: 'create', name: 'A', rounds: 1 }, db)
  const code = host.code
  const join = (name) => move({ action: 'join', name, code }, db)
  const players = [host, ...(await Promise.all(['B', 'C'].map(join)))]
  const act = (player, action, extra) =>
    move({ code, token: player.token, action, ...extra }, db)
  const { huntId } = await act(host, 'start')
  const photo = 'data:image/jpeg;base64,AAAA'
  await Promise.all(players.map((p) => act(p, 'submit', { huntId, photo })))
  assert.ok(conflicts > 0)
  assert.ok(!data.get('room:' + code).includes(photo))
  const gallery = await act(host, 'state')
  assert.equal(gallery.phase, 'vote')
  assert.equal(gallery.entries.length, 3)
  assert.ok(gallery.entries.every((e) => e.photo === photo && !e.name))
  await Promise.all(
    players.map(async (p) => {
      const view = await act(p, 'state', { knownRound: 1 })
      assert.ok(view.entries.every((e) => e.photo === undefined))
      return act(p, 'vote', { target: view.entries.find((e) => !e.mine).id })
    })
  )
  assert.equal((await act(host, 'state')).phase, 'results')
  await act(host, 'next')
  assert.equal(data.size, 1)
  await Promise.all(players.map((p) => act(p, 'leave')))
  assert.equal(data.size, 0)
})
