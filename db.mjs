import { createHash } from 'node:crypto'
import { neon } from '@neondatabase/serverless'

let client
const query = (text, params = []) =>
  (client ??= neon(process.env.DATABASE_URL)).query(text, params)

// Run once per database with `npm run setup-db`.
export async function setup() {
  await query(`create table if not exists rooms (
    code text primary key, data text not null, expires timestamptz not null)`)
  await query(`create table if not exists photos (
    id text primary key, data text not null, expires timestamptz not null)`)
  await query(`create table if not exists hits (
    key text primary key, n int not null, expires timestamptz not null)`)
}

// Counts actions per address and hour. Addresses are stored hashed.
export async function allow(ip, action) {
  const limit = { create: 40, join: 80, submit: 400 }[action]
  if (!limit) return true
  const key = createHash('sha256')
    .update(process.env.DATABASE_URL + ip + action)
    .digest('hex')
  const [{ n }] = await query(
    `insert into hits values ($1, 1, now() + interval '1 hour')
     on conflict (key) do update set
       n = case when hits.expires < now() then 1 else hits.n + 1 end,
       expires = case when hits.expires < now() then excluded.expires else hits.expires end
     returning n`,
    [key]
  )
  return n <= limit
}

export const store = {
  async get(code) {
    const [row] = await query(
      'select data from rooms where code = $1 and expires > now()',
      [code]
    )
    return row?.data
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
           where code = $1 and data = $2 returning 1`
      : `delete from rooms where code = $1 and data = $2 returning 1`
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
        old || '',
        next || '',
        photos.map((p) => p.id),
        photos.map((p) => p.data),
        drop,
      ]
    )
    return n > 0
  },
  async photos(ids) {
    const rows = await query(
      'select id, data from photos where id = any($1::text[]) and expires > now()',
      [ids]
    )
    return new Map(rows.map((row) => [row.id, row.data]))
  },
  // Clears expired games and reports whether there is room for another.
  async sweep() {
    const [{ n }] = await query(
      `with a as (delete from rooms where expires < now()),
        b as (delete from photos where expires < now()),
        c as (delete from hits where expires < now())
       select count(*)::int as n from rooms where expires > now()`
    )
    return n < 150
  },
}
