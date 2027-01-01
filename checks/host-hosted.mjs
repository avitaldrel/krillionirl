// Runs api/game.mjs and db.mjs unchanged. Only the Neon driver is replaced, by a
// few maps that answer the statements db.mjs sends, 15-40 ms later.
import http from 'node:http'
import { registerHooks } from 'node:module'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extname } from 'node:path'

const rooms = new Map()
const photos = new Map()
const hits = new Map()
const creators = new Map()
const md5 = (text) => createHash('md5').update(text).digest('hex')
process.env.DATABASE_URL = 'memory'
globalThis.memoryQuery = async (text, p) => {
  await new Promise((done) => setTimeout(done, 15 + Math.random() * 25))
  if (text.includes('insert into hits')) {
    hits.set(p[0], (hits.get(p[0]) ?? 0) + Number(p[1]))
    return [{ n: hits.get(p[0]) }]
  }
  if (text.includes('from rooms where creator = $1')) {
    const code = creators.get(p[0])
    return rooms.has(code) ? [{ code }] : []
  }
  if (text.startsWith('insert into answers')) return []
  if (text.includes('from rooms where code = $1')) {
    const data = rooms.get(p[0])
    return data === undefined ? [] : [{ data: md5(data) === p[1] ? null : data }]
  }
  if (text.startsWith('with r as')) {
    const [code, old, next, ids, datas, drop, creator] = p
    const now = rooms.get(code)
    if (old ? now === undefined || md5(now) !== old : now !== undefined) return [{ n: 0 }]
    if (!old && creator) {
      if (rooms.has(creators.get(creator))) return [{ n: 0 }]
      creators.set(creator, code)
    }
    next ? rooms.set(code, next) : rooms.delete(code)
    ids.forEach((id, i) => photos.set(id, datas[i]))
    for (const id of drop ?? []) photos.delete(id)
    return [{ n: 1 }]
  }
  if (text.includes('from photos where id'))
    return [].concat(p[0]).filter((id) => photos.has(id)).map((id) => ({ id, data: photos.get(id), expires: Date.now() + 3600000 }))
  if (text.includes('count(*)') && text.includes('from rooms')) return [{ n: rooms.size }]
  throw Error('The memory database does not know: ' + text)
}
registerHooks({
  resolve: (name, context, next) =>
    name === '@neondatabase/serverless'
      ? { url: 'data:text/javascript,export const neon=()=>({query:globalThis.memoryQuery})', shortCircuit: true }
      : next(name, context),
})
const root = process.env.CHECK_ROOT
// Vercel may run several copies at once, each with its own queue.
const copies = await Promise.all([1, 2, 3].map((i) => import(`${root}api/game.mjs?copy=${i}`)))
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' }
const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  try {
    if (path === '/api') {
      let text = ''
      for await (const chunk of req) text += chunk
      const type = req.headers['content-type']?.split(';')[0]
      // Vercel parses JSON bodies and throws when they are malformed.
      Object.defineProperty(req, 'body', { get: () => (type === 'application/json' ? JSON.parse(text) : text) })
      req.headers['x-real-ip'] = '203.0.113.7'
      res.status = (code) => ((res.statusCode = code), res)
      res.json = (data) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(data))
        return res
      }
      return await copies[Math.floor(Math.random() * copies.length)].default(req, res)
    }
    const file = path === '/' ? '/index.html' : path
    if (file.includes('..')) throw 0
    const data = await readFile(new URL('public' + file, root))
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(0, '127.0.0.1', () => console.log(`READY http://127.0.0.1:${server.address().port}`))
process.stdin.on('end', () => process.exit()).resume()
