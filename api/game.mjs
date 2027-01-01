import { play, photoIds, seatKey } from '../rules.mjs'
import { store } from '../db.mjs'

const fail = (message, status) => Object.assign(Error(message), { status })
const codeOf = (data) =>
  typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''

export async function move(data, db = store) {
  const [result] = await moves([data], db)
  if (result instanceof Error) throw result
  return result
}

// Plays several moves for one room and saves them together. Returns a result or
// an error for each.
export async function moves(list, db = store, ip) {
  const create = list[0].action === 'create'
  const poll = list.every((data) => data.action === 'state')
  const key = create && seatKey(list[0].key)
  const requested = codeOf(list[0])
  if (!create && !/^(\d{3,4}|[A-Z]{5})$/.test(requested))
    throw fail('Enter the three or four numbers on the screen.', 404)
  let capacity
  // Each concurrent writer retries against the latest revision on conflict.
  for (let attempt = 0; attempt < 15; attempt++) {
    if (attempt)
      await new Promise((done) => setTimeout(done, Math.random() * 25 * attempt))
    const cached = poll && !attempt
    const code = create ? key && await db.created?.(key) : requested
    if (create && !code && capacity == null) {
      if (ip !== undefined && !(await db.allow(ip, 'create')))
        throw fail('Too many games from this network. Wait a while.', 429)
      capacity = await db.sweep()
      if (capacity === false || capacity >= 5000)
        throw fail('All rooms are busy. Try again later.', 503)
    }
    const old = code ? await db.get(code, cached ? 800 : 0) : null
    if (create && code && !old) continue
    const room = old ? JSON.parse(old) : null
    const rooms = new Map(room ? [[code, room]] : [])
    const previous = photoIds(room)
    const version = room?.version
    const photos = []
    const answers = []
    const results = list.map((data) => {
      try {
        if (data.action === 'submit' && data.photo?.length > 480000)
          throw fail('Try a smaller photo.', 413)
        return play(rooms, data, { photos, answers, longCode: capacity >= 700 || attempt >= 4 })
      } catch (e) {
        if (!e.status) throw e
        return e
      }
    })
    // The copy may predate this player. Look again before turning them away.
    if (cached && results.some((r) => r instanceof Error)) continue
    if (create && results[0] instanceof Error) return results
    const id = create ? results[0].code : code
    const next = rooms.get(id)
    if (version !== next?.version || (room && !next)) {
      const keep = photoIds(next)
      const saved = await db.commit({
        code: id,
        creator: next?.creator,
        old,
        next: next && JSON.stringify(next),
        photos: photos.filter((p) => keep.has(p.id)),
        drop: [...previous].filter((id) => !keep.has(id)),
      })
      if (!saved) continue
      // Only the winning revision records answers, and recording is best effort.
      if (answers.length) {
        try {
          await db.record(answers)
        } catch {
          console.warn('Could not record answers.')
        }
      }
    }
    return results
  }
  throw fail('Room is busy. Try again.', 409)
}

// When a crowd taps at once, moves that arrive while one is saving wait here and
// are saved as a group instead of fighting over the room.
const lines = new Map()
function queue(data) {
  return new Promise((resolve, reject) => {
    const code = codeOf(data)
    const line = lines.get(code)
    const job = { data, resolve, reject }
    if (line) return line.push(job)
    lines.set(code, [job])
    drain(code)
  })
}
async function drain(code) {
  const line = lines.get(code)
  while (line.length) {
    const jobs = line.splice(0, 20)
    try {
      const results = await moves(jobs.map((job) => job.data))
      results.forEach((r, i) =>
        r instanceof Error ? jobs[i].reject(r) : jobs[i].resolve(r)
      )
    } catch (e) {
      for (const job of jobs) job.reject(e)
    }
  }
  lines.delete(code)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  let data
  try {
    // Reading the body throws when the JSON is malformed.
    const type = req.headers['content-type']?.split(';')[0]
    if (req.method === 'POST' && type === 'application/json') data = req.body
    if (req.method === 'POST' && type === 'text/plain') {
      const body = JSON.parse(req.body)
      if (body.action === 'away') data = body
    }
  } catch {}
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return res.status(400).json({ error: 'Expected a game action.' })
  const began = Date.now()
  const ip = req.headers['x-real-ip'] || ''
  try {
    let result
    if (data.action === 'create') {
      ;[result] = await moves([data], store, ip)
      if (result instanceof Error) throw result
    } else result = await queue(data)
    // Open pages reload themselves between rounds when this changes.
    return res
      .status(200)
      .json({ ...result, build: process.env.VERCEL_DEPLOYMENT_ID })
  } catch (e) {
    if (!e.status) console.error(e)
    if (!e.status || [409, 429, 503].includes(e.status))
      console.warn(
        JSON.stringify({
          status: e.status || 503,
          action: String(data.action).slice(0, 20),
          code: codeOf(data).slice(0, 5),
          ms: Date.now() - began,
          message: e.message,
        })
      )
    // A correct code always works, even after many wrong guesses on shared Wi-Fi.
    if (data.action === 'join' && e.status === 404 &&
        !(await store.allow(ip, 'join').catch(() => true)))
      return res.status(429).json({ error: 'Too many guesses. Check your code.' })
    return res.status(e.status || 503).json({
      error: e.status
        ? e.message
        : 'Game service unavailable. Try again shortly.',
    })
  }
}
