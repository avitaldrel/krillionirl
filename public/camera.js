// Full-screen live camera, with the phone's own camera or picker as the way out.
//
// openCamera({ title, note, facing, size, quality, square, endsAt, onPhoto, onShutter, onClose })
//   Each open ends in exactly one call: onPhoto(dataUrl) with a photo, or onClose() without one.
// closeCamera()          closes without a photo
// usePhoto()             takes the photo that is waiting for "Use it", if any
// isPicking()            true while the system camera or file picker is open
// savePhoto(src, name)   resolves to 'shared', 'saved', 'cancelled' or 'failed'

const sheet = document.createElement('link')
sheet.rel = 'stylesheet'
sheet.href = new URL('./camera.css', import.meta.url)
document.head.append(sheet)

const LIMIT = 470000
const AVATAR_LIMIT = 29999
// A photo already on its way back from the picker when time ends still counts.
const LATE = 2000

let session = null
let picking = null

const coarse = () => matchMedia('(pointer: coarse)').matches
const ios = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const icon = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const template = `
  <div class="cam-top">
    <button type="button" class="cam-icon" data-cam="close" aria-label="Close camera">${icon(
      '<path d="M5 5l14 14M19 5L5 19"/>'
    )}</button>
    <div class="cam-prompt">
      <h2 id="krl-camera-title"></h2>
      <p class="cam-note" hidden></p>
    </div>
    <span class="cam-clock" role="timer" hidden></span>
  </div>
  <div class="cam-area">
    <div class="cam-view">
      <video playsinline muted autoplay disablepictureinpicture tabindex="-1" aria-hidden="true"></video>
      <canvas hidden role="img" aria-label="The photo you just took"></canvas>
    </div>
    <div class="cam-help" hidden>
      <strong></strong>
      <p></p>
      <button type="button" data-cam="again">Try the live camera again</button>
    </div>
    <p class="cam-status" role="status"></p>
  </div>
  <div class="cam-deck">
    <div class="cam-shoot">
      <button type="button" class="cam-side" data-cam="upload">${icon(
        '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.2"/>'
      )}<span>Upload</span></button>
      <button type="button" class="cam-shutter" data-cam="shutter" aria-label="Take photo"><span></span>${icon(
        '<path d="M4 8h3.5L9 5h6l1.5 3H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>'
      )}</button>
      <button type="button" class="cam-side" data-cam="flip" aria-label="Switch camera" hidden>${icon(
        '<path d="M4 10a8 8 0 0 1 14-3l2 2M20 4v5h-5M20 14a8 8 0 0 1-14 3l-2-2M4 20v-5h5"/>'
      )}<span>Flip</span></button>
    </div>
    <div class="cam-review" hidden>
      <button type="button" data-cam="retake">Retake</button>
      <button type="button" class="cam-use" data-cam="use">Use it</button>
    </div>
  </div>`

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
const limitFor = (s) => (s.size <= 128 ? AVATAR_LIMIT : LIMIT)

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

async function start(s, { facing = s.facing, deviceId, undo } = {}) {
  stop(s)
  const turn = s.turn
  const stale = () => s !== session || turn !== s.turn
  stage(s, 'starting')
  setTimeout(() => {
    if (!stale() && s.stage === 'starting' && !s.stream)
      say(s, 'If your phone asks, allow the camera.')
  }, 900)
  const open = () =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId
          ? { deviceId: { exact: deviceId } }
          : { facingMode: { ideal: facing } }),
        width: { ideal: 1920 },
        height: { ideal: 1440 },
      },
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
    if (stale()) return
    return undo ? start(s, undo) : fallback(s, err.name)
  }
  if (stale() || document.hidden) return halt(stream)

  const [track] = stream.getVideoTracks()
  const settings = track.getSettings?.() ?? {}
  s.stream = stream
  s.facing = facing
  s.deviceId = settings.deviceId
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
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    s.cameras = all.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId)
    if (s === session) s.$('[data-cam=flip]').hidden = s.cameras.length < 2
  } catch {}
}
function ready(s) {
  if (s.stage === 'starting' && s.stream && s.video.videoWidth && s.video.readyState > 1)
    stage(s, 'live')
}
async function flip(s) {
  const before = { facing: s.facing, deviceId: s.deviceId }
  const facing = s.facing === 'user' ? 'environment' : 'user'
  await start(s, { facing, undo: before })
  // Two webcams that don't say which way they face: step through them instead.
  if (s !== session || s.deviceId !== before.deviceId || s.cameras.length < 2) return
  const next = s.cameras[(s.cameras.indexOf(s.deviceId) + 1) % s.cameras.length]
  if (next && next !== s.deviceId)
    await start(s, { facing, deviceId: next, undo: before })
}

function shoot(s) {
  if (s.stage === 'fallback') return pick(s, true)
  const { video } = s
  if (s.stage !== 'live' || !video.videoWidth) return
  // The viewfinder has this exact shape, so what it shows is what gets saved.
  const shot = crop(video, video.videoWidth, video.videoHeight, shape(s), s.size)
  const still = s.$('canvas')
  still.width = shot.width
  still.height = shot.height
  still.getContext('2d').drawImage(shot, 0, 0)
  s.photo = encode(shot, s.quality, limitFor(s))
  s.frozenAt = performance.now()
  stop(s)
  stage(s, 'frozen')
  s.onShutter?.()
}

// ---- The phone's own camera, or its photo library

function fallback(s, reason) {
  stop(s)
  const where = ios()
    ? 'tap the page menu beside the web address, then Website Settings, and allow Camera'
    : coarse()
      ? 'tap the icon beside the web address, then Permissions, and allow Camera'
      : 'click the icon beside the web address and allow Camera'
  const [heading, how, again] = {
    insecure: [
      coarse() ? 'Use your camera app' : 'Choose a photo',
      'The live camera needs a secure page. Open this game with https:// to allow it.',
    ],
    unsupported: [
      coarse() ? 'Use your camera app' : 'Choose a photo',
      'This browser has no live camera. Open this page in Safari or Chrome to get it.',
    ],
    NotFoundError: ['No camera found', 'Plug one in and allow it, or choose a photo.', true],
    NotReadableError: [
      'The camera is busy',
      'Close any other app that is using the camera, then try again.',
      true,
    ],
  }[reason] ?? ['The camera is blocked', `To get the live camera, ${where}.`, true]
  s.$('.cam-help strong').textContent = heading
  s.$('.cam-help p').textContent = how
  s.$('[data-cam=again]').hidden = !again
  stage(s, 'fallback')
  // Straight to the system camera the first time. After that the player decides.
  if (!s.offered) {
    s.offered = true
    pick(s, true)
  }
}

function pick(s, useCamera) {
  if (picking) return
  // Without a recent tap the browser ignores this, so leave the big button waiting.
  if (navigator.userActivation && !navigator.userActivation.isActive) return
  // The system camera can't start while this page still holds it.
  if (s.stage !== 'fallback') {
    stop(s)
    stage(s, 'starting')
  }
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.hidden = true
  if (useCamera) input.setAttribute('capture', s.facing)
  const me = (picking = { left: false, settle })
  let used = false
  // The picker is gone, with or without a photo.
  function settle() {
    if (picking === me) picking = null
    clearTimeout(me.timer)
    if (s === session && s.stage === 'starting' && !s.stream && !used) start(s)
  }
  input.addEventListener('cancel', settle)
  input.addEventListener('change', async () => {
    const [file] = input.files
    used = !!file
    settle()
    // A slow phone may deliver the file after the live camera is back.
    if (!file || s !== session || s.stage === 'frozen') return
    if (s.endsAt && Date.now() > s.endsAt + LATE) return finish(s)
    const from = s.stage
    stop(s)
    stage(s, from === 'fallback' ? from : 'starting')
    say(s, 'Reading the photo…')
    s.reading = true
    try {
      const image = await readImage(file)
      if (s !== session) return
      const { naturalWidth: w, naturalHeight: h } = image
      finish(s, encode(crop(image, w, h, s.square ? 1 : w / h, s.size), s.quality, limitFor(s)))
    } catch {
      if (s !== session) return
      s.reading = false
      s.problem = 'That file won’t open as a photo. Try another.'
      setTimeout(() => {
        s.problem = ''
        if (s === session && ['live', 'fallback'].includes(s.stage)) say(s, '')
      }, 5000)
      if (from === 'fallback') stage(s, from)
      else start(s)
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

// Phones take 3:4 photos, so an upright frame shows all the lens sees.
const shape = (s) => (s.square ? 1 : 3 / 4)

// Gives the picture its full width first, then the prompt the largest lettering
// that fits in the room above it.
function layout(s) {
  const title = s.$('h2')
  const area = s.$('.cam-area')
  const top = s.$('.cam-top')
  const beside = getComputedStyle(s.dialog).getPropertyValue('--cam-beside').trim() === '1'
  const spare = top.offsetHeight + area.clientHeight - area.clientWidth / shape(s)
  // The note gets its own line, so it never makes the prompt smaller.
  const room = beside ? innerHeight * 0.6 : Math.max(s.$('.cam-note').offsetHeight + Math.max(72, innerHeight * 0.12), spare)
  for (let size = beside ? 34 : 44; size >= 16; size -= 2) {
    title.style.fontSize = size + 'px'
    if (title.scrollWidth <= title.clientWidth && s.$('.cam-prompt').offsetHeight <= room - 16) break
  }
  const width = Math.floor(Math.min(area.clientWidth, area.clientHeight * shape(s)))
  const view = s.$('.cam-view')
  view.style.width = width + 'px'
  view.style.height = Math.round(width / shape(s)) + 'px'
}

function say(s, text, problem) {
  const status = s.$('.cam-status')
  status.textContent = text
  status.classList.toggle('cam-problem', !!problem)
}
function stage(s, name) {
  s.stage = name
  s.dialog.dataset.stage = name
  const frozen = name === 'frozen'
  s.$('canvas').hidden = !frozen
  s.$('.cam-shoot').hidden = frozen
  s.$('.cam-review').hidden = !frozen
  s.$('.cam-help').hidden = name !== 'fallback'
  const shutter = s.$('.cam-shutter')
  shutter.setAttribute('aria-disabled', name === 'starting')
  shutter.setAttribute(
    'aria-label',
    name !== 'fallback' ? 'Take photo' : coarse() ? 'Open your camera app' : 'Choose a photo'
  )
  if (name === 'starting') say(s, 'Starting the camera…')
  else say(s, (!frozen && s.problem) || '', true)
  if (frozen) s.$('.cam-use').focus({ preventScroll: true })
  else if (s.$('.cam-review').contains(document.activeElement) || !s.focused) {
    s.focused = true
    shutter.focus({ preventScroll: true })
  }
}
function tick(s) {
  if (s !== session || !s.endsAt) return
  const ms = s.endsAt - Date.now()
  const left = Math.max(0, Math.ceil(ms / 1000))
  const urgent = left <= 10
  const clock = s.$('.cam-clock')
  const text = urgent ? `${left}` : `${Math.floor(left / 60)}:${`${left % 60}`.padStart(2, '0')}`
  if (clock.textContent !== text) {
    if (clock.hidden) {
      clock.hidden = false
      layout(s)
    }
    clock.textContent = text
    s.$('.cam-shutter span').textContent = urgent ? left : ''
  }
  s.dialog.style.setProperty('--cam-left', Math.max(0, Math.min(1, ms / 10000)))
  if (urgent && !s.urgent) {
    s.urgent = true
    s.dialog.classList.add('cam-urgent')
    if (left > 3 && ['live', 'frozen'].includes(s.stage)) say(s, `${left} seconds left`)
  }
  if (ms > 0) return
  if (s.stage === 'frozen') return finish(s, s.photo)
  // Give a photo that is on its way back a moment to arrive.
  if ((picking || s.reading) && ms > -LATE) return
  finish(s)
}
function act(s, action) {
  // The second half of a double tap must not choose Use it or Retake.
  const settled = performance.now() - s.frozenAt > 450
  switch (action) {
    case 'shutter':
      return shoot(s)
    case 'use':
      return settled && finish(s, s.photo)
    case 'retake':
      if (!settled) return
      s.photo = null
      return start(s)
    case 'upload':
      return pick(s, false)
    case 'flip':
      return s.stage === 'live' && flip(s)
    case 'again':
      return start(s)
    case 'close':
      return finish(s)
  }
}
// The page may have redrawn itself underneath, so look for the same button again.
function refocus(opener) {
  let target = opener?.isConnected ? opener : null
  if (!target && opener?.id) target = document.getElementById(opener.id)
  if (!target && opener?.dataset?.do)
    target = document.querySelector(`[data-do="${CSS.escape(opener.dataset.do)}"]`)
  target?.focus({ preventScroll: true })
}
function finish(s, photo) {
  if (s !== session) return
  session = null
  clearInterval(s.clock)
  s.listeners.abort()
  stop(s)
  if (s.dialog.open) s.dialog.close()
  s.dialog.remove()
  refocus(s.opener)
  if (photo) s.onPhoto?.(photo)
  else s.onClose?.()
}

export function openCamera({
  title = '',
  note = '',
  facing = 'environment',
  size = 800,
  quality = 0.78,
  square = false,
  endsAt,
  onPhoto,
  onShutter,
  onClose,
} = {}) {
  // A double tap on the button that opens this is one open, not two.
  if (session && performance.now() - session.openedAt < 500) return
  const opener = document.activeElement
  closeCamera()
  const dialog = document.createElement('dialog')
  dialog.id = 'krl-camera'
  dialog.setAttribute('aria-labelledby', 'krl-camera-title')
  dialog.classList.toggle('cam-square', square)
  dialog.innerHTML = template
  const $ = (selector) => dialog.querySelector(selector)
  const listeners = new AbortController()
  const { signal } = listeners
  const s = (session = {
    ...{ facing, size, quality, square, endsAt, onPhoto, onShutter, onClose },
    ...{ dialog, $, opener, listeners, video: $('video'), cameras: [], turn: 0, frozenAt: 0 },
    openedAt: performance.now(),
  })
  $('h2').textContent = title
  $('.cam-note').textContent = note
  $('.cam-note').hidden = !note
  // Safari reads the property, not the attribute, on a video made from markup.
  s.video.muted = true

  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cam]')
    if (button) act(s, button.dataset.cam)
  })
  dialog.addEventListener('keydown', (event) => {
    // Holding Enter on the shutter would otherwise run on into Use it.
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
  layout(s)
  addEventListener('resize', () => layout(s), { signal })
  document.fonts?.ready.then(() => s === session && layout(s))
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
// Takes the photo that waits for "Use it", if there is one.
export function usePhoto() {
  if (session?.stage === 'frozen' && !session.square) finish(session, session.photo)
}

// ---- Saving

async function toBlob(src) {
  if (!src.startsWith('data:')) {
    const res = await fetch(src)
    if (!res.ok) throw new Error(`Photo ${res.status}`)
    return res.blob()
  }
  // The page's security policy blocks fetch on a data URL.
  const comma = src.indexOf(',')
  const bytes = Uint8Array.from(atob(src.slice(comma + 1)), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type: src.slice(5, comma).split(';')[0] })
}
export async function savePhoto(src, name = 'photo') {
  try {
    const blob = await toBlob(src)
    const type = blob.type || 'image/jpeg'
    const base = name
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
    const ending = { 'image/png': 'png', 'image/webp': 'webp' }[type] ?? 'jpg'
    const file = new File([blob], `${base || 'photo'}.${ending}`, { type })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        return 'shared'
      } catch (err) {
        if (err.name === 'AbortError') return 'cancelled'
      }
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    return 'saved'
  } catch {
    return 'failed'
  }
}
