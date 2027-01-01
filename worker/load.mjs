// Local only. Run npm run dev first, then npm run load [-- 50 200 1000].
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { newKey } from '../public/net.js'

const base = 'http://127.0.0.1:8793'
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG7sAAAAASUVORK5CYII='
const now = () => Math.round(performance.now())
async function pool(items, fn, width = 40) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (i < items.length) {
      const index = i++
      await fn(items[index], index)
    }
  }))
}

async function run(n) {
  assert(Number.isInteger(n) && n >= 3 && n <= 1000)
  const start = now()
  const metrics = { players: n, errors: 0, dropped: 0, lost: 0, joinsMs: null }
  const seats = Array.from({ length: n }, (_, id) => ({ id, token: newKey(), order: 0, updates: [] }))
  const host = seats[0]
  const moves = []
  let code, closing = false

  async function move(p, action, args = {}, drop = false) {
    const opening = ['create', 'join'].includes(action)
    const body = JSON.stringify({
      code, action, ...(opening ? { key: p.token, name: 'Player ' + p.id } : { token: p.token }),
      order: ++p.order, ...args,
    })
    const began = now()
    for (let attempt = 0; ; attempt++) {
      let reply
      try {
        const response = await fetch(base + '/api', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body,
          signal: AbortSignal.timeout(10000),
        })
        if (!attempt && drop) {
          // The server already committed. Discard the entire reply and retry.
          await response.arrayBuffer()
          metrics.dropped++
          continue
        }
        reply = await response.json()
        if (!response.ok) throw Error(action + ' ' + response.status + ': ' + reply.error)
      } catch (error) {
        metrics.errors++
        if (attempt === 3) throw error
        await sleep(150 * (attempt + 1))
        continue
      }
      if (reply.token !== p.token || reply.order !== p.order) metrics.lost++
      if (!opening) moves.push({ id: p.id, began, version: reply.version })
      return reply
    }
  }

  async function connect(p) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('No initial snapshot')), 10000)
      const ws = new WebSocket(base.replace('http', 'ws') + '/live?code=' + code + '&token=' + p.token)
      p.ws = ws
      ws.onmessage = ({ data }) => {
        const state = JSON.parse(data)
        if (state.token !== p.token || state.me !== p.me) metrics.errors++
        p.state = state
        p.updates.push({ version: state.version, at: now() })
        clearTimeout(timer)
        resolve()
      }
      ws.onerror = () => {
        if (!closing) metrics.errors++
        clearTimeout(timer)
        reject(Error('Socket error'))
      }
      ws.onclose = () => { if (!closing) metrics.errors++ }
    })
  }
  async function wait(label, predicate) {
    const until = now() + 10000
    while (seats.some(p => !predicate(p.state))) {
      if (now() > until) {
        const missing = seats.filter(p => !predicate(p.state))
        metrics.lost += missing.length
        throw Error(label + ' missing on ' + missing.length + ' phones, last phase ' + missing[0].state?.phase)
      }
      await sleep(15)
    }
  }

  try {
    const room = await move(host, 'create', { rounds: 1, seconds: 90 }, n === 200)
    code = room.code
    metrics.createMs = now() - start
    host.me = room.me
    await pool(seats.slice(1), async p => {
      const state = await move(p, 'join', {}, n === 200 && p.id % 10 === 0)
      p.me = state.me
    })
    metrics.joinsMs = now() - start
    metrics.seats = new Set(seats.map(p => p.me)).size
    assert.equal(metrics.seats, n)
    await pool(seats, connect, 16)
    await wait('join', s => s.total === n)
    metrics.connectedMs = now() - start
    const hunt = await move(host, 'start')
    await wait('start', s => s.huntId === hunt.huntId)
    await pool(seats, p => move(p, 'submit', { object: 'item ' + p.id, photo, huntId: hunt.huntId }))
    await wait('submit', s => s.phase === 'vote' && s.submits === n)
    async function vote() {
      // Give one widely shown entry a clear lead to exercise a full round.
      const frequency = new Map()
      const ballots = seats.filter(p => p.state.canVote).map(p => {
        const ids = p.state.entries.filter(e => !e.mine).map(e => e.id)
        for (const id of ids) frequency.set(id, (frequency.get(id) || 0) + 1)
        return { p, ids }
      })
      const favorite = [...frequency.keys()].sort((a, b) => frequency.get(b) - frequency.get(a))[0]
      const tally = new Map()
      for (const ballot of ballots) {
        const target = ballot.ids.includes(favorite) ? favorite :
          ballot.ids.sort((a, b) => (tally.get(a) || 0) - (tally.get(b) || 0))[0]
        tally.set(target, (tally.get(target) || 0) + 1)
        ballot.target = target
      }
      await pool(ballots, ({ p, target }) => move(p, 'vote', { target }))
    }
    await vote()
    await wait('vote', s => s.phase === 'results' || s.tiebreak)
    if (host.state.tiebreak) {
      await vote()
      await wait('revote', s => s.phase === 'results')
    } else if (host.state.votes !== n) metrics.lost += Math.abs(n - host.state.votes)
    await move(host, 'next', { from: 'results1' })
    await wait('end', s => s.phase === 'end')
    // Each move is timed from sending its HTTP request to a different phone's
    // first push at or beyond the acknowledged version, including coalescing.
    const latencies = []
    for (const { id, began, version } of moves) {
      const observed = seats[(id + 1) % n].updates.find(u => u.version >= version)
      if (!observed) metrics.lost++
      else latencies.push(observed.at - began)
    }
    latencies.sort((a, b) => a - b)
    const percentile = q => latencies[Math.ceil(q * latencies.length) - 1]
    metrics.updates = { samples: latencies.length, p50ms: percentile(.5), p95ms: percentile(.95), maxMs: percentile(1) }
    assert.equal(metrics.lost, 0)
    if (n === 200) {
      assert.equal(metrics.dropped, 20)
      assert(metrics.joinsMs <= 5000, '200 seats took over 5 seconds')
    }
  } finally {
    closing = true
    for (const p of seats) p.ws?.close(1000)
    console.log(JSON.stringify({ ...metrics, elapsedMs: now() - start }))
  }
}

const sizes = process.argv.slice(2).map(Number)
try {
  for (const n of sizes.length ? sizes : [50, 200, 1000]) {
    await run(n)
    await sleep(250)
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
// Do not leave thousands of Node socket close timeouts running.
process.exit(process.exitCode || 0)
