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
    const response = await fetch(base, { headers: { connection: 'close' } })
    assert.equal(response.status, 200)
    await response.text()
  }
})
