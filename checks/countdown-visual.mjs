import assert from 'node:assert/strict'
import { localGame } from './local-game.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
const { chromium }=createRequire(join(process.env.PLAYWRIGHT_DIR ?? 'C:/Users/2fire/All Coding/menuvoice2/.codex-worktrees/luna-menu-performance/node_modules','x.js'))('playwright-core')
const base=process.argv[2]||await localGame()
const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']})
try {
 const ctx=await b.newContext({viewport:{width:390,height:664},isMobile:true,hasTouch:true,permissions:['camera']})
 const p=await ctx.newPage()
 await p.clock.install()
 const api=async d=>{const r=await p.request.post(base+'/api'+(d.code?'?room='+d.code:''),{data:d});assert.ok(r.ok(),await r.text());return r.json()}
 const host=await api({action:'create',name:'Clock host',key:crypto.randomUUID(),rounds:1,seconds:60,test:true})
 await api({action:'join',code:host.code,name:'Seat 2',key:crypto.randomUUID()})
 await p.goto(base+'/?join='+host.code);await p.fill('[name=name]','Clock guest');await p.click('.ask .slab');await p.waitForSelector('#krl-camera[data-stage=live]');await p.click('[data-cam=close]');await p.waitForSelector('.guest-lobby')
 await api({action:'start',code:host.code,token:host.token})
 await p.waitForSelector('.tutorial')
 await ctx.setOffline(true)
 await p.clock.fastForward(14500)
 await p.waitForSelector('.seek .clock')
 const clock=p.locator('.seek .clock')
 let current=Number(await clock.innerText())
 await p.clock.fastForward((current-12)*1000)
 for(const expected of [12,11,10,9]){
  await p.waitForFunction(n=>document.querySelector('.seek .clock')?.textContent===String(n),expected)
  const display=await clock.evaluate(e=>({text:e.textContent,nodes:e.childNodes.length,animation:getComputedStyle(e).animationName,opacity:getComputedStyle(e).opacity,box:e.getBoundingClientRect().toJSON()}))
  assert.equal(display.text,String(expected));assert.equal(display.nodes,1)
  assert.equal(display.animation,'none');assert.equal(display.opacity,'1')
  assert.ok(display.box.width>30 && display.box.height>24)
  if(expected===10) assert.ok(await p.evaluate(()=>document.body.classList.contains('urgent')))
  await p.clock.fastForward(1000)
 }
 console.log('Countdown 12 -> 11 -> 10 -> 9: single visible text node, opaque non-animated digits.')
 await ctx.close()
} finally {await b.close()}
