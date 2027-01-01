// Anonymous counts of how games go, sent straight to PostHog without its library.
//
// track(name, details)   counts something. Only what is listed in `events` gets out
// allow(on)              follows the switch in Settings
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
const prompt = (v) => (known.has(v) || /^Starts with [A-Z]$/.test(v) ? v : undefined)

const goal = one('join', 'room', 'solo')
const via = one('qr', 'link', 'code', 'return', 'direct')
const why = one('code', 'full', 'locked', 'removed', 'offline', 'timeout', 'server', 'busy', 'limit', 'other', 'none')
const judge = one('mix', 'niche', 'funny', 'weird')
const camera = one('find', 'picture')
const moves = one('join', 'photo', 'name', 'vote', 'start', 'next', 'skip', 'picture', 'lock', 'remove')

const events = {
  page_opened: { via },
  join_started: { goal, via },
  join_finished: { goal, via, seconds: number, tries: number },
  join_failed: { goal, via, seconds: number, tries: number, reason: why, quit: yes },
  room_created: { rounds: number, seconds: number, judge, solo: yes, own_prompts: number },
  hunt_started: { round: number, rounds: number, seconds: number, players: number, judge, solo: yes, sudden: yes, host: yes, prompt },
  camera_opened: { for: camera },
  camera_blocked: { for: camera, reason: one('blocked', 'insecure', 'unsupported', 'load') },
  photo_taken: { seconds: number },
  photo_retaken: { seconds: number, shots: number },
  photo_sent: { seconds: number, upload: number, kilobytes: number, shots: number, named: yes, replaced: yes, auto: yes },
  auto_sent: { when: one('zero', 'hidden'), named: yes, photo: yes },
  prompt_swapped: { prompt, seconds: number },
  vote_cast: { seconds: number, sudden: yes },
  // The host's phone counts these two, so each round and game counts once.
  round_finished: { round: number, rounds: number, players: number, photos: number, votes: number, judge, solo: yes, sudden: yes, prompt },
  game_finished: { players: number, rounds: number, solo: yes },
  play_again: { players: number, solo: yes },
  request_slow: { kind: moves, seconds: number, result: one('ok', 'late', 'refused', 'offline', 'timeout', 'server', 'busy', 'limit', 'other', 'left') },
  settings_changed: { setting: one('effects', 'music', 'vibration', 'stats', 'burst', 'mute'), on: yes },
}

// Copied from prompts.mjs, which only the server has. A prompt that is missing here
// is simply not sent.
const known = new Set([
  'Worth less than shipping',
  'Has more than ten holes',
  'Does only one job',
  'Holds only one thing',
  'Smaller than a coin',
  'Longer than your arm',
  'Thinner than a credit card',
  'Made of rubber',
  'Entirely metal',
  'Made from a plant',
  'Imitates another material',
  'See-through',
  'Adjustable',
  'Can be folded',
  'Comes in pairs',
  'Made to be stacked',
  'Bolted down',
  'Has a hinge',
  'Has a lid',
  'Has a button',
  'Has teeth',
  'Has wheels',
  'Has a hidden part',
  'Has a face on it',
  'Has a warning on it',
  'Has a year on it',
  'Has a diagram on it',
  'Has a sticker on it',
  'Has two languages on it',
  'Has been written on',
  'Has a mascot',
  'Has more than five colors',
  'Named after a person',
  'Brand nobody has heard of',
  'Makes a bold claim',
  'Nobody reads it',
  'Nobody knows the price',
  'Nobody would steal it',
  'Nobody buys just one',
  'Nobody admits choosing it',
  'Nobody has cleaned it lately',
  'Most people can’t name it',
  'Only professionals need this',
  'Hard to explain',
  'Measures something',
  'Stores information',
  'Keeps something closed',
  'Protects something else',
  'There for safety',
  'Only there for decoration',
  'Makes a noise',
  'Makes the worst noise',
  'Runs on batteries',
  'Your phone replaced it',
  'Replaced by a website',
  'Older than you',
  'Older than the internet',
  'Didn’t exist in 1990',
  'Looks decades old',
  'Outlasted its warranty',
  'Repaired at least once',
  'Not worth fixing',
  'Missing a part',
  'Held together with tape',
  'Has a permanent stain',
  'Only works sometimes',
  'Still waiting for repairs',
  'Should have been thrown out',
  'Made to be thrown away',
  'Not where it belongs',
  'Hasn’t moved in a year',
  'Kept just in case',
  'Used once a year',
  'Never used as intended',
  'Always running out',
  'Last one left',
  'Looks expensive but isn’t',
  'Trying to look expensive',
  'Too good to use',
  'Costs more than lunch',
  'Too much packaging',
  'Needs another purchase',
  'Needs assembly',
  'Two products in one',
  'Solves a tiny problem',
  'Badly designed',
  'Unnecessarily large',
  'Pointlessly scented',
  'Comes in too many colors',
  'Terrible gift',
  'Hard to clean',
  'Hard to carry home',
  'Impossible to wrap',
  'Touched by everyone',
  'Wouldn’t survive a fall',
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
    if (name === 'join_finished' || name === 'play_again') left = MOST
    if (left-- <= 0) return
    queue.push({
      event: name,
      distinct_id: whoever(),
      timestamp: new Date(at).toISOString(),
      properties: {
        ...clean(name, details),
        phone,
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
