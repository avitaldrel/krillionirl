import { once } from 'node:events'
import { createServer } from '../server.mjs'

// Bind before reporting the URL, so no other worktree can claim the port.
export async function localGame() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  server.unref()
  return 'http://127.0.0.1:' + server.address().port
}
