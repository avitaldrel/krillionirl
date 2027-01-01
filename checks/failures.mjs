// Makes real browsers fail in each way the counter knows, then reads /health.
//   node checks/failures.mjs https://krillionirl-test.avitaldrel.workers.dev
// Never run this on the live site: it would spoil the real numbers.
import { takeSlot } from './slot.mjs'
import { localGame } from './local-game.mjs'
import { createRequire } from 'node:module'
import { join as path } from 'node:path'

await takeSlot()
const [requested] = process.argv.slice(2)
const base = requested ?? await localGame()
console.log('Checking', base)
if (new URL(base).hostname.endsWith('krillionirl.com')) throw Error('Not on the live site.')
const shared = 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules'
const { chromium, devices } = createRequire(path(process.env.PLAYWRIGHT_DIR ?? shared, 'x.js'))('playwright-core')
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })

const totals = async () => {
  const page = await (await fetch(`${base}/health?fresh=${Date.now()}`)).text()
  return page.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').split('Last 7 days')[0]
}
const api = async (body) =>
  (await fetch(`${base}/api${body.code ? '?room=' + body.code : ''}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })).json()
const room = () =>
  api({ action: 'create', name: 'Host', rounds: 3, seconds: 180, key: crypto.randomUUID() })

// Opens a page, breaks it in one way, tries to join, then lets reports through.
async function fail(name, { code, before, after, give = 3000 }) {
  const context = await browser.newContext(devices['Pixel 7'])
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  try {
    await page.goto(`${base}/?join=${code}`)
    await page.waitForSelector('[name=name]')
    await before?.(page)
    await page.fill('[name=name]', name)
    await page.click('form .slab')
    await page.waitForTimeout(give)
    await after?.(page)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    // Reports wait on the phone until the page opens again.
    await page.goto(base)
    await page.waitForTimeout(3000)
    console.log('did', name)
  } catch (e) {
    console.log('FAIL', name, e.message.split('\n')[0])
    process.exitCode = 1
  }
  await context.close()
}
const answer = (status, error) => (page) =>
  page.route('**/api*', (r) => r.fulfill({ status, json: { error } }))
const [open, locked] = await Promise.all([room(), room()])
await api({ action: 'lock', locked: true, code: locked.code, token: locked.token })
console.log('before:', await totals())
await Promise.all([
  fail('Code', { code: '000' }),
  fail('Locked', { code: locked.code }),
  fail('Offline', { code: open.code, before: (p) => p.route('**/api*', (r) => r.abort()), give: 12000 }),
  fail('Server', { code: open.code, before: answer(503, 'Down'), give: 12000 }),
  fail('Busy', { code: open.code, before: answer(429, 'Busy'), give: 12000 }),
  fail('Silent', { code: open.code, before: (p) => p.route('**/api*', () => {}), give: 30000 }),
  fail('Camera', {
    code: open.code,
    after: async (p) => {
      await p.waitForSelector('body[data-scene=lobby]', { state: 'attached' })
      await api({ action: 'join', name: 'Three', key: crypto.randomUUID(), code: open.code })
      await api({ action: 'start', code: open.code, token: open.token })
      await p.waitForSelector('[data-do=camera]')
      await p.click('[data-do=camera]')
      await p.waitForTimeout(2000)
    },
  }),
])
await browser.close()
// The health page is rebuilt once a minute.
await new Promise((done) => setTimeout(done, 30000))
console.log('after: ', await totals())
