export const hour = 3600000

export function headers(url) {
  const socket = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'self'; connect-src 'self' ${socket}//${url.host}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
  }
}
