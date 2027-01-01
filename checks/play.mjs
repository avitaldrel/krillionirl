// One whole game in real browsers, against any address, including the live site:
//   node checks/play.mjs https://krillionirl.com [screenshot folder]
// Four phones join. One is removed, one loses signal while sending, and two are
// still typing when the clock runs out. Takes about 90 seconds.
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join as path } from 'node:path'

const [base = 'http://localhost:3000', shots] = process.argv.slice(2)
const shared = 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules'
const { chromium, devices } = createRequire(path(process.env.PLAYWRIGHT_DIR ?? shared, 'x.js'))('playwright-core')
if (shots) mkdirSync(shots, { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const problems = []
const began = Date.now()
const say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s  ${text}`)
const check = (ok, text) => {
  say(`${ok ? 'ok  ' : 'FAIL'} ${text}`)
  if (!ok) problems.push(text)
}
async function phone(name) {
  const context = await browser.newContext({ ...devices['Pixel 7'], permissions: ['camera'] })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`))
  page.on('console', (m) => {
    // A refused seat is a 403 by design, and a phone we took offline can't load.
    // Cloudflare adds its own visitor script, and our page refuses it.
    if (m.type() === 'error' && !/403|ERR_INTERNET_DISCONNECTED|cloudflareinsights/.test(m.text())) problems.push(`${name}: ${m.text()}`)
  })
  page.as = name
  return page
}
const shot = (page, name) => shots && page.screenshot({ path: path(shots, `${name}.png`) })
async function photo(page, object) {
  await page.click('[data-do=camera]')
  await page.waitForTimeout(900)
  await page.click('[data-cam=shutter]')
  // The camera ignores a tap this soon, so a double tap can't accept a photo unseen.
  await page.waitForTimeout(800)
  await page.click('[data-cam=use]')
  await page.fill('#object', object)
}
const names = ['Ann', 'Ben', 'Cat', 'Dan']
const all = await Promise.all(names.map(phone))
const [ann, ben, cat, dan] = all
const rest = [ann, ben, cat]

try {
  await ann.goto(base)
  await ann.click('[data-do=create]')
  await ann.fill('[name=name]', 'Ann')
  await ann.click('[data-key=rounds][data-value="1"]')
  await ann.click('[data-key=seconds][data-value="60"]')
  await ann.click('form .primary')
  await ann.waitForSelector('.lobby')
  const code = (await ann.innerText('.lobby .code')).trim()
  await Promise.all(
    [ben, cat, dan].map(async (p) => {
      const t = Date.now()
      await p.goto(`${base}/?join=${code}`)
      await p.fill('[name=name]', p.as)
      await p.click('form .primary')
      await p.waitForSelector('.hello')
      say(`     ${p.as} is in after ${Date.now() - t} ms`)
    })
  )
  await ann.waitForFunction(() => /4 players/.test(document.querySelector('main').innerText))
  await shot(ann, '1-lobby')
  check(true, 'four phones in one lobby')

  await ann.click('[aria-label="Remove Dan"]')
  await ann.click('[data-do=remove]')
  await dan.waitForFunction(() => /removed you/i.test(document.body.innerText))
  await dan.goto(`${base}/?join=${code}`)
  await dan.waitForTimeout(2500)
  if (await dan.locator('[name=name]').count()) await dan.click('form .primary').catch(() => {})
  await dan.waitForTimeout(1500)
  check(!(await dan.locator('.hello').count()), 'a removed player stays out after scanning again')

  await ann.click('[data-do=start]')
  await Promise.all(rest.map((p) => p.waitForSelector('.shutter')))
  await shot(ben, '2-hunt')
  check(new Set(await Promise.all(rest.map((p) => p.innerText('.prompt')))).size === 1, 'everyone has the same prompt')

  await photo(ben, 'Waffle iron')
  await ben.click('.compose .primary')
  await ben.waitForSelector('.in')
  await ben.click('[data-do=rename]')
  await ben.fill('#object', 'Waffle iron delu')
  await photo(cat, 'Doorst')
  await shot(cat, '3-typing')
  await photo(ann, 'Stapler')
  await ann.context().setOffline(true)
  await ann.click('.compose .primary')
  await ann.waitForTimeout(6000)
  await shot(ann, '4-offline')
  await ann.context().setOffline(false)
  await ann.waitForSelector('.in', { timeout: 20000 })
  check(true, 'a photo sent without signal arrives when the signal is back')
  await ann.reload()
  await ann.waitForSelector('.in')
  check(true, 'reloading keeps the seat and the photo')

  await Promise.all(rest.map((p) => p.waitForSelector('.gallery', { timeout: 75000 })))
  await shot(ann, '5-vote')
  const seen = await ann.innerText('.gallery')
  check(/Waffle iron delu/i.test(seen), 'a half-typed edit counts at zero')
  check(/Doorst/i.test(seen), 'a half-typed name that was never sent counts at zero')
  const vote = (p, object) => p.click(`[aria-label="Vote for ${object}"]`)
  await Promise.all([vote(ann, 'Doorst'), vote(ben, 'Doorst'), vote(cat, 'Stapler')])
  await Promise.all(rest.map((p) => p.waitForSelector('.winner')))
  await shot(ben, '6-results')
  check(/cat/i.test(await ben.innerText('.winner')), 'the photo with the most votes wins')

  await ann.waitForTimeout(3000)
  for (let i = 0; i < 4 && !(await ann.locator('.final').count()); i++) {
    await ann.click('.dock .primary')
    await ann.waitForTimeout(1500)
  }
  await Promise.all(rest.map((p) => p.waitForSelector('.final')))
  await shot(cat, '7-champion')
  check(/cat/i.test(await cat.innerText('.champion')), 'the champion screen names the winner')
  await ann.click('.dock .primary')
  await Promise.all(rest.map((p) => p.waitForSelector('.shutter')))
  check(true, 'playing again takes everyone along')
} catch (e) {
  problems.push(e.message.split('\n').slice(0, 4).join(' '))
  await Promise.all(all.map((p) => shot(p, `stuck-${p.as}`)))
} finally {
  await browser.close()
}
console.log(problems.length ? `\nProblems:\n${[...new Set(problems)].join('\n')}` : '\nNo problems.')
process.exitCode = problems.length ? 1 : 0
