// Isolated, ephemeral Chrome and loopback fixture. No user profile, external scripts or account access.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'
const require=createRequire(import.meta.url)
const chrome=require('puppeteer-core')
const expected=JSON.parse(fs.readFileSync('dist/version.json'))
const rel=JSON.parse(fs.readFileSync('dist/release.json'))
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',woff2:'font/woff2',ttf:'font/ttf',webp:'image/webp',jpg:'image/jpeg',png:'image/png',svg:'image/svg+xml'}
const entry='/f87-lab/'
const remote=process.env.GAME_BASE
let requests=0,replays=0,blocked=false
const server=createServer((req,res)=>{
  const pathname=new URL(req.url,'http://local.invalid').pathname
  const item=pathname.substring(entry.length)||'index.html'
  const file=path.join('dist',item)
  if(!pathname.startsWith(entry)||item.includes('..')||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end()
  if(item.startsWith('blocks/'))requests++
  if(item==='laps.html')replays++
  if(blocked)return res.writeHead(503).end()
  res.writeHead(200,{'Content-Type':types[item.split('.').pop()]||'application/octet-stream','Cache-Control':'no-cache'})
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
})
let browser
const out=process.env.GAME_REPORTS||'reports'
const click=(p,selector)=>p.evaluate(s=>document.querySelector(s).click(),selector)
const data=page=>page.evaluate(()=>({size:document.querySelector('#size')?.innerText, message:document.querySelector('#note')?.innerText,loading:document.querySelector('#loadcopy')?.innerText,error:document.querySelector('#error')?.innerText,progress:document.querySelector('#numbers')?.innerText,worker:navigator.serviceWorker?.controller?.scriptURL,revision:window.studio?.revision,title:document.title}))
let page,errors=[]
const gameTimeout=Number(process.env.GAME_TIMEOUT||210000)
const start=Date.now()
function report(...s){console.log(((Date.now()-start)/1000).toFixed(1)+'s',...s)}
try{
 if(!remote){server.listen(0,'127.0.0.1');await once(server,'listening')}
 const url=remote||'http://127.0.0.1:'+server.address().port+entry
 assert(url.endsWith(entry))
 fs.mkdirSync(out,{recursive:true})
 const extras=process.env.GAME_FLAGS?require(process.env.GAME_FLAGS):[]
 browser=await chrome.launch({
   executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',
   headless:extras.length?'shell':true,protocolTimeout:Math.max(240000,gameTimeout+30000),
   args:[...extras,'--mute-audio','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--use-angle=swiftshader'],
   defaultViewport:{width:1440,height:900,deviceScaleFactor:1}
 })
 page=await browser.newPage()
 page.setDefaultTimeout(120000)
 if(process.env.GAME_DEBUG){
   page.on('console',m=>{if(m.text().startsWith('[game]'))report(m.text())})
   await page.evaluateOnNewDocument(()=>{
     if(!location.pathname.endsWith('/play.html'))return
     const trace=(...parts)=>console.log('[game]',...parts)
     addEventListener('DOMContentLoaded',()=>{
       const el=document.getElementById('loading')
       if(!el)return
       let last=0
       const state=()=>trace(el.hidden?'ready':'loading',document.getElementById('loadcopy')?.textContent,window.studio?.revision,document.querySelector('main')?.dataset.room)
       const observed=new MutationObserver(()=>{
         if(performance.now()-last>3000||el.hidden){
           state();last=performance.now()
           if(el.hidden)observed.disconnect()
         }
       })
       observed.observe(el,{attributes:true,childList:true,subtree:true})
       state()
     })
   })
 }
 page.on('pageerror',e=>{errors.push(e.message);report('JS error',e.message.slice(0,280))})
 page.on('console',m=>{if(m.type()==='error')report('console',m.text().slice(0,230))})
 page.on('requestfailed',r=>{if(!r.failure()?.errorText?.includes('ABORTED'))report('request',new URL(r.url()).pathname.slice(0,90),r.failure()?.errorText)})
 page.on('response',r=>{if(r.status()>=400)report('status',r.status(),new URL(r.url()).pathname.slice(0,96))})
 const capture=async name=>{if(['playing','engine'].includes(name)&&!process.env.GAME_CAPTURE)return;await page.screenshot({path:path.join(out,name+'.png'),fullPage:!['playing','engine'].includes(name)})}
 await page.goto(url,{waitUntil:'load'})
 await page.evaluate(()=>document.fonts.ready)
 await page.waitForFunction(()=>navigator.serviceWorker?.controller,{timeout:70000})
 assert.equal((await page.evaluate(()=>fetch('./version.json',{cache:'reload'}).then(r=>r.json()))).shell,expected.shell)
 assert.equal(await page.evaluate(()=>[...document.images].every(i=>i.complete&&i.naturalWidth)),true)
 await capture('garage')
 await click(page,'#keysBtn')
 assert(await page.$('dialog#controls[open]'))
 await page.keyboard.press('Escape')
 await click(page,'#nextView')
 assert(await page.$('img.rear.shown'))
 await click(page,'#prev')
 await page.setViewport({width:390,height:844,deviceScaleFactor:1})
 await wait(380)
 await capture('mobile')
 assert(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth&&[...document.querySelectorAll('[data-mode]')].every(b=>b.getBoundingClientRect().right<=innerWidth)))
 report('garage, controls, responsive layout and worker',expected.shell)
 // No car download on a telemetry visit. One replay fetch must be enough
 // to reopen a second lap with the network disabled.
 if(!remote){
   assert.equal(replays,0,'game preload fetched the optional replay')
   assert.equal(requests,0)
   await Promise.all([page.waitForNavigation({waitUntil:'load'}),click(page,'#replay')])
   await page.waitForFunction(()=>document.querySelector('#carry')?.textContent.includes('Drift 6'))
   assert.equal(replays,1)
   await click(page,'#tiresTab')
   assert(await page.evaluate(()=>document.querySelector('#cornerLoads').offsetWidth>0))
   blocked=true
   await page.setOfflineMode(true)
   try{
     await page.goto(url+'laps.html?lap=on&ms=4751&scope=open&view=circuit',{waitUntil:'load'})
     await page.waitForFunction(()=>document.querySelector('#osc')?.offsetHeight>0)
     const q=await page.evaluate(()=>[document.querySelector('#names button').getAttribute('aria-pressed'),
       document.querySelector('#map').offsetWidth>0,document.querySelector('#rail').value])
     assert.deepEqual(q,['true',true,'4751'])
     assert.equal(replays,1)
     assert.equal(requests,0)
   }finally{
     blocked=false
     await page.setOfflineMode(false)
   }
   await page.goto(url,{waitUntil:'load'})
   await page.waitForFunction(()=>!document.querySelector('#primaryMode').disabled)
   report('four laps, offline trace, no game blocks fetched')
 }
 if(!process.env.GAME_UI_ONLY){
   await page.setViewport({width:900,height:570,deviceScaleFactor:.8})
   const target=process.env.GAME_MODE||'drive'
   const launch='[data-mode="'+target+'"]'
   await click(page,launch)
   await page.waitForFunction(()=>document.querySelector('progress')?.value>0||document.querySelector('#continue')?.hidden===false)
   await click(page,'#stop')
   const partial=await page.evaluate(()=>document.querySelector('progress').value)
   assert(partial>0&&partial<200e6,JSON.stringify(await data(page)))
   report('paused at',partial)
   await capture('paused')
   await page.reload({waitUntil:'load'})
   await page.waitForFunction(()=>document.querySelector('#size').textContent.includes('Resume'))
   const prior=await page.evaluate(async()=>{const n=(await caches.keys()).find(k=>k.endsWith(':game:1'));const c=await caches.open(n);return (await c.keys()).length})
   assert(prior>=1)
   const sent=requests
   await click(page,launch)
   await page.waitForFunction(()=>document.querySelector('#install[open] progress')?.value>0)
   await capture('progress')
   await page.waitForFunction(()=>location.pathname.endsWith('play.html')||document.querySelector('#continue')?.hidden===false,{timeout:340000})
   assert(page.url().includes('play.html'),JSON.stringify(await data(page)))
   report('entered',target)
   page.on('domcontentloaded',()=>report('app document ready'))
   await page.waitForFunction(()=>typeof window.studio==='object',{timeout:160000,polling:300})
   report('viewer script ready')
   await page.waitForFunction(()=>window.studio?.revision>0&&document.querySelector('#loading')?.hidden,{timeout:gameTimeout,polling:300})
   report('game ready',await data(page))
   const readout=await page.evaluate(()=>({rev:studio.revision,room:studio.api.sim.mode,course:String(studio.api.sim.vehicle.venue),view:studio.api.active,graphics:document.querySelector('#stage')?.dataset.graphics||'standard',canvas:!!document.querySelector('#stage canvas')}))
   assert.equal(readout.rev,expected.id)
   assert(readout.canvas)
   assert.equal(readout.room,target==='suspension'?'bench':target==='inspect'?'look':'drive')
   if(target==='crash')assert.equal(readout.course,'crash')
   if(target==='differential')assert.equal(readout.view,69)
   if(target==='hotlap'||target==='drift'){
     assert.equal(readout.course,'circuit')
     const drift=target==='drift'
     const lap=await page.evaluate(()=>{
       const s=studio.api.sim,v=s.vehicle
       return {run:!!s.hot,drift:v.session?.hot?.drift,setting:v.dsc,tune:v.tune,started:v.t}
     })
     assert(lap.run&&lap.drift===drift)
     if(drift){assert.equal(lap.setting,2);assert.equal(lap.tune,2)}
     await page.waitForFunction(t=>{
       const s=studio.api.sim,v=s.vehicle
       return !!s.hot&&v.t>t+.04&&v.forward>.2&&v.pedalIn>0
     },{polling:250,timeout:gameTimeout},lap.started)
     report('lap under power',JSON.stringify(lap))
     await click(page,drift?'#driftLap':'#hotLap')
     assert(await page.evaluate(()=>!studio.api.sim.hot&&studio.api.sim.vehicle.session.invalid))
   }
   if(!remote)assert(requests-sent<=rel.files.flatMap(f=>f.parts).length+rel.tail.length-prior,'re-fetched saved blocks')
   report('launched',JSON.stringify(readout))
   await capture('playing')
   if(target==='drive'){
     await page.keyboard.down('w')
     await page.waitForFunction(()=>window.studio.api.sim.vehicle.forward>0.5,{timeout:Math.max(85000,gameTimeout/2),polling:320})
     await page.keyboard.up('w')
     report('drive m/s',await page.evaluate(()=>studio.api.sim.vehicle.forward))
   }
   const before=requests
   blocked=true
   await page.setOfflineMode(true)
   await page.goto(url,{waitUntil:'load'})
   report('offline garage loaded')
   await page.waitForFunction(()=>document.querySelector('#size')?.textContent.includes('Ready to play'))
   if(!process.env.GAME_QUICK){
     await click(page,'[data-mode="engine"]')
     await page.waitForFunction(()=>window.studio?.revision>0&&document.querySelector('#loading')?.hidden,{timeout:gameTimeout,polling:300})
     assert.equal(await page.evaluate(()=>window.studio.api.active),40)
     report('offline engine',await page.evaluate(()=>studio.revision))
     await capture('engine')
     await click(page,'#garage')
     await page.waitForFunction(()=>document.querySelector('#size')?.textContent.includes('Ready to play'))
   }
   assert.equal(requests,before,'network used during offline test')
   report('offline recovery, zero additional blocks')
 }
 assert.deepEqual(errors,[])
 report('PASS',requests,'fixture block requests')
}catch(e){
 console.error('Browser check failed',e.stack?.slice(0,680))
 if(page)try{report(await data(page));if(process.env.GAME_CAPTURE)await page.screenshot({path:path.join(out,'failure.png')})}catch{}
 throw e
}finally{
 if(browser)await browser.close().catch(()=>{})
 if(server.listening){server.closeAllConnections();server.close()}
}
