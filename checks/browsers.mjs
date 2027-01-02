// Part 2: real browsers with phone profiles, from the address in the QR code to
// the lobby. Each phone reaches the server through its own bad network.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join as path } from 'node:path'
import { pathToFileURL } from 'node:url'
import { proxy, wait } from './chaos.mjs'

const shared = 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules'
const instagram =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 361.0.0.35.82 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556)'
const inApps = {
  snapchat: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.40 (like Safari/8619.2.8.10.7, panda)',
  tiktok: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0 BytedanceWebview/d8a21c6',
  messenger: 'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/490.0.0.0;]',
}
// Lighthouse's slow 4G, as a phone feels it for each request.
const slow4g = { latency: 562, downloadThroughput: 180000, uploadThroughput: 84375, offline: false }

// The page only takes this from a room that answered with a seat.
// A page that has only begun to arrive has no body yet. Reading it would end the wait at once.
const inLobby = () => document.body?.dataset.scene === 'lobby'

export async function browsers({ base, seed, rate = 0.45, only, tally, fail, note, running, playwright, qrFile, engine: wanted, closers }) {
  const folder = [playwright, process.env.PLAYWRIGHT_DIR, shared].find((d) => d && existsSync(path(d, 'playwright-core')))
  if (!folder) throw Error('playwright-core was not found. Pass --playwright <node_modules folder>.')
  const pw = createRequire(path(folder, 'x.js'))('playwright-core')
  const engines = {}
  closers.push(() => Promise.all(Object.values(engines).map((b) => b.close())))
  const use = (name) => !wanted || wanted === name
  if (use('chrome')) engines.chrome = await pw.chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  for (const name of ['webkit', 'firefox'])
    if (use(name) && existsSync(pw[name].executablePath())) engines[name] = await pw[name].launch()
  if (!Object.keys(engines).length) throw Error(`${wanted} is not installed here.`)
  const profile = {
    chrome: pw.devices['Pixel 7'],
    webkit: pw.devices['iPhone 14'],
    firefox: { viewport: { width: 412, height: 915 } },
  }
  tally.scans = {}
  const scanned = (name, ms) => (tally.scans[name] ??= []).push(ms)

  async function api(body) {
    for (let i = 0; ; i++) {
      const res = await fetch(base + '/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (res.status < 500 || i === 5) return { ...data, status: res.status }
      await wait(300)
    }
  }
  let keys = 0
  const key = () => `00000000-0000-4000-8000-${String(Date.now()).slice(-7)}${String(keys++).padStart(5, '0')}`
  async function makeRoom() {
    const s = await api({ action: 'create', name: 'Host', rounds: 3, seconds: 90, key: key() })
    if (!s.code) throw Error(`could not create a room: ${s.status} ${s.error}`)
    const act = (action, extra = {}) => api({ action, code: s.code, token: s.token, ...extra })
    const made = { code: s.code, act, state: () => act('state'), friends: 0 }
    // It takes three to play, so a friend comes along with the host and the phone.
    made.start = async () => {
      await api({ action: 'join', code: s.code, name: 'Friend', key: key() })
      made.friends++
      return act('start')
    }
    return made
  }

  // Each test gets a room and a way to make phones, and says what went wrong.
  const tests = {}
  const test = (name, engine, work) => engines[engine] && (tests[`${name}-${engine}`] = { engine, work })
  const both = (name, work) => Object.keys(engines).forEach((engine) => test(name, engine, work))

  async function run(name, { engine, work }) {
    running.add(name)
    const phones = []
    const room = await makeRoom()
    const phone = async ({ init, slow, context: options = {}, ...line } = {}) => {
      const door = await proxy(base, seed, { phone: `${name}-${phones.length}`, ...line })
      const context = await engines[engine].newContext({ ...profile[engine], ...options })
      context.setDefaultTimeout(12000)
      if (init) await context.addInitScript(init)
      const p = { door, context, errors: [], url: `${door.url}/?join=${room.code}` }
      phones.push(p)
      p.open = async () => {
        const page = await context.newPage()
        page.on('pageerror', (e) => p.errors.push(e.message))
        if (slow && engine === 'chrome') {
          const cdp = await context.newCDPSession(page)
          await cdp.send('Network.enable')
          await cdp.send('Network.emulateNetworkConditions', slow4g)
        }
        return page
      }
      p.page = await p.open()
      return p
    }
    // What a person does: scan, type a name, tap once, wait.
    const go = async (page, url) => {
      for (let i = 0; ; i++)
        try { return await page.goto(url, { waitUntil: 'commit' }) } catch (err) { if (i === 5) throw err }
    }
    const type = async (page, who = 'Robin', timeout = 12000) => {
      const box = page.locator('input[name=name]:visible')
      await box.waitFor({ timeout })
      await box.fill(who)
    }
    const tap = (page) => page.locator('form .slab:visible').click()
    const lobby = async (page, what, timeout = 12000) => {
      try {
        await page.waitForFunction(inLobby, null, { timeout, polling: 50 })
        return true
      } catch {
        const text = await page.locator('body').innerText().catch(() => '')
        throw Error(`${what}. The phone shows: "${text.replace(/\s+/g, ' ').slice(0, 140)}"`)
      }
    }
    // Seated is not enough. They also have to get past the picture, with or without
    // a camera, to a lobby that shows their own name.
    const settle = async (page, who, timeout = 12000) => {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        if (await page.evaluate((name) => !document.querySelector('#krl-camera') && [...document.querySelectorAll('.lobby .faces li')].some((li) => li.innerText.includes(name) && li.querySelector('.mine .emo')), who).catch(() => false)) return
        for (const way of ['.emojis button', '#krl-camera [data-cam=other]']) {
          const b = page.locator(way).first()
          if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 1000 }).catch(() => {}); break }
        }
        await wait(100)
      }
      const text = await page.locator('body').innerText().catch(() => '')
      throw Error(`stuck between the seat and the lobby. The phone shows: "${text.replace(/\s+/g, ' ').slice(0, 140)}"`)
    }
    const scan = async (p, { who, kind, timeout, box } = {}) => {
      tally.attempts++
      const began = Date.now()
      await go(p.page, p.url)
      await type(p.page, who, box)
      await tap(p.page)
      await lobby(p.page, 'never reached the lobby after one tap', timeout)
      tally.joined++
      if (kind) scanned(kind, Date.now() - began)
      await settle(p.page, who ?? 'Robin', timeout)
    }
    const people = async (n) => {
      const s = await room.state()
      s.total -= room.friends
      if (s.total > n + 1) { tally.duplicated += s.total - n - 1; throw Error(`${n} ${n > 1 ? 'people' : 'person'} joined but the room has ${s.total - 1}`) }
      if (s.total < n + 1) { tally.lost += n + 1 - s.total; throw Error(`${n} joined but the room has only ${s.total - 1}`) }
      return s
    }
    const expect = (ok, what) => { if (!ok) throw Error(what) }
    try {
      await work({ room, phone, go, type, tap, scan, lobby, people, expect, engine })
    } catch (err) {
      if (/never reached|still out|stuck/.test(err.message)) tally.lost++
      const trace = phones.map((p) => [...p.door.log(), ...p.door.answers.filter((a) => a.status >= 400).map((a) => `${a.action} answered ${a.status}`), ...new Set(p.errors)].join(', ')).filter(Boolean).join(' | ')
      fail(name, err.message.split('\n')[0], trace && `[${trace}]`)
    }
    for (const p of phones) { await p.context.close().catch(() => {}); p.door.close() }
    running.delete(name)
  }

  const engineName = { chrome: 'Chrome', webkit: 'Safari engine', firefox: 'Firefox' }
  // The first page of a fresh browser is slow for reasons no phone has, so it
  // does not count.
  both('scan', async ({ phone, scan, people, engine }) => {
    for (let i = 0; i < 5; i++)
      await scan(await phone(), { who: `Robin ${i}`, kind: i && `scan to lobby, good Wi-Fi, ${engineName[engine]}` })
    await people(5)
  })
  for (const n of [1, 2, 3])
    test(`slow4g${n}`, 'chrome', async ({ phone, scan, people }) => {
      await scan(await phone({ slow: true }), { kind: 'scan to lobby, slow 4G', timeout: 20000 })
      await people(1)
    })
  for (const n of [1, 2, 3, 4])
    both(`lossy${n}`, async ({ phone, scan, people }) => {
      await scan(await phone({ rate }), { kind: 'scan to lobby, lossy', timeout: 40000 })
      await people(1)
    })
  // One lost file while the page itself loads. Nobody knows to refresh.
  for (const [file, fault] of [['app.js', 'drop'], ['app.js', 503], ['net.js', 503], ['screens.js', 'cut'], ['style.css', 'drop']])
    both(`file-${file}-${fault}`, async ({ phone, scan, people }) => {
      let lost = 0
      const p = await phone({ pages: true, script: (n, url) => (url.startsWith('/' + file) && !lost++ ? { fault } : { delay: 0 }) })
      await scan(p, { kind: 'scan to lobby, a page file failed once', box: 15000 }).catch(async (err) => {
        const text = (await p.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 100)
        throw Error(lost ? `never reached the name box after ${file} failed once (${fault}). The phone shows: "${text}"` : err.message)
      })
      await people(1)
    })
  // A file that hangs, neither arriving nor failing. The page's load never ends.
  for (const file of ['app.js', 'net.js', 'style.css'])
    both(`hang-${file}`, async ({ phone, scan, people }) => {
      let hung = 0
      const p = await phone({ pages: true, script: (n, url) => (url.startsWith('/' + file) && !hung++ ? { delay: 90000 } : { delay: 0 }) })
      await scan(p, { kind: 'scan to lobby, a page file hung once', box: 25000 })
      await people(1)
    })
  both('messy-link', async ({ phone, scan, people }) => {
    const p = await phone()
    p.url += '.'
    await scan(p)
    await people(1)
  })
  // The invitation is to a game that ended. The right code still gets them in.
  both('closed-room', async ({ room, phone, go, type, tap, lobby, people }) => {
    const p = await phone()
    tally.attempts++
    await go(p.page, `${p.door.url}/?join=ZZ9`)
    await type(p.page)
    await tap(p.page)
    await p.page.locator('input[name=code]:visible').waitFor({ timeout: 4000 })
      .catch(() => { throw Error('a closed room does not lead to a place to type another code') })
    await p.page.locator('input[name=code]:visible').fill(room.code)
    await tap(p.page)
    await lobby(p.page, 'never reached the lobby after an invitation to a closed room')
    tally.joined++
    await people(1)
  })
  both('offline', async ({ phone, go, type, tap, lobby, people }) => {
    const p = await phone()
    tally.attempts++
    await go(p.page, p.url)
    await type(p.page)
    await p.context.setOffline(true)
    p.door.line.down = true
    p.door.cut()
    await tap(p.page)
    await wait(4000)
    p.door.line.down = false
    await p.context.setOffline(false)
    await lobby(p.page, 'still out 10 s after the connection came back, without a second tap', 10000)
    tally.joined++
    await people(1)
  })
  both('no-answer', async ({ phone, go, type, tap, lobby, people }) => {
    // Half a minute of silence ends on the home screen, one tap from the same seat.
    const p = await phone()
    tally.attempts++
    await go(p.page, p.url)
    await type(p.page)
    p.door.line.down = true
    await p.context.setOffline(true)
    await tap(p.page)
    const again = p.page.locator('.home [data-do=return]')
    await again.waitFor({ timeout: 40000 })
    p.door.line.down = false
    await p.context.setOffline(false)
    await again.click()
    await lobby(p.page, 'still out after trying again from the home screen')
    tally.joined++
    await people(1)
  })
  both('reload', async ({ phone, go, type, tap, lobby, people }) => {
    // The server seats them, the reply hangs, and they pull to refresh.
    const p = await phone({ script: (n) => (n ? { delay: 0 } : { delay: 6000, late: true }) })
    tally.attempts++
    await go(p.page, p.url)
    await type(p.page)
    await tap(p.page)
    await wait(900)
    await p.page.reload({ waitUntil: 'commit' })
    await lobby(p.page, 'still out after refreshing during the join', 8000)
    tally.joined++
    await people(1)
  })
  both('back', async ({ phone, scan, go, lobby, people }) => {
    const p = await phone()
    await p.page.goto('about:blank')
    await scan(p)
    await p.page.goBack({ waitUntil: 'commit' })
    await wait(300)
    await p.page.goForward({ waitUntil: 'commit' })
    await lobby(p.page, 'still out after Back and Forward', 8000)
    await go(p.page, p.url)
    await lobby(p.page, 'still out after scanning the same code again', 8000)
    await people(1)
  })
  both('storage-blocked', async ({ phone, scan, people }) => {
    await scan(await phone({
      init: () => {
        for (const name of ['localStorage', 'sessionStorage'])
          Object.defineProperty(window, name, { get() { throw new DOMException('Access is denied.', 'SecurityError') } })
      },
      script: (n) => (n ? { delay: 0 } : { fault: 'lost' }),
    }))
    await people(1)
  })
  both('storage-full', async ({ phone, scan, people }) => {
    await scan(await phone({
      init: () => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') } },
      script: (n) => (n ? { delay: 0 } : { fault: 'lost' }),
    }))
    await people(1)
  })
  // The first round opens with seven seconds of how to play, and then the prompt.
  const sees = async (page, room, what, timeout) => {
    const { prompt } = await room.state()
    try {
      await page.waitForFunction((text) => document.querySelector('main .start') || (document.querySelector('main')?.innerText ?? '').replace(/\s+/g, ' ').toLowerCase().includes(text.toLowerCase()), prompt, { timeout, polling: 50 })
    } catch { throw Error(what) }
  }
  both('no-websocket', async ({ room, phone, scan, people }) => {
    const p = await phone({ init: () => { delete window.WebSocket; window.WebSocket = undefined } })
    await scan(p)
    await people(1)
    await room.start()
    await sees(p.page, room, 'the game started and a phone without live updates did not follow within 6 s', 6000)
  })
  both('blocked-websocket', async ({ room, phone, scan, people }) => {
    const p = await phone({ sockets: false })
    await scan(p)
    await people(1)
    await room.start()
    await sees(p.page, room, 'the game started and a phone whose Wi-Fi blocks live updates did not follow within 6 s', 6000)
  })
  both('old-browser', async ({ phone, scan, people }) => {
    await scan(await phone({
      init: () => {
        Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined })
        delete AbortSignal.timeout
        delete AbortSignal.any
      },
      script: (n) => (n ? { delay: 0 } : { fault: 'lost' }),
    }))
    await people(1)
  })
  for (const [name, userAgent] of Object.entries(inApps))
    both(name, async ({ phone, scan, people }) => {
      await scan(await phone({
        context: { userAgent },
        init: () => {
          for (const name of ['share', 'clipboard', 'mediaDevices', 'serviceWorker'])
            Object.defineProperty(Navigator.prototype, name, { get: () => undefined })
          for (const name of ['localStorage', 'sessionStorage'])
            Object.defineProperty(window, name, { get() { throw new DOMException('Access is denied.', 'SecurityError') } })
        },
      }))
      await people(1)
    })
  both('instagram', async ({ phone, scan, people }) => {
    await scan(await phone({
      context: { userAgent: instagram },
      init: () => {
        for (const name of ['share', 'clipboard', 'mediaDevices', 'serviceWorker'])
          Object.defineProperty(Navigator.prototype, name, { get: () => undefined })
      },
      script: (n) => (n ? { delay: 0 } : { fault: 'cut' }),
    }))
    await people(1)
  })
  both('background', async ({ room, phone, scan, people, expect, engine }) => {
    const p = await phone({
      init: () => {
        let hidden = false
        Object.defineProperty(Document.prototype, 'hidden', { get: () => hidden })
        Object.defineProperty(Document.prototype, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') })
        window.hide = (value) => { hidden = value; document.dispatchEvent(new Event('visibilitychange')) }
      },
    })
    await scan(p)
    await p.page.evaluate(() => window.hide(true))
    await wait(300)
    const cdp = engine === 'chrome' && (await p.context.newCDPSession(p.page))
    if (cdp) await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    await room.start()
    await wait(3000)
    if (cdp) await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    await p.page.evaluate(() => window.hide(false))
    await sees(p.page, room, 'came back from another app and did not see the running game within 4 s', 4000)
    await people(1)
    const away = p.door.answers.find((a) => a.action === 'away')
    if (away) expect(away.status === 200, `the server refused the phone's "away" message with ${away.status}, so closed phones hold up the game`)
  })
  // The page is closed mid-game and the code is scanned again.
  both('rescan', async ({ room, phone, scan, go, people }) => {
    const p = await phone()
    await scan(p)
    await room.start()
    await p.page.close()
    const page = await p.open()
    await go(page, p.url)
    await sees(page, room, 'still out of a running game 8 s after scanning again', 8000)
    await people(1)
  })
  // Scanned twice before typing a name, so both tabs wait at the name box.
  both('two-tabs', async ({ phone, go, type, tap, lobby, people }) => {
    const p = await phone()
    tally.attempts++
    const second = await p.open()
    for (const page of [p.page, second]) { await go(page, p.url); await type(page) }
    await tap(p.page)
    await lobby(p.page, 'never reached the lobby in the first tab')
    await tap(second)
    await lobby(second, 'never reached the lobby in the second tab')
    tally.joined++
    await people(1)
  })
  both('double-tap', async ({ phone, go, type, lobby, people }) => {
    const p = await phone({ script: () => ({ delay: 400 }) })
    tally.attempts++
    await go(p.page, p.url)
    await type(p.page)
    await p.page.locator('form .slab:visible').dblclick()
    await lobby(p.page, 'never reached the lobby after a double tap')
    tally.joined++
    await people(1)
  })
  both('typed-code', async ({ room, phone, go, type, lobby, people, expect }) => {
    const p = await phone()
    tally.attempts++
    const enter = async (code) => {
      await p.page.locator('input[name=code]:visible').fill(code)
      await p.page.locator('form .slab:visible').click()
    }
    await go(p.page, p.door.url + '/')
    await p.page.locator('[data-do=join]:visible').click()
    await type(p.page, 'Typer')
    // Never handed out, because the letters repeat.
    await enter('zz9')
    await p.page.waitForFunction(() => /no game|check/i.test(document.body.innerText), null, { timeout: 4000 })
      .catch(() => { throw Error('a wrong code gives no clear message') })
    expect(await p.page.locator('input[name=code]:visible').count(), 'after a wrong code there is no place to type another')
    await enter(room.code.toLowerCase())
    await lobby(p.page, 'never reached the lobby by typing the code in small letters')
    tally.joined++
    await people(1)
  })
  both('same-name', async ({ phone, scan, people }) => {
    const two = [await phone(), await phone()]
    for (const p of two) await scan(p, { who: 'Sam' })
    await people(2)
  })
  both('locked', async ({ room, phone, go, type, tap, lobby, people }) => {
    const p = await phone()
    await room.act('lock', { locked: true })
    tally.attempts++
    await go(p.page, p.url)
    await type(p.page)
    await tap(p.page)
    await p.page.waitForFunction(() => /lock/i.test(document.body.innerText), null, { timeout: 8000 })
      .catch(() => { throw Error('a locked room is not explained within 8 s') })
    await room.act('lock', { locked: false })
    const again = p.page.locator('form .slab:visible')
    if (await again.count()) await again.click()
    await lobby(p.page, 'still out 10 s after the host unlocked the room', 10000)
    tally.joined++
    await people(1)
  })
  // The whole path: a host makes a room on a phone and another phone opens
  // exactly what the code on that screen says.
  both('host-and-qr', async ({ phone, go, lobby, expect }) => {
    const host = await phone({ script: (n) => (n ? { delay: 0 } : { fault: 'lost' }) })
    await go(host.page, host.door.url + '/')
    await host.page.locator('[data-do=host]:visible').click()
    await host.page.locator('.ask input[name=name]:visible').fill('Hostess')
    await host.page.locator('form .slab:visible').click()
    const code = await host.page.waitForFunction(() => /^[A-Z]{2}\d{1,3}$/.exec(document.querySelector('.number')?.innerText.trim() ?? '')?.[0], null, { timeout: 15000 })
      .then((h) => h.jsonValue(), () => { throw Error('the host never saw a room code after one lost reply') })
    await host.page.locator('.qr svg').first().waitFor().catch(() => { throw Error('the host’s screen has no QR code') })
    const drawn = await host.page.locator('.qr path').first().getAttribute('d')
    const { renderSVG } = await import('data:text/javascript,' + encodeURIComponent(await readFile(qrFile, 'utf8')))
    const origins = new Set([host.door.url])
    const lan = await fetch(host.door.url + '/invite-host').then((r) => r.json()).catch(() => ({}))
    if (lan.host) origins.add(host.door.url.replace('127.0.0.1', lan.host))
    let match
    for (const origin of origins) for (const ecc of ['L', 'M', 'Q', 'H']) for (const border of [0, 1, 2, 3, 4])
      if (renderSVG(`${origin}/?join=${code}`, { ecc, border }).includes(`"${drawn}"`)) match = origin
    expect(match, `the QR code does not say ${host.door.url}/?join=${code}`)
    const guest = await phone()
    tally.attempts++
    await go(guest.page, `${guest.door.url}/?join=${code}`)
    await guest.page.locator('input[name=name]:visible').fill('Guest')
    await tapWhen(guest.page)
    await lobby(guest.page, 'never reached the lobby')
    tally.joined++
    await host.page.waitForFunction(() => document.body.innerText.includes('Guest'), null, { timeout: 6000 })
      .catch(() => { throw Error('the host did not see the guest arrive within 6 s') })
  })
  const tapWhen = (page) => page.locator('form .slab:visible').click()

  const queue = Object.entries(tests).filter(([name]) => !only || only.some((o) => name.startsWith(o)))
  // Time the plain scans first, before the computer is busy.
  const first = queue.filter(([name]) => /^(scan|slow4g1)/.test(name))
  const rest = queue.filter((t) => !first.includes(t))
  for (const [name, t] of first) await run(name, t)
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (rest.length) {
      const [name, t] = rest.shift()
      const at = Date.now()
      try { await run(name, t) } catch (err) { fail(name, err.message.split('\n')[0]) }
      if (process.env.DEBUG) console.log(`  ${name} took ${Date.now() - at} ms`)
    }
  }))
  note(`browsers: ${Object.keys(engines).map((e) => `${engineName[e]} ${engines[e].version()}`).join(', ')}. ${queue.length} phone journeys`)
}
