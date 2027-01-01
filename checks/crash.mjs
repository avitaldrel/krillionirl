// Kills pages and breaks code in real browsers, then reads what /health says.
//   node checks/crash.mjs            starts its own server on this computer
// It also pretends to be the live site, without reaching it, to see that a browser
// run by a program is never counted there. Takes about 40 seconds.
import { takeSlot } from './slot.mjs'
import { createRequire } from 'node:module'
import { join as path } from 'node:path'
import { createServer } from '../server.mjs'

await takeSlot()
const shared = 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules'
const { chromium, devices } = createRequire(path(process.env.PLAYWRIGHT_DIR ?? shared, 'x.js'))('playwright-core')
const problems = []
const check = (ok, text, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}${ok ? '' : ' ' + more}`)
  if (!ok) problems.push(text)
}
const serve = async () => {
  const answers = []
  const server = createServer(answers)
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const base = `http://localhost:${server.address().port}`
  const health = async () => (await (await fetch(base + '/health')).text()).split('<section>').find((s) => s.includes('last 30 days'))
  return { base, health, server, answers }
}
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

async function enter(page, address, name) {
  page.setDefaultTimeout(15000)
  await page.goto(address)
  // The home screen asks for the name beside Host. An invitation asks for it with Join.
  await page.fill('[name=name]', name)
  await page.click((await page.locator('[data-do=host]').count()) ? '[data-do=host]' : 'form .slab')
  await page.waitForSelector('body[data-scene=lobby]', { state: 'attached' })
}
const codeOf = (page) => page.evaluate(() => new URLSearchParams(location.search).get('join'))
const kill = async (context, page) => {
  const line = await context.newCDPSession(page)
  const gone = new Promise((done) => page.once('crash', done))
  line.send('Page.crash').catch(() => {})
  await gone
}

async function crashes() {
  const { base, health, server } = await serve()
  const phone = () => browser.newContext(devices['Pixel 7'])
  const [one, two, three] = await Promise.all([phone(), phone(), phone()])
  const host = await one.newPage()
  await enter(host, base, 'Ann')
  const code = await codeOf(host)
  const guest = await two.newPage()
  await enter(guest, `${base}/?join=${code}`, 'Ben')
  // This one meets a mistake in our code, reloads and leaves properly.
  const third = await three.newPage()
  await third.route('**/scene.js', (r) => r.abort())
  await third.route('**/app.js', async (r) => {
    const reply = await r.fetch()
    await r.fulfill({ response: reply, body: (await reply.text()) + '\nsetInterval(() => { null.Sam }, 500)\n' })
  })
  await enter(third, `${base}/?join=${code}`, 'Cat')
  await third.reload()
  await third.waitForSelector('body[data-scene=lobby]', { state: 'attached' })
  await wait(3500)
  await third.close({ runBeforeUnload: false })
  await kill(two, guest)
  const again = await two.newPage()
  await again.goto(base)
  await wait(24000)
  const page = await health()
  const text = page.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  check(/crashed for 1 of 3 players/.test(text), 'a page that died in a game counts once, and closing or reloading does not', text)
  check(/In the lobby 1 /.test(text), 'it says where', text)
  check(/Error app\.js:\d+ \d/.test(text) && !/Sam/.test(text), 'a mistake in the code shows its file and line, and not its message', text)
  check(/Pixel 7 3 1 \d/.test(text), 'it says which phone', text)
  await Promise.all([one, two, three].map((c) => c.close()))
  server.close()
}

// The real address, answered by this computer. Nothing reaches the internet.
async function live(robot) {
  const { base, health, server } = await serve()
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' })
  // This person's browser also asks not to be tracked, which doesn't turn the stats off.
  if (!robot) await context.addInitScript(() => {
    for (const [key, value] of [['webdriver', false], ['globalPrivacyControl', true], ['doNotTrack', '1']])
      Object.defineProperty(Navigator.prototype, key, { get: () => value, configurable: true })
  })
  const sent = []
  const creates = []
  await context.route('**/*', async (r) => {
    const url = new URL(r.request().url())
    if (url.hostname !== 'krillionirl.com') {
      sent.push(...(JSON.parse(r.request().postData() || '{}').batch ?? []))
      return r.fulfill({ status: 200, body: '{}' })
    }
    if (url.pathname === '/api') creates.push(JSON.parse(r.request().postData()))
    const reply = await fetch(base + url.pathname + url.search, {
      method: r.request().method(), headers: { 'content-type': 'application/json' }, body: r.request().postData() ?? undefined,
    })
    await r.fulfill({ status: reply.status, contentType: reply.headers.get('content-type'), body: Buffer.from(await reply.arrayBuffer()) })
  })
  const page = await context.newPage()
  await enter(page, 'https://krillionirl.com/', 'Ann')
  await wait(11500)
  const text = (await health()).replace(/<[^>]+>/g, ' ')
  const create = creates.find((b) => b.action === 'create')
  if (robot) {
    check(create.test === true && !create.attempt, 'a robot on the live site opens a test room')
    check(!sent.length && /Nobody has played yet/.test(text), 'nothing about it is counted or sent to PostHog', JSON.stringify(sent))
  } else {
    check(!create.test && /of 1 players/.test(text), 'a person on the live site is counted', text)
    check(sent.length && sent.every((e) => e.properties.model === 'Pixel 7' && /^Chrome \d/.test(e.properties.browser)),
      'PostHog hears which phone it is', JSON.stringify(sent[0]))
    const asks = await page.evaluate(() => navigator.globalPrivacyControl === true && navigator.doNotTrack === '1')
    check(asks && sent.length, 'a browser that asks not to be tracked is counted too')
    await page.click('[data-do=menu]')
    const button = page.locator('[data-do=stats]')
    const before = await button.getAttribute('aria-checked')
    await button.click()
    const after = await button.getAttribute('aria-checked')
    check(before === 'true' && after === 'false', 'the menu shows the stats on, and turns them off', before + ' ' + after)
    sent.length = 0
    await page.reload()
    await page.waitForSelector('body[data-scene=lobby]', { state: 'attached' })
    await wait(11500)
    check(!sent.length, 'once turned off, nothing is sent, even after a reload', JSON.stringify(sent))
  }
  await context.close()
  server.close()
}
try {
  await Promise.all([crashes(), live(true), live(false)])
} catch (error) {
  check(false, 'the checks ran', error.message)
}
await browser.close()
console.log(problems.length ? `\n${problems.length} problems.` : '\nNo problems.')
process.exit(problems.length ? 1 : 0)
