// Runs the Worker on this computer for tests. It is the runtime of wrangler dev
// without the proxy in front, which stalls with a thousand sockets.
import { fileURLToPath } from 'node:url'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

const path = (name) => fileURLToPath(new URL(name, import.meta.url))
const files = ['index.mjs', 'count.mjs', 'crash.mjs', 'create.mjs', 'room.mjs', 'shared.mjs', '../rules.mjs', '../prompts.mjs', '../objects.mjs', '../words.mjs']

// `keep`: a folder that outlives a restart. `database`: false to play without D1.
export const local = ({ keep, database = false, onLog = () => {} } = {}) =>
  new Miniflare({ ...convertV4MiniflareOptions({
    name: 'krillionirl', modulesRoot: path('..'),
    modules: files.map((name) => ({ type: 'ESModule', path: path(name) })),
    compatibilityDate: '2026-04-07', host: '127.0.0.1', port: 0,
    durableObjects: { ROOMS: { className: 'Room', useSQLite: true } },
    ...(database && { d1Databases: { DB: 'answers' } }),
    versionMetadata: 'VERSION',
    ratelimits: {
      CREATES: { namespace_id: '1001', simple: { limit: 100, period: 60 } },
      COUNTS: { namespace_id: '1002', simple: { limit: 10, period: 60 } },
    },
    handleStructuredLogs: ({ message }) => onLog(message),
  }), ...(keep && { resourcePersistencePath: keep }) })
