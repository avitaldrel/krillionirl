import { DurableObject } from 'cloudflare:workers'
import { maxPhoto, check, seatKey } from '../rules.mjs'
import { hour, headers } from './shared.mjs'
export { Room } from './room.mjs'
export { Answers } from './answers.mjs'

// One independent counter per network and action. A whole venue shares one IP.
export class Limit extends DurableObject {
  allow(limit, cost) {
    const { storage } = this.ctx
    const now = Date.now()
    const old = storage.kv.get('hits')
    const hits = old?.until > now ? old : { until: now + hour, n: 0 }
    if (hits.n >= limit) return false
    if (!hits.n) storage.setAlarm(hits.until)
    hits.n += cost
    storage.kv.put('hits', hits)
    return hits.n <= limit
  }
  alarm() {
    const { kv } = this.ctx.storage
    if (kv.get('hits')?.until <= Date.now()) kv.delete('hits')
  }
}

async function network(env, request, action) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  const salt = env.LIMITS.idFromName('address salt').toString()
  const input = new TextEncoder().encode(salt + ip + ':' + action)
  const hash = await crypto.subtle.digest('SHA-256', input)
  return [...new Uint8Array(hash)].join('-')
}

const maxBody = maxPhoto + 2048
async function parse(request) {
  const type = request.headers.get('Content-Type')?.split(';')[0]
  check(type === 'application/json' || type === 'text/plain', 'Expected JSON.', 415)
  check(!(Number(request.headers.get('Content-Length')) > maxBody), 'Photo too large.', 413)
  const decoder = new TextDecoder()
  let text = '', size = 0
  if (request.body) {
    for await (const part of request.body) {
      size += part.byteLength
      check(size <= maxBody, 'Photo too large.', 413)
      text += decoder.decode(part, { stream: true })
    }
  }
  let data
  try {
    data = JSON.parse(text + decoder.decode())
  } catch {}
  check(data && typeof data.action === 'string', 'Expected a game action.')
  check(type === 'application/json' || data.action === 'away', 'Expected JSON.', 415)
  return data
}

function codeOf(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  check(/^(?:\d{3,4}|[A-Z]{5})$/.test(code), 'Check your room code and try again.')
  return code
}

// Probe without replacement. Each candidate DO performs the exclusive claim
// synchronously, so simultaneous creators can never overwrite a live room.
function* candidates(solo) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const used = new Set()
  while (used.size < 100) {
    const rand = crypto.getRandomValues(new Uint32Array(5))
    const code = solo ? Array.from(rand, n => alphabet[n % alphabet.length]).join('')
      : used.size < 12 ? String(100 + rand[0] % 900) : String(1000 + rand[0] % 9000)
    if (used.has(code)) continue
    used.add(code)
    yield code
  }
}

// One ticket per creation key. Save the destination BEFORE claiming the room:
// a lost reply or process restart can only repeat the very same claim.
export class Ticket extends DurableObject {
  create(data, address) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const store = this.ctx.storage
      const saved = store.kv.get('code')
      if (!saved && !await this.env.LIMITS.getByName(address).allow(600, 1))
        return { status: 429, data: { error: 'Too many games created. Try again later.' } }
      const options = candidates(data.solo)
      if (saved) {
        const result = await this.env.ROOMS.getByName(saved).move({ ...data, code: saved })
        if (!result.busy) return result
      }
      store.setAlarm(Date.now() + 24 * hour)
      for (const code of options) {
        store.kv.put('code', code)
        const result = await this.env.ROOMS.getByName(code).move({ ...data, code })
        if (!result.busy) return result
      }
      return { status: 503, data: { error: 'All rooms are busy. Try again later.' } }
    })
  }
  async alarm() {
    const store = this.ctx.storage
    const code = store.kv.get('code')
    if (!code) return
    const owner = await this.env.ROOMS.getByName(code).ownerTicket()
    if (owner === this.ctx.id.toString()) store.setAlarm(Date.now() + 24 * hour)
    else store.kv.delete('code')
  }
}

async function route(request, env, ctx, url) {
  const { pathname, searchParams } = url
  if (pathname === '/api') {
    check(request.method === 'POST', 'Expected POST.', 405)
    const data = await parse(request)
    let result
    if (data.action === 'create') {
      data.key = seatKey(data.key) || crypto.randomUUID()
      const address = await network(env, request, 'create')
      result = await env.TICKETS.getByName(data.key).create(data, address)
    } else {
      const code = codeOf(data.code)
      result = await env.ROOMS.getByName(code).move({ ...data, code })
      if (data.action === 'join' && result.status === 404) {
        const address = await network(env, request, 'join')
        check(await env.LIMITS.getByName(address).allow(3000, 3), 'Too many wrong guesses. Check the code.', 429)
      }
    }
    return Response.json(result.data, { status: result.status, headers: { 'Cache-Control': 'no-store' } })
  }
  check(['GET', 'HEAD'].includes(request.method), 'Not found.', 404)
  if (pathname === '/live') {
    check(request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket',
      'WebSocket required.', 426)
    const code = codeOf(searchParams.get('code'))
    return env.ROOMS.getByName(code).fetch(request)
  }
  if (pathname.startsWith('/p/')) {
    const match = /^\/p\/(\d{3,4}|[A-Z]{5})-([a-f0-9-]{36})$/.exec(pathname)
    check(match, 'Not found.', 404)
    const key = url.origin + pathname
    const cached = await caches.default.match(key)
    if (cached) return cached
    const image = await env.ROOMS.getByName(match[1]).image(match[2])
    check(image, 'Not found.', 404)
    const response = new Response(image.bytes, { headers: {
      'Content-Type': image.type, 'Cache-Control': 'public, max-age=' + Math.max(0,
        Math.min(600, Math.floor((image.expires - Date.now()) / 1000))),
    } })
    ctx.waitUntil(caches.default.put(key, response.clone()))
    return response
  }
  return env.ASSETS.fetch(request)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    let response
    try {
      const origin = request.headers.get('Origin')
      if (url.pathname === '/live' || url.pathname === '/api')
        check(!origin || origin === url.origin, 'Wrong origin.', 403)
      response = await route(request, env, ctx, url)
    } catch (error) {
      response = Response.json({ error: error.status ? error.message : 'Game unavailable. Try again.' },
        { status: error.status || 503, headers: { 'Cache-Control': 'no-store' } })
    }
    if (response.webSocket) return response
    const secured = new Response(request.method === 'HEAD' ? null : response.body, response)
    for (const [key, value] of Object.entries(headers(url))) secured.headers.set(key, value)
    return secured
  },
}
