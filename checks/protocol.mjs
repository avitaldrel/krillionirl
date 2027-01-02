// Part 1: simulated phones that follow docs/PLAN.md, on a network that does not.
import { createHash } from 'node:crypto'
import { proxy, random, wait } from './chaos.mjs'
import { roomCode } from '../rules.mjs'

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

// The three reasons a person may be refused. Anything else is a bug.
export function refusal({ status, data }) {
  const text = data?.error ?? ''
  if (/code|three (or four )?numbers/i.test(text) && [400, 404].includes(status)) return 'code'
  if (/lock/i.test(text)) return 'locked'
  if (/full/i.test(text)) return 'full'
  return null
}
const transient = (r) => r.status === 0 || r.status === 429 || r.status >= 500 ||
  (r.status === 409 && /busy|try again/i.test(r.data?.error ?? '')) || !r.data

const letterOf = (s) => / with ([A-Z])$/.exec(s.prompt)?.[1] ?? ''

export async function protocol({ base, seed, rate = 0.45, only, tally, fail, note, running, quiet }) {
  const net = await proxy(base, seed)
  const uuid = (name) => {
    const h = createHash('sha256').update(seed + name).digest('hex')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
  }

  async function post(phone, body, bad = rate, timeout = 15000) {
    try {
      const res = await fetch((bad === null ? base : net.url) + '/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-phone': encodeURIComponent(phone), 'x-rate': String(bad ?? 0),
          // A thousand people are never on one Wi-Fi, and one address is slowed down after 500.
          ...(phone.startsWith('fill-') && { 'cf-connecting-ip': '192.0.2.' + (phone.slice(5) % 4) }) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      })
      const text = await res.text()
      let data = null
      try { data = JSON.parse(text) } catch {}
      return { status: res.status, data }
    } catch (err) {
      return { status: 0, data: null, error: err.cause?.code ?? err.name }
    }
  }
  // Straight to the server. For setting up rooms and for checking the truth.
  async function direct(player, action, extra = {}, allowed = []) {
    for (let i = 0; ; i++) {
      const r = await post('direct', { action, code: player.code, token: player.token, ...extra }, null)
      if (transient(r) && i < 8) { await wait(60 * (i + 1)); continue }
      if (r.status !== 200 && !allowed.includes(r.status))
        throw Error(`${action} answered ${r.status} ${r.data?.error ?? r.error ?? ''}`)
      return r.status === 200 ? r.data : { ...r.data, status: r.status }
    }
  }
  let hosts = 0
  async function host(settings = {}) {
    const s = await direct({}, 'create', {
      name: 'Host', rounds: 3, seconds: 90, location: 'anywhere', judge: 'mix', solo: false,
      key: uuid('host' + hosts++), ...settings,
    })
    return { code: s.code, token: s.token, id: s.me, name: 'Host' }
  }
  // One person joining: keeps the same key and tries again until a clear answer.
  async function join(phone, code, name, { bad = rate, key = uuid(phone), within = 45000, count = true, spread } = {}) {
    if (count) tally.attempts++
    // People do not all scan in the same millisecond. Two tabs of one phone do.
    await wait(random(seed + key + 'arrive')() * (spread ?? (bad === null ? 0 : count ? 5000 : 500)))
    const began = Date.now()
    const pause = random(seed + phone + 'pause')
    let last
    for (let tries = 1; Date.now() - began < within; tries++) {
      last = await post(phone, { action: 'join', code, name, key }, bad)
      const ms = Date.now() - began
      if (last.status === 200 && last.data?.me) {
        if (count) { tally.joined++; if (bad) tally.times.push(ms) }
        return { phone, code: last.data.code, token: last.data.token, id: last.data.me, key, name, ms, tries, snapshot: last.data }
      }
      if (!transient(last)) {
        const why = refusal(last)
        return { phone, key, name, refused: why ?? 'other', says: `${last.status} ${last.data?.error}`, ms, tries }
      }
      await wait(Math.min(2000, 200 * 2 ** Math.min(tries, 4)) * (0.5 + pause() / 2))
    }
    return { phone, key, name, refused: 'gave up', says: `${last?.status} ${last?.data?.error ?? last?.error ?? ''}`, ms: Date.now() - began }
  }
  const trace = (p) => `${p.phone} [${net.log(encodeURIComponent(p.phone)).join(', ') || 'no faults'}]`

  // The whole truth about a room, asked by every phone that believes it is in.
  async function settle(room, people, where, { others = 1, late } = {}) {
    const refused = people.filter((p) => p.refused)
    for (const p of refused.slice(0, 3))
      fail(where, `${refused.length} of ${people.length} turned away (${p.refused}): "${p.says}"`, trace(p))
    tally.lost += refused.length
    const seated = people.filter((p) => !p.refused)
    const views = await pool(seated, 25, async (p) => ({ p, s: await direct(p, 'state', {}, [404]) }))
    const gone = views.filter((v) => !v.s.me)
    if (gone.length) {
      tally.lost += gone.length
      fail(where, `${gone.length} people who were told they are in have no seat: "${gone[0].s.error}"`, trace(gone[0].p))
    }
    const ids = new Map()
    const names = new Map()
    for (const { p, s } of views) {
      if (!s.me) continue
      if (s.me !== p.id) fail(where, 'a seat changed hands', trace(p))
      if (ids.has(s.me) && ids.get(s.me).key !== p.key) fail(where, `two people share one seat: ${ids.get(s.me).phone} and ${p.phone}`, trace(p))
      ids.set(s.me, p)
      const mine = s.players.find((x) => x.id === s.me)
      if (!mine) { fail(where, 'a player is missing from their own screen', trace(p)); continue }
      const shown = mine.name.toLowerCase()
      if (names.has(shown) && names.get(shown) !== s.me) fail(where, `two people are both called ${mine.name}`, trace(p))
      names.set(shown, s.me)
    }
    const total = (await direct(room, 'state')).total
    const expected = ids.size + others
    if (total > expected) {
      tally.duplicated += total - expected
      fail(where, `the room has ${total} players but only ${expected} people`, late ?? '')
    }
    if (total < expected) fail(where, `the room has ${total} players but ${expected} people were let in`, '')
    return views
  }
  async function pool(list, size, work) {
    const out = []
    let next = 0
    await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
      while (next < list.length) { const i = next++; out[i] = await work(list[i], i) }
    }))
    return out
  }

  const scenarios = {
    // 200 people, one room, one address, five seconds. Everyone then keeps
    // polling or holds a live socket, as real phones would.
    async burst() {
      const room = await host()
      const r = random(seed + 'burst')
      const phones = []
      let live = 0
      const people = await Promise.all(Array.from({ length: 200 }, async (_, i) => {
        await wait(r() * 5000)
        const p = await join(`burst-${i}`, room.code, `Guest ${i}`, { spread: 0 })
        if (p.refused) return p
        phones.push(stay(p, () => live++))
        return p
      }))
      await settle(room, people, 'burst')
      note(`burst: 200 phones, ${live} on live sockets, slowest join ${Math.max(...people.map((p) => p.ms))} ms`)
      for (const stop of phones) stop()
    },
    // The same five seconds on good Wi-Fi: is the server itself quick enough?
    async cleanBurst() {
      const room = await host()
      const r = random(seed + 'clean')
      const people = await Promise.all(Array.from({ length: 200 }, async (_, i) => {
        await wait(r() * 5000)
        return join(`clean-${i}`, room.code, `Guest ${i}`, { bad: null })
      }))
      await settle(room, people, 'cleanBurst')
      const times = people.map((p) => p.ms).sort((a, b) => a - b)
      note(`clean burst: 200 joins in 5 s, 95th percentile ${times[189]} ms, slowest ${times[199]} ms, ${people.filter((p) => p.tries > 1).length} needed a retry`)
    },
    // Ordinary rooms, all at once.
    async rooms() {
      await Promise.all(Array.from({ length: 4 }, async (_, n) => {
        const room = await host()
        const people = await Promise.all(Array.from({ length: 60 }, (_, i) => join(`rooms-${n}-${i}`, room.code, `Player ${i}`)))
        await settle(room, people, 'rooms')
      }))
    },
    // Forty Sams, in every spelling the phone keyboard produces.
    async sameName() {
      const room = await host()
      const names = ['Sam', 'sam', 'Sam ', ' SAM', 'Sam 2', 'Abcdefghijklmnopqrst']
      const people = await Promise.all(Array.from({ length: 60 }, (_, i) => join(`same-${i}`, room.code, names[i % names.length])))
      await settle(room, people, 'sameName')
    },
    // A double tap, and two tabs of one phone: one key, several requests at once.
    async doubles() {
      const room = await host()
      const people = (await Promise.all(Array.from({ length: 40 }, async (_, i) => {
        const key = uuid(`double-${i}`)
        const same = await Promise.all(['a', 'b', 'c'].slice(0, 2 + (i % 2)).map((tab) =>
          join(`double-${i}${tab}`, room.code, `Twice ${i}`, { key, count: tab === 'a', spread: 5000 })))
        const inside = same.filter((p) => !p.refused)
        if (new Set(inside.map((p) => p.id)).size > 1) {
          tally.duplicated++
          fail('doubles', 'one phone got two seats', trace(same[1]))
        }
        return same
      }))).flat()
      await settle(room, people, 'doubles')
    },
    // Wrong codes from the same address, far past any hourly limit, mixed in
    // with real people. The limit must stop the guesses and never the people.
    async wrongCodes() {
      const room = await host()
      const empty = []
      const pick = random(seed + 'wrongCodes')
      for (let tries = 0; empty.length < 40 && tries < 200; tries++) {
        const c = roomCode(3, (max) => Math.floor(pick() * max))
        if (c === room.code || empty.includes(c)) continue
        const r = await post('probe', { action: 'join', code: c, name: 'Probe', key: uuid('probe') }, null)
        if (r.status === 404) empty.push(c)
        else if (r.status === 200) await direct({ code: r.data.code, token: r.data.token }, 'leave')
      }
      const odd = ['', '12', '1234', 'abc', '<b>', null, 7, {}, '٣٤٥', '000', 'ZZ9']
      let refusedGuesses = 0
      const guess = async (i) => {
        const code = i % 20 ? empty[i % empty.length] : odd[(i / 20) % odd.length]
        const r = await post(`guess-${i}`, { action: 'join', code, name: 'Guess', key: uuid('guess' + i) }, null)
        if (r.status === 200) fail('wrongCodes', `code ${JSON.stringify(code)} let someone in`, '')
        else if (r.status === 429) refusedGuesses++
        else if (!refusal(r) && !transient(r)) fail('wrongCodes', `code ${JSON.stringify(code)} answered ${r.status} "${r.data?.error}"`, '')
        else if (transient(r)) fail('wrongCodes', `code ${JSON.stringify(code)} answered ${r.status} ${r.data?.error ?? r.error}`, '')
      }
      // Limits allow about 1,000 wrong codes an hour. wrangler answers only 25 a
      // second, so a full flood there runs by itself: --only wrongCodes.
      const began = Date.now()
      await pool(Array.from({ length: 50 }, (_, i) => i), 25, guess)
      const size = only?.length === 1 || Date.now() - began < 700 ? 1150 : 150
      const list = Array.from({ length: size }, (_, i) => i + 50)
      // People arrive during the flood and after it.
      const during = Promise.all(Array.from({ length: 30 }, async (_, i) => {
        await wait(i * 40)
        return join(`right-${i}`, room.code, `Right ${i}`, { bad: null, within: 6000 })
      }))
      await pool(list, 40, guess)
      const after = await Promise.all(Array.from({ length: 30 }, (_, i) => join(`after-${i}`, room.code, `After ${i}`, { bad: null, within: 6000 })))
      const people = [...(await during), ...after]
      const slow = people.filter((p) => !p.refused && p.tries > 1)
      if (slow.length) fail('wrongCodes', `${slow.length} correct codes were first refused while ${size} wrong ones arrived`, slow[0].phone)
      await settle(room, people, 'wrongCodes')
      note(`wrong codes: ${size + 50} guesses, ${refusedGuesses} of them rate limited, ${people.filter((p) => !p.refused).length} of 60 real people got in at once`)
    },
    // Fill a room, then lock one. Seats must survive both.
    // A limit above 320 takes too long to reach beside everything else, so it is
    // only tried alone: --only full.
    async full() {
      const room = await host()
      const people = await Promise.all(Array.from({ length: 30 }, (_, i) => join(`full-${i}`, room.code, `Full ${i}`)))
      const rest = await pool(Array.from({ length: only?.length === 1 ? 980 : 290 }, (_, i) => i), 60, (i) => join(`fill-${i}`, room.code, `Fill ${i}`, { bad: null, count: false }))
      const turned = rest.filter((p) => p.refused)
      for (const p of turned) if (p.refused !== 'full') { fail('full', `a full room answered "${p.says}"`, p.phone); break }
      const size = (await direct(room, 'state')).total
      const inside = [...people, ...rest.filter((p) => !p.refused)]
      if (!turned.length) note(`full: ${size} players fit in one room without reaching its limit. --only full tries 1,011`)
      else {
        note(`full: the room closed at ${size} players`)
        const again = await Promise.all(people.filter((p) => !p.refused).map((p) => join(p.phone + '-again', room.code, p.name, { key: p.key, count: false })))
        const out = again.filter((p) => p.refused)
        if (out.length) fail('full', `${out.length} seated players could not come back to a full room: "${out[0].says}"`, trace(out[0]))
      }
      await settle(room, inside, 'full')
    },
    async locked() {
      const room = await host()
      // Some of these are still retrying when the door closes.
      const racing = Array.from({ length: 30 }, (_, i) => join(`lock-${i}`, room.code, `Early ${i}`, { spread: 1500 }))
      await wait(700)
      await direct(room, 'lock', { locked: true })
      const before = (await direct(room, 'state')).total
      const late = await Promise.all(Array.from({ length: 10 }, (_, i) => join(`late-${i}`, room.code, `Late ${i}`, { count: false })))
      for (const p of late) if (p.refused !== 'locked') { fail('locked', `a locked room answered ${p.refused ? `"${p.says}"` : 'with a seat'}`, trace(p)); break }
      const early = await Promise.all(racing)
      const inside = early.filter((p) => !p.refused)
      for (const p of early) if (p.refused && p.refused !== 'locked') { fail('locked', `"${p.says}"`, trace(p)); break }
      // Nobody whose join reached the server may be told the room is locked.
      if (inside.length !== before - 1) { tally.lost += Math.abs(before - 1 - inside.length); fail('locked', `${before - 1} seats were taken before the lock, but ${inside.length} phones know they have one`, '') }
      const back = await Promise.all(inside.map((p) => join(p.phone + '-again', room.code, p.name, { key: p.key, count: false })))
      for (const p of back) if (p.refused) { fail('locked', `a seated player could not come back: "${p.says}"`, trace(p)); break }
      await settle(room, inside, 'locked')
      await direct(room, 'lock', { locked: false })
      tally.turned += early.length - inside.length
      const open = await Promise.all(early.filter((p) => p.refused).concat(late).map((p) => join(p.phone + '-open', room.code, p.name, { key: p.key, count: false })))
      await settle(room, [...inside, ...open], 'locked, then unlocked')
    },
    // Ten people arrive at every phase, each in its own room so the phases run
    // side by side. Two players who were already in come back at the same time.
    async phases() {
      const reach = { lobby: 0, hunt: 1, vote: 2, results: 3, sudden: 4, end: 4, again: 5 }
      await Promise.all(Object.entries(reach).map(async ([phase, steps]) => {
        const where = `phases, ${phase}`
        const room = await host({ judge: 'niche' })
        const pals = await Promise.all(['A', 'B', 'C'].map((n) => join(`${phase}-pal-${n}`, room.code, `Pal ${n}`, { bad: null, count: false })))
        const seats = [room, ...pals]
        const state = (p) => direct(p, 'state')
        const now = async () => (await state(room)).phase
        const submit = async () => {
          const s = await state(room)
          for (const p of seats) await direct(p, 'submit', { photo, object: letterOf(s) + 'mug', huntId: s.huntId }, [409, 410])
        }
        // Three votes for one photo leaves one leader. A split leaves two.
        const vote = async (split) => {
          const ids = await Promise.all(seats.map(async (p) => (await state(p)).entries.find((e) => e.mine)?.id))
          const picks = split ? [1, 0, 0, 1] : [1, 0, 0, 0]
          for (const [i, j] of picks.entries()) await direct(seats[i], 'vote', { target: ids[j] }, [400, 409, 410])
          // Nobody breaks the tie, so the same split decides the revote.
          if ((await now()) === 'vote')
            for (const [i, j] of picks.entries()) await direct(seats[i], 'vote', { target: ids[j] }, [400, 409, 410])
        }
        const next = async () => {
          const s = await state(room)
          await direct(room, 'next', { from: s.phase + s.round })
        }
        if (steps > 0) await direct(room, 'start')
        if (steps > 1) await submit()
        if (steps > 2) await vote(phase === 'sudden')
        if (steps > 3) {
          await next()
          // The shortest game has three rounds.
          while (phase !== 'sudden' && (await now()) === 'hunt') {
            await submit()
            await vote(false)
            await next()
          }
        }
        if (steps > 4) await next()
        const s = await state(room)
        const wanted = { sudden: 'hunt', again: 'lobby' }[phase] ?? phase
        if (phase === 'sudden' && !s.tiebreak) return note('sudden death: this server has none, so joining during one was skipped')
        if (s.phase !== wanted) throw Error(`expected ${phase}, got ${s.phase}`)
        const people = await Promise.all(Array.from({ length: 10 }, (_, i) => join(`${phase}-${i}`, room.code, `New ${i}`)))
        const back = await Promise.all(pals.slice(0, 2).map((p) => join(`${p.phone}-back`, room.code, p.name, { key: p.key, count: false })))
        back.forEach((b, i) => {
          if (b.refused) fail(where, `a player could not come back: "${b.says}"`, trace(b))
          else if (b.id !== pals[i].id) fail(where, 'a player came back as somebody else', trace(b))
        })
        await settle(room, people, where, { others: 4 })
      }))
    },
    // A revote between two level photos is a phase too.
    async revote() {
      const room = await host({ judge: 'niche' })
      const four = [room, ...(await Promise.all(['A', 'B', 'C'].map((name) => join(`revote-${name}`, room.code, name, { bad: null, count: false }))))]
      const start = await direct(room, 'start')
      for (const p of four) await direct(p, 'submit', { photo, object: letterOf(start) + 'mug', huntId: start.huntId })
      // 0 and 1 swap votes, 2 backs 0, 3 backs 1.
      const ids = await Promise.all(four.map(async (p) => (await direct(p, 'state')).entries.find((e) => e.mine)?.id))
      for (const [i, j] of [[0, 1], [1, 0], [2, 0], [3, 1]]) await direct(four[i], 'vote', { target: ids[j] })
      const s = await direct(room, 'state')
      if (!s.tiebreak) return note('revote: this server has no revote, so joining during one was skipped')
      const people = await Promise.all(Array.from({ length: 12 }, (_, i) => join(`tie-${i}`, room.code, `Tie ${i}`)))
      await settle(room, people, 'revote', { others: 4 })
    },
    // The phone is closed and the code scanned again, with and without `away`.
    async reopen() {
      const room = await host()
      const people = await Promise.all(Array.from({ length: 40 }, (_, i) => join(`reopen-${i}`, room.code, `Back ${i}`)))
      const back = await Promise.all(people.map(async (p, i) => {
        if (p.refused) return p
        if (i % 2) await post(p.phone + '-away', { action: 'away', code: p.code, token: p.token }, null)
        const b = await join(p.phone + '-back', room.code, p.name, { key: p.key })
        if (!b.refused && b.id !== p.id) { tally.duplicated++; fail('reopen', 'scanning again made a second player', trace(b)) }
        return b
      }))
      await settle(room, back, 'reopen')
      // The public id of a player is not a key to their seat, nor is their name.
      const victim = back.find((p) => !p.refused)
      const thief = await join('thief', room.code, victim.name, { key: victim.id, bad: null, count: false })
      if (!thief.refused && thief.id === victim.id) fail('reopen', 'a seat was stolen with a public player id', '')
      const s = JSON.stringify(await direct(room, 'state'))
      if (people.some((p) => p.token && s.includes(p.token))) fail('reopen', 'a snapshot shows another player’s key', '')
    },
    // Hosts leave one after another while people are arriving.
    async hostLeaves() {
      const room = await host()
      const heirs = await Promise.all(Array.from({ length: 4 }, (_, i) => join(`heir-${i}`, room.code, `Heir ${i}`, { bad: null, count: false })))
      const arriving = Promise.all(Array.from({ length: 50 }, async (_, i) => (await wait(i * 30), join(`handoff-${i}`, room.code, `New ${i}`, { spread: 0 }))))
      for (const gone of [room, ...heirs.slice(0, 3)]) {
        await wait(300)
        await direct(gone, 'leave')
      }
      const people = await arriving
      const last = heirs[3]
      if (last.refused) return fail('hostLeaves', `"${last.says}"`, '')
      await settle(last, people, 'hostLeaves')
      const s = await direct(last, 'state')
      if (!s.players.some((p) => p.id === s.host)) fail('hostLeaves', 'nobody visible is the host', '')
    },
    // The host closes the page mid-game. Half a minute later somebody else is host, people
    // join throughout, and the old host comes back to the same seat.
    async hostAway() {
      const room = await host()
      const first = await join('patient', room.code, 'Patient', { bad: null, count: false })
      const second = await join('patient-two', room.code, 'Patient two', { bad: null, count: false })
      await post('host-start', { action: 'start', code: room.code, token: room.token }, null)
      const r = await post('host-away', { action: 'away', code: room.code, token: room.token }, null)
      if (r.status !== 200) return note('hostAway: this server does not know `away`, so an absent host keeps the room')
      const closed = Date.now()
      const people = [first, second]
      for (let i = 0; i < 16 && Date.now() - closed < 29000; i++) {
        people.push(...(await Promise.all([0, 1].map((j) => join(`away-${i}-${j}`, room.code, `A${i} ${j}`, { bad: 0.3, spread: 0 })))))
        await wait(1900)
      }
      await wait(Math.max(0, 31500 - (Date.now() - closed)))
      const s = await direct(first, 'state')
      if (s.host === room.id) fail('hostAway', 'the host closed the page 31 s ago and still holds the room', '')
      const back = await join('host-back', room.code, 'Host', { key: room.token, count: false })
      if (back.id !== room.id) fail('hostAway', 'the host could not come back to their seat', trace(back))
      await settle(room, people, 'hostAway')
    },
    // Creating a room is where every party starts.
    async create() {
      const rooms = await Promise.all(Array.from({ length: 3 }, async (_, i) => {
        const key = uuid(`create-${i}`)
        const codes = new Set()
        let s
        const body = { action: 'create', name: `Owner ${i}`, rounds: 3, seconds: 90, location: 'anywhere', judge: 'mix', solo: false, key }
        // Two taps, each retried through the bad network.
        await Promise.all([0, 1].map(async (tap) => {
          for (let t = 0; t < 20; t++) {
            const r = await post(`create-${i}-${tap}`, body, rate * 0.7)
            if (r.status === 200) { codes.add(r.data.code); s = r.data; return }
            if (!transient(r)) return fail('create', `"${r.data?.error}"`, `create-${i}`)
            await wait(Math.min(800, 150 * (t + 1)))
          }
          fail('create', 'gave up', `create-${i}`)
        }))
        // A lost reply may have left a room that no phone ever heard of.
        if (s) {
          const r = await post(`create-${i}-check`, body, null)
          if (r.status === 200) codes.add(r.data.code)
        }
        return { i, codes: [...codes], s }
      }))
      const split = rooms.filter((r) => r.codes.length > 1)
      if (split.length) fail('create', `${split.length} of ${rooms.length} hosts who retried got a second room (${split[0].codes.join(', ')}), so an invite already shared can lead to an empty room`, `create-${split[0].i}`)
      for (const r of rooms) if (r.s) {
        const room = { code: r.s.code, token: r.s.token }
        await settle(room, await Promise.all([0, 1, 2].map((j) => join(`created-${r.i}-${j}`, room.code, `Guest ${j}`, { spread: 500 }))), 'create')
      }
    },
  }

  // Keeps a seat warm the way a phone does.
  function stay(p, opened) {
    let socket, timer, on = true
    const poll = async () => {
      if (!on) return
      await post(p.phone + '-poll', { action: 'state', code: p.code, token: p.token }, null)
      if (on) timer = setTimeout(poll, 3000)
    }
    if (p.snapshot.live) {
      socket = new WebSocket(`${base.replace('http', 'ws')}/live?code=${p.code}&token=${p.token}`)
      socket.onopen = opened
      socket.onerror = () => {}
    } else timer = setTimeout(poll, 3000)
    return () => { on = false; clearTimeout(timer); socket?.close() }
  }

  const run = async ([name, work]) => {
    if (only && !only.includes(name)) return
    const at = Date.now()
    try {
      running.add(name)
      await work()
    } catch (err) {
      fail(name, `the scenario stopped: ${err.message}`, '')
    }
    running.delete(name)
    if (process.env.DEBUG) console.log(`  ${name} took ${Date.now() - at} ms`)
  }
  // The clean burst measures the server, so it runs alone. Only then the bad
  // network. The flood of wrong codes waits for the rest, so a limit it trips is
  // reported once, and fills the half minute an absent host takes to be replaced.
  const { cleanBurst, wrongCodes, hostAway, ...rest } = scenarios
  await run(['cleanBurst', cleanBurst])
  const patient = run(['hostAway', hostAway])
  await Promise.all(Object.entries(rest).map(run))
  await run(['wrongCodes', wrongCodes])
  quiet?.()
  await patient
  net.close()
}
