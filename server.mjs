import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { broken, outcomes, page, success } from './worker/count.mjs'
import { played } from './worker/crash.mjs'
import { play, check, maxPhoto, photoId, photoIds } from './rules.mjs'
export { play } from './rules.mjs'

const maxBody = maxPhoto + 2048
const hour = 60 * 60 * 1000

const mime = {
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

async function parseBody(req) {
  const type = req.headers['content-type']?.split(';')[0]
  check(
    type === 'application/json' || type === 'text/plain',
    'Expected JSON.',
    415
  )
  check(
    !(Number(req.headers['content-length']) > maxBody),
    'Photo too large.',
    413
  )
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= maxBody, 'Photo too large.', 413)
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString())
    if (data && typeof data === 'object' && !Array.isArray(data) &&
        (type === 'application/json' || data.action === 'away' || data.phone)) return data
  } catch {}
  check(false, 'Invalid JSON.')
}

export function createServer(answers = []) {
  const rooms = new Map()
  const images = new Map()
  // Who got in, as the Worker counts it in its database.
  const counted = new Map()
  const count = (list) => {
    for (const o of list) if (!(counted.get(o.id)?.step >= o.step)) counted.set(o.id, { ...o, n: 1 })
  }
  // What they play on and what broke there.
  const devices = new Map()
  const note = (list) => {
    for (const o of list) if (!devices.has(o.id + o.kind)) devices.set(o.id + o.kind, { ...o, n: 1 })
  }
  const gotIn = (kind, attempt) => {
    const rows = success(kind, attempt)
    count(rows)
    note(rows.map((row) => played(row, attempt.device)))
  }
  const expired = (room) => room && Date.now() - room.lastActive >= 24 * hour
  const cleanup = setInterval(() => {
    for (const [code, room] of rooms)
      if (expired(room)) rooms.delete(code)
    for (const [id, image] of images)
      if (image.expires <= Date.now()) images.delete(id)
  }, 60_000).unref()
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    try {
      let path = req.url.split('?')[0]
      if (
        path === '/invite-host' &&
        ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
          req.socket.remoteAddress
        )
      ) {
        const addresses = Object.entries(networkInterfaces())
          .filter(
            ([name]) => !/virtual|vethernet|vmware|docker|wsl/i.test(name)
          )
          .flatMap(([, interfaces]) => interfaces)
          .map((info) => info.address)
          .filter((ip) =>
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
          )
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            host:
              addresses.find((ip) => ip.startsWith('192.168.')) || addresses[0],
          })
        )
      }
      if (req.method === 'POST' && path === '/api') {
        const data = await parseBody(req)
        const code = typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
        if (data.action === 'create') {
          for (const [id, room] of rooms) if (expired(room)) rooms.delete(id)
        } else if (expired(rooms.get(code))) rooms.delete(code)
        const before = photoIds(rooms.get(code))
        const photos = []
        const state = play(rooms, data, { photos, answers })
        if (answers.length > 10_000) answers.splice(0, answers.length - 10_000)
        for (const { id, type, bytes } of photos)
          images.set(id, { type, bytes, expires: Date.now() + hour })
        const after = photoIds(rooms.get(code))
        for (const id of before) if (!after.has(id)) images.delete(id)
        if (data.attempt && !state.test && data.action === 'create') gotIn('opened', data.attempt)
        if (data.attempt && !state.test && data.action === 'join') gotIn('in', data.attempt)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(state))
      }
      if (req.method === 'POST' && path === '/count') {
        const { phone, list, device, crashes } = await parseBody(req)
        if (crashes) note(broken(device, crashes))
        else count(outcomes(phone, list))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end('{}')
      }
      if (path === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(page([...counted.values()], [...devices.values()]))
      }
      if (path.startsWith('/p/')) {
        const id = path.slice(3)
        const image = images.get(id)
        check(['GET', 'HEAD'].includes(req.method) && photoId.test(id) &&
          image?.expires > Date.now(), 'Photo not found.', 404)
        res.writeHead(200, {
          'Content-Type': image.type,
          'Cache-Control': 'private, max-age=600',
        })
        return res.end(image.bytes)
      }
      if (path === '/') path = '/index.html'
      else if (/^\/[a-z0-9-]+$/.test(path)) path += '.html'
      const type = mime[extname(path)]
      check(
        ['GET', 'HEAD'].includes(req.method) &&
          type &&
          /^\/(?:[\w-]+\/)*[\w-][\w.-]*$/.test(path),
        'Not found.',
        404
      )
      const file = await readFile(new URL('./public' + path, import.meta.url))
      res.writeHead(200, { 'Content-Type': type })
      res.end(file)
    } catch (err) {
      const status = err.status || (err.code === 'ENOENT' ? 404 : 500)
      if (status === 500) console.error(err)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          error: err.status
            ? err.message
            : status === 404
            ? 'Not found.'
            : 'Server error.',
        })
      )
    }
  })
  server.on('close', () => clearInterval(cleanup))
  return server
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 3177)
  createServer().listen(port, () =>
    console.log(`KrillionIRL is running at http://localhost:${port}`)
  )
}
