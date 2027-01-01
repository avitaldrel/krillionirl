// Proves or breaks joining. See --help.
import { takeSlot } from './slot.mjs'
import { rmSync } from 'node:fs'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { checkout, start } from './targets.mjs'
import { protocol } from './protocol.mjs'

const { values: flags } = parseArgs({
  options: {
    base: { type: 'string' },
    target: { type: 'string', default: 'local' },
    ref: { type: 'string' },
    root: { type: 'string' },
    seed: { type: 'string' },
    part: { type: 'string', default: 'both' },
    only: { type: 'string' },
    rate: { type: 'string', default: '0.45' },
    engine: { type: 'string' },
    playwright: { type: 'string' },
    help: { type: 'boolean' },
  },
})
if (flags.help) {
  console.log(`node checks/join.mjs [options]
  --base <url>        test a server that is already running on this computer
  --target <name>     or start one: local (default), worker (Cloudflare's)
  --ref <commit>      start a committed version instead of the files here
  --root <folder>     start a copy of the repo somewhere else, to try a fix
  --seed <text>       repeat an earlier run's faults
  --part <name>       protocol, browsers or both (default)
  --only <a,b>        just these scenarios
  --rate <0-1>        how often a request goes wrong, 0.45 by default
  --engine <name>     only chrome, webkit or firefox. Halves the time of the browser part
  --playwright <dir>  the folder that holds playwright-core`)
  process.exit()
}
// This floods servers on purpose, so it only ever points at this computer.
if (flags.base && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(flags.base).hostname)) {
  console.error('Only servers on this computer can be tested. This would flood a live game.')
  process.exit(2)
}

await takeSlot()
const began = Date.now()
const seed = flags.seed ?? String(Math.floor(Math.random() * 1e6))
const only = flags.only?.split(',')
const tally = { attempts: 0, joined: 0, turned: 0, lost: 0, duplicated: 0, times: [] }
const failures = []
const notes = []
const running = new Set()
const lag = monitorEventLoopDelay({ resolution: 20 })
lag.enable()
const tools = {
  seed, only, tally, running, closers: [],
  rate: Number(flags.rate),
  fail: (where, what, trace = '') => failures.push({ where, what, trace }),
  note: (text) => notes.push(text),
}
let root, host
const clean = async () => {
  await Promise.race([Promise.allSettled(tools.closers.map((close) => close())), new Promise((done) => setTimeout(done, 8000))])
  host?.stop()
  if (root) rmSync(root, { recursive: true, force: true })
}
process.on('SIGINT', () => clean().then(() => process.exit(130)))
// Never leave a server behind, and never run for ever.
const limit = (work, seconds) => {
  let timer
  return Promise.race([work, new Promise((_, no) => {
    timer = setTimeout(() => no(Error(`Out of time after ${seconds} s in: ${[...running].join(', ')}`)), seconds * 1000)
  })]).finally(() => clearTimeout(timer))
}
try {
  if (flags.ref) root = checkout(flags.ref)
  host = flags.base ? null : await start(flags.target, root ?? flags.root)
  const base = (flags.base ?? host.base).replace(/\/$/, '')
  const timed = async (name, seconds, work) => {
    const at = Date.now()
    await limit(work(), seconds)
    notes.push(`${name} part took ${Math.round((Date.now() - at) / 1000)} s`)
  }
  // The browsers start once the simulated crowd is done, while that part still
  // waits for an absent host to be replaced.
  let quiet
  const crowdDone = new Promise((done) => (quiet = done))
  const parts = []
  if (flags.part !== 'browsers')
    parts.push(timed('protocol', 85, () => protocol({ ...tools, base, quiet })).finally(quiet))
  else quiet()
  if (flags.part !== 'protocol')
    parts.push(crowdDone.then(() => timed('browser', 110, async () => {
      const { browsers } = await import('./browsers.mjs')
      await browsers({ ...tools, base, playwright: flags.playwright, engine: flags.engine,
        qrFile: new URL('../public/qr.js', import.meta.url) })
    })))
  for (const result of await Promise.allSettled(parts)) if (result.reason) throw result.reason
} catch (err) {
  failures.push({ where: 'harness', what: process.env.DEBUG ? err.stack : err.message, trace: '' })
} finally {
  await clean()
}

const report = (name, list) => {
  const t = list.toSorted((a, b) => a - b)
  const at = (q) => (t.length ? (t[Math.min(t.length - 1, Math.ceil(t.length * q) - 1)] / 1000).toFixed(2) + ' s' : 'none')
  console.log(`  ${name}: middle ${at(0.5)}, 95th percentile ${at(0.95)}, slowest ${at(1)}`)
}
console.log(`\nJoin check · ${flags.base ?? flags.target}${flags.ref ? ' at ' + flags.ref : ''} · seed ${seed} · ${Math.round((Date.now() - began) / 1000)} s`)
console.log(`  attempts ${tally.attempts}   joined ${tally.joined}   turned away correctly ${tally.turned}   lost ${tally.lost}   duplicated ${tally.duplicated}`)
report('join on the bad network', tally.times)
for (const [name, list] of Object.entries(tally.scans ?? {})) report(name, list)
// A harness that cannot keep up would blame the game for its own delays.
const worst = Math.round(lag.percentile(99) / 1e6)
if (worst > 250) notes.push(`this computer was overloaded (${worst} ms stalls), so timings and time-outs mean little. Run it again`)
for (const text of notes) console.log('  · ' + text)
if (failures.length) {
  console.log(`\n${failures.length} broken promises. Repeat with --seed ${seed} --only <scenario>`)
  for (const f of failures) console.log(`  ✗ ${f.where}: ${f.what}${f.trace ? `\n      ${f.trace}` : ''}`)
} else console.log('\n  Nobody was lost, doubled or wrongly refused.')
process.exit(failures.length ? 1 : 0)
