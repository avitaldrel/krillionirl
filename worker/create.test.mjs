import assert from 'node:assert/strict'
import test from 'node:test'
import { create } from './create.mjs'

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
  assert.match(first.data.code, /^\d{3}$/)
  assert.deepEqual(await create(env, data), first)
  assert.deepEqual(asked.map((a) => a.hint), [undefined, undefined])
  const other = await create(env, { ...data, key: crypto.randomUUID() })
  assert.notEqual(other.data.code, first.data.code)
  assert.match((await create(env, { ...data, solo: true })).data.code, /^[A-Z]{5}$/)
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
