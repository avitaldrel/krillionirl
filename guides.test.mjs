import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { get as httpGet } from 'node:http'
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
  t.after(() => new Promise(resolve => server.close(resolve)))
  const get = async path => {
    // Avoid fetch's open handles on forced test exit under Windows (see slot.test.mjs).
    const res = await new Promise((resolve, reject) =>
      httpGet({ host: '127.0.0.1', port: server.address().port, path, agent: false }, resolve).on('error', reject))
    assert.equal(res.statusCode, 200, path)
    let body = ''
    for await (const chunk of res.setEncoding('utf8')) body += chunk
    return body
  }
  assert.match(await get('/robots.txt'), /Sitemap: https:\/\/krillionirl.com\/sitemap.xml/)
  assert.match(await get('/'), /href="\/how-to-play"/)
  const hub = await get('/how-to-play')
  const faq = [...hub.matchAll(/<h3>(.*?)<\/h3>\s*<p>(.*?)<\/p>/g)]
  assert.ok(faq.length >= 5)
  for (const [, question, answer] of faq) {
    assert.match(question, /\bKrillion\b.*\?$/)
    assert.match(answer, /\bKrillion IRL\b/)
  }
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
    assert.match(page.heading, /\bKrillion\b.*\?$/)
    assert.match(page.answer, /\bKrillion IRL\b/)
    assert.ok(main.includes('<h1>' + page.heading + '</h1>'))
    assert.ok(main.includes('<p class="lead">' + page.answer + '</p>'))
    for (const [i, section] of page.sections.entries()) {
      assert.match(section.question, /\bKrillion\b.*\?$/)
      assert.match(section.answer, /\bKrillion IRL\b/)
      assert.equal(schema.hasPart[i].name, section.question)
      assert.equal(schema.hasPart[i].text, section.answer)
      assert.ok(main.includes('<section id="' + section.id + '">'))
      assert.ok(main.includes('>' + section.question + '</a></h2>'))
      assert.ok(main.includes('<p>' + section.answer + '</p>'))
    }
  }
})
