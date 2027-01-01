import test from 'node:test'
import assert from 'node:assert/strict'
import { move } from './api/game.mjs'

test('shared rooms survive concurrent updates and clear photos after reveal', async () => {
  const data = new Map()
  let conflicts = 0
  const db = {
    sweep: async () => true,
    get: async (code) => data.get(code),
    photos: async (ids) =>
      new Map(ids.filter((id) => data.has(id)).map((id) => [id, data.get(id)])),
    async commit({ code, old, next, photos, drop }) {
      if (data.get(code) !== (old ?? undefined)) {
        conflicts++
        return false
      }
      next ? data.set(code, next) : data.delete(code)
      for (const p of photos) data.set(p.id, p.data)
      for (const id of drop) data.delete(id)
      return true
    },
  }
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
  const photo = 'data:image/jpeg;base64,AAAA'
  await Promise.all(players.map((p) => act(p, 'submit', { huntId, photo, object })))
  assert.ok(conflicts > 0)
  assert.ok(!data.get(code).includes(photo))
  const gallery = await act(host, 'state')
  assert.equal(gallery.phase, 'vote')
  assert.equal(gallery.entries.length, 3)
  assert.ok(gallery.entries.every((e) => e.photo === photo && !e.name))
  await Promise.all(
    players.map(async (p) => {
      const view = await act(p, 'state', { have: gallery.entries.map((e) => e.id) })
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
