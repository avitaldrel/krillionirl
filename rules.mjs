import { pickPrompt } from './prompts.mjs'
import { clean, rarity } from './objects.mjs'

export const maxPhoto = 1_500_000

const randomUUID = () => globalThis.crypto.randomUUID()
function randomInt(min, max) {
  if (max === undefined) return randomInt(0, min)
  const value = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
  return min + Math.floor((value / 2 ** 32) * (max - min))
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const judges = ['niche', 'funny', 'weird']
// In a crowd each phone gets a few photos and the top of the scoreboard.
const crowd = 8
const sample = 6
const podium = 4
// A photo sent in the last second still has to cross the venue's Wi-Fi.
const grace = 4000
// A crowd's photos take longer to reach every phone.
const voteSeconds = (room) => room.revote ? 20 : isCrowd(room) ? 60 : 45
const isCrowd = (room) => room.players.length > crowd

export function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

// Check both the encoding and the file signature before storing or serving it.
export function decodePhoto(data, limit = maxPhoto) {
  const error = 'Choose a smaller JPEG, PNG or WebP photo.'
  check(typeof data === 'string' && data.length <= limit, error)
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data)
  check(match && match[2].length % 4 === 0, error)
  const [, type, base64] = match
  const raw = atob(base64)
  check(btoa(raw) === base64, error)
  check(
    (type === 'image/jpeg' && raw.startsWith('\xff\xd8\xff') && raw.endsWith('\xff\xd9')) ||
      (type === 'image/png' && raw.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') &&
        raw.endsWith('IEND\xaeB\x60\x82')) ||
      (type === 'image/webp' && raw.startsWith('RIFF') &&
        /^WEBPVP8[ LX]/.test(raw.slice(8, 16)) && raw.length > 20),
    error
  )
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return { type, bytes }
}

export const photoId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export function photoIds(room) {
  const ids = new Set(room?.entries.map((e) => e.id))
  for (const p of room?.players || [])
    if (p.avatar?.startsWith('/p/')) ids.add(p.avatar.slice(3))
  return ids
}

function savePhoto(photos, data, limit) {
  decodePhoto(data, limit)
  const id = randomUUID()
  photos.push({ id, data })
  return id
}

function makeRoom(rooms, data, { code: assigned, longCode }) {
  check(rooms.size < 5000, 'All rooms are busy. Try again later.', 503)
  const { location = 'anywhere', solo = false, judge = 'mix' } = data
  const rounds = Number(data.rounds ?? 3)
  const seconds = Number(data.seconds ?? 90)
  check(
    ['home', 'store', 'school', 'anywhere'].includes(location) &&
      [1, 3, 5].includes(rounds) &&
      [60, 90, 120, 180].includes(seconds) &&
      (judge === 'mix' || judges.includes(judge)) &&
      typeof solo === 'boolean',
    'Invalid game settings.'
  )
  let code = assigned
  for (let n = 0; !code || rooms.has(code); n++) {
    // Nobody types a solo code, so those never use up the short ones.
    code = solo
      ? Array.from(
          { length: 5 },
          () => alphabet[randomInt(alphabet.length)]
        ).join('')
      : longCode || n >= 4 || rooms.size >= 700
      ? String(randomInt(1000, 10000))
      : String(randomInt(100, 1000))
  }
  return {
    code,
    location,
    rounds,
    seconds,
    solo,
    judgeMode: judge,
    version: 0,
    players: [],
    entries: [],
    round: 0,
    phase: 'lobby',
    deadline: 0,
    used: [],
    prompt: '',
  }
}

// A broken optional selfie must never cost someone their seat.
function avatarFor(value, photos, fallback = null) {
  if (value === null) return null
  if (typeof value === 'string' && /^creature:(?:[0-9]|1[01])$/.test(value)) return value
  try {
    return '/p/' + savePhoto(photos, value, 30_000)
  } catch (error) {
    if (error.status !== 400) throw error
    return fallback
  }
}

function addPlayer(room, { name, avatar = null }, key, photos, maxPlayers = 250) {
  check(!room.solo || !room.players.length, 'That’s a solo game.', 409)
  check(!room.locked, 'Ask the host to unlock this room.', 409)
  check(room.players.length < maxPlayers, 'Room is full. Start another game.', 409)
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  name = name.slice(0, 20) || (room.solo ? 'You' : 'Player')
  const names = new Set(room.players.map((p) => p.name.toLowerCase()))
  const base = name
  for (let n = 2; names.has(name.toLowerCase()); n++) {
    const suffix = ' ' + n
    name = base.slice(0, 20 - suffix.length).trimEnd() + suffix
  }
  const player = {
    avatar: avatarFor(avatar, photos),
    id: randomUUID(),
    name,
    token: key || randomUUID(),
    score: 0,
    vote: null,
    away: false,
    seat: room.entries.length ? randomInt(room.entries.length) : 0,
  }
  room.players.push(player)
  return player
}

function nameObject(value, prompt) {
  const object = typeof value === 'string' ? clean(value) : ''
  check(object, 'Type what it is.')
  check(object.length <= 60, 'Use up to 60 characters.')
  const letter = /^Starts with ([A-Z])$/.exec(prompt)?.[1]
  if (letter) {
    const letters = object
      .normalize('NFD')
      .toUpperCase()
      .replace(/^(THE|AN|A|MY) (?=.)/, '')
      .replace(/[^A-Z]/g, '')
    check(
      letters.startsWith(letter),
      `That doesn’t start with ${letter}.`
    )
  }
  return object
}

function clearRound(room) {
  room.huntId = null
  room.revote = null
  room.ready = false
  room.entries = []
  room.dealt = 0
  for (const p of room.players) p.vote = null
  room.deadline = 0
  room.prompt = ''
}

function hunt(room, now) {
  const prompt = pickPrompt(room.location, room.used)
  clearRound(room)
  room.huntId = randomUUID()
  room.prompt = prompt
  room.used.push(prompt)
  if (room.used.length > 100) room.used.shift()
  room.phase = 'hunt'
  room.deadline = now + room.seconds * 1000
}

const host = (room) => room.players.find((p) => !p.away) ?? room.players[0]
function eligibility(room) {
  const finalists = room.finalists && new Set(room.finalists)
  const tied = room.revote && new Set(room.revote)
  return {
    hunt: (p) => !finalists || finalists.has(p.id),
    vote: (p) => !finalists?.has(p.id) && !tied?.has(p.id),
    cards: tied && room.entries.filter((e) => tied.has(e.playerId)).slice(0, sample),
  }
}
const canNext = (room, me) => me === host(room) || room.ready

function judge(room) {
  if (room.players.length < 3) return 'niche'
  if (room.judgeMode !== 'mix') return room.judgeMode
  return judges[(Math.max(1, room.round) - 1) % judges.length]
}

function leaders(room) {
  const high = Math.max(...room.players.map((p) => p.score))
  return room.players.filter((p) => p.score === high).map((p) => p.id)
}

function end(room, now) {
  clearRound(room)
  room.finalists = null
  room.champions = leaders(room)
  room.phase = 'end'
  room.since = now
}

// Seats are spread over the shuffled entries. Deal a small, even sample.
function ballot(room, me) {
  const { entries, dealt } = room
  if (!dealt || entries.length <= crowd) return entries
  const cards = []
  for (let i = 0; i < sample; i++) {
    const e = entries[(me.seat + i) % entries.length]
    if (e.playerId !== me.id) cards.push(e)
  }
  return cards
}

function finish(room, now, answers, winners) {
  const scores = new Map(room.players.map((p) => [p.id, p]))
  const won = new Set(winners)
  for (const e of room.entries) {
    e.winner = won.has(e)
    scores.get(e.playerId).score += e.points
    answers.push({
      prompt: room.prompt, judge: judge(room), object: e.object,
      votes: e.votes ?? 0, players: scores.size, time: now,
    })
  }
  room.phase = 'results'
  room.revote = null
  room.deadline = 0
  room.since = now
}

function highest(entries, score) {
  const high = Math.max(...entries.map(score))
  return entries.filter((e) => score(e) === high)
}

function countVotes(room, now, answers) {
  const { entries, players } = room
  const votes = new Map()
  for (const p of players)
    if (p.vote) votes.set(p.vote, (votes.get(p.vote) || 0) + 1)
  const count = (e) => votes.get(e.id) || 0
  if (room.revote) {
    const ids = new Set(room.revote)
    const tied = entries.filter((e) => ids.has(e.playerId))
    const winners = votes.size ? highest(tied.slice(0, sample), count) : tied
    if (winners.length === 1 && votes.size) winners[0].points += 50
    return finish(room, now, answers, winners)
  }
  for (const e of entries) {
    e.votes = count(e)
    e.points = e.votes * 100
  }
  const winners = highest(entries, count)
  if (winners.length > 1 && players.length >= 3 && !room.finalists) {
    const tied = new Set(winners.map((e) => e.playerId))
    if (players.some((p) => !p.away && !tied.has(p.id))) {
      room.revote = [...tied]
      for (const p of players) p.vote = null
      room.deadline = Math.min(now, room.deadline) + 20_000
      return
    }
  }
  finish(room, now, answers, winners)
}

function awayTime(p) {
  return p.awayAt == null ? p.seen + 120_000 : p.awayAt + 30_000
}

export function nextDeadline(room) {
  let next = Infinity
  if (room.phase === 'hunt') next = room.deadline + grace
  if (room.phase === 'vote') next = room.deadline
  if (!room.ready && (room.phase === 'results' || (room.phase === 'end' && !isCrowd(room))))
    next = room.since + 60_000
  for (const p of room.players)
    if (!p.away && p.seen != null) next = Math.min(next, awayTime(p))
  return Number.isFinite(next) ? next : null
}

// Called before and after moves so a late request can never beat the timer.
export function advance(room, now, answers = []) {
  const { phase, ready, revote, players } = room
  let changed = room.version == null
  room.version ??= 0
  room.judgeMode ??= 'mix'
  for (const p of players) {
    p.seen ??= room.lastActive ?? now
    const away = now >= awayTime(p)
    if (away !== p.away) changed = true
    p.away = away
  }
  advancePhase(room, now, answers)
  if (changed || phase !== room.phase || ready !== room.ready || revote !== room.revote)
    room.version++
}

function advancePhase(room, now, answers) {
  const { entries, players } = room
  if (room.phase === 'results' || room.phase === 'end') {
    room.ready = now >= room.since + 60_000 && (room.phase === 'results' || !isCrowd(room))
    if (room.phase === 'end') room.champions ??= leaders(room)
    else if (entries.length && entries[0].winner == null) {
      const top = highest(entries, (e) => e.points)
      for (const e of entries) e.winner = top.includes(e)
    }
    return
  }
  if (room.phase === 'hunt') {
    const eligible = eligibility(room)
    const done = new Set(entries.map((e) => e.playerId))
    if (now < room.deadline + grace &&
        players.some((p) => !p.away && eligible.hunt(p) && !done.has(p.id))) return
    if (players.length < 3 || entries.length < 2)
      return finish(room, now, answers, highest(entries, (e) => e.points))
    for (let i = entries.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[entries[i], entries[j]] = [entries[j], entries[i]]
    }
    players.forEach((p, i) => {
      p.seat = Math.floor((i * entries.length) / players.length)
    })
    room.dealt = entries.length
    room.phase = 'vote'
    room.deadline = Math.min(room.deadline + grace, now) + voteSeconds(room) * 1000
  }
  while (room.phase === 'vote') {
    const eligible = eligibility(room)
    if (now < room.deadline && entries.length >= 2 &&
        (!room.revote || eligible.cards.length >= 2) &&
        players.some((p) => !p.away && !p.vote && eligible.vote(p))) return
    countVotes(room, now, answers)
  }
}

function removePlayer(room, player, now) {
  room.players = room.players.filter((p) => p !== player)
  room.entries = room.entries.filter((e) => e.playerId !== player.id)
  if (room.players.length === 1 && room.phase !== 'lobby') return end(room, now)
  if (room.phase === 'end') room.champions = leaders(room)
  const ids = new Set(room.entries.map((e) => e.id))
  for (const p of room.players) if (!ids.has(p.vote)) p.vote = null
}

// Build the common parts once for a live broadcast, then personalize each view.
export function snapshots(room, now) {
  const { players, phase, round, rounds, seconds, entries } = room
  const reveal = phase === 'results' || phase === 'end'
  const owner = host(room)
  const eligible = eligibility(room)
  const finds = new Map(entries.map((e) => [e.playerId, e]))
  const ranked = [...players].sort((a, b) => b.score - a.score)
  const places = new Map()
  ranked.forEach((p, i) => {
    if (!places.has(p.score)) places.set(p.score, i + 1)
  })
  const top = phase === 'lobby' ? players.slice(-crowd) : ranked.slice(0, crowd)
  const listed = isCrowd(room) ? players.filter((p) => p === owner || top.includes(p)) : players
  const shown = !reveal ? [] : entries.length <= crowd ? entries :
    [...entries].sort((a, b) => b.points - a.points).slice(0, podium)
  const common = {
    code: room.code,
    version: room.version,
    host: owner.id,
    phase, round, rounds, seconds,
    location: room.location,
    solo: room.solo,
    prompt: room.prompt,
    judge: judge(room),
    judgeMode: room.judgeMode,
    tiebreak: Boolean(room.revote || (phase === 'hunt' && room.finalists)),
    huntId: room.huntId ?? null,
    remaining: Math.max(0, Math.ceil((room.deadline - now) / 1000)),
    total: players.length,
    submits: entries.length,
    votes: players.filter((p) => p.vote).length,
    crowd: isCrowd(room),
    locked: Boolean(room.locked),
    voteSeconds: voteSeconds(room),
    live: false,
    ...(phase === 'end' && { champions: room.champions }),
  }
  return (me) => {
    const mine = finds.get(me.id)
    const cards = phase === 'vote' ? eligible.cards ?? ballot(room, me) :
      reveal && mine && !shown.includes(mine) ? [...shown, mine] : shown
    return {
      ...common,
      token: me.token,
      order: me.order ?? 0,
      me: me.id,
      place: places.get(me.score),
      canNext: reveal && (me === owner || room.ready),
      canHunt: phase === 'hunt' && eligible.hunt(me),
      canVote: phase === 'vote' && eligible.vote(me),
      mine: phase === 'hunt' && mine ? { object: mine.object, src: '/p/' + mine.id } : null,
      players: (listed.includes(me) ? listed : [...listed, me]).map((p) => ({
        id: p.id, name: p.name, score: p.score, avatar: p.avatar ?? null,
        away: p.away, voted: Boolean(p.vote), submitted: finds.has(p.id),
      })),
      entries: cards.map((e) => ({
        id: e.id,
        mine: e.playerId === me.id,
        object: e.object,
        src: '/p/' + e.id,
        ...(reveal && {
          playerId: e.playerId,
          name: e.name,
          votes: e.votes,
          points: e.points,
          winner: e.winner,
        }),
      })),
    }
  }
}

export const seatKey = (key) =>
  typeof key === 'string' && /^[\da-f-]{36}$/i.test(key) ? key : null

export function play(rooms, data, options = {}) {
  const { photos = [], answers = [] } = options
  const now = Date.now()
  const { action, token, photo, target } = data
  const code =
    typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
  const key = seatKey(data.key)
  const opening = action === 'create' || action === 'join'
  const room = action === 'create'
    ? (key && [...rooms.values()].find((r) => r.creator === key)) ||
      makeRoom(rooms, data, options)
    : rooms.get(code)
  if (action === 'leave' && !room) return { ok: true }
  // Outsiders get one answer whether or not a room exists.
  const gone = 'That game is over or you left it.'
  check(
    room,
    action === 'join' ? 'No game with that code. Check it and try again.' : gone,
    404
  )
  let me = room.players.find((p) => p.token === (opening ? key : token))
  if (action === 'leave' && !me) return { ok: true }
  check(opening || me, gone, 404)
  advance(room, now, answers)
  const seated = Boolean(me)
  if (!me) {
    me = addPlayer(room, data, key, photos, options.maxPlayers)
    if (action === 'create') room.creator = key
    rooms.set(room.code, room)
  }
  const ordered = Number.isSafeInteger(data.order) && data.order >= 0 &&
    action !== 'state' && action !== 'away'
  const repeated = ordered && data.order <= me.order
  if (action === 'away') {
    me.awayAt ??= now
    me.seen = now
  } else if (me.seen == null || me.awayAt != null || now - me.seen > 45_000) {
    me.seen = now
    me.away = false
    delete me.awayAt
    room.lastActive = now
    room.version++
  }
  if (action === 'join' && seated && ordered && !repeated && data.avatar !== undefined)
    me.avatar = avatarFor(data.avatar, photos, me.avatar)
  if (!opening && !repeated) {
    const { players, entries, phase } = room
    if (['start', 'skip', 'lock', 'remove'].includes(action)) {
      check(me === host(room), 'Only the host can do that.', 403)
    }
    switch (action) {
      case 'away':
      case 'state':
        break
      case 'start':
        check(
          phase === 'lobby' && (room.solo || players.length >= 2),
          'Wait for another player.',
          409
        )
        hunt(room, now)
        room.round = 1
        break
      case 'skip':
        check(
          phase === 'hunt' && !entries.length,
          'Cannot skip after a submission.',
          409
        )
        hunt(room, now)
        break
      case 'submit': {
        check(
          data.huntId === undefined || data.huntId === room.huntId,
          'The prompt has changed. Choose a new photo.',
          409
        )
        check(phase === 'hunt' && eligibility(room).hunt(me), 'Submissions are closed.', 409)
        const old = entries.find((e) => e.playerId === me.id)
        const object = nameObject(data.object, players.length < 3 ? room.prompt : '')
        const id = photo === undefined && old ? old.id : savePhoto(photos, photo)
        const entry = { id, playerId: me.id, name: me.name, object, votes: null, points: rarity(object) }
        if (old) Object.assign(old, entry)
        else entries.push(entry)
        break
      }
      case 'vote': {
        const eligible = eligibility(room)
        check(
          phase === 'vote' && eligible.vote(me) && !me.vote,
          'Voting is closed or you already voted.',
          409
        )
        check(
          (eligible.cards ?? ballot(room, me)).some(
            (e) => e.id === target && e.playerId !== me.id
          ),
          'Pick someone else’s photo.'
        )
        me.vote = target
        break
      }
      case 'next':
        // A second tap on the same screen changes nothing.
        if (
          !['results', 'end'].includes(phase) ||
          !canNext(room, me) ||
          (data.from && data.from !== phase + room.round)
        )
          break
        if (phase === 'end') {
          room.champions = null
          for (const player of players) player.score = 0
          if (room.solo || players.length > 1) {
            hunt(room, now)
            room.round = 1
          } else {
            room.phase = 'lobby'
            room.round = 0
          }
        } else if (room.finalists || players.length < 2 && !room.solo) {
          end(room, now)
        } else if (room.round >= room.rounds && leaders(room).length === 1) {
          end(room, now)
        } else {
          if (room.round >= room.rounds) room.finalists = leaders(room)
          hunt(room, now)
          room.round++
        }
        break
      case 'lock':
        room.locked = data.locked === true
        break
      case 'remove': {
        // Votes are anonymous, so the host may name a photo instead of a player.
        const id = entries.find((e) => e.id === target)?.playerId ?? target
        const player = players.find((p) => p.id === id)
        check(player !== me, 'You can’t remove yourself.')
        if (player) removePlayer(room, player, now)
        break
      }
      case 'leave':
        removePlayer(room, me, now)
        if (!room.players.length) rooms.delete(code)
        else {
          room.lastActive = now
          room.version++
          advance(room, now, answers)
        }
        return { ok: true }
      default:
        check(false, 'Unknown action.')
    }
  }
  if (action !== 'state' && !repeated && (!opening || !seated || ordered)) {
    if (ordered) me.order = data.order
    room.lastActive = now
    room.version++
  }
  advance(room, now, answers)
  return snapshots(room, now)(me)
}
