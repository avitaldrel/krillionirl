import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { outputs } from './guides/build.mjs'
import { createServer } from './server.mjs'
import { rarity } from './objects.mjs'

test('published guides match the source and scoring examples', async () => {
  for (const [name, body] of Object.entries(outputs())) {
    const actual = await readFile(new URL('./public/' + name, import.meta.url), 'utf8')
    assert.ok(actual.replaceAll('\r\n', '\n') === body, 'Run npm run guides for ' + name)
  }
  assert.deepEqual(['mug', 'whisk', 'metronome'].map(rarity), [10, 40, 70])
})

test('guides are reachable without scripts and agree with the sitemap and JSON', async t => {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const get = async path => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + path)
    assert.equal(res.status, 200, path)
    return res.text()
  }
  assert.match(await get('/robots.txt'), /Sitemap: https:\/\/krillionirl.com\/sitemap.xml/)
  assert.match(await get('/'), /href="\/how-to-play"/)
  const hub = await get('/how-to-play')
  const pages = JSON.parse(await get('/guides.json'))
  const urls = [...(await get('/sitemap.xml')).matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1])
  assert.deepEqual(urls, ['https://krillionirl.com/', 'https://krillionirl.com/how-to-play', ...pages.map(p => p.url)])
  assert.equal(new Set(urls).size, urls.length)
  assert.equal(new Set(pages.map(p => p.title)).size, pages.length)
  for (const page of pages) {
    const path = new URL(page.url).pathname
    assert.ok(hub.includes('href="' + path + '"'), path)
    const html = await get(path)
    assert.ok(html.includes('rel="canonical" href="' + page.url + '"'))
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])
    assert.equal(schema.url, page.url)
    assert.equal(schema.hasPart.length, page.sections.length)
    const main = html.split('<main>')[1].split('</main>')[0]
    assert.ok(main.includes(page.answer))
    for (const section of page.sections) {
      assert.ok(main.includes('id="' + section.id + '"'))
      assert.ok(main.includes(section.answer))
    }
  }
})
