import { check, isCode, maxPhoto } from '../rules.mjs'
import { countIn, health, report } from './count.mjs'
import { create } from './create.mjs'
import { fault, log, overLimit } from './shared.mjs'
export { Room } from './room.mjs'

const maxBody = maxPhoto + 4096

// The free plan allows 10 ms of work here, and the room far more. So photos pass
// through unread, and the room takes them apart.
async function read(request) {
  const length = request.headers.get('Content-Length')
  if (length !== null) {
    check(Number(length) <= maxBody, 'Photo too large.', 413)
    return request.arrayBuffer()
  }
  const parts = []
  let size = 0
  for await (const part of request.body ?? []) {
    size += part.byteLength
    check(size <= maxBody, 'Photo too large.', 413)
    parts.push(part)
  }
  return new Blob(parts).arrayBuffer()
}
function parse(bytes) {
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes))
    if (data && typeof data === 'object') return data
  } catch {}
  check(false, 'Unknown action.')
}

function codeOf(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  check(isCode(code), 'Check your room code and try again.')
  return code
}

// A room is briefly unreachable while Cloudflare moves or updates it. Every
// move is safe to repeat, so wait for it here rather than on the phone.
async function ask(env, code, method, ...args) {
  for (let tries = 1; ; tries++) {
    try {
      return await env.ROOMS.getByName(code)[method](...args)
    } catch (error) {
      if (!error.retryable || error.overloaded || tries === 4) throw error
      await scheduler.wait(100 * 2 ** tries)
    }
  }
}

const address = (request) => ({ key: request.headers.get('CF-Connecting-IP') || 'local' })
const reply = (body, type = 'application/json') =>
  new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } })

async function api(request, env, ctx, url, what) {
  const bytes = await read(request)
  let code = url.searchParams.get('room')
  if (!code) {
    const { attempt, ...data } = parse(bytes)
    if (data.action === 'create') {
      what.action = 'create'
      const { success } = await env.CREATES.limit(address(request)).catch(() => ({ success: true }))
      check(success, 'Too many new games from this network. Wait a minute.', 429)
      const made = await create(env, data)
      check(made.status === 200, made.data.error, made.status)
      if (attempt && !made.data.test) ctx.waitUntil(countIn(env, 'opened', attempt))
      return reply(JSON.stringify(made.data))
    }
    code = data.code
  }
  const { status, body, error, action, attempt } = await ask(env, codeOf(code), 'receive', codeOf(code), bytes, address(request).key)
  what.action = action
  check(status === 200, error, status)
  if (attempt) ctx.waitUntil(countIn(env, 'in', attempt))
  return reply(body)
}
const left = (expires, most) => Math.max(0, Math.min(most, Math.floor((expires - Date.now()) / 1000)))
const image = (body, type, expires) => new Response(body, {
  headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=' + left(expires, 600) },
})

// A crowd opens the same photos in the same minute, so this location keeps each
// one after the first phone asks. Only for that minute: once a photo is removed, its
// address must stop working. Phones that have it already keep it longer, because
// asking again would use up the day's free requests.
async function photo(env, ctx, url) {
  const match = /^\/p\/([A-Z\d]{3,5})-([a-f0-9-]{36})$/.exec(url.pathname)
  check(match, 'Not found.', 404)
  const key = url.origin + url.pathname
  const cached = await caches.default.match(key)
  if (cached) return image(cached.body, cached.headers.get('Content-Type'), Number(cached.headers.get('Photo-Ends')))
  const found = await ask(env, match[1], 'image', match[2])
  check(found, 'Not found.', 404)
  const { type, bytes, expires } = found
  ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers: {
    'Content-Type': type, 'Cache-Control': 'public, max-age=' + left(expires, 60), 'Photo-Ends': expires,
  } })).catch(() => {}))
  return image(bytes, type, expires)
}

// Everything that went wrong on a phone. It keeps them until this says ok.
async function count(request, env) {
  const { success } = await env.COUNTS.limit(address(request)).catch(() => ({ success: true }))
  check(success, 'Later.', 429)
  await report(env, parse(await read(request)))
  return reply('{}')
}

async function healthPage(env, ctx, url) {
  const key = url.origin + '/health'
  const cached = await caches.default.match(key)
  if (cached) return cached
  let page
  try {
    page = reply(await health(env), 'text/html; charset=utf-8')
  } catch (error) {
    log('no health page', fault(error))
    return new Response('The counts can’t be read right now. Games still work without them.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  }
  page.headers.set('Cache-Control', 'public, max-age=60')
  ctx.waitUntil(caches.default.put(key, page.clone()).catch(() => {}))
  return page
}

// The page and its files never come through here, so they open even when the
// day's free requests are used up. Their headers are in public/_headers.
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const { pathname } = url
    const what = { action: pathname.split('/')[1] }
    let response
    try {
      if (pathname === '/api') {
        check(request.method === 'POST', 'Expected POST.', 405)
        response = await api(request, env, ctx, url, what)
      } else if (pathname === '/live') {
        check(request.headers.get('Upgrade')?.toLowerCase() === 'websocket', 'WebSocket required.', 426)
        response = await env.ROOMS.getByName(codeOf(url.searchParams.get('code'))).fetch(request)
        if (response.webSocket) return response
        check(false, (await response.json()).error, response.status)
      } else if (pathname.startsWith('/p/')) response = await photo(env, ctx, url)
      else if (pathname === '/count') {
        check(request.method === 'POST', 'Expected POST.', 405)
        response = await count(request, env)
      } else if (pathname === '/health') response = await healthPage(env, ctx, url)
      // Nobody playing asks for anything else, so it isn't worth a line.
      else return new Response('Not found.', { status: 404 })
    } catch (error) {
      const limit = !error.status && overLimit(error)
      const status = error.status ?? (limit ? 429 : 503)
      if (error.status) log('refused', { ...what, status, why: error.message })
      else log(limit ? 'free limit reached' : 'failed', { ...what, status, ...fault(error) })
      const text = error.status ? error.message : limit ? 'The day’s free limit is used up.' : 'The game is catching up. Try again.'
      response = Response.json({ error: text, ...(limit && { limit }) }, { status, headers: { 'Cache-Control': 'no-store' } })
    }
    const secured = new Response(response.body, response)
    secured.headers.set('X-Content-Type-Options', 'nosniff')
    secured.headers.set('Referrer-Policy', 'no-referrer')
    secured.headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
    return secured
  },
}
