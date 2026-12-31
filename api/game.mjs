import { play } from '../server.mjs'
import { allow, store } from '../db.mjs'

const fail = (message, status) => Object.assign(Error(message), { status })

export async function move(data, db = store) {
  const create = data.action === 'create'
  const code =
    typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
  if (!create && !/^[A-Z]{5}$/.test(code))
    throw fail('Check your room code.', 400)
  if (data.action === 'submit' && data.photo?.length > 480000)
    throw fail('Try a smaller photo.', 413)
  if (create && !(await db.sweep()))
    throw fail('All rooms are busy. Try again later.', 503)
  // Each concurrent writer retries against the latest revision on conflict.
  for (let attempt = 0; attempt < 10; attempt++) {
    const old = create ? null : await db.get(code)
    const room = old ? JSON.parse(old) : null
    const rooms = new Map(room ? [[code, room]] : [])
    const previous = room?.entries.map((e) => e.id) || []
    const phase = room?.phase
    const result = play(rooms, data)
    const next = rooms.get(result.code || code)
    // Regular polling only reads small metadata. Photos are separate and
    // fetched once per client when the anonymous gallery opens.
    if (data.action !== 'state' || phase !== next.phase) {
      const photos = []
      for (const e of next?.entries || []) {
        if (!e.photo) continue
        photos.push({ id: e.id, data: e.photo })
        delete e.photo
      }
      const saved = await db.commit({
        code: result.code || code,
        old,
        next: next && JSON.stringify(next),
        photos,
        drop: previous.filter((id) => !next?.entries.some((e) => e.id === id)),
      })
      if (!saved) continue
    }
    if (result.entries?.length && data.knownRound !== result.round) {
      const images = await db.photos(result.entries.map((e) => e.id))
      if (images.size < result.entries.length) continue
      for (const e of result.entries) e.photo = images.get(e.id)
    }
    return result
  }
  throw fail('Room is busy. Try again.', 409)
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
  try {
    if (!(await allow(req.headers['x-real-ip'] || '', data.action)))
      throw fail('Too many tries. Wait a while and try again.', 429)
    return res.status(200).json(await move(data))
  } catch (e) {
    if (!e.status) console.error(e)
    return res.status(e.status || 503).json({
      error: e.status
        ? e.message
        : 'Game service unavailable. Try again shortly.',
    })
  }
}
