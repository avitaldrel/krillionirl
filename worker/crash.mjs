import { check, photoId } from '../rules.mjs'

// What broke on people's phones, and on which kind. /health is open to everyone,
// so nothing free-form gets in: every value has to match a shape below.
const shapes = {
  model: /^(?:iPhone \d{3}x\d{3,4}|iPad|Pixel \d{1,2}[a-z]?(?: Pro)?(?: XL| Fold)?|SM-[A-Z]\d{3}|Motorola|Android|Computer)$/,
  os: /^(?:iOS|Android) \d{1,2}$|^(?:iOS|Android|Windows|Mac|ChromeOS|Linux)$/,
  browser: /^(?:Chrome|Safari|Samsung|Firefox|Edge|Opera) \d{1,3}$|^In-app$/,
}
const scenes = 'lobby|hunt|vote|results|end|camera'
const places = {
  // The page closed by itself during a game, and the screen it was on.
  crashed: RegExp(`^(?:${scenes})$`),
  // The same before they were in a game.
  early: /^(?:home|name|join|entering|out|camera|loading)$/,
  // Code that failed. The game may have carried on.
  error: /^[A-Z][A-Za-z]{2,30} (?:app|boot|camera|crash|net|qr|scene|screens|sound|stats)\.js:\d{1,5}$/,
}
const week = 7 * 86400_000

const device = (value) => Object.fromEntries(Object.entries(shapes).map(([key, shape]) =>
  [key, shape.test(value?.[key]) ? value[key] : 'Other']))

export function crashes(from, list, dayOf) {
  check(Array.isArray(list) && list.length && list.length <= 20, 'Unknown count.')
  return list.map((item) => {
    const { id, kind, place, ago = 0 } = item ?? {}
    check(photoId.test(id) && Object.hasOwn(places, kind) && typeof place === 'string' && places[kind].test(place) &&
      ago >= 0 && ago <= week, 'Unknown count.')
    return { id, kind, place, day: dayOf(Date.now() - ago), ...device(from) }
  })
}
// Somebody who got into a game, so there is something to compare crashes with.
export const played = ({ id, day }, from) => ({ id, kind: 'played', place: '', day, ...device(from) })

// Past 20,000 in a day it is a flood, and the free database is worth more.
export const insert = `INSERT INTO devices
  SELECT value->>'id', value->>'kind', value->>'day', value->>'model', value->>'os', value->>'browser', value->>'place'
  FROM json_each(?1) WHERE (SELECT coalesce(sum(n), 0) FROM device_totals WHERE day = ?2) < 20000
  ON CONFLICT DO NOTHING`

/* ---- The page */

// A browser never says which iPhone it is, only how big the screen is.
const iphones = {
  '320x568': 'SE (first)', '375x667': 'SE, 8 or older', '414x736': '8 Plus or older',
  '375x812': 'X, 11 Pro or mini', '414x896': 'XR or 11', '390x844': '12, 13, 14 or 16e',
  '393x852': '14 Pro, 15 or 16', '402x874': '16 Pro or 17', '428x926': '12 to 14 Plus or Pro Max',
  '430x932': '14 Pro Max, 15 or 16 Plus', '440x956': '16 or 17 Pro Max', '420x912': 'Air',
}
const modelName = (model) => {
  const [, size] = /^iPhone (.+)$/.exec(model) ?? []
  if (size) return `iPhone ${iphones[size] ?? size.replace('x', ' by ')}`
  return /^SM-/.test(model) ? 'Samsung ' + model : model === 'Android' ? 'Other Android' : model === 'Other' ? 'Unknown' : model
}
const screenName = {
  lobby: 'In the lobby', hunt: 'During the hunt', vote: 'While voting', results: 'On the results', end: 'On the last screen',
  camera: 'With the camera open', home: 'On the home screen', name: 'Typing a name', join: 'Typing a code',
  entering: 'While joining', out: 'After leaving', loading: 'While loading',
}

function table(title, rows, by) {
  const groups = new Map()
  for (const row of rows) {
    const name = by(row)
    const group = groups.get(name) ?? { played: 0, crashed: 0, early: 0, error: 0 }
    group[row.kind] += row.n
    groups.set(name, group)
  }
  const sorted = [...groups].sort(([, a], [, b]) =>
    b.crashed + b.early - a.crashed - a.early || b.error - a.error || b.played - a.played)
  return `<table><thead><tr><th>${title}</th><th>Players</th><th>Crashes</th><th>Errors</th></tr></thead><tbody>${
    sorted.map(([name, g]) => `<tr><td>${name}</td><td>${g.played}</td><td>${g.crashed + g.early}</td><td>${g.error}</td></tr>`).join('')
  }</tbody></table>`
}
function tally(rows, name) {
  const sums = new Map()
  for (const row of rows) sums.set(name(row), (sums.get(name(row)) ?? 0) + row.n)
  return `<ul>${[...sums].sort((a, b) => b[1] - a[1]).map(([text, n]) => `<li><span>${text}</span> <b>${n}</b></li>`).join('')}</ul>`
}

export function crashPeriod(title, rows) {
  const only = (...kinds) => rows.filter((r) => kinds.includes(r.kind))
  const total = (...kinds) => only(...kinds).reduce((n, r) => n + r.n, 0)
  const players = total('played'), early = total('early'), errors = total('error')
  // A late report can arrive for a day whose players are no longer shown.
  const crashed = Math.min(players, total('crashed'))
  return `<section><h2>Crashes, ${title}</h2>
    ${players
      ? `<p class="share">${Math.round((crashed / players) * 1000) / 10}%</p><p>It crashed for ${crashed} of ${players} players.</p>`
      : '<p>Nobody has played yet.</p>'}
    ${early ? `<p>It also crashed ${early} ${early === 1 ? 'time' : 'times'} before somebody was in a game.</p>` : ''}
    <p>Errors in the code: ${errors}. The game may have carried on.</p>
    ${total('crashed', 'early') ? `<h3>Where it crashed</h3>${tally(only('crashed', 'early'), (r) => screenName[r.place] ?? r.place)}` : ''}
    ${errors ? `<h3>Which errors</h3>${tally(only('error'), (r) => r.place)}` : ''}
    ${rows.length ? `<h3>By phone</h3>${table('Phone', rows, (r) => modelName(r.model))}
    <h3>By system</h3>${table('System', rows, (r) => `${r.os}, ${r.browser === 'In-app' ? 'inside an app' : r.browser === 'Other' ? 'other browser' : r.browser}`)}` : ''}
  </section>`
}
export const crashNote = 'A crash is a page that closed by itself while somebody was looking at it. It is only noticed when that phone opens the game again.'
