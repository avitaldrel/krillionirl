// Full-screen live camera, with the phone's own camera or picker as the way out.
//
// openCamera({ title, selfie, size, quality, limit, endsAt, onPhoto, onShutter, onStage, onBlocked, onOther, onClose })
//   Each open ends in exactly one call: onPhoto(dataUrl) with a photo, onBlocked()
//   when a selfie has no live camera, onOther() for "Use an emoji", or onClose().
// closeCamera()          closes without a photo
// isPicking()            true while the system camera or file picker is open

const LIMIT = 470000
// A photo already on its way back from the picker when time ends still counts.
const LATE = 2000

let session = null
let picking = null

const coarse = () => matchMedia('(pointer: coarse)').matches
const ios = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const view = '<div class="cam-view"><video playsinline muted autoplay disablepictureinpicture tabindex="-1" aria-hidden="true"></video><p class="cam-status" role="status"></p></div>'
const shutter = '<button type="button" class="big slab shutter" data-cam="shutter" aria-label="Take the photo"><i></i></button>'
const findScreen = `<div class="screen cam">
  <header><button type="button" class="text" data-cam="close">Back</button><h1 class="big caps" id="krl-camera-title" data-fit><span></span></h1><span class="big clock" role="timer"></span></header>
  <div class="body">${view}<div class="cam-help" hidden><h2 class="big"></h2><p></p><button type="button" class="text" data-cam="again">Try again</button></div></div>${shutter}</div>`
const selfieScreen = `<div class="screen cam selfie">
  <header><button type="button" class="text" data-cam="other">Use an emoji</button></header>
  <div class="body">${view}<h1 class="big" id="krl-camera-title"><span></span></h1></div><footer class="selfie-actions"><button type="button" class="solid" data-cam="close">Skip</button>${shutter}</footer></div>`

// ---- Pictures

// Draws the middle part of `source` that fits `aspect`, no larger than `size`.
function crop(source, width, height, aspect, size) {
  const w = Math.min(width, height * aspect)
  const h = Math.min(height, width / aspect)
  const scale = Math.min(1, size / Math.max(w, h))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(w * scale))
  out.height = Math.max(1, Math.round(h * scale))
  const draw = (to, from, ...area) => {
    const pen = to.getContext('2d')
    pen.imageSmoothingQuality = 'high'
    // JPEG has no transparency, and a see-through PNG would otherwise turn black.
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, to.width, to.height)
    pen.drawImage(from, ...area, 0, 0, to.width, to.height)
  }
  const area = [(width - w) / 2, (height - h) / 2, w, h]
  if (scale < 0.5) {
    // Shrinking a lot in one go leaves jagged edges in some browsers.
    const half = document.createElement('canvas')
    half.width = out.width * 2
    half.height = out.height * 2
    draw(half, source, ...area)
    draw(out, half, 0, 0, half.width, half.height)
    half.width = half.height = 0
  } else draw(out, source, ...area)
  return out
}
function encode(canvas, quality, limit) {
  let url = canvas.toDataURL('image/jpeg', quality)
  for (let q = quality - 0.12; url.length > limit && q > 0.3; q -= 0.12)
    url = canvas.toDataURL('image/jpeg', q)
  if (url.length <= limit) return url
  const size = Math.max(canvas.width, canvas.height) * 0.75
  return encode(
    crop(canvas, canvas.width, canvas.height, canvas.width / canvas.height, size),
    quality,
    limit
  )
}

// An <img> applies the photo's own rotation in every browser. A data URL needs
// no extra permission in the page's security policy.
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => {
      const image = new Image()
      image.onerror = reject
      image.onload = () => resolve(image)
      image.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

// ---- Live camera

const halt = (stream) => stream?.getTracks().forEach((track) => track.stop())
function stop(s) {
  // Anything still starting belongs to an older turn and stops itself.
  s.turn++
  if (s.stream) for (const track of s.stream.getTracks()) track.onended = null
  halt(s.stream)
  s.stream = null
  s.video.srcObject = null
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function start(s) {
  stop(s)
  const turn = s.turn
  const facing = s.selfie ? 'user' : 'environment'
  const stale = () => s !== session || turn !== s.turn
  stage(s, 'starting')
  setTimeout(() => {
    if (!stale() && s.stage === 'starting' && !s.stream) say(s, 'If your phone asks, allow the camera.')
  }, 900)
  const open = () =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    })
  let stream
  try {
    try {
      stream = await open()
    } catch (err) {
      // Phones can take a moment to let go of the camera they just used.
      if (!['NotReadableError', 'AbortError'].includes(err.name)) throw err
      await pause(400)
      if (stale()) return
      stream = await open()
    }
  } catch (err) {
    if (!stale()) fallback(s, err.name)
    return
  }
  if (stale() || document.hidden) return halt(stream)

  const [track] = stream.getVideoTracks()
  const settings = track.getSettings?.() ?? {}
  s.stream = stream
  // Most webcams don't say which way they point, and nearly all face the user.
  const actual = settings.facingMode ?? (coarse() ? facing : 'user')
  s.video.classList.toggle('cam-mirror', actual === 'user')
  track.onended = () => {
    // Another app or the system took the camera. Ask for it once more.
    if (stale()) return
    s.lost = (s.lost ?? 0) + 1
    if (s.lost > 2) fallback(s, 'NotReadableError')
    else start(s)
  }
  if (track.getCapabilities?.().focusMode?.includes('continuous'))
    track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
  s.video.srcObject = stream
  s.video.play().catch(() => {})
  ready(s)
}
function ready(s) {
  if (s.stage === 'starting' && s.stream && s.video.videoWidth && s.video.readyState > 1)
    stage(s, 'live')
}

function shoot(s) {
  if (s.stage === 'fallback') return pick(s)
  const { video } = s
  // The second half of a double tap on "Open camera" lands here too.
  if (s.stage !== 'live' || !video.videoWidth || performance.now() - s.openedAt < 600) return
  // What the viewfinder shows is what gets saved.
  const box = s.$('.cam-view')
  const photo = encode(crop(video, video.videoWidth, video.videoHeight, box.clientWidth / box.clientHeight, s.size), s.quality, s.limit)
  s.onShutter?.()
  finish(s, photo)
}

// ---- The phone's own camera, or its photo library

function fallback(s, reason) {
  stop(s)
  stage(s, 'fallback')
  // A selfie is optional, so nobody gets a lecture about permissions.
  if (s.selfie) return finish(s, null, s.onBlocked)
  const where = ios()
    ? 'tap the page menu beside the web address, then Website Settings'
    : coarse()
      ? 'tap the icon beside the web address, then Permissions'
      : 'click the icon beside the web address'
  const [heading, how, again] = {
    insecure: ['Use your camera app', ''],
    unsupported: ['Use your camera app', ''],
    NotFoundError: ['No camera found', '', true],
    NotReadableError: ['The camera is busy', 'Close the other app that is using it.', true],
  }[reason] ?? ['The camera is blocked', `To allow it, ${where}. Or use your camera app.`, true]
  s.$('.cam-help h2').textContent = heading
  s.$('.cam-help p').textContent = how
  s.$('[data-cam=again]').hidden = !again
  // Straight to the system camera the first time. After that the player decides.
  if (!s.offered) {
    s.offered = true
    pick(s)
  }
}

function pick(s) {
  if (picking) return
  // Without a recent tap the browser ignores this, so leave the big button waiting.
  if (navigator.userActivation && !navigator.userActivation.isActive) return
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.hidden = true
  input.setAttribute('capture', 'environment')
  const me = (picking = { left: false, settle })
  // The picker is gone, with or without a photo.
  function settle() {
    if (picking === me) picking = null
    clearTimeout(me.timer)
  }
  input.addEventListener('cancel', settle)
  input.addEventListener('change', async () => {
    const [file] = input.files
    settle()
    if (!file || s !== session) return
    if (s.endsAt && Date.now() > s.endsAt + LATE) return finish(s)
    say(s, 'Reading the photo…')
    s.reading = true
    try {
      const image = await readImage(file)
      if (s !== session) return
      const { naturalWidth: w, naturalHeight: h } = image
      finish(s, encode(crop(image, w, h, w / h, s.size), s.quality, s.limit))
    } catch {
      if (s !== session) return
      s.reading = false
      say(s, 'That file won’t open as a photo. Try another.')
    }
  })
  s.dialog.append(input)
  input.click()
}
// Older browsers say nothing when the picker is cancelled. The page being back in
// front, or being touched at all, proves the picker has gone. Losing focus is weaker
// evidence, so it only counts in browsers too old to send the cancel event.
const old = !('popover' in HTMLElement.prototype)
const awayNow = () => picking && (picking.left = true)
function backNow() {
  if (!picking?.left || document.hidden) return
  clearTimeout(picking.timer)
  picking.timer = setTimeout(picking.settle, 1500)
}
if (old) addEventListener('blur', awayNow)
addEventListener('focus', backNow)
addEventListener('pageshow', backNow)
document.addEventListener('visibilitychange', () => (document.hidden ? awayNow() : backNow()))
for (const type of ['pointerdown', 'keydown'])
  addEventListener(type, (event) => event.isTrusted && picking?.settle(), true)

// ---- The screen

const say = (s, text) => (s.$('.cam-status').textContent = text)
function stage(s, name) {
  s.stage = name
  s.dialog.dataset.stage = name
  const blocked = name === 'fallback'
  const help = s.$('.cam-help')
  if (help) help.hidden = !blocked
  const b = s.$('.slab')
  b.classList.toggle('shutter', !blocked)
  b.setAttribute('aria-disabled', name === 'starting')
  if (blocked) {
    b.removeAttribute('aria-label')
    b.textContent = coarse() ? 'Open camera app' : 'Choose a photo'
  } else if (!b.querySelector('i')) {
    b.setAttribute('aria-label', 'Take the photo')
    b.innerHTML = '<i></i>'
  }
  say(s, name === 'starting' ? 'Starting the camera…' : '')
  if (!s.focused) {
    s.focused = true
    b.focus({ preventScroll: true })
  }
  s.onStage?.(name)
}
function tick(s) {
  if (s !== session || !s.endsAt) return
  const ms = s.endsAt - Date.now()
  if (ms > 0) return
  // Give a photo that is on its way back a moment to arrive.
  if ((picking || s.reading) && ms > -LATE) return
  finish(s)
}
// The page may have redrawn itself underneath, so look for the same button again.
function refocus(opener) {
  let target = opener?.isConnected ? opener : null
  if (!target && opener?.dataset?.do)
    target = document.querySelector(`[data-do="${CSS.escape(opener.dataset.do)}"]`)
  target?.focus({ preventScroll: true })
}
function finish(s, photo, instead = s.onClose) {
  if (s !== session) return
  session = null
  clearInterval(s.clock)
  s.listeners.abort()
  stop(s)
  if (s.dialog.open) s.dialog.close()
  s.dialog.remove()
  refocus(s.opener)
  if (photo) s.onPhoto?.(photo)
  else instead?.()
}

export function openCamera({
  title = '',
  selfie = false,
  size = 800,
  quality = 0.78,
  limit = LIMIT,
  endsAt,
  ...calls
} = {}) {
  // A double tap on the button that opens this is one open, not two.
  if (session && performance.now() - session.openedAt < 500) return
  const opener = document.activeElement
  closeCamera()
  const dialog = document.createElement('dialog')
  dialog.id = 'krl-camera'
  dialog.setAttribute('aria-labelledby', 'krl-camera-title')
  dialog.innerHTML = selfie ? selfieScreen : findScreen
  const $ = (selector) => dialog.querySelector(selector)
  const listeners = new AbortController()
  const { signal } = listeners
  const s = (session = {
    ...{ selfie, size, quality, limit, endsAt, ...calls },
    ...{ dialog, $, opener, listeners, video: $('video'), turn: 0 },
    openedAt: performance.now(),
  })
  $('h1 span').textContent = title
  // Safari reads the property, not the attribute, on a video made from markup.
  s.video.muted = true

  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cam]')
    const does = {
      shutter: () => shoot(s),
      again: () => start(s),
      other: () => finish(s, null, s.onOther),
      close: () => finish(s),
    }
    if (button) does[button.dataset.cam]()
  })
  dialog.addEventListener('keydown', (event) => {
    // Holding Enter on "Open camera" would otherwise run on into the shutter.
    if (event.repeat && ['Enter', ' '].includes(event.key)) event.preventDefault()
  })
  // Escape or the Back button. A cancelled file picker sends the same event.
  dialog.addEventListener('cancel', (event) => event.target === dialog && finish(s))
  dialog.addEventListener('close', () => finish(s))
  for (const type of ['loadeddata', 'playing', 'resize'])
    s.video.addEventListener(type, () => ready(s))
  const leave = () => {
    if (['starting', 'live'].includes(s.stage)) stop(s)
  }
  const back = () => {
    tick(s)
    if (s === session && !picking && !s.reading && ['starting', 'live'].includes(s.stage) && !s.stream)
      start(s)
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? leave() : back()), { signal })
  addEventListener('pagehide', leave, { signal })
  addEventListener('pageshow', back, { signal })

  document.body.append(dialog)
  dialog.showModal()
  if (!window.isSecureContext) fallback(s, 'insecure')
  else if (!navigator.mediaDevices?.getUserMedia) fallback(s, 'unsupported')
  else start(s)
  if (endsAt) {
    s.clock = setInterval(() => tick(s), 100)
    tick(s)
  }
}
export function closeCamera() {
  if (session) finish(session)
}
export const isPicking = () => !!picking
