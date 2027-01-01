// A bad network in a box. Every phone gets its own door (a path prefix is not
// enough: pages use absolute URLs), and every fault comes from the seed plus the
// phone's name and its request number, so the same seed breaks the same requests.
import http from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { createHash } from 'node:crypto'

export function random(seed) {
  let a = createHash('sha256').update(String(seed)).digest().readUInt32LE(0)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
export const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const agent = new http.Agent({ keepAlive: true, maxSockets: 400 })

// Faults: what goes wrong, and whether the server had already acted.
//   drop       the request never arrives
//   lost       the server acts, the reply never arrives
//   cut        the server acts, the reply breaks off halfway
//   502 503 429  refused by something in between
//   502-after  the server acts, a gateway answers 502 anyway
export function plan(seed, phone, n, rate) {
  // No network is this bad forever. Five faults in six requests is the limit.
  if (n % 6 === 5) return { delay: 0 }
  const r = random(`${seed}/${phone}/${n}`)
  const delay = r() < rate * 0.6 ? Math.round(r() ** 2 * 8000) : 0
  const kinds = ['drop', 'lost', 'lost', 'cut', 502, 503, 429, '502-after']
  const fault = r() < rate ? kinds[Math.floor(r() * kinds.length)] : null
  return { delay, late: r() < 0.5, fault }
}

// Many simulated phones share one proxy and sign their requests with x-phone.
// Options: phone, rate (0-1), script(n, body, phone) for exact faults, latency and
// bytesPerSecond for a slow line, sockets: false to block live updates, and
// pages: true to break page files as well as moves.
export async function proxy(base, seed, options = {}) {
  const target = new URL(base)
  const logs = new Map()
  const counts = new Map()
  const open = new Set()
  const answers = []
  const line = { down: false, ...options }
  const server = http.createServer(async (req, res) => {
    const api = req.url.startsWith('/api')
    const phone = req.headers['x-phone'] ?? line.phone ?? 'phone'
    const rate = Number(req.headers['x-rate'] ?? line.rate ?? 0)
    const chunks = []
    try {
      for await (const chunk of req) chunks.push(chunk)
    } catch {
      return
    }
    const body = Buffer.concat(chunks)
    if (line.down) return req.socket.destroy()
    let what = { delay: 0 }
    if (api || line.pages) {
      const id = counts.get(phone) ?? 0
      counts.set(phone, id + 1)
      what = line.script?.(id, api ? body.toString() : req.url, phone) ??
        (rate ? plan(seed, phone, id, rate) : what)
      let action = req.url
      if (api) try { action = JSON.parse(body).action } catch {}
      if (!logs.has(phone)) logs.set(phone, [])
      if (what.fault || what.delay)
        logs.get(phone).push(`#${id} ${action} ${what.fault ?? ''}${what.delay ? ` +${what.delay}ms` : ''}`)
    }
    if (line.latency) await wait(line.latency)
    if (!what.late && what.delay) await wait(what.delay)
    const refuse = (status) => {
      if (res.destroyed) return
      res.writeHead(status, { 'content-type': 'text/html' })
      res.end(`<html><h1>${status}</h1></html>`)
    }
    if (what.fault === 'drop') return req.socket.destroy()
    if (typeof what.fault === 'number') return refuse(what.fault)
    const headers = { ...req.headers, host: target.host }
    // Only the door's own address is translated. An odd origin such as `null` must
    // reach the server as the browser sent it.
    if (headers.origin === `http://${req.headers.host}`) headers.origin = target.origin
    delete headers.connection
    delete headers['x-phone']
    delete headers['x-rate']
    // A phone that hangs up does not undo what it sent, so this always finishes.
    let action = req.url
    if (api) try { action = JSON.parse(body).action } catch {}
    const up = http.request(
      { agent, host: target.hostname, port: target.port, path: req.url, method: req.method, headers },
      async (reply) => {
        const parts = []
        try {
          for await (const part of reply) parts.push(part)
        } catch {
          return req.socket.destroy()
        }
        const data = Buffer.concat(parts)
        answers.push({ action, status: reply.statusCode })
        if (what.late && what.delay) await wait(what.delay)
        if (line.bytesPerSecond) await wait((data.length / line.bytesPerSecond) * 1000)
        if (what.fault === 'lost' || line.down) return req.socket.destroy()
        if (what.fault === '502-after') return refuse(502)
        const head = { ...reply.headers }
        delete head['transfer-encoding']
        delete head.connection
        // The phone's address is this door, so the page's own rules must name it.
        if (head['content-security-policy'])
          head['content-security-policy'] = head['content-security-policy'].replaceAll(target.host, req.headers.host)
        if (req.method !== 'HEAD') head['content-length'] = data.length
        res.writeHead(reply.statusCode, head)
        if (what.fault !== 'cut') return res.end(data)
        res.write(data.subarray(0, data.length >> 1))
        setTimeout(() => req.socket.destroy(), 5)
      }
    )
    up.on('error', () => req.socket.destroy())
    up.end(body)
  })
  server.on('connection', (socket) => {
    open.add(socket)
    socket.on('close', () => open.delete(socket))
    socket.on('error', () => {})
  })
  server.on('upgrade', (req, socket, head) => {
    if (line.sockets === false || line.down) return socket.destroy()
    const up = net.connect(Number(target.port), target.hostname, () => {
      const lines = Object.entries({
        ...req.headers,
        host: target.host,
        ...(req.headers.origin === `http://${req.headers.host}` && { origin: target.origin }),
      }).map(([k, v]) => `${k}: ${v}`)
      up.write(`GET ${req.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`)
      up.write(head)
      up.pipe(socket).pipe(up)
    })
    open.add(up)
    const close = () => (up.destroy(), socket.destroy(), open.delete(up))
    up.on('error', close).on('close', close)
    socket.on('error', close).on('close', close)
    // A lossy line also drops live sockets now and then.
    if (line.rate) setTimeout(close, 1500 + random(`${seed}/${line.phone}/socket/${req.url}`)() * 6000).unref()
  })
  server.listen({ port: 0, host: '127.0.0.1', backlog: 4096 })
  await once(server, 'listening')
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    line,
    answers,
    log: (phone = line.phone ?? 'phone') => logs.get(phone) ?? [],
    count: (phone = line.phone ?? 'phone') => counts.get(phone) ?? 0,
    // Cuts everything in flight, like walking into a lift.
    cut() {
      for (const socket of open) socket.destroy()
    },
    close() {
      for (const socket of open) socket.destroy()
      server.close()
    },
  }
}
