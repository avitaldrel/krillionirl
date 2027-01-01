import { DurableObject } from 'cloudflare:workers'
import { advance, decodePhoto, nextDeadline, play, snapshots } from '../rules.mjs'
import { headers, hour } from './shared.mjs'

const lifetime = 24 * hour
const gone = () => ({ status: 404, data: { error: 'That game is over or you left it.' } })

function wire(state, build) {
  if (!state.code) return state
  const path = src => src?.startsWith('/p/') ? '/p/' + state.code + '-' + src.slice(3) : src
  for (const player of state.players) player.avatar = path(player.avatar)
  for (const entry of state.entries) entry.src = path(entry.src)
  if (state.mine) state.mine.src = path(state.mine.src)
  state.live = true
  state.build = build
  return state
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.store = ctx.storage
    this.room = this.store.kv.get('room')
    this.photoExpiry = this.room ? this.firstExpiry() : Infinity
    this.pending = new Map(this.store.kv.list({ prefix: 'out:' }))
    this.last = new WeakMap()
  }

  ownerTicket() {
    if (this.room?.creator && Date.now() < this.room.lastActive + lifetime)
      return this.env.TICKETS.idFromName(this.room.creator).toString()
    return null
  }

  firstExpiry() {
    return this.store.sql.exec('SELECT min(expires) AS t FROM images').one().t ?? Infinity
  }

  image(id) {
    if (!this.room || Date.now() >= this.room.lastActive + lifetime) return null
    return this.store.sql.exec(
      'SELECT type, bytes, expires FROM images WHERE id = ? AND expires > ?', id, Date.now()
    ).toArray()[0] ?? null
  }

  // One alarm serves presence, phase transitions, image expiry, retrying
  // answer delivery and finally room expiry. Never postpone a nearer alarm.
  schedule() {
    const next = Math.min(
      this.room ? (nextDeadline(this.room) ?? Infinity) : Infinity,
      this.room ? this.room.lastActive + lifetime : Infinity,
      this.photoExpiry,
      this.pending.size ? Date.now() + 30000 : Infinity
    )
    if (next === this.alarmAt) return
    this.alarmAt = next
    if (Number.isFinite(next)) this.store.setAlarm(next)
    else this.store.deleteAlarm()
  }

  // Everything up to the RPC response is synchronous. Cloudflare's output
  // gate holds the response until this transaction has durably committed.
  save(room, photos, answers) {
    const { kv, sql } = this.store
    try {
      this.store.transactionSync(() => {
        if (!room) {
          kv.delete('room')
          sql.exec('DROP TABLE IF EXISTS images')
          this.photoExpiry = Infinity
        } else {
          if (!this.room) sql.exec(`CREATE TABLE IF NOT EXISTS images (
            id TEXT PRIMARY KEY, type TEXT, bytes BLOB, expires INTEGER
          )`)
          for (const { id, data } of photos) {
            const { type, bytes } = decodePhoto(data)
            const expires = Date.now() + hour
            sql.exec('INSERT INTO images VALUES (?, ?, ?, ?)', id, type, bytes.buffer, expires)
            this.photoExpiry = Math.min(this.photoExpiry, expires)
          }
          kv.put('room', room)
        }
        if (answers.length) {
          const key = 'out:' + crypto.randomUUID()
          kv.put(key, answers)
          this.pending.set(key, answers)
        }
      })
    } catch (error) {
      // Discard all uncommitted in-memory changes before serving another move.
      this.room = kv.get('room')
      this.photoExpiry = this.room ? this.firstExpiry() : Infinity
      this.pending = new Map(kv.list({ prefix: 'out:' }))
      throw error
    }
    this.room = room
    this.schedule()
    if (answers.length) this.flush()
    if (room) this.pushSoon()
    else {
      clearTimeout(this.timer)
      this.timer = null
      for (const socket of this.ctx.getWebSockets()) socket.close(4004, 'Game over')
    }
  }

  flush() {
    if (this.writing || !this.pending.size) return
    this.writing = true
    this.ctx.waitUntil((async () => {
      try {
        for (const [key, rows] of this.pending) {
          await this.env.ANSWERS.getByName('answers').append(key, rows)
          this.store.kv.delete(key)
          this.pending.delete(key)
        }
      } catch {
        // The durable outbox remains armed for the next alarm.
        console.warn('Answer delivery delayed')
      } finally {
        this.writing = false
      }
    })())
  }

  alarm() {
    this.alarmAt = null
    const now = Date.now()
    if (this.room && now >= this.room.lastActive + lifetime) this.save(null, [], [])
    if (this.photoExpiry <= now) {
      this.store.sql.exec('DELETE FROM images WHERE expires <= ?', now)
      this.photoExpiry = this.firstExpiry()
    }
    if (this.room) {
      const answers = []
      const version = this.room.version
      advance(this.room, now, answers)
      if (version !== this.room.version || answers.length) this.save(this.room, [], answers)
    }
    this.schedule()
    this.flush()
  }

  // Group a burst into one checkpoint. No state is mutated while waiting,
  // and no caller gets a reply before its batch has been saved.
  move(data) {
    if (!['join', 'submit', 'vote'].includes(data.action)) return this.applyMoves([data])[0]
    return new Promise((resolve, reject) => {
      if (!this.queue) {
        this.queue = []
        this.queuedBytes = 0
        this.drainTimer = setTimeout(() => this.drain(), 12)
      }
      this.queue.push({ data, resolve, reject })
      this.queuedBytes += (data.photo?.length || 0) + (data.avatar?.length || 0)
      if (this.queue.length >= 48 || this.queuedBytes >= 4000000) this.drain()
    })
  }

  drain() {
    clearTimeout(this.drainTimer)
    const jobs = this.queue
    this.queue = null
    try {
      const results = this.applyMoves(jobs.map(job => job.data))
      jobs.forEach((job, i) => job.resolve(results[i]))
    } catch (error) {
      jobs.forEach(job => job.reject(error))
    }
  }

  applyMoves(list) {
    if (this.room && Date.now() >= this.room.lastActive + lifetime) this.save(null, [], [])
    const { code } = list[0]
    if (list[0].action === 'create' && this.room && this.room.creator !== list[0].key)
      return [{ busy: true }]
    const rooms = new Map(this.room ? [[code, this.room]] : [])
    const version = this.room?.version
    const photos = [], answers = []
    const results = list.map(data => {
      try {
        const state = play(rooms, data, { code, maxPlayers: 1000, photos, answers })
        return { status: 200, data: wire(state, this.env.VERSION.id) }
      } catch (error) {
        if (!error.status) {
          this.room = this.store.kv.get('room')
          throw error
        }
        return { status: error.status, data: { error: error.message } }
      }
    })
    // A deadline can pass even when play rejects the attempted action.
    const room = rooms.get(code)
    if (room?.version !== version || answers.length) this.save(room, photos, answers)
    return results
  }

  fetch(request) {
    const url = new URL(request.url)
    const token = url.searchParams.get('token')
    const result = this.room
      ? this.move({ action: 'state', code: this.room.code, token })
      : gone()
    if (result.status !== 200) return Response.json(result.data, { status: result.status })
    const [client, socket] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(socket)
    socket.serializeAttachment(token)
    this.send(socket, result.data)
    return new Response(null, { status: 101, webSocket: client, headers: headers(url) })
  }

  webSocketMessage(socket, message) {
    if (message !== 'ping' || !this.room) return socket.close(4000, 'Reconnect')
    const token = socket.deserializeAttachment()
    const result = this.move({ action: 'state', code: this.room.code, token })
    if (result.status !== 200) return socket.close(4004, 'Seat gone')
    socket.send('pong')
    // Also repairs a notification interrupted by eviction or a deploy.
    this.send(socket, result.data)
  }

  webSocketClose(socket, code, reason) {
    if (code === 1005) socket.close(1000)
    else if (code !== 1006) socket.close(code, reason)
  }
  webSocketError(socket) {
    socket.close(1011, 'Reconnect')
  }

  send(socket, state) {
    // A presence refresh changes the version without changing the view.
    const { version, ...view } = state
    const json = JSON.stringify(view)
    if (this.last.get(socket) === json) return
    socket.send(JSON.stringify(state))
    this.last.set(socket, json)
  }

  pushSoon() {
    if (this.timer) return
    const delay = Math.max(150, Math.min(1000, this.room.players.length * 0.75))
    this.timer = setTimeout(() => {
      this.timer = null
      const room = this.room
      const sockets = this.ctx.getWebSockets()
      if (!room || !sockets.length) return
      const snapshot = snapshots(room, Date.now())
      const players = new Map(room.players.map(p => [p.token, p]))
      for (const socket of sockets) {
        try {
          const player = players.get(socket.deserializeAttachment())
          if (!player) socket.close(4004, 'Seat gone')
          else this.send(socket, wire(snapshot(player), this.env.VERSION.id))
        } catch {
          // One closed connection must never prevent the others updating.
        }
      }
    }, delay)
  }
}
