import { DurableObject } from 'cloudflare:workers'
import { act, advance, nextDeadline, photoIds, snapshots } from '../rules.mjs'
import { fault, hour, log, meter } from './shared.mjs'

const lifetime = 24 * hour
const insert = `INSERT OR IGNORE INTO answers
  SELECT ?1, key, value->>'prompt', value->>'judge', value->>'object',
    value->>'votes', value->>'players', value->>'time' FROM json_each(?2)`

// New seats a minute from one address. A venue's whole crowd shares one, so this is
// twice the biggest of them. Coming back to a seat never counts, and whoever is
// over it only waits: phones try again by themselves after a 429.
export const arrivals = 500

// Our own phones send one ping every 45 seconds or more.
export const pings = 12

// One room, in one place, one thing at a time. Everything needed to carry on is
// in storage before any phone hears about it, so this object may be restarted,
// moved or put to sleep at any moment.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.store = ctx.storage
    this.sent = new WeakMap()
    this.alarmAt = Infinity
    this.arrivals = meter(arrivals)
    this.pings = meter(pings)
    this.load()
    // The change that was being sent when the object stopped may be missing.
    if (this.room && ctx.getWebSockets().length) this.pushSoon()
  }

  load() {
    this.room = this.store.kv.get('room')
    this.photoExpiry = this.firstExpiry()
    this.pending = new Map(this.store.kv.list({ prefix: 'out:' }))
  }

  // Photos are added in order, so the first row is the oldest.
  firstExpiry() {
    if (!this.room) return Infinity
    return this.store.sql.exec('SELECT expires FROM images ORDER BY rowid LIMIT 1')
      .toArray()[0]?.expires ?? Infinity
  }

  view(code) {
    return { live: true, build: this.env.VERSION.id, src: (id) => `/p/${code}-${id}` }
  }

  image(id) {
    if (!this.room) return null
    return this.store.sql.exec(
      'SELECT type, bytes, expires FROM images WHERE id = ? AND expires > ?', id, Date.now()
    ).toArray()[0] ?? null
  }

  // ---- Moves

  // A move straight from a phone. Answers in text, ready to pass on.
  async receive(code, bytes, address) {
    let data
    try {
      data = JSON.parse(new TextDecoder().decode(bytes))
    } catch {}
    const { attempt, ...rest } = Object(data)
    const { action } = rest
    // Rooms are opened by create.mjs. The rules refuse every other unknown move.
    if (typeof action !== 'string' || action === 'create') return { status: 400, error: 'Unknown action.' }
    const { status, data: state } = await this.move({ ...rest, code, address })
    if (status !== 200) return { status, action, error: state.error }
    return { status, action, body: JSON.stringify(state), ...(action === 'join' && attempt && !state.test && { attempt }) }
  }

  // Arrivals, photos and votes come in bursts. Save a burst with one write. No
  // phone gets its answer before that write is safe.
  move(data) {
    if (!['join', 'submit', 'vote'].includes(data.action)) return this.apply([data])[0]
    return new Promise((resolve, reject) => {
      if (!this.queue) {
        this.queue = []
        this.queued = 0
        this.drainTimer = setTimeout(() => this.drain(), 12)
      }
      this.queue.push({ data, resolve, reject })
      this.queued += (data.photo?.length || 0) + (data.avatar?.length || 0)
      if (this.queue.length >= 48 || this.queued >= 4_000_000) this.drain()
    })
  }

  drain() {
    clearTimeout(this.drainTimer)
    const jobs = this.queue
    this.queue = null
    try {
      const results = this.apply(jobs.map((job) => job.data))
      jobs.forEach((job, i) => job.resolve(results[i]))
    } catch (error) {
      log('batch failed', { size: jobs.length, ...fault(error) })
      // One bad move must not cost the others theirs.
      for (const { data, resolve, reject } of jobs)
        try {
          resolve(this.apply([data])[0])
        } catch (error) {
          reject(error)
        }
    }
  }

  apply(list) {
    if (this.room && Date.now() >= this.room.lastActive + lifetime) this.end()
    const { room } = this
    const { action, code, key } = list[0]
    if (action === 'create' && room && room.creator !== key) return [{ busy: true }]
    const rooms = new Map(room ? [[code, room]] : [])
    const { version, lastActive } = room ?? {}
    const before = list.some((d) => d.photo || d.avatar || !['join', 'vote', 'state', 'away'].includes(d.action))
      ? photoIds(room) : null
    const options = { code, maxPlayers: 1000, photos: [], answers: [] }
    try {
      const done = list.map((data) => {
        try {
          return this.seat(rooms.get(code), data, () => act(rooms, data, options))
        } catch (error) {
          if (!error.status) throw error
          return { status: error.status, data: { error: error.message } }
        }
      })
      const next = rooms.get(code)
      // Everybody in the burst gets the room as it is after all of it.
      const snapshot = done.some((d) => d.me) && snapshots(next, Date.now(), this.view(code))
      const results = done.map((d) => d.status ? d
        : { status: 200, data: d.me ? snapshot(d.me) : { ok: true } })
      // A deadline can pass even when the move itself was refused.
      if (!next) room && this.end(options.answers)
      else if (next.version !== version || options.answers.length)
        this.save(next, options, before)
      else if (next.lastActive !== lastActive) this.saveLater()
      return results
    } catch (error) {
      // Forget everything that was not saved.
      this.load()
      throw error
    }
  }

  // `address` is the phone's own. It is never stored or logged.
  seat(room, { action, key, address }, work) {
    if (action !== 'join' || !room) return work()
    const size = room.players.length
    if (this.arrivals.full(address) && !room.players.some((p) => p.token === key))
      throw Object.assign(Error('Many people are joining at once. Hold on.'), { status: 429 })
    const done = work()
    if (room.players.length > size) this.arrivals.add(address)
    return done
  }

  // ---- Storage

  save(room, { photos, answers }, before) {
    const { kv, sql } = this.store
    this.store.transactionSync(() => {
      // `bytes` comes last, or reading the other columns would read the photo too.
      if (!this.room) sql.exec(`CREATE TABLE IF NOT EXISTS images (
        id TEXT PRIMARY KEY, type TEXT, expires INTEGER, bytes BLOB
      )`)
      const expires = Date.now() + hour
      for (const { id, type, bytes } of photos)
        sql.exec('INSERT INTO images VALUES (?, ?, ?, ?)', id, type, expires, bytes.buffer)
      const after = photoIds(room)
      const gone = before && [...before].filter((id) => !after.has(id))
      if (gone?.length)
        sql.exec('DELETE FROM images WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(gone))
      kv.put('room', room)
      if (answers.length) {
        const key = 'out:' + crypto.randomUUID()
        kv.put(key, answers)
        this.pending.set(key, answers)
      }
    })
    clearTimeout(this.later)
    this.later = null
    this.room = room
    this.photoExpiry = this.firstExpiry()
    this.schedule()
    this.pushSoon()
    if (answers.length) this.deliver()
  }

  // Every phone says it is still there once a minute. Writes are billed, so a
  // crowd shares one. Losing it is harmless: nobody is away before two minutes.
  saveLater() {
    this.schedule()
    this.later ??= setTimeout(() => {
      this.later = null
      if (this.room) this.store.kv.put('room', this.room)
    }, Math.min(30_000, this.room.players.length * 100))
  }

  end(answers = []) {
    this.room = undefined
    this.photoExpiry = this.alarmAt = Infinity
    clearTimeout(this.later)
    this.later = null
    // The only way to stop paying for the room's storage.
    this.store.deleteAlarm()
    this.store.deleteAll()
    for (const socket of this.ctx.getWebSockets()) this.close(socket, 4004, 'Game over')
    if (answers.length) this.pending.set('out:' + crypto.randomUUID(), answers)
    this.deliver()
  }

  // ---- Time

  // One alarm serves the round's clock, presence, old photos and the room's end.
  // Each one set is billed, so an early alarm just looks and sets the next.
  schedule() {
    const next = Math.min(
      nextDeadline(this.room) ?? Infinity, this.room.lastActive + lifetime, this.photoExpiry
    )
    if (next >= this.alarmAt) return
    this.alarmAt = next
    this.store.setAlarm(next)
  }

  alarm() {
    this.alarmAt = Infinity
    if (!this.room) return
    const now = Date.now()
    if (now >= this.room.lastActive + lifetime) return this.end()
    try {
      const { room } = this
      const { version } = room
      const answers = []
      advance(room, now, answers)
      if (this.photoExpiry <= now) {
        const old = this.store.sql.exec('DELETE FROM images WHERE expires <= ? RETURNING id', now)
        const ids = new Set(old.toArray().map(({ id }) => '/p/' + id))
        for (const p of room.players) if (ids.has(p.avatar)) p.avatar = null
        room.version++
      }
      if (version !== room.version) this.save(room, { photos: [], answers })
      else this.schedule()
    } catch (error) {
      log('alarm failed', fault(error))
      this.load()
      // Cloudflare tries again. So does the next message from any phone.
      throw error
    }
    this.deliver()
  }

  // ---- Answers, for curiosity. The game never waits for them or needs them.
  // Whatever fails stays in storage and goes with the next alarm.
  async deliver() {
    if (this.delivering || !this.pending.size) return
    this.delivering = true
    let timer
    try {
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('No answer from D1')), 10_000)
      })
      for (const [key, rows] of this.pending) {
        const query = this.env.DB.prepare(insert).bind(key.slice(4), JSON.stringify(rows))
        await Promise.race([query.run(), late])
        this.pending.delete(key)
        if (this.room) this.store.kv.delete(key)
      }
    } catch (error) {
      log('answers delayed', fault(error))
      if (!this.room) this.pending.clear()
    }
    clearTimeout(timer)
    this.delivering = false
  }

  // ---- Live updates

  fetch(request) {
    const url = new URL(request.url)
    const token = url.searchParams.get('token')
    const result = this.room
      ? this.apply([{ action: 'state', code: this.room.code, token }])[0]
      : { status: 404, data: { error: 'That game is over or you left it.' } }
    if (result.status !== 200) return Response.json(result.data, { status: result.status })
    // A phone that changes networks leaves a dead socket behind. Keep the newest
    // few, because two tabs may share a seat.
    const old = this.ctx.getWebSockets(token)
      .sort((a, b) => b.deserializeAttachment().at - a.deserializeAttachment().at)
    for (const socket of old.slice(2)) this.close(socket, 4000, 'Reconnect')
    const [client, socket] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(socket, [token])
    socket.serializeAttachment({ token, at: Date.now() })
    this.send(socket, result.data)
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket, message) {
    // What was already on its way when the connection closed.
    if (socket.readyState !== WebSocket.OPEN) return
    // Each message uses up the day's free allowance, and no rule in front of the
    // Worker can see them. A new connection is a request, which those rules do see.
    if (message !== 'ping' || this.pings.full(socket)) return this.close(socket, 4000, 'Reconnect')
    this.pings.add(socket)
    const { token } = socket.deserializeAttachment()
    const result = this.room && this.apply([{ action: 'state', code: this.room.code, token }])[0]
    if (result?.status !== 200) return this.close(socket, 4004, 'Seat gone')
    socket.send('pong')
    this.send(socket, result.data)
  }
  webSocketClose(socket) {
    this.close(socket, 1000)
  }
  // A phone that lost its signal. It comes back by itself, so this is not news.
  webSocketError(socket) {
    this.close(socket, 1011)
  }
  close(socket, code, reason) {
    try {
      // Closing can take ten seconds to arrive. A phone asks at once when it
      // gets something it can't read, and then hears why its seat is gone.
      if (code === 4004) socket.send('bye')
      socket.close(code, reason)
    } catch {}
  }

  // Skips phones whose screen would not change. The clock runs on the phone.
  send(socket, { version, remaining, ...state }) {
    const view = JSON.stringify(state)
    if (this.sent.get(socket) === view) return
    socket.send(`{"version":${version},"remaining":${remaining},${view.slice(1)}`)
    this.sent.set(socket, view)
  }

  pushSoon() {
    this.pushTimer ??= setTimeout(() => {
      this.pushTimer = null
      if (this.room) this.push()
    }, Math.max(150, Math.min(1000, this.room.players.length * 0.75)))
  }

  push() {
    const now = Date.now()
    const snapshot = snapshots(this.room, now, this.view(this.room.code))
    const players = new Map(this.room.players.map((p) => [p.token, p]))
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue
      // One broken connection must never stop the others updating.
      try {
        const player = players.get(socket.deserializeAttachment().token)
        if (!player) this.close(socket, 4004, 'Seat gone')
        // Silent for two minutes: messages would only pile up in memory.
        else if (now - player.seen > 120_000) this.close(socket, 4000, 'Reconnect')
        else this.send(socket, snapshot(player))
      } catch (error) {
        log('push failed', fault(error))
      }
    }
  }
}
