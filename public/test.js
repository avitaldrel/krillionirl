// Pretend players, so one person can try a whole game: host on test.krillionirl.com,
// or open krillionirl.com/?test and host. app.js loads this only then. They join the
// room, send made-up photos, vote and come along to the next round. They live in this
// page, so they stop when it closes, and the server records nothing from a test room.
const people = [['Maya', '🦝'], ['Leo', '🦷'], ['Priya', '🗿'], ['Sam', '🧻']]
// Real photos, all CC0 on Wikimedia Commons: Garden Gnome, Gnome on roof, Day 60
// Just ducky, Doll Museum of London, Museo Universitario de Historia Natural 02,
// Taxidermy Bat-eared Fox NML-VZ 1980.877, Taxidermy Spotted Hyena NML-VZ
// 1990.102.15, Moscow lost and found disco ball 08, Toaster MET 97179, Terracotta
// doll MET DP122064, 1946 Smith Corona Typewriter opened, Betel nut cutter.
const finds = [
  ['gnome', 'Garden gnome'], ['roof', 'Roof gnome'], ['duck', 'Bath duck'], ['doll', 'Grandma’s doll'],
  ['bear', 'Stuffed bear'], ['fox', 'Stuffed fox'], ['hyena', 'Stuffed hyena'], ['disco', 'Broken disco ball'],
  ['toaster', 'Old toaster'], ['clay', 'Clay doll'], ['typewriter', 'Typewriter'], ['nutcracker', 'Nutcracker'],
]
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const any = (list) => list[Math.floor(Math.random() * list.length)]
const uuid = () =>
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
  )

// The same seats after a reload. New ones would leave four dead players behind.
function keysFor(code) {
  const name = 'pretend-' + code
  const fresh = people.map(uuid)
  try {
    const kept = JSON.parse(sessionStorage.getItem(name))
    if (kept?.length === people.length) return kept
    sessionStorage.setItem(name, JSON.stringify(fresh))
  } catch {}
  return fresh
}

async function ask(body) {
  try {
    const response = await fetch('/api?room=' + body.code, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { ok: response.ok, status: response.status, ...(await response.json()) }
  } catch {
    return { ok: false, status: 0 }
  }
}

const picture = async (file) => {
  const blob = await (await fetch(`/test/${file}.jpg`)).blob()
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result)
    reader.onerror = fail
    reader.readAsDataURL(blob)
  })
}

// `deck` is shared and `place` is this player's turn to draw, so no two photos in a
// round are the same.
async function player([name, emoji], token, code, open, deck, place) {
  const seat = { code, token }
  let s = await ask({ action: 'join', code, key: seat.token, name, avatar: 'emoji:' + emoji })
  if (!s.ok) return
  let hunt = ''
  let vote = ''
  let order = Date.now()
  const move = (action, more) => ask({ action, ...seat, order: ++order, ...more })
  while (open()) {
    await wait(2000 + Math.random() * 1000)
    s = await ask({ action: 'state', ...seat })
    if (s.status === 403 || s.status === 404) return
    if (!s.ok) continue
    if (s.phase === 'hunt' && s.canHunt && hunt !== s.huntId) {
      hunt = s.huntId
      await wait(Math.max(0, s.remaining - s.seconds) * 1000 + 3000 + Math.random() * 9000)
      const [file, object] = deck[(s.round * people.length + place) % deck.length]
      const photo = await picture(file).catch(() => null)
      if (photo) await move('submit', { huntId: hunt, object, photo })
      else hunt = ''
    } else if (s.phase === 'vote' && s.canVote) {
      const turn = s.huntId + s.tiebreak
      if (vote === turn) continue
      vote = turn
      await wait(2000 + Math.random() * 5000)
      const others = s.entries.filter((e) => !e.mine)
      if (others.length) await move('vote', { target: any(others).id })
    }
  }
}

// `open` says whether this page is still in that room.
export function fill(code, open = () => true) {
  const deck = [...finds].sort(() => Math.random() - 0.5)
  const keys = keysFor(code)
  return Promise.all(people.map((who, i) => wait(600 * i).then(() => player(who, keys[i], code, open, deck, i)).catch(() => {})))
}
