const $ = (s) => document.querySelector(s)
const main = $('main')
const dialog = $('dialog')
const choices = { location: 'anywhere', rounds: 3, seconds: 90 }
const places = {
  anywhere: 'Anywhere',
  home: 'Home',
  store: 'Store',
  school: 'School',
}
const tiers = { 10: 'Common', 40: 'Uncommon', 70: 'Rare', 100: 'One of a kind' }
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
  credentials = JSON.parse(sessionStorage.krillionirl || 'null')
let photo,
  objectName = '',
  endsAt = 0,
  polledAt = 0,
  pending = false,
  polling = false,
  epoch = 0,
  lastView,
  messageTimer,
  failures = 0,
  pressedAt = 0
const offline = 'Connection lost. Reconnecting…'
const canShare = navigator.share && matchMedia('(pointer: coarse)').matches
const say = (text) => ($('#live').textContent = text)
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
  sessionStorage.removeItem('krillionirl')
  main.classList.remove('urgent')
  const example = [
    ['Door', 'Common', 10],
    ['Laptop', 'Uncommon', 40],
    ['Pill box', 'Rare', 70],
    ['Locket', 'One of a kind', 100],
  ]
  main.innerHTML = `<section class="hero">
    <div class="pitch"><div class="words"><h1>Most niche object wins.</h1>
    <p>Get a prompt. Photograph something near you that nobody else would pick.</p></div>
    <figure class="frame example"><figcaption>Has a hinge</figcaption><ol>${example
      .map(
        ([name, tier, points]) =>
          `<li data-tier="${points}"><span>${name}</span><span class="tier">${tier}</span><b>${points}</b></li>`
      )
      .join('')}</ol></figure></div>
    <div class="start">${button('create', 'Host a game', 'primary')}${button(
    'join',
    'Join a game'
  )}${button('solo', 'Play solo →', 'plain solo')}</div></section>`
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
        ? `<label>Room code<input name="code" placeholder="ABCDE" maxlength="5" minlength="5" required autocomplete="off" spellcheck="false" value="${escape(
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
          '<details><summary></summary>' +
          group('rounds', 'Rounds', { 1: 1, 3: 3, 5: 5 }) +
          group('seconds', 'Time per round', {
            60: '1 min',
            90: '90 sec',
            120: '2 min',
          }) +
          '</details>'
    }
    <button class="primary">${
      join ? 'Join room' : solo ? 'Start hunt' : 'Create room'
    }</button>
    <small>${
      solo ? 'Rarer objects score more.' : 'Your room can see your photos.'
    } Objects only.</small>
  </form>`
  updateSummary()
}
function updateSummary() {
  const summary = $('summary')
  if (summary)
    summary.innerHTML = `${choices.rounds} round${
      choices.rounds === 1 ? '' : 's'
    } · ${choices.seconds}s <b>Change</b>`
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
            : p.score
        }</b></div>`
    )
    .join('')}</div>`
}
const countText = (s) =>
  `${s.players.filter((p) => p.submitted).length} of ${s.players.length} in`
function render(s) {
  const host = s.me === s.host,
    me = s.players.find((p) => p.id === s.me)
  const count = s.players.filter((p) => p.submitted).length
  const hostName = escape(s.players.find((p) => p.id === s.host).name)
  let heading = `<div class="between"><strong>${s.solo ? 'Solo' : s.code}${
    s.round ? ' · Round ' + s.round + ' / ' + s.rounds : ''
  }</strong>${button('leave', 'Leave', 'plain small')}</div>`
  const wait = '<p class="center hint">Waiting for ' + hostName + ' to start…</p>'
  let body = ''
  if (s.phase === 'lobby') {
    body = `<div class="center"><h3>${s.solo ? 'Solo hunt' : 'Room code'}</h3>${
      s.solo
        ? ''
        : `<div class="code">${s.code}</div><div class="invite">${
            canShare ? button('share', 'Invite friends') : ''
          }${button('copy', 'Copy invite link', 'plain solo')}</div>`
    }</div>
      <p class="center">${places[s.location]} · ${
      s.rounds
    } round${s.rounds === 1 ? '' : 's'} · ${s.seconds}s</p>
      ${scoreboard(s)}
      ${
        s.solo
          ? ''
          : `<small>${
              s.players.length < 3
                ? 'Two players: the rarer your object, the more points.'
                : 'Vote for the most niche object. Each vote is 100 points.'
            }</small>`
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
    body = `<div class="reveal"><h2 class="center">${
      s.solo
        ? `${me.score} of ${s.rounds * 100} points`
        : !best
        ? 'No points this time'
        : winners.length > 1
        ? 'It’s a tie'
        : escape(winners[0].name) + ' wins'
    }</h2>${s.solo ? '' : `<div class="podium">${scoreboard(s)}</div>`}</div>${button(
      'next',
      'Play again',
      'primary'
    )}${button('exit', 'Back home')}`
  } else {
    const timer = `<strong id="clock">${s.remaining}s</strong>`
    const bar = `<progress aria-label="Time left" max="${
      s.phase === 'vote' ? 30 : s.seconds
    }" value="${s.remaining}"></progress>`
    const prompt = `<h3 class="prompt">${escape(s.prompt)}</h3>`
    if (s.phase === 'hunt') {
      heading = heading.replace('</strong>', '</strong>' + timer)
      body = `${bar}${prompt}<p class="goal">Most niche object wins.</p>
        ${
          me.submitted
            ? `<h3 class="center">Locked in</h3>${
                photo ? `<img id="preview" src="${photo}" alt="Your find">` : ''
              }`
            : `<img id="preview" alt="Your find" ${
                photo ? `src="${photo}"` : 'hidden'
              }>
        ${
          photo
            ? `<label>What is it?<input id="object" maxlength="40" autocomplete="off" enterkeyhint="done" value="${escape(
                objectName
              )}"></label>`
            : ''
        }
        ${button(
          'file',
          photo ? 'Change photo' : 'Take or upload photo',
          photo ? '' : 'primary'
        )}
        ${button('submit', 'Submit', 'primary', photo ? '' : 'hidden')}
        <small>Leave things where they are. No photos of people.</small>`
        }
        ${s.solo ? '' : `<p id="count" class="center hint">${countText(s)}</p>`}
        ${host && !count ? button('skip', 'Swap prompt', 'plain swap') : ''}`
    } else {
      const voting = s.phase === 'vote'
      const top = Math.max(1, ...s.entries.map((e) => e.points))
      const best = voting ? [] : s.entries.filter((e) => e.points === top)
      const gallery = `<div class="gallery">${[...s.entries]
        .sort((a, b) =>
          voting ? Number(a.mine) - Number(b.mine) : b.points - a.points
        )
        .map((e) => {
          const object = escape(e.object)
          const win = !s.solo && best.includes(e)
          return `<div class="entry ${win ? 'winner' : ''}">${button(
            'zoom',
            `<img src="${e.photo}" alt="Enlarge photo of ${object}">`,
            'zoom',
            `data-target="${e.id}"`
          )}${
            win
              ? `<span class="award">${best.length > 1 ? 'Tied' : 'Winner'}</span>`
              : voting && e.mine
              ? '<span class="badge">Yours</span>'
              : ''
          }<span class="object">${object}</span>${
            voting
              ? me.voted || e.mine
                ? ''
                : button(
                    'vote',
                    'Vote',
                    'selected',
                    `data-target="${e.id}" aria-label="Vote for ${object}"`
                  )
              : `${
                  s.solo
                    ? ''
                    : `<span class="by">${escape(e.name)}${
                        e.votes === null
                          ? ''
                          : ` · ${e.votes} vote${e.votes === 1 ? '' : 's'}`
                      }</span>`
                }<span class="points">${e.points}</span>${
                  e.votes === null
                    ? `<span class="tier" data-tier="${e.points}">${
                        tiers[e.points]
                      }</span>`
                    : ''
                }`
          }</div>`
        })
        .join('')}</div>`
      body = voting
        ? `<div class="between"><h3>${
            me.voted ? 'Vote locked in' : 'Which is most niche?'
          }</h3>${timer}</div>${bar}${prompt}${gallery}<p class="center hint">${
            s.players.filter((p) => p.voted).length
          } of ${s.players.length} votes in</p>`
        : `<h2 class="reveal">${
            !s.entries.length
              ? 'Time’s up'
              : s.solo
              ? tiers[s.entries[0].points]
              : !best.length
              ? 'No votes'
              : best.length > 1
              ? 'It’s a tie'
              : escape(best[0].name) + ' wins the round'
          }</h2>${prompt}${gallery}${
            s.rounds > 1 && !s.solo ? scoreboard(s) : ''
          }
        ${button(
          'next',
          s.round === s.rounds ? 'Final score' : 'Next round',
          'primary'
        )}`
    }
  }
  // Every update rebuilds the panel, so put keyboard focus back where it was.
  const old = main.contains(document.activeElement)
    ? document.activeElement.dataset
    : null
  main.innerHTML = panel(heading + body)
  if (!old || dialog.open) return
  const next = [...main.querySelectorAll('[data-do]')].find(
    (b) => b.dataset.do === old.do && b.dataset.target === old.target
  )
  const title = main.querySelector('h2, h3')
  if (!next && title) title.tabIndex = -1
  ;(next || title)?.focus({ preventScroll: true })
}
function announce(s) {
  say(
    s.phase === 'lobby'
      ? s.solo
        ? 'Solo hunt'
        : `Room ${s.code}`
      : s.phase === 'hunt'
      ? `Round ${s.round}. ${s.prompt}. ${s.remaining} seconds.`
      : s.phase === 'vote'
      ? 'Vote for the most niche object.'
      : $('main h2').textContent
  )
}
async function request(action, extra = {}) {
  const poll = action === 'state'
  if (pending || (poll && polling)) return
  if (poll) polling = true
  else pending = true
  polledAt = Date.now()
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
    failures = 0
    if ($('#notice').textContent === offline) toast('Back online.')
    if (id !== epoch) return
    // Rebuilding the page mid-tap would swallow the tap. The next poll catches up.
    if (poll && state && !s.error && Date.now() - pressedAt < 500) return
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
    sessionStorage.krillionirl = JSON.stringify(credentials)
    if (state?.huntId !== s.huntId || s.phase !== 'hunt') {
      photo = null
      objectName = ''
    }
    const ends = Date.now() + s.remaining * 1000
    if (state?.phase !== s.phase || state?.huntId !== s.huntId) endsAt = ends
    else endsAt = Math.min(endsAt, ends)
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
    const typing =
      document.activeElement?.id === 'object' &&
      state?.phase === s.phase &&
      state?.huntId === s.huntId &&
      poll
    // Never rebuild the form under someone's keyboard. Update the count only.
    if (typing) {
      if ($('#count')) $('#count').textContent = countText(s)
    } else if (lastView !== key) {
      const moved = state?.phase !== s.phase || state?.huntId !== s.huntId
      if (state?.phase !== s.phase) {
        window.scrollTo(0, 0)
        if ($('#content .full')) dialog.close()
      }
      render(s)
      lastView = key
      if (moved) announce(s)
    }
    state = s
    tick()
    return s
  } catch (err) {
    if (!poll) toast('No connection. Nothing was lost, so try again.')
    else if (++failures > 1 && $('#notice').textContent !== offline) {
      clearTimeout(messageTimer)
      $('#notice').textContent = offline
    }
    console.error(err)
  } finally {
    if (poll) polling = false
    else pending = false
  }
}
// Shows progress on the tapped button and restores it if the request fails.
async function act(b, label, ...args) {
  if (pending) return
  const before = b.innerHTML
  b.textContent = label
  b.setAttribute('aria-busy', 'true')
  const s = await request(...args)
  b.innerHTML = before
  b.removeAttribute('aria-busy')
  return s
}
document.addEventListener('input', (event) => {
  if (event.target.id === 'object') objectName = event.target.value
})
document.addEventListener('keydown', (event) => {
  if (event.target.id === 'object' && event.key === 'Enter')
    $('[data-do=submit]').click()
})
document.addEventListener('pointerdown', () => (pressedAt = Date.now()))
document.addEventListener('click', async (event) => {
  const b = event.target.closest('[data-do]')
  if (!b) return
  const { do: action, key, value, target } = b.dataset
  switch (action) {
    case 'help':
      return modal(`<h3>How to play</h3>
      <p><b>1. Read the prompt.</b> It’s short and open on purpose. Any object that fits counts.</p>
      <p><b>2. Find something niche.</b> Photograph a real object near you and type its name before time runs out. Skip the obvious one.</p>
      <p><b>3. Score.</b> With three or more players, everyone votes for the most niche object, and each vote is worth 100. With one or two, rarity scores it: common 10, uncommon 40, rare 70, one of a kind 100.</p>
      <small>Play on the honor system. Photograph objects only, and only where it’s allowed. Everyone in the room can see your photo.</small>`)
    case 'home':
      return home()
    case 'solo':
    case 'create':
    case 'join':
      return setup(action)
    case 'pick':
      choices[key] = Number(value) || value
      updateSummary()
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
    case 'share':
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
      if (action === 'share') {
        try {
          return await navigator.share({
            title: 'KrillionIRL',
            text: `Join my KrillionIRL game. Room code: ${state.code}`,
            url,
          })
        } catch (err) {
          if (err.name === 'AbortError') return
        }
      }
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
      if (!objectName.trim()) {
        $('#object').focus()
        return toast('Type what it is.')
      }
      return act(b, 'Sending…', action, {
        photo,
        object: objectName,
        huntId: state.huntId,
      })
    case 'vote':
      return act(b, 'Voting…', action, { target })
    case 'next':
      return act(b, 'Loading…', action, { from: state.phase + state.round })
    default:
      return request(action)
  }
})
main.addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target,
    type = form.dataset.type
  const data = Object.fromEntries(new FormData(form))
  const s = await act(form.querySelector('.primary'), 'Loading…', type === 'join' ? 'join' : 'create', {
    ...choices,
    ...data,
    key: (form.dataset.key ??= crypto.randomUUID?.()),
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
    const ratio = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    if (state?.phase !== 'hunt' || state.huntId !== hunt)
      return toast('That prompt is over, so the photo wasn’t used.')
    photo = canvas.toDataURL('image/jpeg', 0.78)
    if (photo.length > 470000) photo = canvas.toDataURL('image/jpeg', 0.52)
    render(state)
  } catch {
    toast('Couldn’t read this image. Try a JPEG or PNG.')
  }
})
const invite = new URLSearchParams(location.search).get('join')
if (invite && invite.toUpperCase() !== credentials?.code) credentials = null
if (credentials) {
  main.innerHTML = panel('Rejoining game…')
  request('state')
} else if (invite) setup('join', invite)
else home()
history.replaceState(null, '', '/')
// The clock runs locally, so the server only hears from us when it matters.
function tick() {
  const clock = $('#clock')
  const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
  main.classList.toggle('urgent', !!clock && left <= 10)
  if (!clock) return
  if (left === 10 && clock.textContent === '11s') say('10 seconds left')
  clock.textContent = left + 's'
  $('progress').value = left
}
function pollDelay() {
  if (!state) return 1200
  const timed = ['hunt', 'vote'].includes(state.phase)
  if (timed && Date.now() >= endsAt) return 900
  if (state.solo) return 20000
  const me = state.players.find((p) => p.id === state.me)
  if (state.phase === 'hunt') return me.submitted ? 1500 : 3000
  return state.phase === 'vote' ? 1500 : 2200
}
setInterval(() => {
  tick()
  if (credentials && !document.hidden && Date.now() - polledAt > pollDelay())
    request('state')
}, 250)
document.addEventListener('visibilitychange', () => {
  if (credentials && !document.hidden) request('state')
})
