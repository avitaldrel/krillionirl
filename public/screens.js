// Every screen as plain HTML. Nothing here keeps state or touches the page.

// app.js fills this in once the drawings load, so a slow file never blocks a game.
export const art = { creature: null }

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const escape = (value) => String(value).replace(/[&<>"]/g, (c) => entities[c])

const judges = { mix: 'Mix', niche: 'Niche', funny: 'Funny', weird: 'Weird' }
const wins = { niche: 'Most niche', funny: 'Funniest', weird: 'Weirdest' }
const tiers = { 10: 'Common', 40: 'Uncommon', 70: 'Rare', 100: 'One of a kind' }

const svg = (d, size = 24) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const icons = {
  qr: svg(
    '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3M21 14v7h-7"/>',
    20
  ),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11"/>'),
  muted: svg('<path d="M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5"/>'),
  camera: svg('<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>', 44),
  down: svg('<path d="M12 5v14M5.500 12.500 12 19l6.500-6.500"/>', 20),
  check: svg('<path d="m5 13 4.500 4.500L19 7"/>', 18),
}

export const button = (action, label, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-do="${action}" ${attrs}>${label}</button>`
// A photo sent at the last second may have no name.
const objectOf = (e) => (e.object ? escape(e.object) : '<span class="unnamed">No name given</span>')
const altOf = (e) => escape(e.object || 'an unnamed object')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const list = (names) =>
  names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
// Big lettering that app.js shrinks until it fits its box.
const fit = (tag, cls, text, height, attrs = '') =>
  `<${tag} class="display ${cls}" data-fit="${height}" ${attrs}>${escape(text)}</${tag}>`

export function face(p, cls = '') {
  const kind = /^creature:(\d+)$/.exec(p.avatar ?? '')
  const inside = kind && art.creature
    ? art.creature(Number(kind[1]))
    : p.avatar && !kind
    ? `<img src="${escape(p.avatar)}" alt="">`
    : escape([...(p.name || '?')][0].toUpperCase())
  return `<span class="face ${cls}" aria-hidden="true">${inside}</span>`
}

const isHost = (s) => s.me === s.host
const byId = (s, id) => s.players.find((p) => p.id === id)
const hostName = (s) => escape(byId(s, s.host)?.name ?? 'the host')
const waitFor = (s, what) => `<p class="wait">Waiting for <b>${hostName(s)}</b> to ${what}</p>`
const byScore = (s) => [...s.players].sort((a, b) => b.score - a.score)
const question = (s) => (s.solo || s.total < 3 ? 'Rarest' : wins[s.judge] ?? wins.niche)
// A tie adds its own tag and never hides what wins.
const judgeTag = (s, tie = '') =>
  `${tie ? `<span class="judge tie">${tie}</span>` : ''}<span class="judge">${question(s)} wins</span>`
const dock = (html, cls = '') => (html ? `<div class="dock ${cls}">${html}</div>` : '')
// The last round has no leaderboard: the host reveals the champion instead.
export const hasBoard = (s) => s.phase === 'results' && !s.solo && s.round < s.rounds

/* Before a game */

export function header(s, muted) {
  const sound = button(
    'sound',
    muted ? icons.muted : icons.sound,
    'icon',
    `aria-label="Sound" aria-pressed="${!muted}"`
  )
  if (!s)
    return `<div class="brand"><img src="/icon.svg" alt="" width="30" height="30">KrillionIRL</div>
      <nav>${sound}${button('help', 'How to play', 'plain')}</nav>`
  return `${
    s.solo
      ? '<strong class="room">Solo</strong>'
      : button('room', `${icons.qr}<b>${s.code}</b>`, 'room', `aria-label="Room ${s.code}. QR code and your picture"`)
  }<nav>${button('help', '?', 'icon', 'aria-label="How to play"')}${sound}${button('leave', 'Leave', 'plain')}</nav>`
}

export function home(saved) {
  const example = [
    ['Door', 0],
    ['Laptop', 100],
    ['Toilet seat', 200],
    ['Waffle iron', 500],
  ]
  return `<section class="home">
    <div class="pitch"><h1 class="display">The strangest thing in the room wins</h1>
      <p>Get a prompt. Photograph a real object near you. Everyone votes.</p></div>
    <figure class="drop"><figcaption><span>The prompt</span><b class="display">Has a hinge</b></figcaption>
      <ol>${example.map(([name, m]) => `<li><span>${name}</span><b>${m} m</b></li>`).join('')}</ol></figure>
    <div class="start">${
      saved.code && Date.now() - saved.at < 3600_000
        ? button('return', `Return to game ${escape(saved.code)}`, 'primary') +
          button('create', 'Host a game')
        : button('create', 'Host a game', 'primary')
    }${button('join', 'Join a game')}${<div class="row">${button('solo', 'Play solo', 'plain')}${button('settings', 'Settings', 'plain')}</div></div>
  </section>`
}

function options(choices, key, label, values) {
  return `<fieldset><legend>${label}</legend><div class="segments">${Object.entries(values)
    .map(([value, title]) =>
      button('pick', title, '', `data-key="${key}" data-value="${value}" aria-pressed="${String(choices[key]) === value}"`)
    )
    .join('')}</div></fieldset>`
}

export function faces(avatar) {
  const selfie = /^data:/.test(avatar ?? '')
  return `<h3 class="display">Your picture</h3><div class="faces" role="group" aria-label="Your picture">${Array.from({ length: 12 }, (_, n) =>
    button(
      'avatar',
      face({ avatar: 'creature:' + n }),
      'bare',
      `data-value="creature:${n}" aria-label="Creature ${n + 1}" aria-pressed="${avatar === 'creature:' + n}"`
    )
  ).join('')}</div>${button(
    'selfie',
    selfie ? `${face({ avatar })}Retake selfie` : 'Use a selfie instead',
    'selfie'
  )}`
}

const back = button('home', '←', 'icon', 'aria-label="Back"')
const problem = (text) => `<p class="problem" role="alert">${text ? escape(text) : ''}</p>`
// The error comes first, so the keyboard can't cover it while the field is in view.
const field = (error, label) => `<div class="field">${problem(error)}${label}</div>`
const nickname = (name, error) =>
  field(error, `<label>Your nickname<input name="name" maxlength="20" autocomplete="nickname" autocapitalize="words" enterkeyhint="go" value="${escape(name)}"></label>`)

// One field and one button at a time. The picture comes later, in the lobby.
export function join({ code, name, error }) {
  return `<form class="panel join" data-type="${code ? 'join' : 'code'}" novalidate>
    <div class="title">${back}<h2 class="display">${code ? `Join ${escape(code)}` : 'Join a game'}</h2></div>
    ${
      code
        ? nickname(name, error)
        : field(error, '<label>Code on the host’s screen<input name="code" maxlength="4" inputmode="numeric" autocomplete="off" enterkeyhint="go" placeholder="000"></label>')
    }
    <button class="primary">${code ? 'Join' : 'Next'}</button>
  </form>`
}

// Shown until the room answers. It never gives up on its own.
export function entering({ code, slow, dead, error }) {
  return `<section class="panel entering"><p class="label">${code ? 'Joining' : 'Opening your room'}</p>
    ${code ? `<div class="code display">${escape(code)}</div>` : ''}
    <div class="ping" aria-hidden="true"></div>
    <h2 class="display">${error ? 'Hold on' : dead ? 'No answer yet' : slow ? 'Reconnecting' : 'Going down'}</h2>
    <p>${error ? `${escape(error)} This page keeps trying for you.` : dead ? `The game can’t be reached right now. ${code ? 'Your place is saved, and this page keeps trying.' : 'This page keeps trying, so leave it open.'}` : slow ? 'The connection is slow. Your place is saved and this page keeps trying, so leave it open.' : ''}</p>
    ${slow || error ? button('home', code ? 'Use a different code' : 'Cancel', 'plain') : ''}</section>`
}

function ownPrompts({ prompts = '', promptError }) {
  return `<details class="own"><summary>Add your own prompts</summary>
    ${field(promptError, `<label>One per line<textarea name="prompts" rows="4" placeholder="Smells like a grandparent" aria-describedby="own-hint">${escape(prompts)}</textarea></label>`)}
    <p class="hint" id="own-hint">Yours come first, then the normal ones.</p></details>`
}

export function setup({ type, choices, name, error, ...own }) {
  const solo = type === 'solo'
  return `<form class="panel setup" data-type="${type}" novalidate>
    <div class="title">${back}<h2 class="display">${solo ? 'Solo hunt' : 'Host a game'}</h2></div>
    ${solo ? problem(error) : nickname(name, error)}
    ${options(choices, 'rounds', 'Rounds', { 1: '1', 3: '3', 5: '5' })}
    ${options(choices, 'seconds', 'Time to find it', { 60: '60 s', 90: '90 s', 120: '2 min', 180: '3 min' })}
    ${solo ? '' : options(choices, 'judge', 'What wins the vote?', judges)}
    ${ownPrompts(own)}
    ${dock(`<button class="primary">${solo ? 'Start hunt' : 'Create room'}</button>`)}
  </form>`
}

/* How to play: one worked example instead of an explanation */

const door = '<path d="M6 21V3h12v18M4 21h16M14.500 12v.500"/>'
const waffle = '<circle cx="10" cy="12" r="8"/><path d="M18 12h5M7 4.800v14.400M13 4.800v14.400M2.800 9h14.400M2.800 15h14.400"/>'

export function howTo(s) {
  // More people may still walk in, so a lobby always explains voting.
  const pair = s && !s.solo && s.phase === 'lobby' && s.total < 3
  const rarity = s && !pair && (s.solo || s.total < 3)
  const fixed = s && wins[s.judgeMode]
  return `<ol class="how">
    <li><div class="shot card"><b class="display">Has a hinge</b></div>
      <p><b>Get a prompt</b></p></li>
    <li><div class="shot finder">${svg(waffle, 58)}</div>
      <p><b>Photograph a real object that fits, then name it</b>“Waffle iron.” Nobody else will have one.</p></li>
    <li><div class="shot sink"><span>${svg(door, 26)}<i>${rarity ? '10 m' : '0'}</i></span><span>${svg(waffle, 30)}<i>${
      rarity ? '100 m' : '300 m'
    }</i></span></div>
      <p>${
        rarity
          ? '<b>Rarer sinks deeper</b>A door is 10&nbsp;m. A waffle iron is 100. Deepest wins.'
          : `<b>Vote for the ${fixed ? fixed.toLowerCase() : 'most niche, funniest or weirdest'}</b>${
              fixed ? '' : 'It changes each round. '
            }Each vote sinks you 100&nbsp;m. Deepest wins.`
      }</p></li>
  </ol>${pair ? '<p class="hint">With only two players, the rarest object wins instead.</p>' : ''}`
}

export const help = (s) => `<h3 class="display">How to play</h3>${howTo(s)}
  ${s ? '' : '<p>With one or two players, the rarest object wins instead.</p>'}
  <p>Photograph objects, not people, and only where it’s allowed. Everyone in the room sees your photo.</p>${s ? button('settings', 'Settings') : ''}`

/* Settings */

const toggle = (key, title, line, on, off = false) =>
  `<button type="button" role="switch" class="switch" data-do="toggle" data-key="${key}" aria-checked="${on}" ${off ? 'disabled' : ''}><span><b>${title}</b>${line}</span><i></i></button>`

export const settings = ({ on, muted, vibrates, private: hidden }) => `<h3 class="display">Settings</h3>
  <div class="switches">${
    toggle('effects', 'Sound effects', muted ? 'All sound is muted. Turn this on to hear it again.' : 'Taps, the clock and the big moments.', on('effects')) +
    toggle('music', 'Music', 'A quiet loop on the host’s phone only.', on('music')) +
    toggle('vibration', 'Vibration', vibrates ? 'Short buzzes for photos and the timer.' : 'This browser can’t make a phone buzz.', vibrates && on('vibration'), !vibrates) +
    toggle('stats', 'Share anonymous stats', hidden ? 'Your browser asks sites not to track you, so this stays off.' : 'Counts what gets used. Never names, photos or your own prompts.', !hidden && on('stats'), hidden)
  }</div>
  <h3>Experiments</h3>
  <div class="switches">${toggle('burst', 'Exploding timer', 'Pressure builds for ten seconds, then the clock bursts.', on('burst'))}</div>
  <p class="hint">Saved on this phone.</p>`

/* Lobby */

const qr = (s, link) =>
  `<div class="qr" role="img" aria-label="QR code to join game ${s.code}">${link.code === s.code ? link.svg : ''}</div>`

function inviteButtons(s, canShare) {
  return `<div class="invite">${canShare ? button('share', 'Invite') : ''}${button('copy', 'Copy link')}${
    isHost(s) ? button('lock', s.locked ? 'Unlock room' : 'Lock room') : ''
  }</div>${s.locked ? '<p class="hint">Locked. Nobody new can join.</p>' : ''}`
}

function crew(s) {
  return `<ul class="crew">${s.players
    .map(
      (p) => `<li class="${p.away ? 'away' : ''}" data-k="${p.id}">${face(p)}<span><b>${escape(p.name)}</b>${
        [p.id === s.me && 'you', p.id === s.host && 'host', p.away && 'away'].filter(Boolean).join(', ')
      }</span>${
        isHost(s) && p.id !== s.me
          ? button('kick', '✕', 'icon', `data-target="${p.id}" aria-label="Remove ${escape(p.name)}"`)
          : ''
      }</li>`
    )
    .join('')}</ul>${
    s.total > s.players.length ? `<p class="hint">and ${s.total - s.players.length} more</p>` : ''
  }`
}

export const room = (s, link, canShare) => `<div class="ticket"><div class="code display">${s.code}</div>${qr(s, link)}
  ${inviteButtons(s, canShare)}</div>${button('picture', `${face(byId(s, s.me))}Change my picture`, 'selfie')}${button('settings', 'Settings', 'selfie')}${isHost(s) ? `<h3>${plural(s.total, 'player')}</h3>${crew(s)}` : ''}`

export function lobby(s, link, canShare) {
  const host = isHost(s),
    short = !s.solo && s.total < 2
  const settings = [
    plural(s.rounds, 'round'),
    s.seconds + ' s',
    s.solo ? '' : { ...wins, mix: 'Mixed judges' }[s.judgeMode],
  ]
  return `<section class="lobby ${host ? 'hosting' : ''}">
    <aside class="ticket"><h2 class="label">Join at ${escape(globalThis.location?.host ?? '')}</h2>
      <div class="code display">${s.code}</div>${qr(s, link)}${inviteButtons(s, canShare)}</aside>
    <div class="stack">
      ${host ? '' : `<div class="hello">${button('picture', face(byId(s, s.me), 'big'), 'bare', 'aria-label="Change your picture"')}<div><h2 class="display">You’re in</h2>${waitFor(s, 'start')}</div></div>${howTo(s)}`}
      <div><div class="between"><h3>${plural(s.total, 'player')}</h3>${button('picture', 'Change my picture', 'plain')}</div>${crew(s)}</div>
      <p class="hint">${settings.filter(Boolean).join(' · ')}</p>
      ${host ? `<h3>How to play</h3>${howTo(s)}` : ''}
    </div>
    ${host ? dock(button('start', short ? 'Waiting for friends' : 'Start the hunt', 'primary', short ? 'disabled' : '')) : ''}
  </section>`
}

/* Hunt */

const clock = (s) => `<strong id="clock" class="display" role="timer">${s.remaining}</strong>`
const rivals = (s) => {
  if (s.tied && s.tied.length) return s.players.filter((p) => s.tied.includes(p.id))
  const best = Math.max(...s.players.map((p) => p.score))
  return s.players.filter((p) => p.score === best)
}

function progress(s, done, count, verb, total = s.total) {
  // When only some may act, a row of everyone's faces would mislead.
  const some = s.crowd || s.tiebreak || total !== s.total
  const missing = s.players.filter((p) => !p[done] && !p.away)
  const names = missing.map((p) => (p.id === s.me ? 'you' : escape(p.name)))
  return `<div class="progress"><p><b>${count} of ${total}</b> ${verb}${
    !some && names.length && names.length < 4 ? `. Waiting for ${list(names)}` : ''
  }</p>${
    some
      ? ''
      : `<div class="heads">${s.players
          .map((p) => `<span class="${p[done] ? 'done' : ''} ${p.away ? 'away' : ''}">${face(p)}${p[done] ? icons.check : ''}</span>`)
          .join('')}</div>`
  }</div>`
}

const nameField = (value, error) =>
  field(error, `<label>What is it?<input id="object" maxlength="60" autocomplete="off" enterkeyhint="send" value="${escape(value)}"></label>`)

// For players who never saw a lobby. It sits under the button and blocks nothing.
const lesson = (s) =>
  `<p class="lesson"><b>First time?</b> Photograph a real object that fits, then name it. ${
    s.solo || s.total < 3
      ? 'The rarer it is, the deeper you sink.'
      : `Everyone votes, and the ${question(s).toLowerCase()} wins${wins[s.judgeMode] ? '' : ' this round'}.`
  }</p>`

export function hunt(s, ui) {
  const composing = Boolean(ui.photo),
    renaming = ui.renaming && s.mine,
    sent = s.mine && !composing && !renaming
  const small = composing || renaming || sent
  const top = `<div class="status"><div>${
    s.tiebreak
      ? judgeTag(s, 'Sudden death')
      : `${s.solo ? '' : judgeTag(s)}<span class="round">Round ${s.round} of ${s.rounds}</span>`
  }</div>${clock(s)}</div>`
  const prompt = fit('h2', small ? 'prompt small' : 'prompt', s.prompt, small ? 6 : ui.lesson ? 24 : s.tiebreak ? 32 : 44)
  let body
  if (s.canHunt === false) {
    body = `<p class="versus">${list(rivals(s).map((p) => `<b>${escape(p.name)}</b>`))} tied for first. One last find decides it.</p>
      <p class="wait">You vote next.</p>`
  } else if (sent) {
    body = `<div class="in"><h3 class="display">${icons.check}You’re in</h3>
        <figure class="find">${button('zoom', `<img src="${escape(s.mine.src)}" alt="Enlarge your photo">`, 'zoom', 'data-target="mine"')}<figcaption>${objectOf(s.mine)}</figcaption></figure>
        <div class="row">${button('camera', 'Edit photo')}${button('rename', 'Edit name')}</div></div>`
  } else if (small) {
    body = `<form class="compose" data-type="find" novalidate>
        <img src="${escape(composing ? ui.photo : s.mine.src)}" alt="Your find">
        ${nameField(ui.objectName, ui.nameError)}
        <button class="primary">${s.mine ? 'Save' : 'Send it'}</button>
        ${
          // A new photo replaces the old one at once, so only a name can go back.
          composing || ui.retaken ? button('camera', 'Retake', 'plain') : button('keep', 'Keep the old name', 'plain')
        }</form>`
  } else {
    body = button('camera', `${icons.camera}<span>Open camera</span>`, 'primary shutter') + (ui.lesson ? lesson(s) : '')
  }
  return `<section class="panel hunt ${small ? '' : 'hero'} ${s.tiebreak ? 'sudden' : ''}">${top}
    ${s.tiebreak && s.canHunt !== false && !small ? `<p class="versus">You tied for first. Best find takes the game.</p>` : ''}
    ${prompt}${body}
    ${s.solo ? '' : composing || renaming ? '' : progress(s, 'submitted', s.submits, 'in', s.tiebreak ? (s.tied && s.tied.length) || rivals(s).length : s.total)}
    ${isHost(s) && !s.tiebreak && !s.submits && !composing ? button('swap', 'Swap prompt', 'plain swap') : ''}</section>`
}

/* Vote */

export function vote(s, ui) {
  const me = byId(s, s.me)
  const open = !me.voted && s.canVote !== false
  const entries = [...s.entries].sort((a, b) => Number(a.mine) - Number(b.mine))
  const tied = s.tied ?? []
  const final = !s.tiebreak && tied.length > 0
  const voters = s.voters ?? (s.canVote !== false && tied.includes(s.me) ? s.total : s.total - (s.tiebreak ? tied.length || entries.length : tied.length))
  const note = s.canVote === false
    ? 'You’re in the tie, so the others decide.'
    : me.voted
    ? 'Your vote is in.'
    : (s.tiebreak || final) && entries.some((e) => e.mine)
    ? 'Only tied players are left, so you vote too. Not for yourself.'
    : s.tiebreak
    ? 'Vote again. Only the tied photos count.'
    : ''
  return `<section class="panel wide ${s.tiebreak ? 'sudden' : ''}">
    <div class="status"><div>${judgeTag(s, s.tiebreak ? 'It’s a tie' : final ? 'Sudden death' : '')}</div>${clock(s)}</div>
    ${fit('h2', 'prompt ballot', s.prompt, 20)}
    <div class="pin" aria-hidden="true"><b class="display ${s.prompt.length > 24 ? 'long' : ''}">${escape(s.prompt)}</b><i class="display clock">${s.remaining}</i></div>
    ${note ? `<p class="versus">${note}</p>` : ''}
    <div class="gallery ballots ${entries.length > 1 ? 'many' : ''} ${entries.length > 5 ? 'packed' : ''}">${entries
      .map((e) => {
        const object = altOf(e),
          mine = ui.votedFor === e.id
        return `<article class="entry ${mine ? 'chosen' : ''}" data-k="${e.id}">${button(
          'zoom',
          `<img src="${escape(e.src)}" alt="Enlarge photo of ${object}">`,
          'zoom',
          `data-target="${e.id}"`
        )}<div class="plate"><b>${objectOf(e)}</b>${
          e.mine
            ? '<i>Yours</i>'
            : open
            ? button('vote', 'Vote', 'pink', `data-target="${e.id}" aria-label="Vote for ${object}"`)
            : mine
            ? '<i>Your vote</i>'
            : ''
        }</div></article>`
      })
      .join('')}</div>
    ${progress(s, 'voted', s.votes, 'voted', voters)}</section>`
}

/* Results */

const score = (s, e) =>
  e.votes === null || e.votes === undefined
    ? `${tiers[e.points] ?? ''} · ${e.points} m`
    : `${plural(e.votes, 'vote')} · ${e.points} m`

const save = (src, object) =>
  button('save', 'Save photo', '', `data-src="${escape(src)}" data-name="${escape(object)}"`)

export const nextLabel = (s) =>
  s.solo || s.round < s.rounds ? (s.round < s.rounds ? 'Next round' : 'See your depth') : 'Who won the game?'

function onward(s) {
  return s.canNext
    ? button('next', nextLabel(s), 'primary')
    : waitFor(s, s.round < s.rounds ? `start round ${s.round + 1}` : 'reveal the champion')
}

export function results(s, ui = {}) {
  const winners = s.entries.filter((e) => e.winner)
  const rest = s.entries.filter((e) => !e.winner).sort((a, b) => b.points - a.points)
  const board = hasBoard(s)
  const title = !s.entries.length
    ? 'Nobody found one'
    : !winners.length
    ? 'No votes. Nobody sinks.'
    : s.solo
    ? tiers[winners[0].points] ?? 'Found'
    : list(winners.map((e) => e.name))
  const what = s.solo || s.total < 3 ? 'Rarest' : wins[s.judge]
  const faceOf = (e) => face(byId(s, e.playerId) ?? { name: e.name })
  const shot = (e) =>
    button('zoom', `<img src="${escape(e.src)}" alt="Enlarge photo of ${altOf(e)}">`, 'zoom', `data-target="${e.id}"`)
  const top = winners.length > 1
    ? `<div class="winner tied ${winners.length > 3 ? 'crowded' : ''}">${fit('h2', '', 'Dead heat', 11)}<p>${what}: ${escape(s.prompt)}</p>
      <div class="photos">${winners
        .map(
          (e) => `<div class="half">${shot(e)}<div class="tag"><div class="name">${faceOf(e)}<b>${escape(e.name)}</b></div><p class="object">${objectOf(e)}</p></div></div>`
        )
        .join('')}</div><p>${score(s, winners[0])} each</p></div>`
    : winners.length
    ? `<div class="winner"><div class="photos">${shot(winners[0])}</div>
      <div class="slab"><p>${s.solo ? '' : `${what}: `}${escape(s.prompt)}</p>
        <div class="name">${s.solo ? '' : faceOf(winners[0])}${fit('h2', '', title, 18)}</div>
        <p class="object">${objectOf(winners[0])}</p><div class="between"><p>${score(s, winners[0])}</p>${save(winners[0].src, winners[0].object)}</div></div></div>`
    : `<div class="nobody">${fit('h2', '', title, 30)}<p>${escape(s.prompt)}</p></div>`
  return `<section class="panel results">${top}
    ${
      rest.length
        ? `<h3>${winners.length ? 'Everyone else' : 'The finds'}</h3><div class="gallery many">${rest
            .map(
              (e) => `<article class="entry" data-k="${e.id}">${button(
                'zoom',
                `<img src="${escape(e.src)}" alt="Enlarge photo of ${altOf(e)}">`,
                'zoom',
                `data-target="${e.id}"`
              )}<div class="by">${faceOf(e)}<span><b>${escape(e.name)}</b>${objectOf(e)}</span></div><p class="hint">${score(s, e)}</p></article>`
            )
            .join('')}</div>`
        : ''
    }
    ${dock(board ? button('board', 'Leaderboard', 'primary') : onward(s), board && ui.boardDue ? 'soon' : '')}</section>`
}

// Short names for the narrow chart. Two people never share one: when the start of
// their names matches, the label keeps the end too, and then their place.
export function shortNames(names, max) {
  const key = (text) => text.toLowerCase()
  const cut = (name, n) => Array.from(name).slice(0, n).join('').trim()
  const ways = [
    (name) => name,
    (name) => name.split(/[\s-]+/)[0],
    (name) => cut(name, max - 1) + '…',
    (name) => cut(name, max - 3) + '…' + Array.from(name).slice(-2).join(''),
  ]
  const used = new Set()
  return names.map((name, i) => {
    const way = ways.find((make) => {
      const label = key(make(name))
      return (
        Array.from(label).length <= max &&
        !used.has(label) &&
        !names.some((other, j) => j !== i && (key(make(other)) === label || key(other) === label))
      )
    })
    let label = way ? way(name) : ''
    for (let n = i + 1; !label || used.has(key(label)); n++) label = cut(name, max - 3) + '…' + n
    used.add(key(label))
    return label
  })
}

// Players hang at the depth they have reached. `before` is where they were.
function soundings(s, before = () => 0) {
  const ranked = byScore(s)
  let shown = ranked.slice(0, 8)
  const me = byId(s, s.me)
  if (!shown.includes(me)) shown = [...shown.slice(0, 7), me]
  const deepest = Math.max(1, ranked[0].score)
  const labels = shortNames(shown.map((p) => p.name), shown.length > 6 ? 6 : shown.length > 4 ? 7 : 11)
  const share = (score) => (Math.max(0, score) / deepest).toFixed(3)
  return `<div class="soundings" aria-hidden="true">${shown
    .map(
      (p, i) =>
        `<div class="${p.score && p.score === ranked[0].score ? 'deepest' : ''}" style="--to:${share(p.score)};--from:${share(before(p))}"><i></i>${face(
          p
        )}<b>${escape(labels[i])}</b></div>`
    )
    .join('')}</div>`
}

function ranking(s) {
  const ranked = byScore(s)
  const place = (p) => (p.id === s.me ? s.place : 1 + ranked.filter((o) => o.score > p.score).length)
  return `<ol class="ranking">${ranked
    .map(
      (p) => `<li class="${p.id === s.me ? 'me' : ''} ${place(p) === 1 && p.score ? 'first' : ''}" data-k="${p.id}"><i>${place(p)}</i>${face(p)}<span>${escape(
        p.name
      )}${p.away ? ' <small>away</small>' : ''}</span><b>${p.score} m</b></li>`
    )
    .join('')}</ol>${s.total > ranked.length ? `<p class="hint">${s.total} players. You’re number ${s.place}.</p>` : ''}`
}

export function board(s) {
  const gained = (p) => p.score - (s.entries.find((e) => e.playerId === p.id)?.points ?? 0)
  return `<section class="panel board"><div class="title"><h2 class="display">Leaderboard</h2><span class="round">After round ${s.round} of ${s.rounds}</span></div>
    <div class="depths">${soundings(s, gained)}${ranking(s)}</div>
    ${button('unboard', 'Back to the photos', 'plain')}${dock(onward(s))}</section>`
}

/* Final */

export function end(s, keepsakes) {
  const ids = s.champions ?? []
  const champions = s.players.filter((p) => ids.includes(p.id))
  const best = Math.max(0, ...s.players.map((p) => p.score))
  const again = s.canNext ? button('next', 'Play again', 'primary') : waitFor(s, 'play again')
  const names = champions.length > 3 ? `${champions.length}-way tie` : list(champions.map((p) => p.name))
  const top = s.solo
    ? `<div class="champion alone"><p>You reached</p><h2 class="display metres" data-fit="26">${best} m</h2><p>out of ${s.rounds * 100} m</p></div>`
    : `<div class="finish">${
        champions.length
          ? `<div class="champion"><div class="who"><div class="heads">${champions.slice(0, 3).map((p) => face(p, 'big')).join('')}</div>
              <p>${champions.length > 1 ? 'Champions, tied' : 'Champion'} at <b>${best} m</b></p></div>${fit('h2', '', names, 17)}</div>`
          : `<div class="champion none"><h2 class="display" data-fit="20">Nobody left the surface</h2></div>`
      }${soundings(s)}</div>${button('more', `Full ranking ${icons.down}`, 'more')}`
  const photos = keepsakes.length
    ? `<h3>${s.solo ? 'Your finds' : 'Winning photos'}</h3><div class="gallery many">${keepsakes
        .map(
          (k) => `<article class="entry"><div class="zoom"><img src="${escape(k.src)}" alt="${altOf(k)}"></div>
            <div class="by"><span><b>${objectOf(k)}</b>${s.solo ? '' : escape(k.name) + ', '}round ${k.round}</span></div>${save(k.src, k.object)}</article>`
        )
        .join('')}</div>`
    : ''
  return `<section class="panel final">${top}${s.solo ? '' : ranking(s)}${photos}
    ${button('exit', 'Leave game', 'plain')}${dock(again)}</section>`
}

/* Dialogs */

const ask = (title, text, no, yes) =>
  `<h3 class="display">${title}</h3><p>${text}</p><div class="row">${button('stay', no)}${yes}</div>`

export const confirmLeave = () =>
  ask('Leave this game?', 'Your score and your photo go with you.', 'Stay', button('exit', 'Leave', 'pink'))
export const confirmSwap = () =>
  ask(
    'Swap the prompt?',
    'Everyone gets a new prompt and the clock restarts for the whole room.',
    'Keep it',
    button('skip', 'Swap it', 'pink')
  )
export const confirmKick = (name, target) =>
  ask(
    `Remove ${name ? escape(name) : 'this player'}?`,
    'They leave the game and their photo disappears. Lock the room to stop them coming back.',
    'Keep',
    button('remove', 'Remove', 'pink', `data-target="${target}"`)
  )
export function zoomed(s, entry) {
  const me = byId(s, s.me)
  const voting = s.phase === 'vote'
  return `<div class="frame"><img class="full" alt="${altOf(entry)}" src="${escape(entry.src)}"></div><h3>${objectOf(entry)}</h3>${
    voting && !entry.mine && !me.voted && s.canVote !== false
      ? button('vote', 'Vote for this', 'pink', `data-target="${entry.id}"`)
      : ''
  }${voting ? '' : save(entry.src, entry.object)}${
    isHost(s) && !entry.mine ? button('kick', 'Remove photo and player', 'plain', `data-target="${entry.id}"`) : ''
  }`
}
