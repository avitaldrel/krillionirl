import assert from 'node:assert/strict'
import { localGame } from './local-game.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR ?? 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules','x.js'))('playwright-core')
const base = process.argv[2] || await localGame()
const browser=await chromium.launch({channel:'chrome',args:['--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
try {
 for(const [width,height] of [[390,664],[360,640]]) {
 const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2,permissions:['camera']})
 const page=await context.newPage()
 const bounds=sel=>page.locator(sel).boundingBox()
 const keyboard=async open=>page.evaluate(open=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:open?innerHeight-270:innerHeight})
   Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:0})
   visualViewport.dispatchEvent(new Event('resize'))
 },open)
 await page.goto(base)
 await page.waitForSelector('.front')
 await page.locator('.front').evaluate(e=>e.scrollTop=e.scrollHeight)
 await page.waitForTimeout(450)
 const play=await bounds('.last [data-do=play]')
 assert.ok(play.y>=0 && play.y+play.height<=height, 'Play must be fully visible at bottom')
 await page.locator('.front').evaluate(e=>e.scrollTop=0)
 await page.click('[data-do=host]')
 await page.waitForTimeout(500)
 const before=await bounds('[name=name]')
 await page.locator('[name=name]').focus(); await keyboard(true)
 const after=await bounds('[name=name]')
 assert.ok(Math.abs(after.y-before.y)<4, 'Name field jumps when keyboard opens')
 assert.ok(after.y+after.height<height-270,'Name field above keyboard')
 await keyboard(false)
 await page.fill('[name=name]','Layout host')
 await page.click('form .slab')
 await page.waitForSelector('#krl-camera[data-stage=live]')
 const skip=await bounds('[data-cam=close]'), shutter=await bounds('[data-cam=shutter]')
 assert.ok(Math.abs(skip.y-shutter.y)<10,'Skip beside shutter')
 const words=await bounds('#krl-camera-title span')
 assert.ok(words.y+words.height<=shutter.y,'Selfie words are not cut off by the buttons')
 await page.click('[data-cam=close]')
 await page.waitForSelector('.hosting')
 const code=await page.locator('.number').innerText()
 const api=async data=>(await page.request.post(base+'/api',{data:{code,...data}})).json()
 for(let i=1;i<=19;i++){
 await api({action:'join',name:'Guest '+i,key:crypto.randomUUID()})
 if([3,7,19].includes(i)){
 await page.waitForFunction(n=>document.querySelectorAll('.faces li').length>=Math.min(n+1,8),i)
 const start=await bounds('[data-do=start]'),qr=await bounds('.qr'),list=await bounds('.faces')
 assert.ok(start.y+start.height<=height-28, 'Start must stay above bottom')
 assert.ok(qr.y>=0 && qr.y+qr.height<start.y,'QR stays visible')
 assert.ok(list.y+list.height<=start.y,'List cannot cover Start')
 }
 }
 await page.click('[data-do=start]')
 await page.waitForSelector('.tutorial')
 await page.waitForSelector('[data-do=camera]',{timeout:20000})
 await page.click('[data-do=camera]'); await page.waitForSelector('#krl-camera[data-stage=live]');await page.waitForTimeout(750)
 await page.click('[data-cam=shutter]');await page.waitForSelector('#object')
 await page.locator('#object').focus();await keyboard(true)
 const photo=await bounds('.compose .body > .grow'),field=await bounds('#object'),go=await bounds('.compose .slab')
 assert.ok(photo.height >= (height-270)/2,'Photo should take at least half of visible space')
 assert.ok(field.y+field.height<=height-270 && go.y+go.height<=height-270,'Field and Continue above keyboard')
 assert.equal(await page.locator('.compose img').evaluate(e=>getComputedStyle(e).objectFit),'contain')
 console.log(width+'x'+height+': home, name keyboard, selfie, 4/8/20-player lobby, tutorial, photo keyboard passed')
 await context.close()
 }
} finally { await browser.close() }
