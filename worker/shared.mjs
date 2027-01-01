export const hour = 3600000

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
