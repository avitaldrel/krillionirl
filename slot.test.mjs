import { get } from 'node:http'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { takeSlot } from './checks/slot.mjs'

test('heavy checks exclude each other and release their slot', async () => {
  const first = await takeSlot(0)
  const { port } = first.address()
  try {
    await assert.rejects(takeSlot(port, 0), /still busy/)
  } finally {
    first.close()
  }
  const next = await takeSlot(port, 0)
  next.close()
})

import { localGame } from './checks/local-game.mjs'

test('local browser checks get separate listening servers', async () => {
  const bases = await Promise.all([localGame(), localGame()])
  assert.notEqual(...bases)
  for (const base of bases) {
    assert.equal(new URL(base).hostname, '127.0.0.1')
    // Not fetch: Node 24 on Windows crashes when a test with fetch is forced to exit.
    const status = await new Promise((done, fail) =>
      get(base, { agent: false }, (res) => res.resume().on('end', () => done(res.statusCode))).on('error', fail))
    assert.equal(status, 200)
  }
})
