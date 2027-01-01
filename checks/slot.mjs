import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

// All worktrees share one slot. The OS releases it even on a crash or Ctrl+C.
export async function takeSlot(port = 47391, timeout = 15 * 60_000) {
  const deadline = Date.now() + timeout
  let announced = false
  for (;;) {
    const slot = createServer(socket => socket.destroy())
    slot.listen({ host: '127.0.0.1', port, exclusive: true })
    try {
      await once(slot, 'listening')
      return slot.unref()
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error
      if (Date.now() >= deadline) throw Error(`Check slot on port ${port} still busy. Check running tests.`)
      if (!announced) console.log('Waiting for another Krillion check to finish...')
      announced = true
      await wait(1000)
    }
  }
}
