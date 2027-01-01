import { device } from './crash.js'

// Anonymous counts of how games go, sent straight to PostHog without its library.
//
// track(name, details)   counts something. Only what is listed in `events` gets out
// allow(on)              follows the switch in the menu
// blocked                true when the browser asks not to be tracked
//
// It never sends names, object names, custom prompts, room codes, seat keys, photos
// or addresses. Every value has to match its entry below, so a mistake elsewhere in
// the game can't leak one either. Nothing here waits, retries or throws.

// PostHog's project key. It is meant to be public: it can add counts, not read them.
const KEY = 'phc_mJLS53vBRQ26G7cFTCAJPWiaJSxvWDisoEfFcKBpedvv'
const ADDRESS = 'https://us.i.posthog.com/batch/'
// Tests, previews and simulated crowds run elsewhere and must not count.
const SITE = 'krillionirl.com'

const STORE = 'krillionirl-stats'
const WAIT = 10000
const BATCH = 12
// A game of five rounds takes about 40. The free plan allows a million a month.
const MOST = 55

/* ---- What may be sent */

const number = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(99999, Math.round(v * 10) / 10) : undefined)
const yes = (v) => (typeof v === 'boolean' ? v : undefined)
const one = (...list) => (v) => (list.includes(v) ? v : undefined)
// The host's own prompts are private. Only text from the normal set may go out.
const prompt = (v) => (known.has(v) ? v : undefined)

const goal = one('join', 'room')
const via = one('qr', 'link', 'code', 'return', 'direct')
const why = one('code', 'full', 'locked', 'removed', 'offline', 'timeout', 'server', 'busy', 'limit', 'other', 'none')
const camera = one('find', 'picture')
const moves = one('join', 'photo', 'name', 'vote', 'start', 'next', 'skip', 'picture', 'lock', 'remove', 'options')

const events = {
  page_opened: { via },
  join_started: { goal, via },
  join_finished: { goal, via, seconds: number, tries: number },
  join_failed: { goal, via, seconds: number, tries: number, reason: why, quit: yes },
  room_created: {},
  options_changed: { rounds: number, seconds: number, own_prompts: number },
  // Skipped means the game began before they chose, so an emoji was picked for them.
  picture_chosen: { how: one('selfie', 'emoji', 'skipped') },
  hunt_started: { round: number, rounds: number, seconds: number, players: number, sudden: yes, host: yes, prompt },
  camera_opened: { for: camera },
  camera_blocked: { for: camera, reason: one('blocked', 'insecure', 'unsupported', 'load') },
  photo_taken: { seconds: number },
  photo_retaken: { seconds: number, shots: number },
  photo_sent: { seconds: number, upload: number, kilobytes: number, shots: number, named: yes, replaced: yes, auto: yes },
  auto_sent: { when: one('zero', 'hidden'), named: yes, photo: yes },
  prompt_swapped: { prompt, seconds: number },
  vote_cast: { seconds: number, sudden: yes },
  // The host's phone counts these two, so each round and game counts once.
  round_finished: { round: number, rounds: number, players: number, photos: number, votes: number, sudden: yes, prompt },
  game_finished: { players: number, rounds: number },
  play_again: { players: number },
  request_slow: { kind: moves, seconds: number, result: one('ok', 'late', 'refused', 'offline', 'timeout', 'server', 'busy', 'limit', 'other', 'left') },
  // See crash.js. The place is a screen, or a file and a line in our own code.
  page_crashed: { place: one('home', 'name', 'code', 'entering', 'out', 'loading', 'camera', 'lobby', 'hunt', 'vote', 'results', 'end'), playing: yes },
  code_failed: { place: (v) => (/^[A-Z][A-Za-z]{2,30} [a-z]+\.js:\d{1,5}$/.test(v) ? v : undefined) },
  settings_changed: { setting: one('sound', 'stats'), on: yes },
}

// Copied from prompts.mjs, which only the server has. A prompt that is missing here
// is simply not sent.
const known = new Set([
  'Most likely to be haunted',
  'Belongs in a museum',
  'Suspicious next to a shovel',
  'Wouldn’t pass airport security',
  'You’d steal it if nobody was looking',
  'Nobody would steal it',
  'Too good to use',
  'Worst possible tattoo',
  'Worst pillow',
  'Worst first date gift',
  'Worst anniversary gift',
  'Worst thing to find in your bed',
  'Worst thing to be buried with',
  'Worst thing to hand a toddler',
  'Worst weapon in a bar fight',
  'Best thing to throw in a food fight',
  'Best thing to hide behind',
  'Technically edible',
  'Hard to explain to the police',
  'Wrong thing to bring to a funeral',
  'Would confuse a caveman',
  'Would survive the apocalypse',
  'Would scare off a date',
  'Would worry a cashier',
  'A raccoon would want this',
  'A villain would own this',
  'A magician would use this',
  'Your uncle owns three',
  'Somebody’s mom bought this',
  'Most Florida thing here',
  'Only bought at 3 a.m.',
  'Looks guilty',
  'Looks illegal but isn’t',
  'Has watched generations suffer',
  'Should have retired years ago',
  'Smells like middle school',
  'You’d want gloves to touch it',
  'You’d break it within a week',
  'Nobody here has ever cleaned it',
  'Nobody knows what it’s for',
  'Required but pointless',
  'Makes the worst noise',
  'Someone owes us an explanation',
  'Should have been thrown out',
  ...Array.from('ABCDFGHKLMNPRSTW', (letter) => 'Starts with ' + letter),
])

function clean(name, details) {
  const out = {}
  for (const [key, check] of Object.entries(events[name])) {
    const value = check(details[key])
    if (value !== undefined) out[key] = value
  }
  return out
}

/* ---- Sending */

const nav = globalThis.navigator || {}
export const blocked =
  nav.globalPrivacyControl === true || [nav.doNotTrack, globalThis.doNotTrack].some((v) => v === '1' || v === 'yes')

const able = Boolean(KEY) && !blocked && globalThis.location?.hostname === SITE
let on = false
let phone = 'other-other'
let id = ''
let queue = []
let left = MOST
let timer = 0

// A random number for this phone, made the first time it is needed.
function whoever() {
  if (id) return id
  try {
    id = localStorage.getItem(STORE) || ''
  } catch {}
  if (!/^[0-9a-f-]{36}$/.test(id)) {
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    id = hex.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-a$4-$5')
    try {
      localStorage.setItem(STORE, id)
    } catch {}
  }
  return id
}

function flush(leaving) {
  clearTimeout(timer)
  timer = 0
  if (!queue.length) return
  // Plain text needs no extra request to ask for permission first.
  const body = JSON.stringify({ api_key: KEY, sent_at: new Date().toISOString(), batch: queue })
  queue = []
  try {
    if (leaving && nav.sendBeacon) return void nav.sendBeacon(ADDRESS, body)
    fetch(ADDRESS, {
      method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', priority: 'low',
    }).catch(() => {})
  } catch {}
}

export function track(name, details = {}, at = Date.now()) {
  try {
    if (!able || !on || !events[name]) return
    // Each game gets its own share, so a phone stuck in a loop can't use up the month.
    if (name === 'join_finished' || (name === 'hunt_started' && details.round === 1 && !details.sudden)) left = MOST
    if (left-- <= 0) return
    queue.push({
      event: name,
      distinct_id: whoever(),
      timestamp: new Date(at).toISOString(),
      properties: {
        ...clean(name, details),
        phone,
        // The kind of phone, the same for everybody who has one.
        model: device.model, system: device.os, browser: device.browser,
        // No profile and no place. The placeholder stands in for the phone's address.
        $process_person_profile: false,
        $geoip_disable: true,
        $ip: '0.0.0.0',
      },
    })
    if (queue.length >= BATCH) flush()
    else timer = timer || setTimeout(flush, WAIT)
  } catch {}
}

// Turning it off forgets the number and whatever was waiting.
export function allow(value, type) {
  on = Boolean(value)
  if (/^(iphone|android|other)-(chrome|safari|in-app|other)$/.test(type)) phone = type
  if (on) return
  clearTimeout(timer)
  timer = 0
  queue = []
  id = ''
  try {
    localStorage.removeItem(STORE)
  } catch {}
}

if (able) {
  document.addEventListener('visibilitychange', () => document.hidden && flush(true))
  addEventListener('pagehide', () => flush(true))
}
