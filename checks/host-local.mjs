const { createServer } = await import(process.env.CHECK_ROOT + 'server.mjs')
const server = createServer().listen(0, '127.0.0.1', () =>
  console.log(`READY http://127.0.0.1:${server.address().port}`)
)
process.stdin.on('end', () => process.exit()).resume()
