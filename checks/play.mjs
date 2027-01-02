// One whole game in real browsers. On the live site it is a test room, so nothing
// is counted. On the test copy its players are counted like anybody's.
//   node checks/play.mjs https://krillionirl-test.avitaldrel.workers.dev [screenshot folder]
// Four phones join. One is removed, one loses signal while sending, and two are
// still typing when the clock runs out. Takes about 90 seconds.
import { takeSlot } from './slot.mjs'
import { localGame } from './local-game.mjs'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join as path } from 'node:path'

await takeSlot()
const [requested, shots] = process.argv.slice(2)
const base = requested ?? await localGame()
console.log('Checking', base)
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
  await page.waitForSelector('#krl-camera[data-stage=live]')
  // The shutter ignores a tap this soon, so a double tap can't take a photo unseen.
  await page.waitForTimeout(700)
  await page.click('[data-cam=shutter]')
  await page.fill('#object', object)
}
// The prompt again, the winner's photo, the name, then the scores. Says what each step showed.
// The page takes its own notes, because the first step lasts 1.7 seconds and a busy
// computer can look too late.
const reveal = (page) =>
  page.evaluate(() => new Promise((done, fail) => {
    const seen = {}
    const look = () => {
      const step = document.querySelector('.reveal')?.dataset.step
      // Until it starts over, this may still be the end of the last one.
      if (step === undefined || seen[step] || (step !== '-1' && !seen['-1'])) return
      seen[step] = {}
      // By then the step has settled.
      setTimeout(() => {
        const main = document.querySelector('main')
        const now = main.querySelector('.reveal')?.dataset.step
        if (now !== step) return fail(Error(`step ${step} of the reveal was gone after 200 ms`))
        const photo = main.querySelector('.won').getBoundingClientRect()
        Object.assign(seen[step], { text: main.innerText.trim(), photo: photo.height / innerHeight, slab: Boolean(main.querySelector('.slab')?.offsetHeight) })
        if (step !== '2') return
        watch.disconnect()
        done(seen)
      }, 200)
    }
    const watch = new MutationObserver(look)
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-step'] })
    look()
    setTimeout(() => fail(Error('the reveal never finished')), 90000)
  }))
const names = ['Ann', 'Ben', 'Cat', 'Dan']
const all = await Promise.all(names.map(phone))
const [ann, ben, cat, dan] = all
const rest = [ann, ben, cat]

try {
  await ann.goto(base)
  check(await ann.locator('.floors section').count() === 3, 'home shows exactly three how-to-play steps')
  await ann.click('[data-do=host]')
  await ann.fill('[name=name]', 'Ann')
  await ann.click('form .slab')
  await ann.waitForSelector('.lobby .qr svg')
  await ann.waitForSelector('#krl-camera[data-stage=live]')
  await shot(ann, '0-selfie')
  await ann.click('#krl-camera [data-cam=close]')
  check(!(await ann.locator('#krl-camera').count()), 'a host taps Host, types a name, gets the selfie, and Skip leads to the QR code')
  await shot(ann, '0-alone')
  const audio = ann.locator('header [data-do=sound]')
  await audio.click()
  check(await audio.innerText() === 'Unmute', 'host can mute directly from the lobby')
  await audio.click()
  check(await audio.innerText() === 'Mute', 'host can restore sound in one tap')
  // An iPhone 13 with Safari's bars showing. The links were once pushed out of sight.
  const tall = ann.viewportSize()
  await ann.setViewportSize({ width: 390, height: 664 })
  check(await ann.evaluate(() => document.querySelector('[data-do=copy]').getBoundingClientRect().bottom <= document.querySelector('.launch').getBoundingClientRect().top && document.querySelector('[data-do=start]').getBoundingClientRect().bottom <= innerHeight), 'a host alone on a short phone sees every button')
  await ann.setViewportSize(tall)
  const code = (await ann.innerText('.lobby .number')).trim()
  await ann.click('[data-do=enlarge]')
  check(await ann.evaluate(() => document.querySelector('.huge .qr svg').getBoundingClientRect().width > innerWidth * 0.8) && (await ann.innerText('.huge .number')).trim() === code, 'a tap makes the QR code as wide as the phone')
  await ann.click('.huge .qr')
  await ann.click('.lobby [data-do=menu]')
  await ann.click('[data-do=options]')
  check(await ann.locator('[data-key=rounds][data-value="5"]').getAttribute('aria-pressed') === 'true', 'new host room defaults to five rounds')
  check(await ann.locator('[data-key=seconds][data-value="90"]').getAttribute('aria-pressed') === 'true', 'new host room defaults to ninety seconds')
  check((await ann.locator('[data-key=rounds]').evaluateAll(bs => bs.map(b => Number(b.dataset.value)))).join(',') === '3,5,8', 'host can choose 3, 5 or 8 rounds')
  await ann.click('[data-key=rounds][data-value="3"]')
  await ann.click('[data-key=seconds][data-value="60"]')
  await ann.click('form .slab')
  await ann.waitForSelector('.lobby')
  await Promise.all(
    [ben, cat, dan].map(async (p) => {
      const t = Date.now()
      await p.goto(`${base}/?join=${code}`)
      await p.fill('[name=name]', p.as)
      await p.click('form .slab')
      // The seat comes first, and then the selfie opens by itself over the lobby.
      await p.waitForSelector('body[data-scene=lobby] .lobby')
      say(`     ${p.as} is in after ${Date.now() - t} ms`)
      await p.waitForSelector('#krl-camera[data-stage=live]')
      if (p === ben) {
        await p.waitForTimeout(700)
        await p.click('[data-cam=shutter]')
      } else {
        await p.click('[data-cam=other]')
        await p.click('.emojis button')
      }
      await p.waitForSelector(`.lobby .faces:has-text("${p.as}")`)
    })
  )
  const four = () => ['Ann', 'Ben', 'Cat', 'Dan'].every((name) => document.querySelector('.faces')?.innerText.includes(name))
  await Promise.all(all.map((p) => p.waitForFunction(four)))
  await ann.waitForFunction(() => document.querySelectorAll('.faces img').length === 1 && document.querySelectorAll('.faces .emo').length >= 2)
  for (const guest of [ben, cat, dan]) {
    await guest.waitForSelector('.guest-lobby .qr svg')
    check(await guest.locator('.guest-lobby .number').innerText() === code &&
      await guest.locator('.guest-lobby [data-do=copy]').isVisible() &&
      !(await guest.locator('.guest-lobby [data-do=start]').count()) &&
      !(await guest.locator('.guest-lobby [data-do=lock]').count()), `${guest.as} sees room QR and copy link, no Start or unlock`)
    await guest.click('.guest-lobby [data-do=enlarge]')
    await guest.waitForSelector('.huge .qr svg')
    await guest.click('.huge .qr')
  }
  // Use the actual copy action and verify its payload rather than just its label.
  await cat.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async value => { window.copiedInvite = value }
    } })
  })
  await cat.click('.guest-lobby [data-do=copy]')
  check(await cat.evaluate(code => new URL(window.copiedInvite).searchParams.get('join') === code, code), 'guest can copy the correct room invite')
  await shot(ann, '1-lobby')
  check(true, 'four phones in one lobby, one with a selfie and two with an emoji')

  await ann.click('[data-do=menu]')
  await ann.click('[data-do=players]')
  await ann.click('[aria-label="Remove Dan"]')
  await ann.click('[data-do=remove]')
  await dan.waitForFunction(() => /removed you/i.test(document.body.innerText))
  await dan.goto(`${base}/?join=${code}`)
  await dan.waitForTimeout(2500)
  if (await dan.locator('[name=name]').count()) await dan.click('form .slab').catch(() => {})
  await dan.waitForTimeout(1500)
  check(!(await dan.locator('body[data-scene=lobby]').count()), 'a removed player stays out after scanning again')

  await ann.click('[data-do=start]')
  await Promise.all(rest.map((p) => p.waitForSelector('.tutorial .steps')))
  const introSteps = await Promise.all(rest.map((p) => p.locator('.tutorial .steps li span').allTextContents()))
  check(introSteps.every(steps => steps.length === 3 && steps[2] === 'Vote for the most niche one'), 'every phone has three readable tutorial directions ending in voting')
  await Promise.all(rest.map((p) => p.waitForSelector('[data-do=camera]', { timeout: 20000 })))
  await shot(ben, '2-hunt')
  const plain = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase()
  const prompts = new Set((await Promise.all(rest.map((p) => p.innerText('.prompt')))).map(plain))
  check(prompts.size === 1, 'everyone has the same prompt')

  await photo(ben, 'Waffle iron')
  await ben.click('.compose .slab')
  await ben.waitForSelector('.sent')
  await ben.click('[data-do=rename]')
  await ben.fill('#object', 'Waffle iron delu')
  await photo(cat, 'Doorst')
  await shot(cat, '3-typing')
  check(prompts.has(plain(await cat.innerText('.compose h1'))), 'the prompt stays in sight while a photo gets its name')
  await photo(ann, 'Stapler')
  await ann.context().setOffline(true)
  await ann.click('.compose .slab')
  await ann.waitForTimeout(6000)
  await shot(ann, '4-offline')
  await ann.context().setOffline(false)
  await ann.waitForSelector('.sent', { timeout: 20000 })
  check(true, 'a photo sent without signal arrives when the signal is back')
  await ann.reload()
  await ann.waitForSelector('.sent')
  check(true, 'reloading keeps the seat and the photo')

  await Promise.all(rest.map((p) => p.waitForSelector('.gallery', { timeout: 75000 })))
  await shot(ann, '5-vote')
  const seen = await ann.innerText('.gallery')
  check(/Waffle iron delu/i.test(seen), 'a half-typed edit counts at zero')
  check(/Doorst/i.test(seen), 'a half-typed name that was never sent counts at zero')
  check(!/Stapler/i.test(seen), 'nobody is offered their own photo')
  check(await ann.locator('.gallery [data-do=vote]').count() === 2, 'every photo has its own Vote button')
  check(await ann.locator('.gallery img').evaluateAll(imgs => imgs.every(img => getComputedStyle(img).objectFit === 'contain')), 'voting photos are shown uncropped')
  check(await ann.locator('.gallery [data-do=vote]').first().evaluate(b => getComputedStyle(b).backgroundColor === getComputedStyle(document.documentElement).getPropertyValue('--go').trim() || getComputedStyle(b).backgroundColor === 'rgb(241, 231, 211)'), 'vote action uses cream, not red')
  // A tap this soon was meant for the screen before.
  await ann.waitForTimeout(700)
  const vote = async (p, object) => {
    await p.click(`.gallery .find:has-text("${object}") [data-do=vote]`)
  }
  const opened = Promise.all(rest.map(reveal))
  await vote(ann, 'Doorst')
  await vote(ben, 'Doorst')
  await shot(ben, '5-voted')
  // One phone watches sideways, where the photo has the least room.
  const upright = ben.viewportSize()
  await ben.setViewportSize({ width: 844, height: 390 })
  await vote(cat, 'Stapler')
  const [, sideways, results] = await opened
  await shot(ben, '6-results-sideways')
  await shot(cat, '6-results')
  await ben.setViewportSize(upright)
  check([sideways, results].every((r) => prompts.has(plain(r[-1].text)) && !r[-1].slab), 'the result starts with the prompt and nothing else')
  check([0, 1].every((step) => sideways[step].photo >= 0.45) && sideways[2].photo === 0, 'held sideways, the winner reveal keeps the photo large, then the leaderboard gets the screen')
  check(!results[0].text && !results[0].slab && results[0].photo > 0.98, 'the winning photo fills the screen alone first')
  check(/cat/i.test(results[1].text) && !results[1].slab, 'then the name of the photo with the most votes')
  check(/Ann/.test(results[2].text) && /Leaderboard/.test(results[2].text), 'then the leaderboard')

  const waits = await ben.innerText('.next')
  check(/round 2 starts in\s+\d/i.test(waits) && /Ann, the host/.test(waits), 'a guest reads what comes next, when, and who the host is')
  // Complete the two remaining rounds without shortening the real game.
  for (let round = 2; round <= 3; round++) {
    await Promise.all(rest.map(p => p.waitForSelector('[data-do=camera]', { timeout: 25000 })))
    await Promise.all(rest.map((p,i) => photo(p, ['Stapler','Waffle','Doorst'][i])))
    await Promise.all(rest.map(p => p.click('.compose .slab')))
    await Promise.all(rest.map(p => p.waitForSelector('.gallery .pickme')))
    await ann.waitForTimeout(700)
    await vote(ann, 'Doorst')
    await vote(ben, 'Doorst')
    await vote(cat, 'Stapler')
    await ann.waitForSelector('.reveal[data-step="2"]')
  }
  const final = Promise.all(rest.map(reveal))
  await ann.waitForSelector('.final', { timeout: 25000 })
  check(true, 'the next screen comes by itself')
  const [, , last] = await final
  await shot(cat, '7-champion')
  check(await cat.locator('.memory img').first().evaluate((img) => { const t = img.closest('.table').getBoundingClientRect(); return img.offsetHeight > 120 && t.height >= Math.min(img.closest('.table').scrollHeight, 400) }), 'the winning photo under the final scores is not cut off')
  check(/most niche person/i.test(last[-1].text) && !/cat/i.test(last[-1].text) && !/[a-z]/i.test(last[0].text) && /cat wins/i.test(last[1].text), 'the last screen shows the winner, then the name')
  await ann.waitForTimeout(800)
  await shot(ann, '7-champion-host')
  await ann.click('.slab')
  await Promise.all(rest.map((p) => p.waitForSelector('body[data-scene=lobby] .lobby')))
  await ann.waitForSelector('.lobby .qr svg')
  check((await ann.innerText('.lobby .number')).trim() === code, 'the end leads everyone back to the same room')
  const eve = await phone('Eve')
  all.push(eve)
  await eve.goto(`${base}/?join=${code}`)
  await eve.fill('[name=name]', 'Eve')
  await eve.click('form .slab')
  await eve.waitForSelector('body[data-scene=lobby] .lobby')
  await ann.waitForSelector('.lobby .faces:has-text("Eve")')
  await shot(ann, '8-lobby-again')
  await shot(ben, '8-lobby-again-guest')
  check(true, 'somebody new gets in between games')
  await ann.click('[data-do=start]')
  await Promise.all([...rest, eve].map((p) => p.waitForSelector('body[data-scene=hunt] .go')))
  check(true, 'Start takes everyone along, the new player too')
  const fay = await phone('Fay')
  all.push(fay)
  await fay.goto(`${base}/?join=${code}`)
  await fay.fill('[name=name]', 'Fay')
  await fay.click('form .slab')
  await fay.waitForSelector('[data-do=camera]')
  await photo(fay, 'Late lamp')
  await fay.click('.compose .slab')
  await fay.waitForSelector('.sent')
  check(true, 'somebody who joins in the middle of a round can send a photo at once')
} catch (e) {
  problems.push(e.message.split('\n').slice(0, 4).join(' '))
  await Promise.all(all.map((p) => shot(p, `stuck-${p.as}`)))
} finally {
  // Chrome can hang while closing, and then nobody would read what went wrong.
  await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 5000))])
}
console.log(problems.length ? `\nProblems:\n${[...new Set(problems)].join('\n')}` : '\nNo problems.')
process.exit(problems.length ? 1 : 0)
