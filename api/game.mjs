import { play } from '../server.mjs'

// Atomically publish a new room revision and its photo changes. Each
// concurrent writer retries against the latest revision on conflict.
const commit = `
if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end
if ARGV[2] == '' then
  redis.call('DEL',KEYS[1])
else
  redis.call('SET',KEYS[1],ARGV[2],'EX',3600)
end
for i=2,#KEYS do
  if ARGV[i+1] == '' then redis.call('DEL',KEYS[i])
  else redis.call('SET',KEYS[i],ARGV[i+1],'EX',3700) end
end
return 1`

async function redis(...command) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) throw new Error('Storage is not connected')
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5000),
  })
  const { result, error } = await res.json()
  if (!res.ok || error) throw new Error('Storage unavailable')
  return result
}

export async function move(data, db = redis) {
  const create = data.action === 'create'
  const code =
    typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
  if (!create && !/^[A-Z]{4}$/.test(code))
    throw Object.assign(Error('Check your room code.'), { status: 400 })
  if (data.action === 'submit' && data.photo?.length > 480000)
    throw Object.assign(Error('Try a smaller photo.'), { status: 413 })
  for (let attempt = 0; attempt < 10; attempt++) {
    const old = create ? null : await db('GET', 'room:' + code)
    const room = old ? JSON.parse(old) : null
    const rooms = new Map(room ? [[code, room]] : [])
    const previous = room?.entries.map((e) => e.id) || []
    const phase = room?.phase
    const result = play(rooms, data)
    const next = rooms.get(result.code || code)
    // Regular polling only reads small metadata. Photos are separate and
    // fetched once per client when the anonymous gallery opens.
    if (data.action !== 'state' || phase !== next.phase) {
      const keys = ['room:' + (result.code || code)],
        values = []
      for (const e of next?.entries || []) {
        if (e.photo) {
          keys.push('photo:' + e.id)
          values.push(e.photo)
          delete e.photo
        }
      }
      for (const id of previous) {
        if (!next?.entries.some((e) => e.id === id)) {
          keys.push('photo:' + id)
          values.push('')
        }
      }
      if (
        !(await db(
          'EVAL',
          commit,
          keys.length,
          ...keys,
          old || '',
          next ? JSON.stringify(next) : '',
          ...values
        ))
      )
        continue
    }
    if (result.entries?.length && data.knownRound !== result.round) {
      const images = await db(
        'MGET',
        ...result.entries.map((e) => 'photo:' + e.id)
      )
      if (images.some((image) => !image)) continue
      result.entries.forEach((e, i) => (e.photo = images[i]))
    }
    return result
  }
  throw Object.assign(Error('Room is busy. Try again.'), { status: 409 })
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (
    req.method !== 'POST' ||
    req.headers['content-type']?.split(';')[0] !== 'application/json' ||
    !req.body ||
    typeof req.body !== 'object'
  )
    return res.status(400).json({ error: 'Expected a game action.' })
  try {
    return res.status(200).json(await move(req.body))
  } catch (e) {
    return res
      .status(e.status || 503)
      .json({
        error: e.status
          ? e.message
          : 'Game service unavailable. Try again shortly.',
      })
  }
}
