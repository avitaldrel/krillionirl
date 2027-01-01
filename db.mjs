import { createHash } from 'node:crypto'
import { neon } from '@neondatabase/serverless'

const md5 = (text) => createHash('md5').update(text).digest('hex')
// One server instance handles many players, so what it just read can be reused.
// This is what keeps a big room inside the database's free data allowance.
const rooms = new Map()
const images = new Map()

let client
const query = (text, params = []) =>
  (client ??= neon(process.env.DATABASE_URL)).query(text, params, {
    // One stuck call must not hold up everyone waiting behind it.
    fetchOptions: { signal: AbortSignal.timeout(8000) },
  })

// Run once per database with `npm run setup-db`.
export async function setup() {
  await query(`create table if not exists rooms (
    code text primary key, data text not null, expires timestamptz not null)`)
  await query(`create table if not exists photos (
    id text primary key, data text not null, expires timestamptz not null)`)
  await query(`create table if not exists hits (
    key text primary key, n int not null, expires timestamptz not null)`)
}

// Counts actions per address and hour. Addresses are stored hashed. A whole
// venue on one Wi-Fi shares an address, so these only stop runaway abuse.
export async function allow(ip, action, cost = 1) {
  const limit = { create: 600, join: 3000, submit: 9000 }[action]
  if (!limit) return true
  const key = createHash('sha256')
    .update(process.env.DATABASE_URL + ip + action)
    .digest('hex')
  const [{ n }] = await query(
    `insert into hits values ($1, $2::int, now() + interval '1 hour')
     on conflict (key) do update set
       n = case when hits.expires < now() then $2::int else hits.n + $2::int end,
       expires = case when hits.expires < now() then excluded.expires else hits.expires end
     returning n`,
    [key, cost]
  )
  return n <= limit
}

export const store = {
  // Accepts a copy up to maxAge ms old, and only downloads rooms that changed.
  async get(code, maxAge = 0) {
    const seen = rooms.get(code)
    if (seen && Date.now() - seen.at < maxAge) return seen.data
    const at = Date.now()
    const [row] = await query(
      `select case when md5(data) <> $2 then data end as data
       from rooms where code = $1 and expires > now()`,
      [code, seen ? md5(seen.data) : '']
    )
    if (rooms.size > 300) rooms.clear()
    if (!row) return void rooms.delete(code)
    const data = row.data ?? seen.data
    rooms.set(code, { data, at })
    return data
  },
  // Publishes a new room revision and its photo changes in one statement.
  // Returns false when another player's move landed first.
  async commit({ code, old, next, photos, drop }) {
    const life = `now() + interval '1 hour'`
    const write = !old
      ? `insert into rooms values ($1, $3, ${life}) on conflict (code) do update
           set data = excluded.data, expires = excluded.expires
           where rooms.expires < now() returning 1`
      : next
      ? `update rooms set data = $3, expires = ${life}
           where code = $1 and md5(data) = $2 returning 1`
      : `delete from rooms where code = $1 and md5(data) = $2 returning 1`
    const [{ n }] = await query(
      `with r as (${write}),
        added as (insert into photos select id, data, ${life}
          from unnest($4::text[], $5::text[]) as p(id, data)
          where exists (select 1 from r)),
        dropped as (delete from photos
          where id = any($6::text[]) and exists (select 1 from r))
       select (select count(*) from r)::int as n, $2::text is null or $3::text is null as _`,
      [
        code,
        old ? md5(old) : '',
        next || '',
        photos.map((p) => p.id),
        photos.map((p) => p.data),
        drop,
      ]
    )
    return n > 0
  },
  async photos(ids) {
    if (images.size > 300) images.clear()
    const missing = ids.filter((id) => !images.has(id))
    if (missing.length) {
      // Cache the request itself, so a whole room asking at once loads it once.
      const load = query(
        'select id, data from photos where id = any($1::text[]) and expires > now()',
        [missing]
      ).then((rows) => new Map(rows.map((row) => [row.id, row.data])))
      for (const id of missing) {
        const image = load.then((found) => found.get(id))
        images.set(id, image)
        image.then(
          (data) => data || images.delete(id),
          () => images.delete(id)
        )
      }
    }
    const found = await Promise.all(ids.map(async (id) => [id, await images.get(id)]))
    return new Map(found.filter(([, data]) => data))
  },
  // Clears expired games and reports whether there is room for another.
  async sweep() {
    const [{ n }] = await query(
      `with a as (delete from rooms where expires < now()),
        b as (delete from photos where expires < now()),
        c as (delete from hits where expires < now())
       select count(*)::int as n from rooms where expires > now()`
    )
    return n < 600
  },
}
