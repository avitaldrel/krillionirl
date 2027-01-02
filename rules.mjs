import { pickPrompt } from './prompts.mjs'
import { clean, rarity } from './objects.mjs'

// The camera screen never sends more than 470,000 characters.
export const maxPhoto = 500_000

const randomUUID = () => globalThis.crypto.randomUUID()
function randomInt(min, max) {
  if (max === undefined) return randomInt(0, min)
  const value = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
  return min + Math.floor((value / 2 ** 32) * (max - min))
}
// Two people could only vote for each other, so every round would be a tie.
const fewest = 3
// In a crowd each phone gets a few photos and the top of the scoreboard.
const crowd = 8
const sample = 6
const podium = 4
// A photo sent in the last second still has to cross the venue's Wi-Fi.
const grace = 4000
// A crowd's photos take longer to reach every phone.
const voteSeconds = (room) => room.revote ? 20 : isCrowd(room) ? 60 : 45
// Nobody should wonder who has to do something: the next round starts by itself.
// Phones show the winner first, and the scores are up for the twelve seconds after.
const reveal = 5500
const pause = 12000
const isCrowd = (room) => room.players.length > crowd

// 409 and 5xx mean "try again", and phones do. So a final no is 403, and a move
// that came too late is 410.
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
  const bytes = fromBase64(base64)
  const has = (at, text) => Array.from(text, (c, i) => bytes.at(at + i) === c.charCodeAt(0)).every(Boolean)
  check(
    (type === 'image/jpeg' && has(0, '\xff\xd8\xff') && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9) ||
      (type === 'image/png' && has(0, '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') &&
        has(bytes.length - 8, 'IEND\xaeB\x60\x82')) ||
      (type === 'image/webp' && bytes.length > 20 && has(0, 'RIFF') && has(8, 'WEBPVP8') &&
        ' LX'.includes(String.fromCharCode(bytes[15]))),
    error
  )
  return { type, bytes }
}
function fromBase64(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export const photoId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export function photoIds(room) {
  const ids = new Set(room?.entries.map((e) => e.id))
  for (const p of [...(room?.players ?? []), ...(room?.left ?? [])])
    if (p.avatar?.startsWith('/p/')) ids.add(p.avatar.slice(3))
  return ids
}

function savePhoto(photos, data, limit) {
  const id = randomUUID()
  photos.push({ id, data, ...decodePhoto(data, limit) })
  return id
}

// Written by the host, used before the normal set.
function ownPrompts(list) {
  const error = 'Use up to 30 prompts of 3 to 60 characters.'
  check(Array.isArray(list) && list.every((p) => typeof p === 'string'), error)
  const own = new Map()
  for (const prompt of list.map(clean))
    if (prompt && !own.has(prompt.toLowerCase())) own.set(prompt.toLowerCase(), prompt)
  const prompts = shuffle([...own.values()])
  check(prompts.length <= 30 && prompts.every((p) => p.length >= 3 && p.length <= 60), error)
  return prompts
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

const roundChoices = [3, 5, 8]
const secondChoices = [60, 90, 120, 180]

// Two letters, then numbers: KF3. A phone's keyboard opens on letters, so this
// order needs one switch to the numbers. Left out: what looks like something
// else (I L O Q D 0 1, S 5, Z 2, B 8, G 6, U V) and what sounds like it when
// shouted across a room (C J N). Nothing repeats, so there is no 88 or KK.
const codeLetters = 'AEFHKMPRTWXY'
const codeNumbers = '23456789'
export function roomCode(length, pick) {
  let code = ''
  while (code.length < length) {
    const left = [...(code.length < 2 ? codeLetters : codeNumbers)].filter((c) => !code.includes(c))
    code += left[pick(left.length)]
  }
  return code
}
// Also lets in the all-number codes of rooms opened before January 2027.
export const isCode = (value) => /^[A-Z\d]{3,5}$/.test(value)

function makeRoom(rooms, data, { code: assigned, longCode }) {
  check(rooms.size < 5000, 'All rooms are busy. Try again later.', 503)
  const rounds = Number(data.rounds ?? 5)
  const seconds = Number(data.seconds ?? 90)
  check(
    roundChoices.includes(rounds) &&
      secondChoices.includes(seconds),
    'Invalid game settings.'
  )
  const own = ownPrompts(data.prompts ?? [])
  let code = assigned
  for (let n = 0; !code || rooms.has(code); n++) {
    code = roomCode(longCode || n >= 4 || rooms.size >= 700 ? 4 : 3, randomInt)
  }
  return {
    code,
    own,
    rounds,
    seconds,
    // A room for trying things out. Nothing from it is recorded.
    test: data.test === true,
    version: 0,
    scoreScale: 100,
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
  // One emoji, or a drawing that an older page still offers.
  if (typeof value === 'string' && value.length <= 24 &&
      (/^creature:(?:[0-9]|1[01])$/.test(value) || /^emoji:\p{RGI_Emoji}$/v.test(value))) return value
  try {
    return '/p/' + savePhoto(photos, value, 30_000)
  } catch (error) {
    if (error.status !== 400) throw error
    return fallback
  }
}

function addPlayer(room, { name, avatar = null }, key, photos, maxPlayers = 250) {
  check(!room.locked, 'Ask the host to unlock this room.', 403)
  check(room.players.length < maxPlayers, 'Room is full. Start another game.', 403)
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  name = name.slice(0, 20) || 'Player'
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
  if (room.phase === 'hunt' && room.huntPlayers && eligibility(room).hunt(player)) room.huntPlayers.push(player.id)
  return player
}

// A photo may go without a name.
function nameObject(value) {
  const object = typeof value === 'string' ? clean(value) : ''
  check(object.length <= 60, 'Use up to 60 characters.')
  return object
}

function clearRound(room) {
  room.huntId = null
  room.revote = null
  room.ready = false
  room.entries = []
  room.dealt = 0
  room.left = []
  for (const p of room.players) p.vote = null
  room.deadline = 0
  room.prompt = ''
}

// Every phone plays the start of a round together before the clock runs: how to play
// the first time, which is --t in style.css, and only the round after that.
const rulesSeconds = 12
const roundSeconds = 2

function hunt(room, now, intro = room.used.length ? roundSeconds : rulesSeconds) {
  const own = room.own?.pop()
  const prompt = own ?? pickPrompt(room.used, room.round === 0 || Math.random() < 0.1)
  clearRound(room)
  room.huntId = randomUUID()
  room.huntPlayers = room.players.filter((p) => now < awayTime(p, 'hunt') && eligibility(room).hunt(p)).map((p) => p.id)
  room.prompt = prompt
  room.personal = own !== undefined
  room.used.push(prompt)
  room.phase = 'hunt'
  room.intro = intro
  room.deadline = now + (intro + room.seconds) * 1000
}

const host = (room) => room.players.find((p) => !p.away) ?? room.players[0]
// Tied players leave the vote to everyone else. With nobody else here they vote
// too, and keep that right if somebody returns. Two rivals could only vote for
// each other, so they share the win instead.
function rivalsVote({ players, entries }, rivals) {
  const others = players.some((p) => !rivals.has(p.id) && (!p.away || p.vote))
  const here = entries.filter((e) => rivals.has(e.playerId)).length
  return here > 2 && (!others || players.some((p) => rivals.has(p.id) && p.vote))
}
function eligibility(room) {
  const finalists = room.finalists && new Set(room.finalists)
  const tied = room.revote && new Set(room.revote)
  const rivals = tied ?? finalists
  const mayVote = rivals && room.phase === 'vote' && rivalsVote(room, rivals)
  return {
    hunt: (p) => !finalists || finalists.has(p.id),
    vote: (p) => mayVote || !rivals?.has(p.id),
    cards: tied && room.entries.filter((e) => tied.has(e.playerId)).slice(0, sample),
  }
}
// Everyone here when the hunt began is waited for, even with their phone locked.
// Somebody who was away then is waited for only while they are back.
function awaited(room, eligible = eligibility(room)) {
  const began = new Set(room.huntPlayers)
  return (p) => eligible.hunt(p) && (began.has(p.id) || !p.away)
}
const canNext = (room, me) => me === host(room) || room.ready

function leaders(room) {
  const high = Math.max(...room.players.map((p) => p.score))
  return room.players.filter((p) => p.score === high).map((p) => p.id)
}

// Without a single point there is nobody to call the winner.
const scorers = (room) => room.players.some((p) => p.score > 0) ? leaders(room) : []

function end(room, now) {
  // Sudden death decides the game, even when its winner got no points for it.
  const won = new Set(room.finalists && room.entries.filter((e) => e.winner).map((e) => e.playerId))
  const champions = room.players.filter((p) => won.has(p.id)).map((p) => p.id)
  clearRound(room)
  room.finalists = null
  room.champions = champions.length ? champions : scorers(room)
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
    // A host may have written anything in their own prompt, so keep no record.
    if (!room.personal && !room.test && e.object) answers.push({
      prompt: room.prompt, judge: 'niche', object: e.object,
      votes: e.votes ?? 0, players: scores.size, time: now,
    })
  }
  room.phase = 'results'
  room.revote = null
  room.deadline = now + pause + (winners.length ? reveal : 0)
  room.since = now
}

// From the results to another round, sudden death or the winner.
function onward(room, now) {
  const last = room.round >= room.rounds
  if (room.finalists || room.players.length < fewest || (last && leaders(room).length === 1)) return end(room, now)
  if (last) room.finalists = leaders(room)
  hunt(room, now)
  room.round++
}

function highest(entries, score) {
  const high = Math.max(...entries.map(score))
  return entries.filter((e) => score(e) === high)
}

// Votes decide. Only when they leave it level does the rarer object win.
// Only objects that are equally rare share a win.
function settle(winners) {
  if (winners.length < 2) return winners
  const [rarest, ...others] = highest(winners, (e) => rarity(e.object))
  if (others.length) return [rarest, ...others]
  rarest.rarer = true
  return [rarest]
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
    for (const e of tied) { e.votes += count(e); e.points += 100 * count(e) }
    return finish(room, now, answers, settle(winners))
  }
  for (const e of entries) {
    e.votes = count(e)
    e.points = 100 * e.votes
  }
  // Without a single vote nobody wins the round. Sudden death has to end somehow.
  if (!votes.size && !room.finalists) return finish(room, now, answers, [])
  const winners = highest(entries, count)
  if (winners.length > 1 && !room.finalists) {
    const tied = new Set(winners.map((e) => e.playerId))
    if (players.some((p) => !p.away && !tied.has(p.id))) {
      room.revote = [...tied]
      for (const p of players) p.vote = null
      room.deadline = Math.min(now, room.deadline) + 20_000
      return
    }
  }
  finish(room, now, answers, settle(winners))
}

// Before the first round nobody waits for anybody, and a host who switches to their
// messages to send the invite must still be the host when they come back.
function awayTime(p, phase) {
  return p.awayAt == null ? p.seen + 120_000 : p.awayAt + (phase === 'lobby' ? 120_000 : 30_000)
}

export function nextDeadline(room) {
  let next = Infinity
  if (room.phase === 'hunt') next = room.deadline + grace
  if (room.phase === 'vote') next = room.deadline
  if (room.phase === 'results' && room.deadline) next = room.deadline
  if (!room.ready && room.phase === 'end' && !isCrowd(room)) next = room.since + 60_000
  for (const p of room.players)
    if (!p.away && p.seen != null) next = Math.min(next, awayTime(p, room.phase))
  return Number.isFinite(next) ? next : null
}

// Called before and after moves so a late request can never beat the timer.
export function advance(room, now, answers = []) {
  const { phase, ready, revote, deadline, players } = room
  let changed = room.version == null
  room.version ??= 0
  // Keep points in a single unit across deployment. Earlier test-only rooms
  // already use the new scale (the hunt cohort field marks that build).
  if (room.scoreScale !== 100) {
    if (!room.huntPlayers) {
      for (const p of [...players, ...(room.left ?? [])]) p.score *= 100
      for (const e of room.entries) if (e.points != null) e.points *= 100
    }
    room.scoreScale = 100
    changed = true
  }
  for (const p of players) {
    p.seen ??= room.lastActive ?? now
    const away = now >= awayTime(p, phase)
    if (away !== p.away) changed = true
    p.away = away
  }
  advancePhase(room, now, answers)
  if (changed || phase !== room.phase || ready !== room.ready || revote !== room.revote ||
      deadline !== room.deadline)
    room.version++
}

function advancePhase(room, now, answers) {
  const { entries, players } = room
  // With every phone locked or offline, the round waits for its own clock.
  const deserted = players.every((p) => p.away)
  if (room.phase === 'results' || room.phase === 'end') {
    room.ready = room.phase === 'end' && now >= room.since + 60_000 && !isCrowd(room)
    if (room.phase === 'end') {
      room.champions ??= scorers(room)
      return
    }
    if (entries.length && entries[0].winner == null) {
      const top = highest(entries, (e) => e.points)
      for (const e of entries) e.winner = top.includes(e)
    }
    // No round starts in an empty room. Whoever comes back gets the whole wait.
    if (deserted) room.deadline = 0
    else if (!room.deadline) room.deadline = now + pause
    else if (now >= room.deadline) onward(room, now)
    return
  }
  if (room.phase === 'hunt') {
    if (now < room.deadline + grace) {
      const hunting = players.filter(awaited(room))
      // The count settles it until the last few, and this runs for every move.
      if (deserted || entries.length < hunting.length) return
      const done = new Set(entries.map((e) => e.playerId))
      if (hunting.some((p) => !done.has(p.id))) return
    }
    // The only photo has nothing to be voted against, and is worth one vote.
    if (entries.length < 2) {
      for (const e of entries) e.points = 100
      return finish(room, now, answers, entries)
    }
    shuffle(entries)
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
        (deserted || players.some((p) => !p.away && !p.vote && eligible.vote(p)))) return
    countVotes(room, now, answers)
  }
}

function removePlayer(room, player, now, kicked) {
  const { phase } = room
  room.players = room.players.filter((p) => p !== player)
  const shown = phase === 'results' || phase === 'end'
  if (shown && !kicked) {
    // Everybody is looking at what they did, so it stays until the round changes.
    const { id, name, avatar, score } = player
    ;(room.left ??= []).push({ id, name, avatar, score })
    return
  }
  room.entries = room.entries.filter((e) => e.playerId !== player.id)
  if (room.players.length < fewest && !['lobby', 'end'].includes(phase)) return end(room, now)
  if (phase === 'end') {
    room.champions = room.champions?.filter((id) => id !== player.id)
    if (!room.champions?.length) room.champions = scorers(room)
  }
  if (phase === 'results' && room.entries.length && !room.entries.some((e) => e.winner))
    for (const e of highest(room.entries, (e) => e.points)) e.winner = true
  const ids = new Set(room.entries.map((e) => e.id))
  for (const p of room.players) if (!ids.has(p.vote)) p.vote = null
}

// Build the common parts once for a live broadcast, then personalize each view.
// A host may add fields, and `src` if its photos live at another address.
export function snapshots(room, now, { src = (id) => '/p/' + id, ...extra } = {}) {
  const { players, phase, round, rounds, seconds, entries } = room
  const reveal = phase === 'results' || phase === 'end'
  const owner = host(room)
  const eligible = eligibility(room)
  const finds = new Map(entries.map((e) => [e.playerId, e]))
  const all = [...players, ...(room.left ?? [])]
  const waited = awaited(room, eligible)
  // A champion is first, also over a rival with as many points.
  const won = new Set(phase === 'end' ? room.champions : [])
  const standing = (p) => won.has(p.id) ? Infinity : p.score
  const ranked = [...all].sort((a, b) => won.has(b.id) - won.has(a.id) || b.score - a.score)
  const places = new Map()
  ranked.forEach((p, i) => {
    if (!places.has(standing(p))) places.set(standing(p), i + 1)
  })
  const top = phase === 'lobby' ? players.slice(-crowd) : ranked.slice(0, crowd)
  const listed = isCrowd(room) ? all.filter((p) => p === owner || top.includes(p)) : all
  const row = (p) => ({
    id: p.id, name: p.name, score: p.score, away: p.away ?? true, ...(!p.token && { left: true }),
    ...(p.token && p.token === room.creator && { creator: true }),
    avatar: p.avatar?.startsWith('/p/') ? src(p.avatar.slice(3)) : p.avatar ?? null,
    voted: Boolean(p.vote), submitted: finds.has(p.id),
    ...(phase === 'hunt' && { hunting: waited(p) }),
    ...(reveal && { place: places.get(standing(p)) }),
  })
  const rows = listed.map(row)
  const seen = new Set(listed)
  const shown = !reveal ? [] : entries.length <= crowd ? entries :
    [...entries].sort((a, b) => b.points - a.points).slice(0, podium)
  const common = {
    code: room.code,
    version: room.version,
    host: owner.id,
    phase, round, rounds, seconds,
    prompt: room.prompt,
    // In a revote the names would give away whose photos are up. Sudden death
    // announces its players before anyone has taken one.
    tied: players.filter((p) => room.finalists?.includes(p.id)).map((p) => p.id),
    tiebreak: Boolean(room.revote || (phase === 'hunt' && room.finalists)),
    huntId: room.huntId ?? null,
    // During a hunt this starts with the seconds of `intro`.
    remaining: Math.max(0, Math.ceil((room.deadline - now) / 1000)),
    intro: (phase === 'hunt' && room.intro) || 0,
    total: players.length,
    submits: entries.length,
    votes: players.filter((p) => p.vote).length,
    // The people everyone is waiting for, and those who are done already.
    hunters: phase === 'hunt' ? players.filter((p) => waited(p) || (eligible.hunt(p) && finds.has(p.id))).length : 0,
    voters: phase === 'vote' ? players.filter((p) => eligible.vote(p) && (!p.away || p.vote)).length : 0,
    crowd: isCrowd(room),
    locked: Boolean(room.locked),
    voteSeconds: voteSeconds(room),
    live: false,
    ...(room.test && { test: true }),
    ...extra,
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
      place: places.get(standing(me)),
      canNext: reveal && (me === owner || room.ready),
      canHunt: phase === 'hunt' && eligible.hunt(me),
      canVote: phase === 'vote' && eligible.vote(me),
      mine: phase === 'hunt' && mine ? { object: mine.object, src: src(mine.id) } : null,
      players: seen.has(me) ? rows : [...rows, row(me)],
      entries: cards.map((e) => ({
        id: e.id,
        mine: e.playerId === me.id,
        object: e.object,
        src: src(e.id),
        ...(reveal && {
          playerId: e.playerId,
          name: e.name,
          votes: e.votes,
          points: e.points,
          winner: e.winner,
          ...(e.rarer && { rarer: true }),
        }),
      })),
    }
  }
}

export const seatKey = (key) =>
  typeof key === 'string' && /^[\da-f-]{36}$/i.test(key) ? key : null

export function play(rooms, data, options) {
  const { room, me } = act(rooms, data, options)
  return me ? snapshots(room, Date.now(), options?.view)(me) : { ok: true }
}

// Makes one move and says who made it, so a host can answer many at once.
export function act(rooms, data, options = {}) {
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
  if (action === 'leave' && !room) return {}
  // Outsiders get one answer whether or not a room exists.
  const gone = 'That game is over or you left it.'
  check(
    room,
    action === 'join' ? 'No game with that code. Check it and try again.' : gone,
    404
  )
  let me = room.players.find((p) => p.token === (opening ? key : token))
  if (action === 'leave' && !me) return {}
  check(me || !room.removed?.includes(opening ? key : token), 'The host removed you from this room.', 403)
  check(opening || me, gone, 404)
  advance(room, now, answers)
  const seated = Boolean(me)
  if (!me) {
    me = addPlayer(room, data, key, photos, options.maxPlayers)
    if (action === 'create') room.creator = me.token
    rooms.set(room.code, room)
  }
  const ordered = Number.isSafeInteger(data.order) && data.order >= 0 &&
    action !== 'state' && action !== 'away'
  const repeated = ordered && data.order <= me.order
  if (action === 'away') {
    me.awayAt ??= now
    me.seen = room.lastActive = now
  } else if (me.seen == null || me.awayAt != null || now - me.seen > 45_000) {
    if (me.away) room.version++
    me.seen = room.lastActive = now
    me.away = false
    delete me.awayAt
  }
  if (action === 'join' && seated && ordered && !repeated && data.avatar !== undefined)
    me.avatar = avatarFor(data.avatar, photos, me.avatar)
  if (!opening && !repeated) {
    const { players, entries, phase } = room
    if (['start', 'skip', 'lock', 'remove', 'options'].includes(action)) {
      check(me === host(room), 'Only the host can do that.', 403)
    }
    switch (action) {
      case 'away':
      case 'state':
        break
      case 'start':
        check(
          phase === 'lobby' && players.length >= fewest,
          'It takes three to play.',
          403
        )
        hunt(room, now)
        room.round = 1
        break
      case 'skip':
        check(
          phase === 'hunt' && !entries.length,
          'Cannot skip after a submission.',
          403
        )
        hunt(room, now, 0)
        break
      case 'submit': {
        check(
          data.huntId === undefined || data.huntId === room.huntId,
          'The prompt has changed. Choose a new photo.',
          410
        )
        check(phase === 'hunt' && eligibility(room).hunt(me), 'Submissions are closed.', 410)
        const old = entries.find((e) => e.playerId === me.id)
        const object = nameObject(data.object)
        const id = photo === undefined && old ? old.id : savePhoto(photos, photo)
        const entry = { id, playerId: me.id, name: me.name, object, votes: null, points: 0 }
        if (old) Object.assign(old, entry)
        else entries.push(entry)
        break
      }
      case 'vote': {
        const eligible = eligibility(room)
        check(
          phase === 'vote' && eligible.vote(me) && !me.vote,
          'Voting is closed or you already voted.',
          410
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
          // Back to the lobby, so friends can still come in before the host starts.
          clearRound(room)
          room.champions = null
          for (const player of players) player.score = 0
          room.phase = 'lobby'
          room.round = 0
        } else onward(room, now)
        break
      // Between games the host may change what the next one is like.
      case 'options': {
        check(phase === 'lobby' || phase === 'end', 'Change this before the next game.', 403)
        const { rounds = room.rounds, seconds = room.seconds, prompts } = data
        check((roundChoices.includes(rounds) || (rounds === 1 && room.rounds === 1)) && secondChoices.includes(seconds), 'Invalid game settings.')
        if (prompts !== undefined) room.own = ownPrompts(prompts)
        Object.assign(room, { rounds, seconds })
        break
      }
      case 'lock':
        room.locked = data.locked === true
        break
      case 'remove': {
        // Votes are anonymous, so the host may name a photo instead of a player.
        const id = entries.find((e) => e.id === target)?.playerId ?? target
        const player = players.find((p) => p.id === id)
        check(player !== me, 'You can’t remove yourself.')
        // While they are away somebody else is host, and must not be able to keep
        // them out of their own room.
        check(!player || player.token !== room.creator, 'Whoever opened this room can’t be removed.', 403)
        if (player) {
          // Their link still works, so remember the seat it would bring back.
          room.removed = [...(room.removed ?? []), player.token].slice(-1000)
          removePlayer(room, player, now, true)
        }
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
        return {}
      default:
        check(false, 'Unknown action.')
    }
  }
  if (action !== 'state' && action !== 'away' && !repeated && (!opening || !seated || ordered)) {
    if (ordered) me.order = data.order
    room.lastActive = now
    room.version++
  }
  advance(room, now, answers)
  return { room, me }
}
