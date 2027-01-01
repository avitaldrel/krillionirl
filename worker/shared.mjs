export const hour = 3600000

// Counts by the minute, in memory only. Something that floods a room also keeps it
// awake, so the count lasts for as long as it matters.
export function meter(most, ms = 60_000) {
  let since = 0
  let counts = new Map()
  const at = (key, now) => {
    if (now - since >= ms) [since, counts] = [now, new Map()]
    return counts.get(key) ?? 0
  }
  return {
    full: (key, now = Date.now()) => at(key, now) >= most,
    add(key, now = Date.now()) {
      // Ask first: this may start a new minute with a new map.
      const n = at(key, now)
      counts.set(key, n + 1)
    },
  }
}

// One line of JSON, which Cloudflare's dashboard can filter. Never pass names,
// codes, seats, photos, addresses or anything a player typed.
export function log(event, details) {
  console.warn(JSON.stringify({ event, ...details }))
}
export const fault = (error) => ({
  error: String(error?.stack ?? error).split('\n').slice(0, 4).join(' | '),
  ...(error?.retryable && { retryable: true }),
  ...(error?.overloaded && { overloaded: true }),
})

// Cloudflare has no code for this, only words, such as "Exceeded allowed rows
// written in Durable Objects free tier." It ends at midnight UTC.
export const overLimit = (error) => /\bfree (?:tier|plan)\b|\bdaily\b.*\blimit/i.test(String(error?.message))
