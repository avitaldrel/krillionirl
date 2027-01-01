import { check, roomCode, seatKey } from '../rules.mjs'
import { fault, log, overLimit } from './shared.mjs'

// The key decides which codes are tried, so a repeated request finds the room
// it already made. Each room claims its own code, so two can never share one.
// If a room cannot be reached, its region may be down: the next ones start
// elsewhere. The phone waits 10 seconds, so it must have an answer before that.
const elsewhere = ['wnam', 'weur', 'enam']
export async function create(env, data, { patience = 2500, total = 8500 } = {}) {
  const key = seatKey(data.key) || crypto.randomUUID()
  const end = Date.now() + total
  let failures = 0
  for (let i = 0; i < 24 && Date.now() < end; i++) {
    const bytes = new TextEncoder().encode(key + i)
    const random = new Uint32Array(await crypto.subtle.digest('SHA-256', bytes))
    let n = 0
    const code = roomCode(i < 10 ? 3 : i < 20 ? 4 : 5, (max) => random[n++] % max)
    const where = failures ? { locationHint: elsewhere[(failures - 1) % elsewhere.length] } : undefined
    let timer
    try {
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('No answer from the room')), Math.min(patience, end - Date.now()))
      })
      const room = env.ROOMS.getByName(code, where)
      const result = await Promise.race([room.move({ ...data, key, code }), late])
      if (!result.busy) return result
    } catch (error) {
      // The limit is for the whole account, so every other room has it too.
      if (overLimit(error)) throw error
      failures++
      log('room unreachable', { action: 'create', region: where?.locationHint ?? 'nearest', ...fault(error) })
    } finally {
      clearTimeout(timer)
    }
  }
  check(false, 'Could not open a room. Try again.', 503)
}
