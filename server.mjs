import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { pickPrompt } from './prompts.mjs'

const maxPhoto = 1_500_000
const maxBody = maxPhoto + 2048
const roomLifetime = 60 * 60 * 1000
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

function makeRoom(rooms, data) {
  check(rooms.size < 32, 'All rooms are busy. Try again later.', 503)
  const { location = 'anywhere', mode = 'mixed', solo = false } = data
  const rounds = Number(data.rounds ?? 3)
  const seconds = Number(data.seconds ?? 90)
  check(
    ['home', 'store', 'school', 'anywhere'].includes(location) &&
      ['funny', 'letter', 'mixed'].includes(mode) &&
      [1, 3, 5].includes(rounds) &&
      [60, 90, 120].includes(seconds) &&
      typeof solo === 'boolean',
    'Invalid game settings.'
  )
  let code
  do {
    code = Array.from(
      { length: 4 },
      () => alphabet[randomInt(alphabet.length)]
    ).join('')
  } while (rooms.has(code))
  return {
    code,
    location,
    mode,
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

function addPlayer(room, name) {
  check(
    room.phase === 'lobby' && (!room.solo || !room.players.length),
    'This room is already playing or private.',
    409
  )
  check(room.players.length < 8, 'Room is full.', 409)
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
    token: randomUUID(),
    score: 0,
    vote: null,
  }
  room.players.push(player)
  return player
}

function clearRound(room) {
  room.huntId = null
  room.entries = []
  for (const p of room.players) p.vote = null
  room.deadline = 0
  room.prompt = ''
}

function hunt(room, now) {
  const prompt = pickPrompt(room.location, room.mode, room.used)
  clearRound(room)
  room.huntId = randomUUID()
  room.prompt = prompt
  room.used.push(prompt)
  if (room.used.length > 100) room.used.shift()
  room.phase = 'hunt'
  room.deadline = now + room.seconds * 1000
  room.speed = !room.solo && room.players.length === 2
}

// Called before and after moves so a late request can never beat the timer.
function advance(room, now) {
  const { entries, players } = room
  if (
    room.phase === 'hunt' &&
    (now >= room.deadline || entries.length === players.length)
  ) {
    if (room.speed || entries.length < 2) {
      if (entries.length)
        players.find((p) => p.id === entries[0].playerId).score++
      room.phase = 'results'
      room.deadline = 0
      return
    }
    for (let i = entries.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[entries[i], entries[j]] = [entries[j], entries[i]]
    }
    room.phase = 'vote'
    room.deadline = Math.min(room.deadline, now) + 30_000
  }
  if (
    room.phase === 'vote' &&
    (now >= room.deadline || entries.length < 2 || players.every((p) => p.vote))
  ) {
    for (const e of entries) {
      e.votes = players.filter((p) => p.vote === e.id).length
      players.find((p) => p.id === e.playerId).score += e.votes
    }
    room.phase = 'results'
    room.deadline = 0
  }
}

function snapshot(room, me, now, knownRound) {
  const {
    code,
    players,
    phase,
    round,
    rounds,
    seconds,
    location,
    mode,
    solo,
    prompt,
    entries,
  } = room
  const reveal = phase === 'results' || phase === 'end'
  return {
    code,
    token: me.token,
    me: me.id,
    host: players[0].id,
    phase,
    round,
    rounds,
    seconds,
    location,
    mode,
    solo,
    prompt,
    huntId: room.huntId ?? null,
    speed: room.speed ?? false,
    remaining: Math.max(0, Math.ceil((room.deadline - now) / 1000)),
    players: players.map(({ id, name, score, vote }) => ({
      id,
      name,
      score,
      voted: Boolean(vote),
      submitted: entries.some((e) => e.playerId === id),
    })),
    entries:
      reveal || phase === 'vote'
        ? entries.map((e) => ({
            id: e.id,
            mine: e.playerId === me.id,
            photo: knownRound === round ? undefined : e.photo,
            ...(reveal && {
              playerId: e.playerId,
              name: e.name,
              votes: e.votes,
            }),
          }))
        : [],
  }
}

export function play(rooms, data) {
  const now = Date.now()
  const { action, token, photo, target } = data
  const code =
    typeof data.code === 'string' ? data.code.trim().toUpperCase() : ''
  const room = action === 'create' ? makeRoom(rooms, data) : rooms.get(code)
  check(room, 'Room not found. Check the code or start a new game.', 404)
  advance(room, now)
  let me
  if (action === 'create' || action === 'join') {
    me = addPlayer(room, data.name)
    rooms.set(room.code, room)
  } else {
    me = room.players.find((p) => p.token === token)
    check(me, 'You are no longer in this room.', 403)
    const { players, entries, phase } = room
    if (['start', 'next', 'skip'].includes(action)) {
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
      case 'submit':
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
        entries.push({
          id: randomUUID(),
          playerId: me.id,
          name: me.name,
          photo,
          votes: 0,
        })
        break
      case 'vote':
        check(
          phase === 'vote' && !me.vote,
          'Voting is closed or you already voted.',
          409
        )
        check(
          entries.some((e) => e.id === target && e.playerId !== me.id),
          'Pick someone else’s photo.'
        )
        me.vote = target
        break
      case 'next':
        check(
          phase === 'results' || phase === 'end',
          'This round is still running.',
          409
        )
        if (phase === 'end') {
          clearRound(room)
          room.phase = 'lobby'
          room.round = 0
          room.speed = false
          for (const player of players) player.score = 0
        } else if (
          room.round === room.rounds ||
          (!room.solo && players.length < 2)
        ) {
          room.phase = 'end'
          clearRound(room)
        } else {
          hunt(room, now)
          room.round++
        }
        break
      case 'leave':
        room.players = players.filter((p) => p !== me)
        room.entries = entries.filter((e) => e.playerId !== me.id)
        if (!room.players.length) rooms.delete(code)
        else if (room.players.length === 1 && phase !== 'lobby') {
          clearRound(room)
          room.phase = 'end'
        } else {
          for (const p of room.players) {
            if (!room.entries.some((e) => e.id === p.vote)) p.vote = null
          }
          advance(room, now)
        }
        return { ok: true }
      default:
        check(false, 'Unknown action.')
    }
  }
  room.lastActive = now
  advance(room, now)
  return snapshot(room, me, now, data.knownRound)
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
    console.log(`Finders is running at http://localhost:${port}`)
  )
}
