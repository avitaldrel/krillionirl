import assert from 'node:assert/strict'
import { localGame } from './local-game.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR ?? 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules','x.js'))('playwright-core')
const base = process.argv[2] || await localGame()
const browser = await chromium.launch({ channel:'chrome', args:['--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'] })
try {
 await Promise.all([[390,664],[360,640]].map(async ([width,height]) => {
  const context = await browser.newContext({ viewport:{width,height}, isMobile:true, hasTouch:true, deviceScaleFactor:2, permissions:['camera'] })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', e => problems.push(e.message))
  const api = async data => {
   const res = await page.request.post(base+'/api'+(data.code?'?room='+data.code:''), { data })
   assert.ok(res.ok(), await res.text())
   return res.json()
  }
  const host = await api({action:'create',name:'Host', key:crypto.randomUUID(), rounds:3, seconds:60,test:true})
  const code = host.code
  const players = [host]
  for(let i=1;i<=4;i++) players.push(await api({action:'join', code, name:'Guest '+i, key:crypto.randomUUID()}))
  const move = (player, action, more={}) => api({code,token:player.token,action,...more})
  await page.goto(base+'/?join='+code)
  await page.fill('[name=name]','Browser guest')
  await page.click('.ask .slab')
  await page.waitForSelector('#krl-camera[data-stage=live]')
  await page.click('[data-cam=close]')
  await page.waitForSelector('.guest-lobby')
  const round = await move(host,'start')
  const prompt = round.prompt
  await page.waitForSelector('.tutorial .steps')
  const steps = page.locator('.tutorial .steps li')
  assert.deepEqual(await steps.locator('span').allTextContents(),['Everyone gets the same prompt','Photograph something that fits','Vote for the most niche one'])
  assert.equal(await page.locator('.tutorial .prompt').count(),0,'No first-prompt heading in directions')
  assert.ok(await steps.evaluateAll(items=>items.every(e=>{const r=e.getBoundingClientRect(),t=e.lastElementChild.getBoundingClientRect(),c=getComputedStyle(e);return parseFloat(c.fontSize)>=26 && c.opacity==='1' && t.top>=r.top-1 && t.bottom<=r.bottom+1 && t.right<=innerWidth && r.top>=0})), 'Tutorial text is big, fully visible and not faded')
  assert.equal(round.intro,12,'First-round intro is synchronized at twelve seconds')
  assert.equal(await page.locator('.tutorial').evaluate(e=>getComputedStyle(e).getPropertyValue('--t').trim()),'12s')
  assert.deepEqual(await page.locator('.phone img').evaluateAll(imgs=>imgs.map(img=>img.getAttribute('src'))),['/start/cactus.jpg','/start/skate.jpg','/start/teddy.jpg','/start/toilet.jpg'])
  assert.ok(await page.locator('.phone img').evaluateAll(imgs=>imgs.every(img=>img.complete && img.naturalWidth>0)),'Four new cliparts loaded')
  assert.ok(await page.locator('.tutorial .show').evaluate(e=>{const r=e.getBoundingClientRect();return r.height>100 && r.bottom<=innerHeight}),'Demo fits phone')
  await page.screenshot({path:join(tmpdir(),'krillion-intro-'+width+'.png')})
  await page.waitForTimeout(4000)
  assert.equal(await steps.count(),3,'Directions remain readable rather than flashing past')
  await page.waitForSelector('[data-do=camera]',{timeout:20000})
  assert.equal((await page.locator('.seek .prompt').innerText()).replace(/\s+/g,' '),prompt,'Actual prompt is visible when the hunt starts')
  await page.click('[data-do=camera]')
  await page.waitForSelector('#krl-camera[data-stage=live]')
  await page.waitForTimeout(750)
  await page.click('[data-cam=shutter]')
  await page.waitForSelector('#object')
  const checkPrompt = async () => {
   const title = page.locator('.compose .prompt')
   assert.equal((await title.innerText()).replace(/\s+/g,' '),prompt)
   assert.ok(await title.isVisible())
   assert.ok(await title.evaluate(e=>e.clientHeight>=e.firstElementChild.offsetHeight && e.clientWidth>=e.firstElementChild.offsetWidth),'Prompt not clipped')
  }
  await checkPrompt()
  await page.locator('#object').focus()
  await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:innerHeight-270});visualViewport.dispatchEvent(new Event('resize'))})
  await checkPrompt()
  assert.ok(await page.locator('.compose img').evaluate(e=>getComputedStyle(e).objectFit==='contain'))
  await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:innerHeight});visualViewport.dispatchEvent(new Event('resize'))})
  await page.fill('#object','Photo from guest')
  await page.click('.compose .slab')
  await page.waitForSelector('.sent')
  for(const [i,p] of players.entries()){
   const photo=await page.evaluate(i=>{const c=document.createElement('canvas');c.width=i%2?80:220;c.height=i%2?220:80;const x=c.getContext('2d');x.fillStyle='#ffd23e';x.fillRect(0,0,c.width,c.height);x.fillStyle='#222';x.fillRect(0,0,20,20);return c.toDataURL('image/png')},i)
   await move(p,'submit',{photo,object:'Object '+i,huntId:round.huntId})
  }
  await page.waitForSelector('.gallery .find')
  const gallery=page.locator('.gallery')
  assert.ok(await gallery.evaluate(e=>e.scrollHeight>e.clientHeight),'Voting list scrolls')
  assert.ok(await gallery.locator('img').evaluateAll(imgs=>imgs.every(img=>getComputedStyle(img).objectFit==='contain')),'Full photos')
  assert.ok(await gallery.locator('.pickme').evaluateAll(bs=>bs.every(b=>getComputedStyle(b).backgroundColor==='rgb(241, 231, 211)')),'Cream vote buttons')
  const target=gallery.locator('.find').last().locator('.pickme')
  await target.scrollIntoViewIfNeeded()
  assert.ok(await gallery.evaluate(e=>e.scrollTop>0),'Scrolls to last candidate')
  await page.waitForTimeout(750)
  await target.click()
  for (const [i,p] of players.entries()) {
   const s=await move(p,'state')
   const other=s.entries.find(e=>e.object==='Object 0' && !e.mine) || s.entries.find(e=>!e.mine)
   await move(p,'vote',{target:other.id})
  }
  await page.waitForSelector('.reveal[data-step="2"] .table',{timeout:25000})
  const table=page.locator('.table')
  assert.ok(await page.locator('.board h2').isVisible())
  assert.equal(await page.locator('.won').isVisible(),false,'Leaderboard gets its own view')
  const metrics=await table.evaluate(e=>({height:e.clientHeight,scroll:e.scrollHeight,rows:[...e.children].map(r=>({top:r.offsetTop,height:r.offsetHeight})),row:e.children[0].offsetHeight}))
  assert.ok(metrics.row>=84 && metrics.scroll>metrics.height,'Large scrollable scores')
  assert.ok(await table.locator('.pic img').evaluateAll(imgs=>imgs.every(img=>getComputedStyle(img).objectFit==='contain')))
  assert.ok(await table.evaluate(e=>{const b=e.getBoundingClientRect();return [...e.children].some(r=>{const q=r.getBoundingClientRect();return q.top<b.bottom && q.bottom>b.bottom})}),'Partial next row is a scroll cue')
  await table.evaluate(e=>e.scrollTop=e.scrollHeight)
  assert.ok(await table.evaluate(e=>e.scrollTop>0),'Can scroll through leaderboard')
  assert.ok(await page.locator('.next .clock').evaluate(e=>Number(e.textContent)>=8),'Longer leaderboard dwell')
  assert.deepEqual(problems,[])
  console.log(width+'x'+height+': three large tutorial directions, actual hunt prompt, visible compose prompt with keyboard, uncropped scrollable votes, cream vote actions, full leaderboard and scroll cue passed')
  await context.close()
 }))
} finally { await browser.close() }
