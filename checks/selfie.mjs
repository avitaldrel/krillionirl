// The selfie opens by itself once a name is sent. It must never keep anybody out.
//   node checks/selfie.mjs [address]
// A host and a guest each try a camera that is blocked, missing, busy, silent, not
// there at all, or whose code never loads. Then a host with a working camera
// refreshes, and nothing may cover the QR code. Takes about 20 seconds.
import { createRequire } from 'node:module'
import { join as path } from 'node:path'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const shared = 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules'
const { chromium, devices } = createRequire(path(process.env.PLAYWRIGHT_DIR ?? shared, 'x.js'))('playwright-core')
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const problems = []

const refuse = (name) => `navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('No', '${name}') }`
const cameras = {
  blocked: refuse('NotAllowedError'),
  missing: refuse('NotFoundError'),
  busy: refuse('NotReadableError'),
  silent: 'navigator.mediaDevices.getUserMedia = () => new Promise(() => {})',
  'not there': "Object.defineProperty(Navigator.prototype, 'mediaDevices', { get: () => undefined })",
  'not loaded': '',
  working: "navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = c.height = 480; c.getContext('2d').fillRect(0, 0, 480, 480); return c.captureStream(10) }",
}
async function phone(camera) {
  const context = await browser.newContext(devices['Pixel 7'])
  context.setDefaultTimeout(30000)
  await context.addInitScript(cameras[camera])
  if (camera === 'not loaded') await context.route(/camera\.js/, (route) => route.abort())
  const page = await context.newPage()
  page.on('pageerror', (e) => problems.push(`${camera}: ${e.message}`))
  return page
}
// In the lobby with nothing on top of it. A camera that never answers needs one tap.
async function settled(page, camera) {
  await page.waitForSelector('.lobby')
  if (camera === 'silent') await page.click('#krl-camera [data-cam=close]')
  await page.waitForFunction(() => !document.querySelector('#krl-camera'))
  await page.waitForTimeout(600)
  if (!(await page.locator('.lobby .mine .emo').isVisible())) throw Error('something covers the lobby')
}
await Promise.all(Object.keys(cameras).filter((c) => c !== 'working').map(async (camera) => {
  try {
    const host = await phone(camera)
    await host.goto(base)
    // The name is asked before or after Host.
    const first = host.locator('.home:not(.ask) [name=name]')
    await host.waitForSelector('[data-do=host]')
    if (await first.count()) await first.fill('Host')
    await host.click('[data-do=host]')
    if (!(await first.count())) {
      const later = host.locator('.ask [name=name]')
      await Promise.race([later.waitFor().catch(() => {}), host.waitForSelector('.lobby')])
      if (await later.count()) {
        await later.fill('Host')
        await host.click('.ask .slab')
      }
    }
    await settled(host, camera)
    if (await host.locator('[data-do=start]').getAttribute('aria-disabled') !== 'true') throw Error('Start looks ready for a host alone')
    const code = (await host.innerText('.number')).trim()
    const guest = await phone(camera)
    await guest.goto(`${base}/?join=${code}`)
    await guest.fill('[name=name]', 'Guest')
    await guest.click('.ask .slab')
    await settled(guest, camera)
    if (await host.locator('[data-do=start]').getAttribute('aria-disabled') !== 'true') throw Error('Start looks ready for two')
    await guest.evaluate((code) => fetch('/api?room=' + code, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'join', code, name: 'Third', key: crypto.randomUUID() }) }), code)
    await host.click('[data-do=start][aria-disabled=false]')
    await guest.waitForSelector('[data-do=camera]')
    console.log(`ok   ${camera}: host and guest get in and start`)
  } catch (error) {
    problems.push(`${camera}: ${error.message.split('\n')[0]}`)
    console.log(`FAIL ${problems.at(-1)}`)
  }
}))
try {
  const host = await phone('working')
  await host.goto(base)
  await host.click('[data-do=host]')
  await host.fill('.ask [name=name]', 'Host')
  await host.click('.ask .slab')
  await host.click('#krl-camera[data-stage=live] [data-cam=close]')
  // Even when the phone has forgotten that it asked.
  await host.evaluate(() => localStorage.setItem('krillionirl', JSON.stringify({ ...JSON.parse(localStorage.getItem('krillionirl')), asked: '' })))
  await host.reload()
  await host.waitForSelector('.lobby .qr svg')
  await host.waitForTimeout(4000)
  if (await host.locator('#krl-camera').count()) throw Error('the selfie covers the QR code')
  console.log('ok   working: it opens for a host, and a refresh never covers the QR code')
} catch (error) {
  problems.push(`working: ${error.message.split('\n')[0]}`)
  console.log(`FAIL ${problems.at(-1)}`)
}
console.log(problems.length ? `\n${problems.length} problems` : '\nNobody was kept out.')
// Chrome can hang while it closes on a busy computer. That says nothing about the game.
await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 5000))])
process.exit(problems.length ? 1 : 0)
