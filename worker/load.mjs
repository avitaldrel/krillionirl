// A whole game with simulated phones, on this computer only.
//   node load.mjs 200                  starts the Worker by itself, then stops it
//   node load.mjs 200 --rounds 3       a longer game, 1 by default
//   node load.mjs 200 --base <url>     uses a wrangler dev that is already running
// Phones, server and network share one laptop here, so these times show what the
// code costs and where it breaks, not what people will feel on Cloudflare.
import { takeSlot } from '../checks/slot.mjs'
import { parseArgs } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { newKey } from '../public/net.js'
import { local } from './local.mjs'

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: { base: { type: 'string' }, photo: { type: 'string', default: '60' }, width: { type: 'string', default: '40' },
    rounds: { type: 'string', default: '1' } },
})
if (flags.base && !['localhost', '127.0.0.1'].includes(new URL(flags.base).hostname))
  throw Error('Only servers on this computer. This would flood a live game.')

await takeSlot()
const n = Number(positionals[0] ?? 200)
// As big as a crowd's photo from the camera screen, and different for everyone.
const photoOf = () => {
  const bytes = Buffer.allocUnsafe(Number(flags.photo) * 1024)
  for (let i = 0; i < bytes.length; i += 4) bytes.writeUInt32LE((Math.random() * 2 ** 32) >>> 0, i)
  bytes.set([0xff, 0xd8, 0xff]), bytes.set([0xff, 0xd9], bytes.length - 2)
  return 'data:image/jpeg;base64,' + bytes.toString('base64')
}
const now = () => performance.now()
const stats = (list) => {
  const t = list.toSorted((a, b) => a - b)
  const at = (q) => Math.round(t[Math.max(0, Math.ceil(t.length * q) - 1)])
  return t.length ? `median ${at(0.5)} ms, 95th ${at(0.95)} ms, slowest ${at(1)} ms (${t.length})` : 'none'
}
async function pool(list, work, width = Number(flags.width)) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
    while (next < list.length) await work(list[next++])
  }))
}

let said = ''
const host = flags.base ? null : local({ onLog: (text) => (said += text + '\n') })
const base = (flags.base ?? String(await host.ready)).replace(/\/$/, '')
const count = { requests: 0, errors: 0, lost: 0, dropped: 0, photos: 0, pushes: 0, bytes: 0 }
const took = { join: [], submit: [], vote: [], photo: [], busy: [], calm: [] }
const why = new Map()
const wrong = (kind, text) => {
  count[kind]++
  why.set(text, (why.get(text) ?? 0) + 1)
}
class Phone {
  order = 0
  token = newKey()
  constructor(id) { this.id = id }
  get state() {
    if (this.read !== this.raw) this.parsed = JSON.parse(this.read = this.raw)
    return this.parsed
  }
}
const phones = Array.from({ length: n }, (_, id) => new Phone(id))
const boss = phones[0]
// Each acknowledged move, and when a phone across the room first showed it.
const moves = []
let code, closing = false

async function move(p, action, extra = {}) {
  const opening = action === 'create' || action === 'join'
  const body = JSON.stringify({
    code, action, order: ++p.order, ...extra,
    ...(opening ? { key: p.token, name: 'Player ' + p.id } : { token: p.token }),
  })
  // One phone in ten loses the first answer to each of its moves.
  let drop = p.id % 10 === 1
  const began = now()
  for (let tries = 1; ; tries++) {
    count.requests++
    try {
      const res = await fetch(`${base}/api${code ? '?room=' + code : ''}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15000),
      })
      const data = await res.json()
      if (drop && res.ok) {
        drop = false
        count.dropped++
        continue
      }
      if (!res.ok) throw Error(`${res.status} ${data.error}`)
      if (data.token !== p.token || data.order !== p.order) wrong('lost', action + ' was not kept')
      took[action]?.push(now() - began)
      const witness = phones[(p.id + 1) % n]
      if (witness.ws) moves.push({ witness, began, version: data.version })
      return data
    } catch (error) {
      wrong('errors', `${action}: ${error.cause?.code ?? error.message}`)
      if (tries === 4) throw error
      await sleep(200 * tries)
    }
  }
}
function connect(p) {
  return new Promise((done, fail) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/live?code=${code}&token=${p.token}`)
    p.seen = []
    ws.onmessage = ({ data }) => {
      // Read only when needed: a thousand phones would not share one processor.
      p.raw = data
      count.pushes++
      count.bytes += data.length
      p.seen.push([Number(/^{"version":(\d+)/.exec(data)[1]), now()])
      p.ws = ws
      done()
    }
    ws.onclose = () => {
      if (!closing) wrong('errors', 'a socket closed')
      fail(Error('No live update'))
    }
  })
}
async function everyone(label, test) {
  const until = now() + 15000
  // From the end, because the last phone to hear is the one to wait for.
  while (!phones.every((_, i) => test(phones[n - 1 - i].state))) {
    if (now() > until) {
      const late = phones.filter((p) => !test(p.state)).length
      wrong('lost', `${late} phones never showed: ${label}`)
      return
    }
    await sleep(20)
  }
}
async function vote() {
  const voters = phones.filter((p) => p.state.canVote && p.state.entries.some((e) => !e.mine))
  await pool(voters, async (p) => {
    const choices = p.state.entries.filter((e) => !e.mine)
    await move(p, 'vote', { target: choices[0].id })
  })
}

// A phone keeps a photo it has opened, as the browser does.
async function see() {
  const pictures = phones.flatMap((p) => {
    p.opened ??= new Set()
    const fresh = p.state.entries.map((e) => e.src).filter((src) => !p.opened.has(src))
    for (const src of fresh) p.opened.add(src)
    return fresh
  })
  await pool(pictures, async (src) => {
    const at = now()
    const res = await fetch(base + src)
    const { byteLength } = await res.arrayBuffer()
    if (!res.ok || byteLength !== Number(flags.photo) * 1024) wrong('errors', `photo ${res.status}`)
    took.photo.push(now() - at)
    count.photos++
  })
}

const began = now()
// Say how far it got, and never run for ever.
let phase = '', since = began
const step = (next) => {
  if (phase) console.log(`  ${phase}: ${((now() - since) / 1000).toFixed(1)} s`)
  phase = next
  since = now()
}
const limit = setTimeout(() => {
  console.log(`Out of time after 100 s, while: ${phase}`)
  report()
  host?.dispose().finally(() => process.exit(1))
}, 100_000)
try {
  step('joining')
  code = (await move(boss, 'create', { rounds: Number(flags.rounds), seconds: 90 })).code
  await pool(phones.slice(1), (p) => move(p, 'join'))
  step('opening live sockets')
  await pool(phones, connect)
  await everyone('everyone joined', (s) => s.total === n)
  if (new Set(phones.map((p) => p.state.me)).size !== n) wrong('lost', 'phones share a seat')

  step('calm updates')
  // Calm: one person acts, everybody else should see it.
  for (let i = 0; i < 5; i++) {
    const at = now()
    const { version } = await move(boss, 'lock', { locked: i % 2 === 0 })
    await everyone('the lock', (s) => s.version >= version)
    for (const p of phones) took.calm.push(p.seen.find(([v]) => v >= version)[1] - at)
  }
  const rounds = Number(flags.rounds)
  await move(boss, 'start')
  for (let round = 1; round <= rounds; round++) {
    await everyone('the hunt', (s) => s.phase === 'hunt' && s.round === round)
    const { huntId } = boss.state
    step('sending photos')
    await pool(phones, (p) => move(p, 'submit', { object: 'item ' + p.id, photo: photoOf(), huntId }))
    await everyone('every photo', (s) => s.phase === 'vote' && s.submits === n)
    step('opening photos')
    await see()
    step('voting')
    await vote()
    await everyone('the votes', (s) => s.phase === 'results' || s.tiebreak)
    if (!boss.state.tiebreak && boss.state.votes !== n) wrong('lost', `${n - boss.state.votes} votes missing`)
    if (boss.state.tiebreak) {
      await vote()
      await everyone('the revote', (s) => s.phase === 'results')
    }
    step('opening the winners')
    await see()
    await move(boss, 'next', { from: 'results' + round })
  }
  await everyone('the end', (s) => s.phase === 'end' || s.tiebreak)
  for (const { witness, began, version } of moves) {
    const shown = witness.seen.find(([v]) => v >= version)
    if (shown) took.busy.push(Math.max(0, shown[1] - began))
    else wrong('lost', 'a move never reached another phone')
  }
  step('')
  report()
} catch (error) {
  wrong('errors', error.stack)
  report()
} finally {
  closing = true
  clearTimeout(limit)
  await host?.dispose()
}
function report() {
  console.log(`${n} phones, ${flags.photo} KB photos, ${flags.width} requests at a time, ${((now() - began) / 1000).toFixed(1)} s in all
  errors ${count.errors}   lost moves ${count.lost}   answers dropped on purpose ${count.dropped}
  each join      ${stats(took.join)}
  each photo up  ${stats(took.submit)}
  each photo down ${stats(took.photo)}
  each vote      ${stats(took.vote)}
  calm update    ${stats(took.calm)}
  busy update    ${stats(took.busy)}
  ${((count.requests + count.photos + n) / n).toFixed(1)} requests a phone: ${count.requests} moves, ${count.photos} photos, ${n} live sockets
  ${count.pushes} pushes, ${(count.bytes / 1e6).toFixed(1)} MB pushed`)
  for (const [text, times] of why) console.log(`  ✗ ${times} × ${text}`)
  if (said.trim()) console.log('The server said:\n' + said.trim().slice(-2000))
}
process.exit(count.errors || count.lost ? 1 : 0)
