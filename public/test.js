// Pretend players, so one person can try a whole game: open krillionirl.com/?test
// and host. app.js loads this only then. They join the room, send made-up
// photos, vote and come along to the next round. They live in this page, so they
// stop when it closes, and the server records nothing from a test room.
const people = ['Maya', 'Leo', 'Priya', 'Sam']
const finds = [
  'Fondue set', 'Left ski', 'Hotel robe', 'Broken printer', 'Ukulele', 'Bread maker', 'Single chopstick',
  'Foot spa', 'Label maker', 'Traffic cone', 'Juicer', 'Trophy from 2009', 'Karaoke microphone', 'Pasta roller',
]
const colors = ['#b6452c', '#2f6b4f', '#d9a520', '#5a4fa3', '#1f6f8b', '#a23b6a']
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const any = (list) => list[Math.floor(Math.random() * list.length)]
const uuid = () =>
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
  )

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

// Large enough to look at, small enough to send without thinking.
function picture(text, size = 600) {
  const canvas = Object.assign(document.createElement('canvas'), { width: size * 0.75, height: size })
  const draw = canvas.getContext('2d')
  draw.fillStyle = any(colors)
  draw.fillRect(0, 0, canvas.width, size)
  draw.fillStyle = '#fff'
  draw.textAlign = 'center'
  draw.font = `700 ${size / 12}px sans-serif`
  text.split(' ').forEach((word, i, all) =>
    draw.fillText(word, canvas.width / 2, size / 2 + (i - (all.length - 1) / 2) * (size / 9))
  )
  return canvas.toDataURL('image/jpeg', 0.7)
}

async function player(name, code, open) {
  const seat = { code, token: uuid() }
  let s = await ask({ action: 'join', code, key: seat.token, name })
  if (!s.ok) return
  const left = [...finds].sort(() => Math.random() - 0.5)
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
      await wait(3000 + Math.random() * 9000)
      const letter = /^Starts with ([A-Z])$/.exec(s.prompt)?.[1]
      const object = letter && s.total < 3 ? letter + 'bject' : left[s.round % left.length]
      await move('submit', { huntId: hunt, object, photo: picture(object) })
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
  return Promise.all(people.map((name, i) => wait(600 * i).then(() => player(name, code, open)).catch(() => {})))
}
