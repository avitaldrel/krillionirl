// The game in the browser of a real Android or iPhone system, in an emulator or on a
// phone with USB debugging. Everything runs against a private copy on this computer.
//   node checks/phone.mjs [--only play,lost,hangs,dead,slow] [--shots folder]
//   --iphone <id>  Safari in a booted iPhone simulator, on a Mac
//   --desktop      this computer's Chrome, to try out the check itself
// The link is opened the way a scanned QR code opens it, and the taps are touches.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { createServer } from '../server.mjs'

const { values: flags } = parseArgs({ options: {
  only: { type: 'string' }, shots: { type: 'string' }, desktop: { type: 'boolean' }, iphone: { type: 'string' }, chrome: { type: 'string' },
} })
if (flags.shots) mkdirSync(flags.shots, { recursive: true })
const began = Date.now()
const problems = []
const say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s  ${text}`)
const check = (ok, text) => {
  say(`${ok ? 'ok  ' : 'FAIL'} ${text}`)
  if (!ok) problems.push(text)
}

/* The game, with files that can go missing on the way to the phone. */

let fault = null
let asked = []
const server = createServer()
const [answer] = server.listeners('request')
server.removeAllListeners('request')
server.on('request', (req, res) => {
  const what = fault?.(req.url)
  if (/\.js|^\/(\?|$|how-)/.test(req.url)) asked.push(req.url.split('?')[0] + (what ? ' ' + what : ''))
  if (what === 'lost') return res.writeHead(503).end()
  if (what === 'hangs') return
  if (what === 'offline') return req.socket.destroy()
  answer(req, res)
})
// Taking a screenshot stops this program for seconds, and then its own requests would
// find a connection that has just been closed.
server.keepAliveTimeout = 120000
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
let base = `http://localhost:${port}`
// Safari has no way to forget a site, but to a phone another port is another site.
async function newSite() {
  const door = http.createServer((req, res) => server.emit('request', req, res)).listen(0, '127.0.0.1')
  door.keepAliveTimeout = 120000
  await once(door, 'listening')
  base = `http://localhost:${door.address().port}`
}

async function api(body) {
  const response = await fetch(`http://127.0.0.1:${port}/api`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json()
  if (!response.ok) throw Error(`${body.action}: ${data.error}`)
  return data
}
let pulse
async function room() {
  const host = await api({ action: 'create', name: 'Host', rounds: 3, seconds: 90, key: crypto.randomUUID() })
  const friend = await api({ action: 'join', code: host.code, name: 'Friend', key: crypto.randomUUID() })
  let order = Date.now()
  const as = ({ token }) => (action, more) => api({ action, code: host.code, token, order: ++order, ...more })
  const r = { code: host.code, host: as(host), friend: as(friend) }
  // Somebody who goes quiet counts as away, and a round doesn't wait for them.
  clearInterval(pulse)
  pulse = setInterval(() => [r.host, r.friend].forEach((one) => one('state').catch(() => {})), 2000)
  return r
}
const health = async () => (await (await fetch(`http://127.0.0.1:${port}/health`)).text()).split('Last 7 days')[0]

/* The phone. */

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 30000 }).trim()
const shell = (...args) => adb('shell', ...args)
const debug = 9333 + (flags.desktop ? port % 1000 : 0)
let desktop
if (flags.desktop) {
  const chrome = flags.chrome ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome')
  desktop = spawn(chrome, [`--remote-debugging-port=${debug}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'krl-android-'))}`, '--headless=new', '--mute-audio',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--window-size=412,915', '--no-first-run',
    '--user-agent=Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36', 'about:blank'], { stdio: 'ignore' })
} else if (!flags.iphone) {
  // Skips Chrome's welcome and its camera question. The camera is the emulator's own.
  const file = join(mkdtempSync(join(tmpdir(), 'krl-android-')), 'flags')
  writeFileSync(file, 'chrome --disable-fre --no-first-run --no-default-browser-check --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required')
  adb('push', file, '/data/local/tmp/chrome-command-line')
  shell('am', 'set-debug-app', '--persistent', 'com.android.chrome')
  for (const name of ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS'])
    try { shell('pm', 'grant', 'com.android.chrome', 'android.permission.' + name) } catch {}
  // "Pixel Launcher isn't responding" would lie on top of the page.
  shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
  // An emulator thinks it has a real keyboard, and hides the one on the screen.
  shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1')
  shell('am', 'force-stop', 'com.android.chrome')
  adb('reverse', `tcp:${port}`, `tcp:${port}`)
  adb('forward', `tcp:${debug}`, 'localabstract:chrome_devtools_remote')
}
const tabs = async () => (await fetch(`http://127.0.0.1:${debug}/json`).then((r) => r.json()).catch(() => [])).filter((t) => t.type === 'page')
async function until(test, what, ms = 15000) {
  for (const end = Date.now() + ms; ; await wait(200)) {
    const found = await test()
    if (found) return found
    if (Date.now() > end) throw Error('waited too long for ' + what)
  }
}

// Apple's own driver. It has one window, so every test uses the same.
let session
async function driver(method, path, body) {
  const response = await fetch('http://127.0.0.1:4444/session' + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(180000) })
  const { value } = await response.json()
  if (!response.ok) throw Error(`${path}: ${value?.error} ${value?.message ?? ''}`)
  return value
}
let touches = 0, missed = 0
// Whether the page noticed a tap. A page that is gone noticed it too.
const landed = (run) => until(async () => (await run('window.krlTap || "gone"')) !== 'waiting', 'the tap', 2500)
async function openSafari(url) {
  if (!session) {
    // The first start of Safari on a new phone takes longer than the driver waits.
    try { execFileSync('xcrun', ['simctl', 'openurl', flags.iphone, base + '/how-to-play'], { timeout: 120000 }) } catch {}
    await until(() => asked.length || fault, 'Safari to start', 60000).catch(() => {})
    desktop ??= spawn('safaridriver', ['-p', '4444'], { stdio: 'inherit' })
    await until(() => fetch('http://127.0.0.1:4444/status').then((r) => r.ok, () => false), 'safaridriver', 60000)
    const start = () => driver('POST', '', { capabilities: { alwaysMatch: {
      // Some tests are about pages that never finish loading.
      pageLoadStrategy: 'none', browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': flags.iphone } } })
    session = '/' + (await start().catch(start).catch(start)).sessionId
    await driver('POST', session + '/timeouts', { pageLoad: 10000, script: 5000 })
  }
  const run = (expression) => driver('POST', session + '/execute/sync', { script: `return ${expression}`, args: [] }).catch(() => undefined)
  await driver('POST', session + '/url', { url }).catch(() => {})
  await until(() => run(`location.href === ${JSON.stringify(url)}`), 'the link to open in Safari', 60000)
  const element = async (selector) => Object.values(await driver('POST', session + '/element', { using: 'css selector', value: selector }))[0]
  return {
    run,
    // On a slow Mac the simulator often holds a touch so long that it becomes a long press.
    // Then the page does the tap itself, and the end of the check says how often.
    touch: async (selector, { x, y }) => {
      touches++
      await driver('POST', session + '/actions', { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [
        { type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }).catch(() => {})
      await driver('DELETE', session + '/actions').catch(() => {})
      await landed(run).catch(async () => {
        missed++
        await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (window.krlTap === 'waiting' && e) { e.focus(); e.click() } return true })()`)
      })
    },
    // The simulator sometimes drops the keys. Then the page fills in the box.
    write: async (selector, text) => {
      await driver('POST', `${session}/element/${await element(selector)}/value`, { text }).catch((e) => say('     ' + e.message))
      const box = `document.querySelector(${JSON.stringify(selector)})`
      await until(() => run(`${box}.value === ${JSON.stringify(text)}`), 'the keys', 4000).catch(async () => {
        say(`     the keys did not arrive in ${selector}, so the page fills it in`)
        await run(`(${box}.value = ${JSON.stringify(text)}, ${box}.dispatchEvent(new Event('input', { bubbles: true })), true)`)
      })
    },
    picture: () => {
      const file = join(tmpdir(), 'krl-iphone.png')
      execFileSync('xcrun', ['simctl', 'io', flags.iphone, 'screenshot', file], { stdio: 'ignore', timeout: 30000 })
      return readFileSync(file)
    },
    // The simulator has no camera.
    camera: () => run(`((navigator.mediaDevices || Object.defineProperty(navigator, 'mediaDevices', { value: {} }).mediaDevices).getUserMedia = async () => {
      const c = document.createElement('canvas'), pen = c.getContext('2d'); c.width = 720; c.height = 960
      setInterval(() => { pen.fillStyle = '#2a6'; pen.fillRect(0, 0, 720, 960); pen.fillStyle = '#fd3'; pen.fillRect(200, 300 + Math.random() * 20, 300, 300) }, 50)
      return c.captureStream(20) }, true)`),
    close: async () => {},
    errors: [],
  }
}

// Opens a link in a tab of its own, and returns what a check can do there.
async function openChrome(url) {
  const before = new Set((await tabs()).map((t) => t.id))
  if (flags.desktop) {
    await until(async () => (await tabs()).length, 'Chrome')
    await fetch(`http://127.0.0.1:${debug}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  } else shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`, 'com.android.chrome')
  const tab = await until(async () => (await tabs()).find((t) => !before.has(t.id) && t.url.startsWith(base)), 'the link to open in Chrome', 60000)
  const socket = new WebSocket(tab.webSocketDebuggerUrl)
  await once(socket, 'open')
  const waiting = new Map()
  const errors = []
  let n = 0
  socket.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    waiting.get(m.id)?.(m)
    waiting.delete(m.id)
  })
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++n
    const timer = setTimeout(() => fail(Error(method + ' got no answer')), 20000)
    waiting.set(id, (m) => (clearTimeout(timer), m.error ? fail(Error(m.error.message)) : done(m.result)))
    socket.send(JSON.stringify({ id, method, params }))
  })
  await send('Runtime.enable')
  const run = async (expression) => {
    // Between two pages there is nothing to ask.
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(() => ({ result: {} }))
    if (exceptionDetails) return undefined
    return result.value
  }
  return {
    run, send, errors,
    touch: async (selector, { x, y: down, top }) => {
      // A keyboard can push the page up. Chrome counts from what is left of it.
      const y = down - top
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
    write: (selector, text) => send('Input.insertText', { text }),
    // What is on the glass, Chrome's own bars and keyboard too.
    picture: async () => flags.desktop ? Buffer.from((await send('Page.captureScreenshot')).data, 'base64')
      : execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7, timeout: 30000 }),
    camera: async () => {},
    close: async () => {
      // The next test is a phone that has never been here.
      await send('Page.navigate', { url: 'about:blank' }).catch(() => {})
      await wait(300)
      await send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' }).catch(() => {})
      // Closing the only tab would leave Chrome at its list of tabs.
      socket.close()
    },
  }
}
async function open(url) {
  const phone = await (flags.iphone ? openSafari : openChrome)(url)
  const { run } = phone
  const shows = (selector) => run(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(), v = window.visualViewport || { offsetTop: 0, height: innerHeight }; return r && r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2, height: r.height, top: v.offsetTop, end: v.offsetTop + v.height } : null })()`)
  const text = () => run('document.body ? document.body.innerText.replace(/\\s+/g, " ") : ""')
  async function tapOnce(selector) {
    // Screens slide in, and a keyboard that opens for the first time takes seconds. So
    // wait until it stays put, and where a person can see it: not below the screen or the keys.
    let at, last
    await until(async () => {
      await wait(400)
      last = at
      at = await shows(selector)
      return at && last && at.y === last.y && at.y > at.top && at.y < at.end - 8
    }, selector + ' to be where a person can tap it', 10000)
    await run(`(window.krlTap = 'waiting', addEventListener('click', (e) => { if (e.target.closest(${JSON.stringify(selector)})) window.krlTap = 'done' }, true), true)`)
    await phone.touch(selector, at)
    return at
  }
  const page = open.page = {
    ...phone, shows, text,
    see: async (selector, ms) => until(() => shows(selector), selector, ms).catch(async (e) => { throw Error(`${e.message}. The phone shows: "${String(await text()).slice(0, 160)}"`) }),
    async tap(selector) {
      await page.see(selector)
      for (let i = 1; ; i++) {
        const at = await tapOnce(selector)
        if (await landed(run).then(() => true, () => false)) return at
        // Chrome's "Back online" bar can push the button away from under the finger.
        say(`     a tap on ${selector} at ${Math.round(at.y)} missed`)
        if (i === 3) throw Error(`${selector} does not take a tap`)
      }
    },
    async type(selector, value) {
      const focused = () => run(`document.activeElement === document.querySelector(${JSON.stringify(selector)})`)
      await page.see(selector)
      // The game often puts the cursor there itself. Then a person just types.
      await wait(1500)
      for (let i = 1; !(await focused()); i++) {
        const at = await page.tap(selector)
        await wait(1500)
        if (await focused()) break
        const hit = await run(`(() => { const e = document.elementFromPoint(${at.x}, ${at.y}), a = document.activeElement; return (e && e.outerHTML.slice(0, 80)) + ', the cursor is in ' + (a && a.outerHTML.slice(0, 80)) + ', the screen ends at ' + visualViewport.height })()`)
        say(`     a tap on ${selector} at ${Math.round(at.y)} did nothing. It hit ${hit}`)
        if (i === 3) throw Error(`${selector} does not take a tap`)
      }
      await phone.write(selector, value)
    },
    async shot(name) {
      if (flags.shots) writeFileSync(join(flags.shots, name + '.png'), await phone.picture())
    },
  }
  return page
}
async function enter(page, name, ms) {
  await page.see('input[name=name]', ms)
  await page.type('input[name=name]', name)
  await page.shot('name-' + name)
  await page.tap('form .slab')
  await page.see('body[data-scene=lobby] .lobby', 20000)
}

/* What can happen. */

const tests = {
  async play() {
    const r = await room()
    const page = await open(`${base}/?join=${r.code}`)
    say('     ' + await page.run('navigator.userAgent'))
    await page.camera()
    await enter(page, 'Droid')
    check((await r.host('state')).players.some((p) => p.name === 'Droid'), 'a scanned link opens, and one tap gets the phone into the room')
    await page.see('#krl-camera[data-stage=live]', 20000)
    await wait(700)
    check((await page.shows('.cam-view')).height > 150, 'the viewfinder is as big as a picture')
    await page.shot('selfie')
    await page.tap('[data-cam=shutter]')
    await until(async () => (await r.host('state')).players.find((p) => p.name === 'Droid').avatar?.startsWith('/p/'), 'the selfie to arrive', 20000)
    check(true, 'the live camera opens and the selfie arrives')
    await until(async () => !(await page.shows('#krl-camera')), 'the camera to close')
    await wait(600)
    await page.shot('lobby')
    await r.host('start')
    await page.see('[data-do=camera]', 30000)
    await until(async () => !(await page.shows('.tutorial')), 'the how-to-play to end', 30000)
    await wait(1000)
    await page.shot('prompt')
    await page.tap('[data-do=camera]')
    await page.see('#krl-camera[data-stage=live]', 20000)
    await wait(700)
    await page.tap('[data-cam=shutter]')
    await page.type('#object', 'Android mug')
    await page.shot('naming')
    await page.tap('.compose .slab')
    await page.see('.sent')
    const { huntId } = await r.host('state')
    const photo = (name) => 'data:image/jpeg;base64,' + readFileSync(new URL(`../public/test/${name}.jpg`, import.meta.url), 'base64')
    await r.host('submit', { huntId, object: 'Bear', photo: photo('bear') })
    await r.friend('submit', { huntId, object: 'Duck', photo: photo('duck') })
    await page.see('.gallery .pickme', 20000)
    await until(() => page.run('[...document.querySelectorAll(".gallery img")].every((i) => i.complete && i.naturalWidth)'), 'the photos to load')
    await wait(700)
    await page.shot('vote')
    await page.tap('.gallery .pickme')
    const s = await r.host('state')
    const mug = s.entries.find((e) => /mug/i.test(e.object))
    check(Boolean(mug), 'the photo taken on the phone is up for the vote, with its name')
    const [width, height] = await until(() => page.run(`(() => { const i = window.krlMug = window.krlMug || Object.assign(new Image(), { src: ${JSON.stringify(mug.src)} }); return i.complete && i.naturalWidth && [i.naturalWidth, i.naturalHeight] })()`), 'the photo to load')
    check(height > 300 && width / height > 0.4 && width / height < 2, `and it is a whole photo, ${width} by ${height}`)
    await r.host('vote', { target: mug.id })
    await r.friend('vote', { target: mug.id })
    await page.see('.reveal[data-step="2"]', 20000)
    await page.shot('results')
    check(/Droid/.test(await page.text()), 'the phone votes and sees the results')
  },
  // One file fails once, and nobody knows to refresh.
  async lost() {
    const r = await room()
    let n = 0
    fault = (url) => url.startsWith('/app.js') && !n++ && 'lost'
    const page = await open(`${base}/?join=${r.code}`)
    await enter(page, 'Lost', 20000)
    check(n > 1, 'a phone that lost a file fetches it again and gets in')
  },
  // Neither arrives nor fails.
  async hangs() {
    const r = await room()
    let n = 0
    fault = (url) => url.startsWith('/screens.js') && !n++ && 'hangs'
    const page = await open(`${base}/?join=${r.code}`)
    await enter(page, 'Hung', 35000)
    check(n > 1, 'a phone with a file that never arrives starts over by itself and gets in')
  },
  async slow() {
    const r = await room()
    const page = await open(`${base}/how-to-play`)
    await page.send('Network.enable')
    await page.send('Network.setCacheDisabled', { cacheDisabled: true })
    // These files are not compressed here, so this is about 3 times slower than it says.
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 840, downloadThroughput: 60000, uploadThroughput: 30000 })
    const at = Date.now()
    await page.send('Page.navigate', { url: `${base}/?join=${r.code}` })
    await page.see('input[name=name]', 60000)
    check(true, `on a very slow connection the name box is there after ${Math.round((Date.now() - at) / 1000)} s`)
    await enter(page, 'Slow')
  },
  // The game can't be downloaded at all, for as long as it takes to give up.
  async dead() {
    const r = await room()
    // For a while there is no connection at all. A page that reloads then would be gone.
    let first
    fault = (url) => url.startsWith('/?') && Date.now() - (first ??= Date.now()) > 1000 && Date.now() - first < 10000 ? 'offline' : url.startsWith('/app.js') && 'lost'
    const failed = async () => Number(/Didn’t download<\/span> <b>(\d+)</.exec(await health())?.[1] ?? 0)
    const before = await failed()
    const page = await open(`${base}/?join=${r.code}`)
    await until(async () => /didn’t download/.test(await page.text()), 'the phone to say what is wrong', 70000)
    await page.shot('no-download')
    check((await page.text()).includes(r.code) && (await page.run('location.search')) === `?join=${r.code}`, 'a phone that can’t download the game says so and keeps the invitation')
    await until(async () => (await failed()) === before + 1, 'the failure to be counted').then(
      async () => check((flags.iphone ? /<span>iPhone/ : /<span>Android/).test(await health()), 'that failure is counted, though the game never loaded'),
      (e) => check(false, e.message))
    fault = null
    await page.tap('.boot a')
    await enter(page, 'Back', 20000)
    await until(async () => (await failed()) === before, 'the count to change').then(
      () => check(true, 'after Try again they get in, and count as one person who got in'),
      (e) => check(false, e.message))
  },
}
const wanted = flags.only?.split(',') ?? Object.keys(tests).filter((name) => name !== 'slow' || !flags.iphone)
setTimeout(() => (console.log('This took too long.'), finish(1)), flags.iphone ? 720000 : 420000).unref()
function finish(code) {
  desktop?.kill()
  process.exit(code)
}
for (const name of wanted) {
  fault = null
  if (flags.iphone) await newSite()
  asked = []
  try {
    await tests[name]()
  } catch (error) {
    check(false, `${name}: ${error.message}`)
    say('     it asked for ' + asked.slice(-40).join(', '))
    await open.page?.shot('stuck-' + name).catch(() => {})
  }
  for (const e of open.page?.errors ?? []) problems.push(`${name}: ${e}`)
  await open.page?.close()
  open.page = null
}
if (missed) say(`     ${missed} of ${touches} taps were done by the page, because the simulator held the touch too long`)
console.log(problems.length ? `\nProblems:\n${[...new Set(problems)].join('\n')}` : '\nNo problems.')
finish(problems.length ? 1 : 0)
