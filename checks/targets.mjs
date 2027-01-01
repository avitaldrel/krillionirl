// Starts a private copy of a host on this computer. Nothing here can reach the
// live site or the real database.
//   local   server.mjs, as `npm start` runs it
//   hosted  api/game.mjs and db.mjs, as Vercel runs them, on an in-memory database
//   worker  worker/, as Cloudflare runs it, through wrangler dev
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import net from 'node:net'

const repo = fileURLToPath(new URL('..', import.meta.url))

// Checks out a committed version into a temporary folder.
export function checkout(ref) {
  const dir = mkdtempSync(join(tmpdir(), 'krillion-ref-'))
  const tar = execFileSync('git', ['archive', '--format=tar', ref], { cwd: repo, maxBuffer: 1e9 })
  execFileSync('tar', ['-xf', '-'], { cwd: dir, input: tar })
  return dir
}

async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  const { port } = server.address()
  await new Promise((done) => server.close(done))
  return port
}

export async function start(target, root = repo) {
  const temp = mkdtempSync(join(tmpdir(), 'krillion-check-'))
  let child, output = ''
  if (target === 'worker') {
    const wrangler = join(root, 'worker/node_modules/wrangler/bin/wrangler.js')
    if (!existsSync(wrangler)) throw Error('Run npm install in worker/ first.')
    const port = await freePort()
    child = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1',
      '--port', port, '--inspector-port', await freePort(), '--persist-to', temp,
      '--show-interactive-dev-session=false', '--log-level', 'warn'],
      { cwd: join(root, 'worker'), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } })
    child.base = `http://127.0.0.1:${port}`
  } else {
    const env = { ...process.env, CHECK_ROOT: pathToFileURL(root + '/').href }
    delete env.DATABASE_URL
    // The host stops by itself when this pipe closes, however this process ends.
    child = spawn(process.execPath, [fileURLToPath(new URL(`host-${target}.mjs`, import.meta.url))], { env })
  }
  child.stdout.on('data', (d) => (output += d))
  child.stderr.on('data', (d) => (output += d))
  const stop = () => {
    if (child.exitCode === null) {
      // wrangler starts workerd itself, so stop the whole tree.
      if (process.platform === 'win32')
        try { execFileSync('taskkill', ['/PID', child.pid, '/T', '/F'], { stdio: 'ignore' }) } catch {}
      else child.kill()
    }
    try { rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch {}
  }
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw Error(`The ${target} host stopped:\n${output.slice(-2000)}`)
    const base = child.base ?? /READY (\S+)/.exec(output)?.[1]
    if (base)
      try {
        const res = await fetch(base + '/', { signal: AbortSignal.timeout(2000) })
        await res.arrayBuffer()
        if (res.ok) return { base, stop, output: () => output }
      } catch {}
    await new Promise((done) => setTimeout(done, 100))
  }
  stop()
  throw Error(`The ${target} host never answered:\n${output.slice(-2000)}`)
}
