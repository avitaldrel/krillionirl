import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { pickPrompt } from './prompts.mjs'
import { clean, rarity } from './objects.mjs'

const maxPhoto = 1_500_000
const maxBody = maxPhoto + 2048
const roomLifetime = 60 * 60 * 1000
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const maxPlayers = 250
// Past this size a room is a crowd: each phone gets a few photos and the top
// of the scoreboard, and only the host moves the game along.
const crowd = 8
const sample = 6
const podium = 4
// A photo sent in the last second still has to cross the venue's Wi-Fi.
const grace = 4000
// A crowd's photos take longer to reach every phone.
const voteSeconds = (room) => (isCrowd(room) ? 45 : 30)
const isCrowd = (room) => room.players.length > crowd

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

function makeRoom(rooms, data) {
  check(rooms.size < 32, 'All rooms are busy. Try again later.', 503)
  const { location = 'anywhere', solo = false } = data
  const rounds = Number(data.rounds ?? 3)
  const seconds = Number(data.seconds ?? 90)
  check(
    ['home', 'store', 'school', 'anywhere'].includes(location) &&
      [1, 3, 5].includes(rounds) &&
      [60, 90, 120].includes(seconds) &&
      typeof solo === 'boolean',
    'Invalid game settings.'
  )
  let code
  do {
    // Nobody types a solo code, so those never use up the short ones.
    code = solo
      ? Array.from(
          { length: 5 },
          () => alphabet[randomInt(alphabet.length)]
        ).join('')
      : String(randomInt(100, 1000))
  } while (rooms.has(code))
  return {
    code,
    location,
    rounds,
    seconds,
    solo,
    players: [],
    entries: [],
    round: 0,
    phase: 'lobby',
    deadline: 0,
    used: [],
    prompt: '',
  }
}

function addPlayer(room, name, key) {
  check(!room.solo || !room.players.length, 'That’s a solo game.', 409)
  check(!room.locked, 'The host locked this room.', 409)
  check(room.players.length < maxPlayers, 'Room is full.', 409)
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (room.solo && !name) name = 'You'
  check(name && name.length <= 20, 'Choose a name up to 20 characters.')
  check(
    !room.players.some((p) => p.name.toLowerCase() === name.toLowerCase()),
    'That name is taken.',
    409
  )
  const player = {
    id: randomUUID(),
    name,
    token: key || randomUUID(),
    score: 0,
    vote: null,
    seat: room.entries.length ? randomInt(room.entries.length) : 0,
  }
  room.players.push(player)
  return player
}

function nameObject(value, prompt) {
  const object = typeof value === 'string' ? clean(value) : ''
  check(object, 'Type what it is.')
  check(object.length <= 40, 'Keep the name under 40 characters.')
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

// In a crowd every voter gets a different few photos. Seats are spread evenly
// over the shuffled entries, so each photo is seen about equally often.
function ballot(room, me) {
  const { entries, dealt } = room
  if (!dealt || dealt <= crowd) return entries
  return entries.filter(
    (e) => e.playerId !== me.id && (e.n - me.seat + dealt) % dealt < sample
  )
}

function finish(room, now) {
  room.phase = 'results'
  room.deadline = 0
  room.since = now
}

// Called before and after moves so a late request can never beat the timer.
function advance(room, now) {
  const { entries, players } = room
  if (
    room.phase === 'hunt' &&
    (now >= room.deadline + grace || entries.length === players.length)
  ) {
    // Two players would only ever vote for each other, so rarity decides.
    if (players.length < 3 || entries.length < 2) {
      for (const e of entries)
        players.find((p) => p.id === e.playerId).score += e.points
      finish(room, now)
      return
    }
    for (let i = entries.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[entries[i], entries[j]] = [entries[j], entries[i]]
    }
    entries.forEach((e, n) => (e.n = n))
    players.forEach((p, i) => {
      p.seat = Math.floor((i * entries.length) / players.length)
    })
    room.dealt = entries.length
    room.phase = 'vote'
    room.deadline = Math.min(room.deadline + grace, now) + voteSeconds(room) * 1000
  }
  if (
    room.phase === 'vote' &&
    (now >= room.deadline || entries.length < 2 || players.every((p) => p.vote))
  ) {
    for (const e of entries) {
      e.votes = players.filter((p) => p.vote === e.id).length
      e.points = e.votes * 100
      players.find((p) => p.id === e.playerId).score += e.points
    }
    finish(room, now)
  }
}

function removePlayer(room, player, now) {
  room.players = room.players.filter((p) => p !== player)
  room.entries = room.entries.filter((e) => e.playerId !== player.id)
  if (room.players.length === 1 && room.phase !== 'lobby') {
    clearRound(room)
    room.phase = 'end'
    room.since = now
  } else if (room.players.length) {
    for (const p of room.players) {
      if (!room.entries.some((e) => e.id === p.vote)) p.vote = null
    }
    advance(room, now)
  }
}

// Anyone can continue a small game, so a missing host never strands it. A crowd
// waits for its host, or half a minute if the host has gone quiet. Only the host
// can start a crowd over, because that wipes the final scores.
const canNext = (room, me, now) =>
  !isCrowd(room) ||
  me === room.players[0] ||
  (room.phase === 'results' && now - room.since > 30_000)

function snapshot(room, me, now, have) {
  const { players, phase, round, rounds, seconds, entries } = room
  const reveal = phase === 'results' || phase === 'end'
  const finders = new Set(entries.map((e) => e.playerId))
  let listed = players
  if (isCrowd(room)) {
    const top =
      phase === 'lobby'
        ? players.slice(-crowd)
        : [...players].sort((a, b) => b.score - a.score).slice(0, crowd)
    listed = players.filter((p) => p === me || p === players[0] || top.includes(p))
  }
  let shown = []
  if (phase === 'vote') shown = ballot(room, me)
  else if (reveal)
    shown =
      entries.length <= crowd
        ? entries
        : [...entries]
            .sort((a, b) => b.points - a.points)
            .filter((e, i) => i < podium || e.playerId === me.id)
  return {
    code: room.code,
    token: me.token,
    me: me.id,
    host: players[0].id,
    phase,
    round,
    rounds,
    seconds,
    location: room.location,
    solo: room.solo,
    prompt: room.prompt,
    huntId: room.huntId ?? null,
    remaining: Math.max(0, Math.ceil((room.deadline - now) / 1000)),
    total: players.length,
    submits: entries.length,
    votes: players.filter((p) => p.vote).length,
    place: 1 + players.filter((p) => p.score > me.score).length,
    canNext: reveal && canNext(room, me, now),
    crowd: isCrowd(room),
    locked: Boolean(room.locked),
    voteSeconds: voteSeconds(room),
    players: listed.map(({ id, name, score, vote }) => ({
      id,
      name,
      score,
      voted: Boolean(vote),
      submitted: finders.has(id),
    })),
    entries: shown.map((e) => ({
      id: e.id,
      mine: e.playerId === me.id,
      object: e.object,
      photo: have.includes(e.id) ? undefined : e.photo,
      ...(reveal && {
        playerId: e.playerId,
        name: e.name,
        votes: e.votes,
        points: e.points,
      }),
    })),
  }
}

export function play(rooms, data) {
  const now = Date.now()
  const { action, token, photo, target } = data
  const code =
    typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
  const room = action === 'create' ? makeRoom(rooms, data) : rooms.get(code)
  // Outsiders get one answer whether or not a room exists.
  const gone = 'That game is over or you left it.'
  check(
    room,
    action === 'join' ? 'No game with that code. Check it and try again.' : gone,
    404
  )
  advance(room, now)
  let me
  if (action === 'create' || action === 'join') {
    // The client picks its token, so retrying a lost reply rejoins as itself.
    const key = /^[\da-f-]{36}$/.test(data.key) ? data.key : null
    me =
      (key && room.players.find((p) => p.token === key)) ||
      addPlayer(room, data.name, key)
    rooms.set(room.code, room)
  } else {
    me = room.players.find((p) => p.token === token)
    check(me, gone, 404)
    const { players, entries, phase } = room
    if (['start', 'skip', 'lock', 'remove'].includes(action)) {
      check(me === players[0], 'Only the host can do that.', 403)
    }
    switch (action) {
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
        check(
          phase === 'hunt' && !entries.some((e) => e.playerId === me.id),
          'Submissions are closed or you already submitted.',
          409
        )
        check(
          typeof photo === 'string' &&
            photo.length <= maxPhoto &&
            /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(
              photo
            ),
          'Choose a smaller JPEG, PNG or WebP photo.'
        )
        const object = nameObject(data.object, room.prompt)
        entries.push({
          id: randomUUID(),
          playerId: me.id,
          name: me.name,
          object,
          photo,
          votes: null,
          points: rarity(object),
        })
        break
      }
      case 'vote':
        check(
          phase === 'vote' && !me.vote,
          'Voting is closed or you already voted.',
          409
        )
        check(
          ballot(room, me).some(
            (e) => e.id === target && e.playerId !== me.id
          ),
          'Pick someone else’s photo.'
        )
        me.vote = target
        break
      case 'next':
        // A second tap on the same screen changes nothing.
        if (
          !['results', 'end'].includes(phase) ||
          !canNext(room, me, now) ||
          (data.from && data.from !== phase + room.round)
        )
          break
        if (phase === 'end') {
          for (const player of players) player.score = 0
          if (room.solo || players.length > 1) {
            hunt(room, now)
            room.round = 1
          } else {
            room.phase = 'lobby'
            room.round = 0
          }
        } else if (
          room.round === room.rounds ||
          (!room.solo && players.length < 2)
        ) {
          clearRound(room)
          room.phase = 'end'
          room.since = now
        } else {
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
        return { ok: true }
      default:
        check(false, 'Unknown action.')
    }
  }
  room.lastActive = now
  advance(room, now)
  return snapshot(room, me, now, Array.isArray(data.have) ? data.have : [])
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

async function parseBody(req) {
  check(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'Expected JSON.',
    415
  )
  check(
    !(Number(req.headers['content-length']) > maxBody),
    'Photo too large.',
    413
  )
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= maxBody, 'Photo too large.', 413)
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString())
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  check(false, 'Invalid JSON.')
}

export function createServer() {
  const rooms = new Map()
  const cleanup = setInterval(() => {
    for (const [code, room] of rooms) {
      if (Date.now() - room.lastActive >= roomLifetime) rooms.delete(code)
    }
  }, 60_000).unref()
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    try {
      let path = req.url.split('?')[0]
      if (
        path === '/invite-host' &&
        ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
          req.socket.remoteAddress
        )
      ) {
        const addresses = Object.entries(networkInterfaces())
          .filter(
            ([name]) => !/virtual|vethernet|vmware|docker|wsl/i.test(name)
          )
          .flatMap(([, interfaces]) => interfaces)
          .map((info) => info.address)
          .filter((ip) =>
            /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
          )
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(
          JSON.stringify({
            host:
              addresses.find((ip) => ip.startsWith('192.168.')) || addresses[0],
          })
        )
      }
      if (req.method === 'POST' && path === '/api') {
        const state = play(rooms, await parseBody(req))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(state))
      }
      if (path === '/') path = '/index.html'
      const type = mime[extname(path)]
      check(
        ['GET', 'HEAD'].includes(req.method) &&
          type &&
          /^\/(?:[\w-]+\/)*[\w-][\w.-]*$/.test(path),
        'Not found.',
        404
      )
      const file = await readFile(new URL('./public' + path, import.meta.url))
      res.writeHead(200, { 'Content-Type': type })
      res.end(file)
    } catch (err) {
      const status = err.status || (err.code === 'ENOENT' ? 404 : 500)
      if (status === 500) console.error(err)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          error: err.status
            ? err.message
            : status === 404
            ? 'Not found.'
            : 'Server error.',
        })
      )
    }
  })
  server.on('close', () => clearInterval(cleanup))
  return server
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 3177)
  createServer().listen(port, () =>
    console.log(`KrillionIRL is running at http://localhost:${port}`)
  )
}
