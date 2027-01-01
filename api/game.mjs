import { play } from '../server.mjs'
import { allow, store } from '../db.mjs'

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
export async function moves(list, db = store) {
  const create = list[0].action === 'create'
  const poll = list.every((data) => data.action === 'state')
  const code = codeOf(list[0])
  // Group rooms have three digits, solo rooms five letters.
  if (!create && !/^(\d{3}|[A-Z]{5})$/.test(code))
    throw fail('Codes are three numbers. Check yours.', 400)
  if (create && !(await db.sweep()))
    throw fail('All rooms are busy. Try again later.', 503)
  // Each concurrent writer retries against the latest revision on conflict.
  for (let attempt = 0; attempt < 15; attempt++) {
    if (attempt)
      await new Promise((done) => setTimeout(done, Math.random() * 25 * attempt))
    const cached = poll && !attempt
    const old = create ? null : await db.get(code, cached ? 800 : 0)
    const room = old ? JSON.parse(old) : null
    const rooms = new Map(room ? [[code, room]] : [])
    const previous = room?.entries.map((e) => e.id) || []
    const phase = room?.phase
    const results = list.map((data) => {
      try {
        if (data.action === 'submit' && data.photo?.length > 480000)
          throw fail('Try a smaller photo.', 413)
        return play(rooms, data)
      } catch (e) {
        if (!e.status) throw e
        return e
      }
    })
    // The copy may predate this player. Look again before turning them away.
    if (cached && results.some((r) => r instanceof Error)) continue
    const key = create ? results[0].code : code
    const next = rooms.get(key)
    const changed = list.some(
      (data, i) => data.action !== 'state' && !(results[i] instanceof Error)
    )
    // Regular polling only reads small metadata. Photos are separate and
    // fetched once per client when the anonymous gallery opens.
    if (changed || phase !== next?.phase) {
      const photos = []
      for (const e of next?.entries || []) {
        if (!e.photo) continue
        photos.push({ id: e.id, data: e.photo })
        delete e.photo
      }
      const saved = await db.commit({
        code: key,
        old,
        next: next && JSON.stringify(next),
        photos,
        drop: previous.filter((id) => !next?.entries.some((e) => e.id === id)),
      })
      if (!saved) continue
    }
    let missing = false
    for (const [i, result] of results.entries()) {
      const have = Array.isArray(list[i].have) ? list[i].have : []
      const wanted = (result.entries || []).filter((e) => !have.includes(e.id))
      if (!wanted.length) continue
      const images = await db.photos(wanted.map((e) => e.id))
      for (const e of wanted) e.photo = images.get(e.id)
      missing ||= images.size < wanted.length
    }
    // A photo can vanish if the round moved on. Saved moves must not replay.
    if (missing && poll) continue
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
    if (
      req.method === 'POST' &&
      req.headers['content-type']?.split(';')[0] === 'application/json'
    )
      data = req.body
  } catch {}
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return res.status(400).json({ error: 'Expected a game action.' })
  const began = Date.now()
  const ip = req.headers['x-real-ip'] || ''
  try {
    if (!(await allow(ip, data.action)))
      throw fail('Too many tries from this network. Wait a while.', 429)
    const alone = ['create', 'state'].includes(data.action)
    const result = await (alone ? move(data) : queue(data))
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
    // Short codes are easy to guess, so wrong guesses use up joins faster, but
    // not so fast that one prankster locks out a venue. Locking stops guessers.
    if (data.action === 'join' && e.status === 404)
      await allow(ip, 'join', 2).catch(() => {})
    return res.status(e.status || 503).json({
      error: e.status
        ? e.message
        : 'Game service unavailable. Try again shortly.',
    })
  }
}
