import { check, photoId } from '../rules.mjs'
import { crashes, crashNote, crashPeriod, insert as insertDevices, played } from './crash.mjs'
import { fault, log } from './shared.mjs'

// How many people got in, and what stopped the others. A phone reports one
// outcome for each attempt, and may change it later: somebody who failed and
// then got in counts once, as in. Nothing here says who, where or which room.
const trouble = ['offline', 'timeout', 'server', 'busy', 'limit', 'quit', 'other']
const kinds = {
  in: ['smooth', 'bumpy'],
  refused: ['code', 'locked', 'full', 'removed', 'other'],
  failed: [...trouble, 'load'],
  opened: ['smooth', 'bumpy'],
  unopened: trouble,
  photo: [...trouble, 'late'],
  camera: ['blocked', 'insecure', 'unsupported', 'load'],
  live: ['blocked', 'unsupported'],
}
const phones = /^(?:iphone|android|other)-(?:safari|chrome|in-app|other)$/
// Days end at midnight for the people who play, not in the middle of a party.
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
const dayOf = (time) => calendar.format(time)
const day = 86400_000

export function outcomes(phone, list) {
  check(phones.test(phone) && Array.isArray(list) && list.length && list.length <= 20, 'Unknown count.')
  return list.map((item) => {
    const { id, step, kind, reason, ago = 0 } = item ?? {}
    check(photoId.test(id) && Number.isSafeInteger(step) && Object.hasOwn(kinds, kind) &&
      kinds[kind].includes(reason) && ago >= 0 && ago <= 7 * day, 'Unknown count.')
    return { id, step, kind, reason, phone, day: dayOf(Date.now() - ago) }
  })
}

// The same id again changes nothing, unless the phone knows better by now.
// Past 20,000 in a day it is a flood, and the free database is worth more.
const insert = `INSERT INTO outcomes
  SELECT value->>'id', value->>'step', value->>'day', value->>'kind', value->>'reason', value->>'phone'
  FROM json_each(?1) WHERE (SELECT coalesce(sum(n), 0) FROM totals WHERE day = ?2) < 20000
  ON CONFLICT (id) DO UPDATE SET step = excluded.step, kind = excluded.kind, reason = excluded.reason
  WHERE excluded.step > step`
const put = (env, sql, rows) => env.DB.prepare(sql).bind(JSON.stringify(rows), dayOf(Date.now()))
export const save = (env, rows) => put(env, insert, rows).run()

// What a phone sends to /count: trouble getting in, or something that broke.
export const broken = (device, list) => crashes(device, list, dayOf)
export const report = (env, { phone, list, device, crashes }) =>
  crashes ? put(env, insertDevices, broken(device, crashes)).run() : save(env, outcomes(phone, list))

// Somebody got in. The phone says so along with the request that did it.
export function success(kind, attempt) {
  try {
    return outcomes(attempt.phone, [{ ...attempt, ago: 0, kind, reason: attempt.bumpy ? 'bumpy' : 'smooth' }])
  } catch {
    return []
  }
}
// Called after they have their answer, so nobody waits for it.
export async function countIn(env, kind, attempt) {
  const rows = success(kind, attempt)
  if (!rows.length) return
  const phones = rows.map((row) => played(row, attempt.device))
  for (let tries = 1; ; tries++)
    try {
      return await env.DB.batch([put(env, insert, rows), put(env, insertDevices, phones)])
    } catch (error) {
      if (tries === 3) return log('count lost', fault(error))
      await scheduler.wait(1500 * tries)
    }
}

/* ---- The page */

const words = {
  offline: 'No connection', timeout: 'Took too long', server: 'Our server had a problem',
  busy: 'Too many requests', limit: 'The day’s free limit was used up',
  quit: 'Left before an answer came', other: 'Something else',
  code: 'No room with that code', locked: 'The host had locked the room', full: 'The room was full', removed: 'The host had removed them',
  late: 'The round ended first', blocked: 'Blocked on the phone', insecure: 'Page was not secure',
  unsupported: 'Browser can’t do it', load: 'Didn’t download',
}
const names = { iphone: 'iPhone', android: 'Android', other: 'Other', safari: 'Safari', chrome: 'Chrome', 'in-app': 'inside an app' }
const phoneName = (phone) => {
  const [, device, browser] = /^(\w+)-(.+)$/.exec(phone)
  return `${names[device]}, ${browser === 'other' ? 'other browser' : names[browser]}`
}
const list = (rows, empty) => rows.length
  ? `<ul>${rows.map(([text, n]) => `<li><span>${text}</span> <b>${n}</b></li>`).join('')}</ul>`
  : `<p>${empty}</p>`

function period(title, rows) {
  const total = (test) => rows.reduce((n, row) => n + (test(row) ? row.n : 0), 0)
  const group = (kinds, by) => {
    const sums = new Map()
    for (const row of rows) if (row.n > 0 && kinds.includes(row.kind)) sums.set(by(row), (sums.get(by(row)) ?? 0) + row.n)
    return [...sums].sort((a, b) => b[1] - a[1])
  }
  const got = total((r) => r.kind === 'in'), missed = total((r) => ['refused', 'failed'].includes(r.kind))
  const bumpy = total((r) => r.kind === 'in' && r.reason === 'bumpy')
  const share = Math.floor((got / (got + missed)) * 1000) / 10
  const why = (r) => words[r.reason]
  const extra = (kind, label) => group([kind], (r) => `${label}: ${words[r.reason].toLowerCase()}`)
  return `<section><h2>${title}</h2>
    ${got + missed
      ? `<p class="share">${share}%</p><p>${got} of ${got + missed} people got in. ${bumpy} of them needed more than one try.</p>`
      : '<p>Nobody has tried to join yet.</p>'}
    ${missed ? `<h3>Why people couldn’t get in</h3>${list(group(['refused', 'failed'], why))}
    <h3>On which phones</h3>${list(group(['refused', 'failed'], (r) => phoneName(r.phone)))}` : ''}
    <h3>Other problems</h3>${list([
      ...extra('unopened', 'Room not opened'), ...extra('photo', 'Photo not sent'),
      ...extra('camera', 'Live camera not opened'), ...extra('live', 'No live updates, game still worked'),
    ], 'None.')}
    <p>Rooms opened: ${total((r) => r.kind === 'opened')}.</p></section>`
}

export async function health(env) {
  const now = Date.now()
  const since = (table, days) => env.DB.prepare(`SELECT * FROM ${table} WHERE day >= ?`).bind(dayOf(now - (days - 1) * day))
  const [{ results }, devices] = await env.DB.batch([since('totals', 7), since('device_totals', 30)])
  // Old ids are only kept to spot repeats, and no phone repeats after a week.
  if (Math.random() < 0.02) await env.DB.batch(['outcomes', 'devices'].map((table) =>
    env.DB.prepare(`DELETE FROM ${table} WHERE day < ?`).bind(dayOf(now - 9 * day))))
  return page(results, devices.results)
}
export function page(rows, devices = []) {
  const today = dayOf(Date.now())
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Health • KRILLIONIRL</title><link rel="icon" href="/icon.svg"><style>
/* Its own colors, so a new look for the game can't make this unreadable. */
@font-face { font-family: Departure; src: url(/departure/DepartureMono-Regular.woff2) format('woff2'); font-display: swap }
* { box-sizing: border-box } html { background: #0a0c0d; color-scheme: dark }
body { max-width: 620px; margin: auto; padding: 24px 20px 60px; color: #f4efe6; font: 17px/1.5 Departure, ui-monospace, Menlo, Consolas, monospace }
h1, h2, h3 { font-weight: 400; line-height: 1.1; margin: 0 } h1 { font-size: 40px } h2 { font-size: 28px } section { margin-top: 40px }
h3 { margin: 24px 0 4px; font-size: 17px } p { margin: 6px 0; color: #b5b3aa }
.share { font-size: 72px; line-height: 1; color: #ffd23e } ul { margin: 0; padding: 0; list-style: none }
li { display: flex; justify-content: space-between; gap: 20px; padding: 10px 0; border-bottom: 1px solid #33393b } b { font-weight: 400 }
table { width: 100%; border-collapse: collapse } th, td { padding: 10px 0 10px 12px; border-bottom: 1px solid #33393b; text-align: right }
th { font-weight: 400; color: #b5b3aa } th:first-child, td:first-child { padding-left: 0; text-align: left }
</style></head><body><h1>Who got in</h1>
${period('Today', rows.filter((r) => r.day === today))}${period('Last 7 days', rows)}
${crashPeriod('today', devices.filter((r) => r.day === today))}${crashPeriod('last 30 days', devices)}
<section><p>${crashNote}</p><p>Days end at midnight Eastern. Updated every minute. Phones that lost their connection report when they are back.</p></section></body></html>`
}
