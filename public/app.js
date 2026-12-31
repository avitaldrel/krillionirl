const $ = (s) => document.querySelector(s)
const main = $('main')
const dialog = $('dialog')
const choices = { location: 'anywhere', mode: 'funny', rounds: 3, seconds: 90 }
const places = {
  anywhere: 'Anywhere',
  home: 'Home',
  store: 'Store',
  school: 'School',
}
const modes = { funny: 'Funny', letter: 'Letters', mixed: 'Mixed' }
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const button = (action, label, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-do="${action}" ${attrs}>${label}</button>`
const panel = (html) => `<section class="panel stack">${html}</section>`
let state,
  credentials = JSON.parse(sessionStorage.finders || 'null')
let photo,
  pending = false,
  polling = false,
  epoch = 0,
  lastView,
  messageTimer
function toast(text) {
  $('#notice').textContent = text
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => ($('#notice').textContent = ''), 4200)
}
function modal(html) {
  $('#content').innerHTML = html
  dialog.showModal()
}
function home() {
  state = credentials = photo = lastView = null
  sessionStorage.removeItem('finders')
  main.innerHTML = `<section class="hero">
    <div><span class="tag">Photo scavenger hunt</span>
    <h1>Find it.<br> <span>Snap it.</span></h1>
    <p>Get a ridiculous prompt. Find something nearby. Take the photo that makes everyone laugh.</p>
    <div class="row">${button('create', 'Host a game', 'primary')}${button(
    'join',
    'Join a game'
  )}</div>
    ${button('solo', 'Play solo →', 'plain solo')}</div>
    <img class="art" src="/hunt.svg" alt="A snapshot of a rubber duck in sunglasses"></section>`
}
function group(key, label, values) {
  return `<fieldset class="${
    key === 'location' ? 'locations' : ''
  }"><legend>${label}</legend><div class="row">${Object.entries(values)
    .map(([v, title]) => {
      const active = String(choices[key]) === v
      return button(
        'pick',
        title,
        active ? 'selected' : '',
        `data-key="${key}" data-value="${v}" aria-pressed="${active}"`
      )
    })
    .join('')}</div></fieldset>`
}
function setup(type, code = '') {
  const join = type === 'join',
    solo = type === 'solo'
  main.innerHTML = `<form class="panel stack" data-type="${type}">
    <div>${button('home', '← Back', 'plain')}</div>
    <h2>${join ? 'Join a game' : solo ? 'Solo hunt' : 'Host a game'}</h2>
    ${
      join
        ? `<label>Room code<input name="code" placeholder="ABCD" maxlength="4" minlength="4" required value="${escape(
            code
          )}" style="text-transform:uppercase" autocapitalize="characters"></label>`
        : ''
    }
    ${
      solo
        ? ''
        : `<label>Your nickname<input name="name" placeholder="Nickname" maxlength="20" required autocomplete="nickname"></label>`
    }
    ${
      join
        ? ''
        : group('location', 'Where are you?', places) +
          group('mode', 'Prompt style', modes) +
          group('rounds', 'Rounds', { 1: 1, 3: 3, 5: 5 }) +
          group('seconds', 'Time per round', {
            60: '1 min',
            90: '90 sec',
            120: '2 min',
          })
    }
    <button class="primary">${
      join ? 'Join room' : solo ? 'Start hunt' : 'Create room'
    }</button>
    <small>${
      solo
        ? 'Earn a point for every photo you submit in time.'
        : 'Use a nickname. Your photos will be visible to everyone in your room.'
    } Photograph objects only and respect local rules.</small>
  </form>`
}
function scoreboard(s) {
  return `<div>${[...s.players]
    .sort((a, b) => b.score - a.score)
    .map(
      (p) =>
        `<div class="between player"><span>${escape(p.name)}${
          p.id === s.me ? ' (you)' : ''
        }</span><b>${
          s.phase === 'lobby'
            ? p.id === s.host
              ? 'Host'
              : 'Ready'
            : p.score + ' pt' + (p.score === 1 ? '' : 's')
        }</b></div>`
    )
    .join('')}</div>`
}
function render(s) {
  const host = s.me === s.host,
    me = s.players.find((p) => p.id === s.me)
  const count = s.players.filter((p) => p.submitted).length
  const heading = `<div class="between"><strong>${s.solo ? 'Solo' : s.code}${
    s.round ? ' · Round ' + s.round + ' / ' + s.rounds : ''
  }</strong>${button('leave', 'Leave', 'plain small')}</div>`
  const wait = '<p class="center">Waiting for the host…</p>'
  let body = ''
  if (s.phase === 'lobby') {
    body = `<div class="center"><h3>${s.solo ? 'Solo hunt' : 'Room code'}</h3>${
      s.solo
        ? ''
        : `<div class="code">${s.code}</div>${button(
            'copy',
            'Copy invite link',
            'plain solo'
          )}`
    }</div>
      <p class="center">${places[s.location]} · ${modes[s.mode]} · ${
      s.rounds
    } round${s.rounds === 1 ? '' : 's'} · ${s.seconds}s</p>
      ${scoreboard(s)}
      ${
        s.solo
          ? ''
          : '<small>2 players race for the first photo. With 3–8 players, vote for the best find.</small>'
      }
      ${
        host
          ? button(
              'start',
              !s.solo && s.players.length < 2
                ? 'Waiting for friends…'
                : 'Start hunt',
              'primary',
              !s.solo && s.players.length < 2 ? 'disabled' : ''
            )
          : wait
      }`
  } else if (s.phase === 'end') {
    const best = Math.max(...s.players.map((p) => p.score))
    const winners = s.players.filter((p) => p.score === best)
    body = `<h2 class="center">${
      s.solo
        ? `${me.score} of ${s.rounds} found!`
        : winners.length > 1
        ? 'It’s a tie!'
        : escape(winners[0].name) + ' wins!'
    }</h2>
    ${scoreboard(s)}${
      host ? button('next', 'Play again', 'primary') : wait
    }${button('exit', 'Back home')}`
  } else {
    const timer = `<strong id="clock">${s.remaining}s</strong>`
    const prompt = `<h3 class="prompt">${escape(s.prompt)}</h3>`
    if (s.phase === 'hunt') {
      body = `<div class="between">${
        s.speed
          ? 'First photo wins'
          : s.solo
          ? 'Beat the clock'
          : 'Find your best answer'
      }${timer}</div>${prompt}
        ${
          me.submitted
            ? '<h3>Photo locked in!</h3>'
            : `
        <img id="preview" alt="Your find" ${
          photo ? `src="${photo}"` : 'hidden'
        }>
        ${button(
          'file',
          photo ? 'Change photo' : 'Snap or upload a photo',
          photo ? '' : 'primary'
        )}
        ${button('submit', 'Submit photo', 'primary', photo ? '' : 'hidden')}
        <small>Objects only. Walk safely and leave things where you found them.</small>`
        }
        ${
          !s.solo
            ? `<p class="center">${count} of ${s.players.length} photos in</p>`
            : ''
        }
        ${host && !count ? button('skip', 'Swap prompt', 'plain') : ''}`
    } else {
      const voting = s.phase === 'vote'
      const gallery = `<div class="gallery">${s.entries
        .map((e, i) => {
          const img = button(
            'zoom',
            `<img src="${e.photo}" alt="Enlarge find ${i + 1}">`,
            'zoom',
            `data-target="${e.id}"`
          )
          if (voting && !me.voted && !e.mine)
            return `<div class="entry">${img}${button(
              'vote',
              'Vote',
              'selected',
              `data-target="${e.id}"`
            )}</div>`
          return `<div class="entry">${img}${
            voting
              ? e.mine
                ? 'Yours'
                : ''
              : escape(e.name) +
                (s.speed || s.entries.length === 1
                  ? i === 0
                    ? ' +1'
                    : ''
                  : ` · ${e.votes} vote${e.votes === 1 ? '' : 's'}`)
          }</div>`
        })
        .join('')}</div>`
      body = voting
        ? `<div class="between"><h3>${
            me.voted ? 'Vote locked in!' : 'Vote for the best'
          }</h3>${timer}</div>${prompt}${gallery}<p>${
            s.players.filter((p) => p.voted).length
          } of ${s.players.length} votes in</p>`
        : `<h2>${
            !s.entries.length
              ? 'Time’s up!'
              : s.solo
              ? 'Found it!'
              : s.speed
              ? 'Fastest find!'
              : 'The reveal'
          }</h2>${prompt}${gallery}${scoreboard(s)}
        ${
          host
            ? button(
                'next',
                s.round === s.rounds ? 'Final scores' : 'Next round',
                'primary'
              )
            : wait
        }`
    }
  }
  main.innerHTML = panel(heading + body)
}
async function request(action, extra = {}) {
  const poll = action === 'state'
  if (pending || (poll && polling)) return
  if (poll) polling = true
  else pending = true
  const id = ++epoch
  try {
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        ...credentials,
        ...extra,
        knownRound: state?.entries.length ? state.round : undefined,
      }),
      signal: AbortSignal.timeout(12000),
    })
    const s = await response.json()
    if (id !== epoch) return
    if (s.error) {
      if (
        credentials &&
        (response.status === 404 || (poll && response.status === 403))
      )
        home()
      toast(s.error)
      return
    }
    if (action === 'leave') {
      home()
      return
    }
    credentials = { code: s.code, token: s.token }
    sessionStorage.finders = JSON.stringify(credentials)
    if (state?.huntId !== s.huntId || s.phase !== 'hunt') photo = null
    const key = JSON.stringify({
      ...s,
      remaining: 0,
      entries: s.entries.map(({ photo, ...rest }) => rest),
    })
    for (const e of s.entries)
      e.photo ??= state?.entries.find((old) => old.id === e.id)?.photo
    if (s.entries.some((e) => !e.photo)) {
      state = null
      lastView = null
      return
    }
    if (lastView !== key) {
      if (state?.phase !== s.phase) {
        window.scrollTo(0, 0)
        if ($('#content .full')) dialog.close()
      }
      render(s)
      lastView = key
    } else if ($('#clock')) $('#clock').textContent = s.remaining + 's'
    state = s
    return s
  } catch (err) {
    if (id === epoch) toast('Connection interrupted. Please try again.')
    console.error(err)
  } finally {
    if (poll) polling = false
    else pending = false
  }
}
document.addEventListener('click', async (event) => {
  const b = event.target.closest('[data-do]')
  if (!b) return
  const { do: action, key, value, target } = b.dataset
  switch (action) {
    case 'help':
      return modal(`<h3>How to play</h3>
      <p><b>1. Pick a setting.</b> Play solo or invite up to seven friends with a room code. Pick Anywhere if you’re in different places.</p>
      <p><b>2. Hunt.</b> Find an object that fits the joke or starts with the letter. Snap it and submit before time runs out.</p>
      <p><b>3. Score.</b> Solo? Get a point per find. In a pair, the first photo earns a point. With three or more, tap someone else’s photo to vote. Each vote earns a point. A lone submission wins one point.</p>
      <small>Play on the honor system. Only take pictures of objects where photography is allowed. Everyone in the room can see your photo.</small>`)
    case 'home':
      return home()
    case 'solo':
    case 'create':
    case 'join':
      return setup(action)
    case 'pick':
      choices[key] = Number(value) || value
      for (const option of b.parentNode.children) {
        option.classList.toggle('selected', option === b)
        option.setAttribute('aria-pressed', option === b)
      }
      return
    case 'file':
      $('#file').value = ''
      $('#file').dataset.hunt = state.huntId
      return $('#file').click()
    case 'leave':
      return modal(
        `<h3>Leave this game?</h3><p>Your place and current photo will be removed.</p><div class="row">${button(
          'stay',
          'Stay'
        )}${button('exit', 'Leave game', 'primary')}</div>`
      )
    case 'stay':
      return dialog.close()
    case 'exit':
      dialog.close()
      return request('leave')
    case 'zoom': {
      const entry = state.entries.find((e) => e.id === target)
      return modal(`<img class="full" alt="Full photo" src="${entry.photo}">`)
    }
    case 'copy': {
      const link = new URL('/?join=' + state.code, location.origin)
      if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
        try {
          const { host } = await (await fetch('/invite-host')).json()
          if (!host) throw Error()
          link.hostname = host
        } catch {
          return toast('No local network found. Connect to Wi-Fi first.')
        }
      }
      const url = link.href
      try {
        await navigator.clipboard.writeText(url)
        toast('Link copied!')
      } catch {
        modal(
          `<label>Invite link<input readonly value="${escape(url)}"></label>`
        )
        $('dialog input').select()
      }
      return
    }
    case 'submit':
      return request(action, { photo, huntId: state.huntId })
    case 'vote':
      return request(action, { target })
    default:
      return request(action)
  }
})
main.addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target,
    type = form.dataset.type
  const data = Object.fromEntries(new FormData(form))
  const s = await request(type === 'join' ? 'join' : 'create', {
    ...choices,
    ...data,
    solo: type === 'solo',
  })
  if (s?.solo) await request('start')
})
$('#file').addEventListener('change', async (event) => {
  if (event.target.id !== 'file') return
  const file = event.target.files[0],
    hunt = event.target.dataset.hunt
  if (!file) return
  try {
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    if (state?.phase !== 'hunt' || state.huntId !== hunt) return
    photo = canvas.toDataURL('image/jpeg', 0.8)
    render(state)
  } catch {
    toast('Couldn’t read this image. Try a JPEG or PNG.')
  }
})
const invite = new URLSearchParams(location.search).get('join')
if (credentials) {
  main.innerHTML = panel('Rejoining game…')
  request('state')
} else if (invite) setup('join', invite)
else home()
history.replaceState(null, '', '/')
setInterval(() => {
  if (credentials && !document.hidden) request('state')
}, 1100)
document.addEventListener('visibilitychange', () => {
  if (credentials && !document.hidden) request('state')
})
