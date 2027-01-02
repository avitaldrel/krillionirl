// Both hosts speak the same HTTP protocol. A live room can also push snapshots.
export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (value, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + value.toString(16).padStart(2, '0')
  ).join('')
}

// The room a link is for. Apps that find links in a message often take the full stop
// or bracket after it along.
export const linkedRoom = (search) =>
  (/[A-Z\d]+/.exec((new URLSearchParams(search).get('join') || '').toUpperCase()) || [''])[0]

export async function send(body, { timeout = 10000 } = {}) {
  const retries = body.key || Number.isSafeInteger(body.order) ? 3 : 0
  // The room's address, so the server can pass the rest on without reading it.
  const url = '/api' + (body.code ? '?room=' + encodeURIComponent(body.code) : '')
  let payload = JSON.stringify(body)
  for (let i = 0; ; i++) {
    if (i) {
      await new Promise(resolve => setTimeout(resolve, (200 + Math.random() * 250) * i))
      if (body.attempt) {
        body.attempt.bumpy = true
        body.attempt.step++
        payload = JSON.stringify(body)
      }
    }
    try {
      const reply = await post(url, payload, timeout)
      if (i === retries || (reply.status !== 409 && reply.status < 500)) return reply
    } catch (error) {
      if (i === retries) throw error
    }
  }
}

async function post(url, payload, timeout) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort()
      reject(Object.assign(new Error('Connection timed out.'), { slow: true }))
    }, timeout)
  })
  try {
    const response = await Promise.race([deadline, fetch(url, {
      method: 'POST',
      // Accept: Cloudflare then explains its own errors in JSON too.
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: payload,
      signal: controller?.signal,
    })])
    const text = await Promise.race([deadline, response.text()])
    let data
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: 'The game service returned an unreadable response.' }
      if (response.ok) return { status: 503, data }
    }
    // 1027: this site has used up Cloudflare's free requests for the day.
    const limit = Boolean(data.limit) || data.error_code === 1027 ||
      (response.status === 429 && /\b1027\b/.test(text))
    return { status: response.status, data, limit }
  } finally {
    clearTimeout(timer)
  }
}

export function beacon(body, url = '/api') {
  const text = JSON.stringify(body)
  try {
    if (navigator.sendBeacon?.(url, text)) return
  } catch {}
  fetch(url, { method: 'POST', body: text, keepalive: true }).catch(() => {})
}

// Cloudflare counts free requests by the day, which ends at midnight UTC.
export function limitEnds(now = Date.now()) {
  const day = 86400000
  return new Date((Math.floor(now / day) + 1) * day)
}

/* ---- Counting who gets in, and what stops the others. See docs/PLAN.md.
   Nothing here makes the game wait, and nothing says who or which room. */

// What went wrong, from a reply, or from the error when there was none.
export function reasonFor({ status, limit, error }) {
  if (limit) return 'limit'
  if (!status) return error?.slow ? 'timeout' : 'offline'
  return status === 408 ? 'timeout' : status === 429 ? 'busy' : status >= 500 ? 'server' : 'other'
}
export function phoneType({ userAgent = '', platform = '', maxTouchPoints = 0 } = globalThis.navigator || {}) {
  const ua = userAgent
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const apple = /iPhone|iPod|iPad/.test(ua) || (/Mac/.test(platform) && maxTouchPoints > 1)
  const device = apple ? 'iphone' : /Android/.test(ua) ? 'android' : 'other'
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Snapchat|musical_ly|Bytedance|Line\/|MicroMessenger|GSA\/|; wv\)/.test(ua) ||
    (apple && !/Safari\//.test(ua))
  const browser = inApp ? 'in-app'
    : /Edg|OPR\/|SamsungBrowser|Firefox|FxiOS|DuckDuckGo/.test(ua) ? 'other'
    : /CriOS|Chrome\//.test(ua) ? 'chrome'
    : /Safari\//.test(ua) ? 'safari' : 'other'
  return device + '-' + browser
}

// A browser run by a program, such as our own checks. On the live site it must
// never pass for a player. On the test copy it does, or counting can't be tested.
export const robot = Boolean(globalThis.navigator?.webdriver) && globalThis.location?.hostname === 'krillionirl.com'

export function counter({
  name = 'krillionirl-counts', phone = phoneType(), storage = () => localStorage,
  address = '/count', pace = 1000, now = Date.now, off = false,
} = {}) {
  const week = 7 * 86400000
  // `open` is the attempt under way, or the last one that failed. Trying again
  // soon is still the same person trying to get in. `list` holds everything else
  // the server has not confirmed, and `been` the last room this phone got into.
  // `seat` is the attempt that got it there.
  const saved = { open: null, been: null, seat: null, list: [] }
  let trying = false
  let sending = false
  let misses = 0
  let muted = false
  let timer
  const kinds = new Set()
  const keep = () => {
    try {
      storage().setItem(name, JSON.stringify(saved))
    } catch {}
  }
  const queue = (item) => {
    saved.list = [...saved.list, item].filter(({ at }) => now() - at < week).slice(-20)
  }
  // Coming back to a room this phone is in only counts when it goes wrong.
  const counted = (open) => open && !(open.again && !open.bumpy)
  const unsent = (all) => {
    const { open, list } = saved
    return [...list, ...(all && counted(open) && !open.told ? [open] : [])].slice(-20)
  }
  const report = (items) => ({
    phone,
    list: items.map(({ id, step, kind, reason, at }) =>
      ({ id, step, kind, reason, ago: Math.min(week, Math.max(0, now() - at)) })),
  })
  function later(seconds) {
    clearTimeout(timer)
    timer = setTimeout(flush, (seconds + Math.random() * 2) * pace)
  }
  async function flush() {
    const items = unsent(!trying)
    if (sending || !items.length) return
    sending = true
    const sent = report(items)
    let done = false
    try {
      const { status } = await post(address, JSON.stringify(sent), 10000)
      // A clear no will not become a yes. Anything else is worth another try.
      done = status === 200 || (status >= 400 && status < 500 && status !== 408 && status !== 429)
    } catch {}
    sending = false
    misses = done ? 0 : misses + 1
    if (done) {
      saved.list = saved.list.filter((item) => !items.includes(item))
      const { open } = saved
      // It may have changed while this was on its way.
      if (open && sent.list.some(({ id, step }) => id === open.id && step === open.step)) open.told = true
      keep()
    }
    if (unsent(!trying).length) later(done ? 1 : Math.min(600, 15 * 2 ** misses))
  }

  const counts = {
    // Somebody starts to join the room `code`, or to open one.
    start(code) {
      muted = false
      const goal = code ? 'join' : 'room'
      const { open } = saved
      if (open && ((open.goal && open.goal !== goal) || now() - open.at > 1800000)) {
        if (counted(open) && !open.told) queue(open)
        saved.open = null
      }
      const again = Boolean(code) && saved.been === code
      const attempt = (saved.open = saved.open || { id: newKey(), step: 0, again })
      attempt.goal = goal
      attempt.bumpy = Boolean(attempt.bumpy) || attempt.kind === 'failed'
      trying = true
      counts.trouble('failed', 'quit')
    },
    // Until the attempt ends well, this is how it ended.
    trouble(kind, reason) {
      const { open } = saved
      if (!open) return
      Object.assign(open, {
        step: Math.max(open.step, open.passed ? open.passed.step : 0) + 1,
        kind: open.goal === 'room' ? 'unopened' : kind,
        reason, at: now(), told: false, passed: null,
        bumpy: open.bumpy || (kind === 'failed' && reason !== 'quit'),
      })
      keep()
    },
    // Travels with the request to get in, so a success needs no other request.
    pass() {
      const { open } = saved
      if (!counted(open)) return undefined
      return (open.passed = { id: open.id, step: open.step + 1, bumpy: open.bumpy, phone })
    },
    done(code, test) {
      trying = false
      const { passed } = saved.open || {}
      if (test) saved.seat = null
      else if (passed || saved.been !== code) saved.seat = passed ? passed.id : null
      saved.open = null
      muted = Boolean(test)
      saved.been = code
      keep()
      if (saved.list.length) later(3)
    },
    // They gave up or got a clear no. Often that is a mistyped code, so wait
    // for the next try before telling.
    stop() {
      if (!trying) return
      trying = false
      later(20)
    },
    add(kind, reason) {
      if (muted) return
      queue({ id: newKey(), step: 1, kind, reason, at: now() })
      keep()
      later(2)
    },
    // For what goes wrong again and again on the same phone.
    once(kind, reason) {
      if (kinds.has(kind)) return
      kinds.add(kind)
      counts.add(kind, reason)
    },
    // The page may be going away for good. Without an answer, it all stays here.
    leaving() {
      const items = unsent(true).filter((item) => item.left !== item.step)
      if (!items.length) return
      for (const item of items) item.left = item.step
      keep()
      beacon(report(items), address)
    },
    wake() {
      if (unsent(!trying).length) later(2)
    },
  }
  // Counting must never break the game.
  for (const [key, work] of Object.entries(counts))
    counts[key] = (...args) => {
      if (off) return undefined
      try {
        return work(...args)
      } catch (err) {
        console.warn(err)
      }
    }
  if (off) return counts
  try {
    Object.assign(saved, JSON.parse(storage().getItem(name)))
    // boot.js leaves this when the game itself would not load.
    const [failed, id] = (storage().getItem('krillionirl-boot') || '').split(' ')
    if (failed) {
      storage().removeItem('krillionirl-boot')
      saved.open = saved.open || { id: id || newKey(), step: 1, kind: 'failed', reason: 'load', at: Number(failed) }
      keep()
    }
  } catch {}
  if (unsent(true).length) later(20)
  return counts
}

// How long a phone waits before it asks the room again. `left` is the time until the
// clock runs out. Each question is one of the day's free requests, and a phone
// without a live connection asks all game long.
export function askAfter(state, { left, limited, live, failures }) {
  const timed = state && ['hunt', 'vote', 'results'].includes(state.phase)
  if (limited) return 30000
  // The socket brings every change and checks itself. Ask only when a deadline
  // passes quietly, because requests are limited and messages hardly are.
  if (live) return timed && left < -5500 ? 3000 : Infinity
  if (!state || failures) return 2500
  // Whatever the wait was, it ends with the clock. So no deadline is ever missed.
  if (timed && left <= 0) return 900
  return !state.crowd ? 5000 : state.phase === 'hunt' ? 8000 : state.phase === 'vote' ? 6000 : 5000
}

export function listen({ code, token }, { onState, onStatus }) {
  const url = new URL('/live', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.search = new URLSearchParams({ code, token })
  let socket, retry, heartbeat, watchdog
  let stopped = false
  let attempts = 0
  let open = false

  function status(value) {
    if (open === value) return
    open = value
    onStatus?.(value)
  }
  function disconnect(ws) {
    if (ws !== socket) return
    socket = null
    clearTimeout(watchdog)
    clearTimeout(heartbeat)
    ws?.close()
    if (!stopped) {
      const delay = Math.min(15000, 500 * 2 ** attempts++)
      retry = setTimeout(connect, delay * (0.5 + Math.random() / 2))
    }
    status(false)
  }
  function ping(ws) {
    if (ws !== socket) return
    // Let away beacons take effect even when a background tab keeps running.
    if (!document.hidden) {
      watchdog = setTimeout(() => disconnect(ws), 12000)
      try {
        ws.send('ping')
      } catch {
        return disconnect(ws)
      }
    }
    heartbeat = setTimeout(() => ping(ws), 45000 + Math.random() * 10000)
  }
  function connect() {
    if (stopped || typeof WebSocket !== 'function') return
    if (document.hidden) {
      retry = setTimeout(connect, 2000)
      return
    }
    try {
      socket = new WebSocket(url)
    } catch {
      return disconnect(socket)
    }
    const ws = socket
    watchdog = setTimeout(() => disconnect(ws), 12000)
    ws.onclose = ws.onerror = () => disconnect(ws)
    ws.onmessage = ({ data }) => {
      if (ws !== socket) return
      if (data === 'pong') return clearTimeout(watchdog)
      let state
      try {
        state = JSON.parse(data)
      } catch {
        return disconnect(ws)
      }
      if (!open) {
        clearTimeout(watchdog)
        attempts = 0
        heartbeat = setTimeout(() => ping(ws), 45000 + Math.random() * 10000)
        status(true)
      }
      onState(state)
    }
  }
  connect()
  return {
    close() {
      stopped = true
      clearTimeout(retry)
      disconnect(socket)
    },
    get open() {
      return open
    },
  }
}
