import assert from 'node:assert/strict'
import test from 'node:test'
import { create } from './create.mjs'
import { isCode, roomCode } from '../rules.mjs'

// Rooms in a stubbed Cloudflare. `reach(hint)` decides what each region does.
function cloud(reach) {
  const asked = []
  const rooms = new Map()
  return { asked, env: { ROOMS: { getByName: (code, { locationHint: hint } = {}) => ({
    async move({ key }) {
      asked.push({ code, hint })
      await reach(hint)
      if (rooms.has(code) && rooms.get(code) !== key) return { busy: true }
      rooms.set(code, key)
      return { status: 200, data: { code } }
    },
  }) } } }
}
test.beforeEach((t) => t.mock.method(console, 'warn', () => {}))
const data = { action: 'create', key: '0b6f5c1e-5a7e-4d0e-9a51-1f2e3d4c5b6a', name: 'Host' }

test('normally one room, no hint, and the same key finds it again', async () => {
  const { env, asked } = cloud(() => {})
  const first = await create(env, data)
  assert.match(first.data.code, /^[AEFHKMPRTWXY]{2}[2-9]$/)
  assert.deepEqual(await create(env, data), first)
  assert.deepEqual(asked.map((a) => a.hint), [undefined, undefined])
  const other = await create(env, { ...data, key: crypto.randomUUID() })
  assert.notEqual(other.data.code, first.data.code)
})

test('codes are two letters then numbers, with nothing easily confused or repeated', () => {
  const every = new Set()
  for (let a = 0; a < 12; a++) for (let b = 0; b < 11; b++) for (let c = 0; c < 8; c++) {
    const picks = [a, b, c]
    every.add(roomCode(3, () => picks.shift()))
  }
  assert.equal(every.size, 1056)
  for (const length of [3, 4, 5]) for (let i = 0; i < 500; i++) {
    const code = roomCode(length, (max) => Math.floor(Math.random() * max))
    assert.match(code, /^[AEFHKMPRTWXY]{2}[2-9]+$/)
    assert.equal(new Set(code).size, length)
    assert.ok(isCode(code))
  }
  // Rooms opened before the change keep working.
  for (const old of ['123', '1234', 'ABCDE']) assert.ok(isCode(old))
  for (const bad of ['', 'KF', 'KF3456', 'K-3', 'kf3']) assert.ok(!isCode(bad))
})

test('a code in use is skipped without leaving the region', async () => {
  const { env, asked } = cloud(() => {})
  const real = env.ROOMS.getByName
  let taken = 3
  env.ROOMS.getByName = (...args) => taken-- > 0
    ? { move: async () => ({ busy: true }) } : real(...args)
  assert.equal((await create(env, data)).status, 200)
  assert.deepEqual(asked.map((a) => a.hint), [undefined])
})

test('when the nearest region throws, the room opens in another', async () => {
  const { env, asked } = cloud((hint) => {
    if (!hint) throw Object.assign(Error('internal error'), { retryable: true })
  })
  assert.equal((await create(env, data)).status, 200)
  assert.deepEqual(asked.map((a) => a.hint), [undefined, 'wnam'])
  assert.notEqual(asked[0].code, asked[1].code)
})

test('when regions hang, the room opens in the next one', async () => {
  const { env, asked } = cloud((hint) => hint === 'weur' ? null : new Promise(() => {}))
  const began = Date.now()
  assert.equal((await create(env, data, { patience: 50, total: 8000 })).status, 200)
  assert.deepEqual(asked.map((a) => a.hint), [undefined, 'wnam', 'weur'])
  assert.ok(Date.now() - began < 5000)
})

test('when everything hangs, the phone gets a clear answer before it gives up', async () => {
  const { env, asked } = cloud(() => new Promise(() => {}))
  const began = Date.now()
  await assert.rejects(create(env, data), { status: 503, message: /Try again/ })
  // net.js stops waiting after 10 seconds.
  assert.ok(Date.now() - began < 9000)
  assert.ok(asked.length >= 3)
})

test('a refused setting is an answer, not an outage', async () => {
  const env = { ROOMS: { getByName: () => ({ move: async () => ({ status: 400, data: { error: 'No' } }) }) } }
  assert.equal((await create(env, data)).status, 400)
})
