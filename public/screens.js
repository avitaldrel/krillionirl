// Every screen as plain HTML. Nothing here keeps state or touches the page.
// A screen is a header, a body and at most one slab: the full-width button that
// is always the next thing to do.

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const escape = (value) => String(value).replace(/[&<>"]/g, (c) => entities[c])
// Small words hold on to the next one, so no line ends on a lonely "a".
const bound = (text) => escape(text).replace(/\b(a|an|the|of|to|in|it|it’s) /gi, '$1\u00a0')

export const button = (action, label, cls = 'text', attrs = '') =>
  `<button type="button" class="${cls}" data-do="${action}" ${attrs}>${label}</button>`
const slab = (action, label, cls = '') => button(action, label, 'big slab ' + cls)
const list = (names) =>
  names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
// Big lettering that app.js sizes until it fills its box.
const fit = (text, cls = '') => `<h1 class="big caps ${cls}" data-fit><span>${bound(text)}</span></h1>`
const problem = (text) => `<p class="problem" role="alert">${text ? escape(text) : ''}</p>`
// A photo sent at the last second may have no name.
const objectOf = (e) => escape(e.object || 'No name')

// Odd on purpose, and old enough that every phone can draw them.
export const emojis = {
  '🦝': 'Raccoon', '🗿': 'Stone head', '🤡': 'Clown', '🍞': 'Bread',
  '🐌': 'Snail', '🧻': 'Toilet paper', '🦞': 'Lobster', '🥔': 'Potato',
  '🧄': 'Garlic', '🦷': 'Tooth', '🦠': 'Germ', '🐡': 'Blowfish',
  '🍌': 'Banana', '🍍': 'Pineapple', '🥝': 'Kiwi', '🍐': 'Pear',
  '🥥': 'Coconut', '🍋': 'Lemon', '🥑': 'Avocado', '🍉': 'Watermelon',
  '🦥': 'Sloth', '👺': 'Goblin', '🧦': 'Socks', '🪑': 'Chair',
}
const emojiOf = (avatar) => (/^emoji:(.+)$/u.exec(avatar || '') || [])[1]

export function face(p) {
  const emoji = emojiOf(p.avatar)
  const photo = p.avatar && /^(data:image|\/|https?:)/.test(p.avatar)
  return `<span class="face ${p.away ? 'away' : ''}" aria-hidden="true">${
    photo
      ? `<img src="${escape(p.avatar)}" alt="">`
      : emoji
      ? `<span class="emo">${escape(emoji)}</span>`
      : `<b class="big">${escape([...(p.name || '?')][0].toUpperCase())}</b>`
  }</span>`
}

// The same number as in rules.mjs. With fewer a game can't start, and ends.
const fewest = 3
const isHost = (s) => s.me === s.host
const byId = (s, id) => s.players.find((p) => p.id === id)
const hostName = (s) => escape((byId(s, s.host) || { name: 'The host' }).name)
const timed = (s) => s.phase === 'hunt' || s.phase === 'vote'
const time = (left) => (left > 99 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : String(left))
const clock = (s, cls = '') => `<span class="big clock ${cls}" role="timer">${time(s.remaining)}</span>`
const menu = (s) =>
  `<div class="controls">${s.phase === 'hunt' ? '' : button('sound', s.muted ? 'Unmute' : 'Mute', 'audio')}${button('menu', 'Menu')}</div>`
const room = (code) => `<span class="room-id">${escape(code)}</span>`
const close = button('close', 'Close')
const head = (left, right = '', middle = '') =>
  `<header><span class="big code">${left}</span>${middle}${right}</header>`
// The room code stays in sight all game, so late friends can still get in.
const top = (s, { left = `Room ${room(s.code)}`, right = menu(s), big } = {}) =>
  head(left, right, timed(s) && !big ? clock(s) : '')
const screen = (cls, header, body, foot = '') =>
  `<section class="screen ${cls}">${header}<div class="body">${body}</div>${foot}</section>`
const rule = (text) => `<p class="rule">${text}</p>`
// A busy server hands out a longer one.
const number = (s) => `<h1 class="big room-id number ${s.code.length > 3 ? 'long' : ''}">${s.code}</h1>`
// The square keeps its place until the code is drawn, so nothing below it jumps.
const qr = (s, link) => (link.code === s.code && link.svg) || '<i></i>'
// Everything that gets people in: scan it, type it, or send it.
const invite = (s, link, site) => `<div class="invite">
  <button type="button" class="qr" data-do="enlarge" aria-label="Make the QR code for room ${s.code} bigger">${qr(s, link)}<span>Enlarge</span></button>
  <div class="enter"><p>${s.locked ? 'Locked. Nobody new can join' : `Scan or enter\u00a0at <span class="site">${escape(site)}</span>`}</p>${number(s)}</div>
  <div class="sends">${
    s.locked ? (isHost(s) ? button('lock', 'Unlock the room', 'big') : '') : (s.canShare ? button('share', 'Share invite', 'big') : '') + button('copy', 'Copy link', 'big')
  }</div></div>`

/* Before a game */

// scene.js draws on the canvas, drops IRL under the title, and changes the place.
const stage = '<canvas class="scene" aria-hidden="true"></canvas>'
const logo = '<h1 class="big logo" aria-label="KRILLIONIRL">Krillion<span>IRL</span></h1>'
const pitch = '<p class="pitch">Photograph the strangest <span>thing in this <b class="place">house</b>.</span></p>'

const nameField = (name) =>
  `<label>Your name<input name="name" required maxlength="20" autocomplete="nickname" autocapitalize="words" enterkeyhint="go" value="${escape(name)}"></label>`

// One round, told on the floors below the first screen. scene.js plays each one in
// a loop, and the photo taken on the second floor is the one that wins on the last. Each
// starts with its number and its line, so it is clear which picture the line belongs to.
const floors = [
  ['prompt', 'Everyone gets the same prompt'],
  ['photo', 'Photograph something that fits. You have 90 seconds'],
  ['vote', 'Everyone votes'],
]
const how = `<div class="floors">${floors
  .map(([show, text], i) => `<section><h2 class="big"><b>${i + 1}</b><span>${text}</span></h2><div class="view"><canvas class="scene" data-show="${show}" aria-hidden="true"></canvas></div></section>`)
  .join('')}</div>
  <div class="last"><p>A free photo party game for 3–20 friends in the same room. No app and no account.</p>${button('play', 'Play', 'big')}<a class="text" href="/how-to-play">All the rules</a></div>`

// The tapped button says it is working, and its screen stays until the room is there.
const BUSY = 'aria-busy="true"'

// Nothing to fill in here. Host and Join ask for the name on the next screen.
export const home = ({ last, busy }) => `<div class="front"><section class="screen home">${stage}
  <div class="body">${logo}<div class="foot">${pitch}
    <div class="two">${button('host', 'Host', 'big host')}${button('join', 'Join', 'big')}</div>
    <p class="count">3–20 players</p>
    ${last ? (busy === 'return' ? button('return', `Joining ${room(last)}`, 'text', BUSY) : button('return', `Back to room ${room(last)}`)) : ''}</div></div></section>
  <nav class="how">${button('how', 'How it works')}<a class="text" href="/how-to-play">Rules</a></nav>${how}</div>`

// What to fill in, on the floor of the same room.
const question = (type, left, text, error, field, go, busy) => `<form class="screen home ask" data-type="${type}" novalidate>${stage}
  ${head(left, button('home', 'Back'))}
  <div class="body">${logo}<div class="foot">${text}${problem(error)}${field}</div></div>
  <button class="big slab" ${busy ? BUSY : ''}>${go}</button></form>`

export const isCode = (value) => /^[A-Z\d]{3,5}$/.test(value)
export const join = ({ code = '', name = '', error, busy }) =>
  question('join', 'Join', '', error,
    `<label>Room code<input class="big" name="code" maxlength="5" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="KF3" value="${escape(code)}"></label>${nameField(name)}`,
    isCode(code) ? `${busy ? 'Joining' : 'Join'}\u00a0${room(code)}` : 'Join', busy)

// A guest lands here straight from the QR code, so this is where they learn what
// the game is. A host has no code yet, and has just read it.
export const name = ({ code, name = '', error, busy }) =>
  code
    ? question('name', `Room ${room(code)}`, pitch, error, nameField(name), busy ? 'Joining' : 'Join', busy)
    : question('name', 'Host', '', error, nameField(name), busy ? 'Opening' : 'Continue', busy)

// Shown until the room answers. After half a minute of silence, app.js goes home.
export function entering({ code, slow, dead, error }) {
  const room = `Room\u00a0${escape(code || '')}`
  const [title, text] = /unlock/.test(error)
    ? [`${room} is locked`, 'Ask the host to unlock it. This page lets you in.']
    : /full/.test(error)
    ? [`${room} is full`, 'You get in if someone leaves.']
    : error
    ? ['Hold on', `${escape(error)} This page keeps trying.`]
    : dead
    ? ['No answer', 'Check your signal. This page keeps trying.']
    : [code ? `Joining ${escape(code)}` : 'Opening your room', slow ? 'Slow connection. Your place is saved.' : '']
  return screen('plain entering', head('KRILLIONIRL', slow || error ? button('home', 'Back') : ''),
    `<h1 class="big">${title}</h1><p role="status">${text}</p>`)
}

// The one dead end: removed, or the game is over.
export const out = ({ error }) =>
  screen('plain', head('KRILLIONIRL'), `<h1 class="big">${escape(error)}</h1>`, slab('home', 'Home'))

/* Your picture. camera.js draws the selfie screen itself. */

export const emojiPanel = (s, { camera }) =>
  screen('', top(s, { right: camera ? button('selfie', 'Take a selfie') : button('close', 'Skip') }),
    `<h1 class="unseen">Pick an emoji</h1><div class="emojis grow">${Object.entries(emojis)
      .map(([emoji, label]) => button('emoji', `<span class="emo">${emoji}</span>`, '', `data-value="${emoji}" aria-label="${label}"`))
      .join('')}</div>`)

/* Lobby */

// A crowd's first tile is how many are in, and then the latest to arrive.
function faces(s) {
  const count = `<li data-k="count"><span class="face"><b class="big">${s.total}</b></span><span>people</span></li>`
  return `<ul class="faces grow">${s.crowd ? count : ''}${s.players
    .map((p) => `<li data-k="${p.id}">${
      p.id !== s.me
        ? face(p)
        : button('selfie', face(p), 'mine', 'aria-label="Change your picture"')
    }<span class="name">${escape(p.name)}</span></li>`)
    .join('')}</ul>`
}

export function lobby(s, link, { site }) {
  if (!isHost(s))
    return screen('lobby guest-lobby', head('', menu(s)),
      `${invite(s, link, site)}<div class="crowd grow">${faces(s)}</div>`,
      `<footer class="guest-wait"><p class="lesson">When a prompt appears, photograph something that fits.</p><p class="wait" role="status">${hostName(s)} starts the game</p></footer>`)
  // Get people in, see who is here, start. The rest is in the menu. Start never
  // leaves the screen: it is gray until there are three.
  const missing = fewest - s.total
  return screen('lobby hosting', head('', menu(s)),
    `${invite(s, link, site)}<div class="crowd grow">${faces(s)}</div>`,
    `<footer class="launch">${button('start', missing > 0 ? `Start <small>when ${missing > 1 ? 'two friends join' : 'one more joins'}</small>` : 'Start', 'big', `aria-disabled="${missing > 0}"`)}</footer>`)
}

// The code for a whole room to scan. White to the edges, so it reads from far away.
export const codePanel = (s, link, site) =>
  screen('huge', head(`<span class="site">${escape(site)}</span>`, close),
    `<button type="button" class="qr" data-do="close" aria-label="Make the QR code smaller">${qr(s, link)}</button>${number(s)}`)

/* Menu, and what sits behind it. At most one tap away from any screen. */

export const menuPanel = (s, { muted, stats }) => {
  const swap = isHost(s) && s.phase === 'hunt' && !s.tiebreak && !s.submits
  return screen('list', top(s, { left: 'Menu', right: close }),
    `<h1 class="unseen">Menu</h1>${rule('Photograph a real thing that fits the prompt. Most niche wins.')}<div class="items">${[
      swap && button('skip', 'Swap prompt', 'big'),
      isHost(s) && (s.phase === 'lobby' || s.phase === 'end') && button('options', 'Options', 'big'),
      button('players', 'Players', 'big'),
      button('selfie', 'My picture', 'big'),
      button('sound', muted ? 'Unmute' : 'Mute', 'big'),
      button('leave', 'Leave', 'big'),
    ].filter(Boolean).join('')}</div>
    <button type="button" class="text small" data-do="stats" role="switch" aria-checked="${stats}">Anonymous stats ${stats ? 'on' : 'off'}</button>`)
}

export const playersPanel = (s, link, site) =>
  screen('players', top(s, { left: 'Players', right: close }),
    `${invite(s, link, site)}<div class="side grow">${isHost(s) && !s.locked ? button('lock', 'Lock the room') : ''}
      <ul class="people">${s.players
        .filter((p) => !p.left)
        .map((p) => `<li data-k="${p.id}"><span class="name">${escape(p.name)}${p.away ? ' <small>away</small>' : ''}</span>${
          isHost(s) && p.id !== s.me && !p.creator ? button('kick', 'Remove', 'text', `data-target="${p.id}" aria-label="Remove ${escape(p.name)}"`) : ''
        }</li>`)
        .join('')}${s.total > s.players.length ? `<li><span>and ${s.total - s.players.length} more</span></li>` : ''}</ul></div>`)

const pick = (key, label, values, now) =>
  `<fieldset><legend>${label}</legend><div class="pick">${values
    .map((v) => button('pick', v, 'big', `data-key="${key}" data-value="${v}" aria-pressed="${v === now}"`))
    .join('')}</div></fieldset>`

export const optionsPanel = ({ rounds, seconds, prompts, error }) => `<form class="screen opts" data-type="options" novalidate>
  ${head('Options', button('close', 'Back'))}
  <div class="body"><h1 class="unseen">Options</h1>${pick('rounds', 'Rounds', [3, 5, 8], rounds)}${pick('seconds', 'Seconds to find it', [60, 90, 120, 180], seconds)}
    <div class="fill">${problem(error)}<label>Your own prompts, one per line<textarea name="prompts" placeholder="You hid it from guests">${escape(prompts)}</textarea></label></div></div>
  <button class="big slab">Done</button></form>`

const ask = (s, title, text, yes) =>
  screen('plain', top(s, { right: button('close', 'Back') }), `<h1 class="big">${title}</h1><p>${text}</p>`, yes)
export const leavePanel = (s) => ask(s, 'Leave the game?', 'Your points go with you.', slab('exit', 'Leave'))
export const kickPanel = (s, { id, name }) =>
  ask(s, `Remove ${name ? escape(name) : 'this player'}?`, 'Their photo goes too.',
    button('remove', 'Remove', 'big slab', `data-target="${id}"`))

/* Hunt */

const rivals = (s) => s.players.filter((p) => (s.tied || []).includes(p.id))

// Names while it's a handful of people, and a count once it isn't.
function waiting(s, done, count, total) {
  const late = s.players.filter((p) => !p[done] && (done === 'submitted' ? p.hunting : !p.away))
  const some = !s.crowd && late.length && late.length < 4
  return `<p class="wait">${
    some ? `Waiting for ${list(late.map((p) => (p.id === s.me ? 'you' : `<span class="name">${escape(p.name)}</span>`)))}` : `${count} of ${total} ${done === 'voted' ? 'voted' : 'in'}`
  }</p>`
}

// The page for finding something: the clock, the prompt in a viewfinder, one line
// and one button. Everything else is in the menu. Later rounds open on the same page
// with only the round in the viewfinder, so the prompt lands where people look.
const seek = (s, title, cls = '') => `<section class="screen seek ${cls}"><header>${clock(s)}${button('menu', 'Menu')}</header>
  <div class="body"><div class="aim">${fit(title, 'prompt')}</div><div class="floor"><p>${s.tiebreak ? 'Sudden death.' : 'Find something that fits.'} Most\u00a0niche\u00a0wins.</p>${button('camera', 'Take a picture', 'big go')}
    ${waiting(s, 'submitted', s.submits, s.hunters || s.total)}</div></div></section>`

// Before the first round every phone shows a small phone taking a picture, and then
// voting. `late` is how many seconds of it this phone missed. The pictures are in
// public/start, and --t in style.css has to stay equal to rulesSeconds in rules.mjs.
export const demo = ['cactus', 'skate', 'teddy', 'toilet'].map((name) => `/start/${name}.jpg`)
const lesson = (late) => `<section class="screen start tutorial" style="--late:${-late.toFixed(2)}s"><ol class="steps">
  <li class="big"><b>1</b><span>Everyone gets the same prompt</span></li><li class="big"><b>2</b><span>Photograph something that fits</span></li><li class="big"><b>3</b><span>Everyone votes</span></li></ol>
  <div class="show" aria-hidden="true"><div class="stand"><i class="cat"></i><div class="phone">${demo
    .map((src, i) => `<figure class="${['shot', 'best', 'c', 'd'][i]}"><img src="${src}" alt=""><figcaption>${i ? 'Vote' : 'Yours'}</figcaption></figure>`)
    .join('')}<i class="aim"></i><i class="press"></i><i class="white"></i><i class="hand"></i></div></div></div></section>`
export const starting = (s, late = 0) =>
  s.intro > 2 ? lesson(late) : seek(s, s.tiebreak ? 'Sudden death' : `Round ${s.round}`, 'soon')

export function hunt(s, ui) {
  const photo = ui.photo || (s.mine && s.mine.src)
  if (s.canHunt === false)
    return screen('hunt watch', top(s, { big: true }),
      `<div class="grow words"><h1 class="big">${list(rivals(s).map((p) => escape(p.name)))} tied</h1><p>One last photo each. Then you\u00a0vote.</p></div>${clock(s, 'left')}`)
  if (ui.photo || (ui.renaming && s.mine))
    // The prompt, not the room: it's what the name has to fit.
    return `<form class="screen compose" data-type="find" novalidate><header class="compose-head">${fit(s.prompt, 'prompt')}<div class="compose-controls">${clock(s)}${menu(s)}</div></header>
      <div class="body wide"><div class="grow"><img src="${escape(photo)}" alt="Your photo"></div>
        <div class="named"><div><label for="object">Type in the name of it</label>${button('camera', 'Retake')}</div>${problem(ui.nameError)}
          <input id="object" maxlength="60" autocomplete="off" autocapitalize="sentences" enterkeyhint="go" value="${escape(ui.objectName)}"></div></div>
      <button class="big slab">${s.mine ? 'Save' : 'Continue'}</button></form>`
  if (s.mine)
    return screen('sent', top(s),
      `<div class="wide grow"><div class="grow"><img src="${escape(photo)}" alt="Your photo"></div><div class="side"><h1 class="big name">${objectOf(s.mine)}</h1>
        <div>${button('rename', 'Change it')}</div>${waiting(s, 'submitted', s.submits, s.hunters || s.total)}</div></div>`)
  return seek(s, s.prompt)
}

/* Vote. The photos are the screen. */

const choices = (s) => {
  const others = s.entries.filter((e) => !e.mine)
  // Whoever is in the tie only watches, so they see every photo.
  return s.canVote === false || !others.length ? s.entries : others
}

export function vote(s, ui) {
  const me = byId(s, s.me)
  const voters = s.voters || s.total
  const entries = choices(s)
  const found = entries.find((e) => e.id === (me.voted ? ui.votedFor : ui.open))
  if (me.voted)
    return screen('sent voted', top(s), found
      ? `<div class="wide grow"><div class="grow"><img src="${escape(found.src)}" alt=""></div><div class="side"><div class="band"><p>You voted for</p><h1 class="big name">${objectOf(found)}</h1></div>${waiting(s, 'voted', s.votes, voters)}</div></div>`
      : `<div class="words grow"><h1 class="big">You voted</h1></div>${waiting(s, 'voted', s.votes, voters)}`)
  if (found)
    return screen('open', top(s),
      `<div class="wide grow"><div class="grow whole"><img src="${escape(found.src)}" alt=""></div><div class="side"><h1 class="big name">${objectOf(found)}</h1>
        <div>${button('shut', 'Back')}${isHost(s) && !found.mine ? button('kick', 'Remove', 'text', `data-target="${found.id}" aria-label="Remove this photo and its player"`) : ''}</div></div></div>`,
      s.canVote === false || found.mine ? '' : button('vote', 'Vote for this', 'big slab red', `data-target="${found.id}"`))
  const n = entries.length
  const voting = s.canVote !== false
  const note = !voting ? 'You tied, so the others decide' : s.tiebreak ? 'Tied. Vote again' : n < 2 ? 'Vote for it. It’s this or nothing' : 'Vote for the most niche'
  return screen('voting', top(s),
    `<div class="ballot ${n === 3 ? 'three' : ''}">${fit(s.prompt)}<p>${note}</p></div>
    <div class="gallery grow n${n < 7 ? n : 'many'}" aria-label="Photos to vote on" tabindex="0">${entries
      .map((e) => `<div class="find" data-k="${e.id}"><button type="button" class="look" data-do="open" data-target="${e.id}"><span class="frame"><img src="${escape(e.src)}" alt=""></span><b class="name">${objectOf(e)}</b></button>${
        voting && !e.mine ? button('vote', 'Vote', 'big pickme', `data-target="${e.id}" aria-label="Vote for ${objectOf(e)}"`) : ''}</div>`)
      .join('')}</div>`)
}

/* Results are told like a joke: the prompt, the photo alone, whose it was, and then
   the scores. The photos load behind the prompt. */

const winnersOf = (s) => s.entries.filter((e) => e.winner)
export const hasReveal = (s) => (s.phase === 'results' ? winnersOf(s).length > 0 : s.phase === 'end' && champions(s).length > 0)
const reveal = (cls, step, setup, photo, band, s, scores, foot) => `<section class="screen reveal ${cls}" data-step="${step}">${top(s)}
  <div class="body wide"><div class="won grow">${photo}</div><div class="side"><div class="winner">${band}</div><div class="scores">${scores}</div></div>${step < 0 ? `<div class="setup">${fit(setup, 'prompt')}</div>` : ''}</div>${foot}</section>`

// Equal scores share a place. In a crowd only the server knows mine.
const won = (s, p) => s.phase === 'end' && (s.champions || []).includes(p.id)
const placeOf = (s, p) => (p.id === s.me && s.place) || (won(s, p) ? 1 : 1 + s.players.filter((q) => won(s, q) || q.score > p.score).length)
const row = (s, pic, p, small, won = 0) =>
  `<li data-k="${p.id || p.name}" class="${p.id === s.me ? 'you' : ''}"><i class="big">${placeOf(s, p)}</i><span class="pic">${pic}</span><span><span class="name">${escape(p.name)}</span>${small ? `<small>${small}</small>` : ''}</span><em>${won ? `+${won}` : ''}</em><b class="big">${p.score}</b></li>`
const board = (when, rows) => `<div class="board"><h2>Leaderboard</h2><span>${when}</span></div><ol class="table" tabindex="0" aria-label="Leaderboard scores">${rows}</ol>`
// The top three, then you, then everyone else for whoever scrolls.
function order(s, players) {
  const ranked = [...players].sort((a, b) => won(s, b) - won(s, a) || b.score - a.score)
  const first = ranked.slice(0, 3)
  const me = ranked.find((p) => p.id === s.me)
  return [...new Set([...first, ...(me ? [me] : []), ...ranked])]
}
const standing = (s, p) => (s.crowd && p.id === s.me ? `${s.place} of ${s.total}` : '')

const leaders = (s) => {
  const here = s.players.filter((p) => !p.left)
  const best = Math.max(...here.map((p) => p.score))
  return here.filter((p) => p.score === best)
}
// What comes after the scores, for everyone, and the host's button to skip the wait.
const nextUp = (s) =>
  s.total < fewest
    ? ['The winner in', 'See who won']
    : s.round < s.rounds
    ? [`Round ${s.round + 1} starts in`, `Start round ${s.round + 1}`]
    : (s.tied || []).length || leaders(s).length < 2
    ? ['The winner in', 'See who won']
    : ['Sudden death in', 'Start sudden death']
const onward = (s) => {
  const [what, label] = nextUp(s)
  return `<footer class="wait next"><p>${what} ${clock(s)}</p>${s.canNext ? '' : `<small>${hostName(s)}, the host, can skip the wait</small>`}</footer>${s.canNext ? slab('next', label) : ''}`
}

// Why they won.
function reason(s, winners) {
  const [one] = winners
  const object = `<span class="name">${objectOf(one)}</span>`
  if (one.rarer) return `${one.votes ? `Tied, ${plural(one.votes, 'vote')} each` : 'Nobody voted'}. ${object} is rarer`
  if (one.votes === 0) return 'Nobody voted'
  if (one.votes === null || one.votes === undefined) return `${object}, the only photo`
  const score = plural(one.votes, 'vote')
  return winners.length > 3 ? `${winners.length} tied, ${score} each` : winners.length > 1 ? `Tied, ${score} each` : `${object}, ${score}`
}

export function results(s, { step = 2 } = {}) {
  const winners = winnersOf(s)
  const foot = onward(s)
  const table = board(`Round ${Math.min(s.round, s.rounds)} of ${s.rounds}`, order(s, s.players)
    .map((p) => {
      const e = s.entries.find((e) => e.playerId === p.id)
      return row(s, e ? `<img src="${escape(e.src)}" alt="">` : face(p), p, standing(s, p) || (e ? objectOf(e) : ''), e && e.points)
    })
    .join(''))
  if (!winners.length)
    return screen('none', top(s), `<h1 class="big">${s.entries.length ? 'Nobody voted' : 'Nobody found one'}</h1>${table}`, foot)
  const names = winners.length > 3 ? 'Nobody agrees' : list(winners.map((e) => e.name))
  return reveal('', step, s.prompt, winners.slice(0, 6).map((e) => `<img src="${escape(e.src)}" alt="${objectOf(e)}">`).join(''),
    `${fit(names, 'name')}<p>${reason(s, winners)}</p>`,
    s, table, foot)
}

/* Final */

// Nobody wins when nobody scored, unless sudden death still picked somebody.
const champions = (s) =>
  s.players.some((p) => p.score > 0) || (s.champions || []).length < s.total ? s.players.filter((p) => won(s, p)) : []

export function end(s, { step = 2 } = {}, keepsakes = []) {
  const winners = champions(s)
  const foot = s.canNext ? slab('next', 'Back to the room') : `<footer class="wait">${hostName(s)} takes you back to the room</footer>`
  const rest = s.players.filter((p) => !winners.includes(p))
  const ids = winners.map((p) => p.id)
  const photos = keepsakes.filter((k) => ids.includes(k.player)).slice(-3)
  const memories = photos.map((k) => `<li class="memory"><span>Winning photo: ${objectOf(k)}</span><img src="${escape(k.src)}" alt="${objectOf(k)}"></li>`).join('')
  const table = board('Final scores', order(s, s.players).map((p) => row(s, face(p), p, standing(s, p))).join('') + memories)
  if (!winners.length) return screen('none', top(s), `<h1 class="big">Nobody wins</h1>${table}`, foot)
  const names = winners.length < 4 ? `${list(winners.map((p) => p.name))} ${winners.length > 1 ? 'win' : 'wins'}` : rest.length ? `${winners.length} winners` : 'Everybody wins'
  return reveal('final', step, 'Most niche person here',
    winners.slice(0, 6).map(face).join(''),
    `${fit(names, 'name')}<p>${plural(winners[0].score, 'point')}${winners.length > 1 ? ' each' : ''}</p>`,
    s, table, foot)
}
