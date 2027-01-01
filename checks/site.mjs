// Is the site up, can people play, and can search engines find it? Needs only Node.
//   node checks/site.mjs                        the live site
//   node checks/site.mjs <address>              a test copy or this computer
// It opens one tiny room and leaves it. Nothing is counted at /health or in the
// answers, so it is safe on the live site. GitHub runs it every hour and emails
// when it fails: .github/workflows/site.yml.
import { setTimeout as sleep } from 'node:timers/promises'

const base = (process.argv[2] ?? 'https://krillionirl.com').replace(/\/$/, '')
const live = new URL(base).hostname === 'krillionirl.com'
const problems = []
const check = async (text, work) => {
  // One lost packet is not news. Twice in a row is.
  for (let tries = 1; ; tries++)
    try {
      await work()
      return console.log('ok   ' + text)
    } catch (error) {
      if (tries === 2) {
        problems.push(text)
        return console.log(`FAIL ${text}: ${error.cause?.code ?? error.message}`)
      }
      await sleep(5000)
    }
}
const expect = (ok, why) => {
  if (!ok) throw Error(why)
}
const get = (url, options) =>
  fetch(new URL(url, base), { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options })
const file = async (path, type) => {
  const res = await get(path)
  const body = await res.arrayBuffer()
  expect(res.status === 200, `${path} answered ${res.status}`)
  expect(res.headers.get('content-type')?.startsWith(type), `${path} is ${res.headers.get('content-type')}`)
  expect(body.byteLength, `${path} is empty`)
  return new TextDecoder().decode(body)
}

/* ---- Pages and files */

const pages = [
  check('the page opens with everything it names', async () => {
    const page = await file('/', 'text/html')
    const named = [...page.matchAll(/(?:href|src)="(\/[\w./-]+\.\w+)"/g)].map((m) => m[1])
    const scripts = named.filter((path) => path.endsWith('.js'))
    expect(scripts.length >= 3, 'the page names no scripts')
    for (const path of new Set(named)) {
      const text = await file(path, '')
      // What a script or the styles load next.
      for (const [, next] of text.matchAll(path.endsWith('.js') ? /\bfrom '(\.\/[\w-]+\.js)'/g : path.endsWith('.css') ? /url\(['"]?(\/[\w./-]+)/g : /$^()/g))
        await file(new URL(next, base + path).pathname, '')
    }
  }),
  check('bookmark icons are there', async () => {
    await file('/favicon.ico', 'image/')
    await file('/apple-touch-icon.png', 'image/png')
  }),
  check('the link preview has its picture', async () => {
    const image = /property="og:image" content="([^"]+)"/.exec(await file('/', 'text/html'))?.[1]
    expect(image, 'no og:image')
    await file(new URL(image).pathname, 'image/')
  }),
  check('/health can be read', async () => {
    const page = await file('/health', 'text/html')
    const today = page.split('Last 7 days')[0]
    expect(!/free limit was used up/.test(today), 'people were turned away today: the free limit was used up')
  }),
]
// Only Cloudflare serves these addresses this way, not `npm start`.
if (!/localhost|127\.0\.0\.1/.test(base) || process.argv.includes('--worker')) pages.push(
  check('robots.txt and the sitemap lead to pages that open', async () => {
    const robots = await file('/robots.txt', 'text/plain')
    expect(/^Sitemap: https:\/\/krillionirl\.com\/sitemap\.xml/m.test(robots), 'robots.txt names no sitemap')
    expect(!/^Disallow: \/\s*$/m.test(robots), 'robots.txt blocks everything')
    const found = [...(await file('/sitemap.xml', '')).matchAll(/<loc>https:\/\/krillionirl\.com(.*?)<\/loc>/g)]
    expect(found.length, 'the sitemap is empty')
    for (const [, path] of found) {
      const page = await file(path, 'text/html')
      expect(!/noindex/.test(page), path + ' asks not to be indexed')
      expect(/<title>/.test(page) && /name="description"/.test(page), path + ' has no title or description')
    }
  }),
  check('a wrong address gets a helpful page', async () => {
    const res = await get('/no-such-page')
    expect(res.status === 404, `answered ${res.status}`)
    expect(/Open KRILLIONIRL/.test(await res.text()), 'no way back to the game')
  })
)
if (live) pages.push(
  check('every other address leads here and keeps ?join=', async () => {
    for (const from of ['http://krillionirl.com', 'https://www.krillionirl.com', 'https://krillionirl.vercel.app']) {
      const to = (await get(from + '/?join=ABC')).headers.get('location')
      expect(to === 'https://krillionirl.com/?join=ABC', `${from} leads to ${to}`)
    }
  }),
  check('search engines are let in', async () => {
    expect(!/noindex/.test((await get('/')).headers.get('x-robots-tag') ?? ''), 'x-robots-tag says noindex')
  })
)

/* ---- A game */

async function move(data) {
  const res = await get('/api' + (data.code ? '?room=' + data.code : ''), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  })
  const body = await res.json()
  expect(res.ok, `${data.action} answered ${res.status} ${body.error}`)
  return body
}
// The smallest picture that counts as one.
const photo = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, ...Array(200).fill(7), 0xff, 0xd9]).toString('base64')

const game = check('three phones can open a room, join, hear each other and send a photo', async () => {
  const host = await move({ action: 'create', name: 'Check', rounds: 1, seconds: 180, key: crypto.randomUUID() })
  const { code } = host
  const seats = [host.token]
  try {
    if (host.live) {
      const socket = new WebSocket(`${base.replace('http', 'ws')}/live?code=${code}&token=${host.token}`)
      const heard = new Promise((done, fail) => {
        socket.onmessage = ({ data }) => data.includes('Check two') && done()
        socket.onerror = socket.onclose = () => fail(Error('the live socket closed'))
        setTimeout(() => fail(Error('no live update after 10 s')), 10000).unref()
      })
      heard.catch(() => {})
      const guest = await move({ action: 'join', code, name: 'Check two', key: crypto.randomUUID() })
      seats.unshift(guest.token)
      await heard
      socket.onclose = null
      socket.close()
    } else seats.unshift((await move({ action: 'join', code, name: 'Check two', key: crypto.randomUUID() })).token)
    seats.unshift((await move({ action: 'join', code, name: 'Check three', key: crypto.randomUUID() })).token)
    const { huntId } = await move({ action: 'start', code, token: host.token })
    const sent = await move({ action: 'submit', code, token: seats[0], photo, object: 'Check', huntId })
    expect(sent.mine?.src, 'the photo was not kept')
    await file(sent.mine.src, 'image/jpeg')
  } finally {
    // The one with the photo leaves first, so the round never ends and no answer is kept.
    for (const token of seats) await move({ action: 'leave', code, token }).catch(() => {})
  }
})

await Promise.all([...pages, game])
console.log(problems.length ? `\n${problems.length} not right at ${base}` : `\nAll good at ${base}`)
process.exit(problems.length ? 1 : 0)
