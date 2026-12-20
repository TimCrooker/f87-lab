// Isolated, ephemeral Chrome and loopback fixture. No user profile, external scripts or account access.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const chrome=require('puppeteer-core')
import {chunks,revision} from '../web/store.js'
const from=process.env.GAME_UPGRADE_FROM||process.argv[2]
assert(from,'Provide a previous built site directory')
const load=folder=>JSON.parse(fs.readFileSync(path.join(folder,'release.json')))
const prior=load(from),game=load('dist')
assert.notEqual(game.viewer,prior.viewer,'Test an upgrade between different releases')
const have=new Set(chunks(prior).map(x=>x[0]))
const delta=chunks(game).filter(([id])=>!have.has(id))
const need=delta.reduce((s,item)=>s+item[1],0)
let current=from
let hold=false,delivered=0
const waiting=new Set()
const releaseAll=()=>{
 hold=false
 for(const react of waiting)react()
 waiting.clear()
}
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',woff2:'font/woff2',ttf:'font/ttf',webp:'image/webp',jpg:'image/jpeg',png:'image/png',svg:'image/svg+xml'}
const entry='/f87-lab/'
let requests=0,blocked=false
const server=createServer((req,res)=>{
  const pathname=new URL(req.url,'http://local.invalid').pathname
  const item=pathname.substring(entry.length)||'index.html'
  const file=path.join(current,item)
  if(!pathname.startsWith(entry)||item.includes('..')||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end()
  if(item.startsWith('blocks/'))requests++
  if(blocked)return res.writeHead(503).end()
  const deliver=()=>{
  if(res.destroyed)return
  if(current==='dist'&&item.startsWith('blocks/')){
    const id=item.split('/')[1].slice(0,-4)
    assert(!have.has(id),'Tried to re-download '+id)
    delivered+=fs.statSync(file).size
  }
  res.writeHead(200,{'Content-Type':types[item.split('.').pop()]||'application/octet-stream','Cache-Control':'no-cache'})
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  }
  if(hold&&item.startsWith("blocks/"))waiting.add(deliver)
  else deliver()
})
let browser

const click=(p,selector)=>p.evaluate(s=>document.querySelector(s).click(),selector)

let page,errors=[]

const start=Date.now()
function report(...s){console.log(((Date.now()-start)/1000).toFixed(1)+'s',...s)}
try{
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+entry
 const extras=process.env.GAME_FLAGS?require(process.env.GAME_FLAGS):[]
 browser=await chrome.launch({
   executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',
   headless:extras.length?'shell':true,protocolTimeout:260000,
   args:[...extras,'--mute-audio','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--use-angle=swiftshader'],
   defaultViewport:{width:1440,height:900,deviceScaleFactor:1}
 })
 page=await browser.newPage()
 page.setDefaultTimeout(180000)

 const client=await page.createCDPSession()
 await client.send('Page.setDownloadBehavior',{behavior:'deny'})
 page.on('pageerror',e=>errors.push(e.message))
 const inspectZip=async info=>{
   await page.waitForFunction(()=>document.querySelector('#fallback[href^="blob:"]')||!document.querySelector('#continue').hidden)
   const res=await page.evaluate(async()=>{
     const l=document.querySelector('#fallback')
     if(!l.href.startsWith('blob:'))return document.querySelector('#note').innerText
     const bytes=await (await fetch(l.href)).arrayBuffer()
     const hash=await crypto.subtle.digest('SHA-256',bytes)
     return [bytes.byteLength,Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''),l.download]
   })
   assert.deepEqual(res,[info.bytes,info.sha256,info.zip])
   report('verified export',info.zip,info.bytes)
   await click(page,'#stop')
 }
 await page.goto(url,{waitUntil:'load'})
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
 await click(page,'#zip')
 await inspectZip(prior)
 current='dist'
 await page.evaluate(async()=>{
   const registration=await navigator.serviceWorker.ready
   const activated=new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(true),{once:true}))
   await registration.update()
   return activated
 }).catch(e=>{if(!/context was destroyed|navigat/i.test(e.message))throw e})
 await page.goto(url+'?mode=engine',{waitUntil:'load'})
 await page.waitForFunction(()=>document.querySelector('#previous')?.hidden===false)
 assert.equal(await page.$eval('#primaryMode',b=>b.dataset.mode),'engine')
 assert.equal(await page.$eval('#revision',b=>b.innerText),revision(game))
 assert((await page.$eval('#previous',b=>b.textContent)).includes(revision(prior)))
 report('upgrade offered',await page.$eval('#size',b=>b.textContent))
 hold=true
 await click(page,'#primaryMode')
 await page.waitForFunction(()=>document.querySelector('#install[open] progress')?.value>0)
 await click(page,'#stop')
 assert.equal(await page.$eval('#playOld',b=>b.hidden),false)
 await page.setOfflineMode(true)
 blocked=true
 const old=await page.evaluate(async viewer=>{
   const r=await fetch('./play.html?v='+viewer)
   const html=await r.text()
   const now=await (await fetch('./Now.js?v='+viewer)).text()
   return [r.status,html.includes('name="m2-viewer" content="'+viewer+'"'),now.includes(viewer)]
 },prior.viewer)
 assert.deepEqual(old,[200,true,true])
 report('interrupted upgrade recovered previous game offline')
 await page.setOfflineMode(false)
 releaseAll()
 blocked=false
 // Reopen before the previous HTMLDialogElement.close() event is
 // delivered. A stale event must not abort the next install session.
 await page.evaluate(()=>{
   const panel=document.querySelector('#install')
   if(!panel.open)throw Error('Paused install dismissed early')
   document.querySelector('#stop').click()
   if(panel.open)throw Error('Paused install stayed open')
   document.querySelector('#zip').click()
   if(!panel.open)throw Error('ZIP request ignored')
 })
 await inspectZip(game)
 assert.equal(delivered,need,'payload does not equal release delta')
 await page.reload({waitUntil:'load'})
 await page.waitForFunction(()=>document.querySelector('#size')?.textContent.includes('Ready to play'))
 assert.equal(await page.$eval('#previous',el=>el.hidden),true)
 assert.deepEqual(errors,[])
 report('PASS',delta.length,'new blocks',need,'new bytes',game.bytes-need,'reused bytes')
}finally{
 releaseAll()
 if(browser)await browser.close().catch(()=>{})
 if(server.listening){server.closeAllConnections();server.close()}
}
