// Both hosts speak the same HTTP protocol. A live room can also push snapshots.
export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (value, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + value.toString(16).padStart(2, '0')
  ).join('')
}

export async function send(body, { timeout = 10000 } = {}) {
  const retries = body.key || Number.isSafeInteger(body.order) ? 3 : 0
  const payload = JSON.stringify(body)
  for (let i = 0; ; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, (200 + Math.random() * 250) * i))
    try {
      const reply = await post(payload, timeout)
      if (i === retries || (reply.status !== 409 && reply.status < 500)) return reply
    } catch (error) {
      if (i === retries) throw error
    }
  }
}

async function post(payload, timeout) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort()
      reject(new Error('Connection timed out.'))
    }, timeout)
  })
  try {
    const response = await Promise.race([deadline, fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    return { status: response.status, data }
  } finally {
    clearTimeout(timer)
  }
}

export function beacon(body) {
  const text = JSON.stringify(body)
  try {
    if (navigator.sendBeacon?.('/api', text)) return
  } catch {}
  fetch('/api', { method: 'POST', body: text, keepalive: true }).catch(() => {})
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
