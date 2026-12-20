'use strict'
// This scope belongs to one game only, even under a shared Pages origin.
const assets = /*SHELL*/[]
const revision = '__SHELL_VERSION__'
const root = new URL(self.registration.scope)
const prefix = 'f87:'+root.pathname+':'
const shellName = prefix+'site:'+revision
const gameName = prefix+'game:1'
const url = path => new URL(path,root).href
const manifestKey = version => url('local/'+version+'.json')
const fileTypes = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',txt:'text/plain; charset=utf-8'}
const activeManifests = new Map()
const known = new Set(assets.map(x=>x[0]))

async function install(){
  const site=await caches.open(shellName)
  // Use immutable requests during a publish. A mixed CDN response must not
  // displace a working offline installation.
  let next=0
  async function pull(){
    while(next<assets.length){
      const [file,integrity]=assets[next++]
      // Keep the optional data replay out of first play and game upgrades.
      if(file==='laps.html')continue
      const prior=await site.match(url(file))
      if(prior) continue
      const response=await fetch(url(file)+'?build='+revision,{cache:'reload',integrity,credentials:'omit'})
      if(!response.ok||response.redirected)throw Error('Cannot install '+file)
      await site.put(url(file),response)
    }
  }
  await Promise.all(Array.from({length:5},pull))
  await self.skipWaiting()
}
self.addEventListener('install',event=>event.waitUntil(install()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  if(self.registration.navigationPreload)await self.registration.navigationPreload.disable()
  await self.clients.claim()
  for(const name of await caches.keys()){
    if(name.startsWith(prefix+'site:') && name!==shellName)await caches.delete(name)
  }
})()))

async function shell(path){
  const file=path||'index.html'
  const site=await caches.open(shellName)
  const prior=await site.match(url(file))
  if(prior)return prior
  if(file!=='laps.html')return fetch(url(file))
  const [,integrity]=assets.find(([name])=>name===file)
  const response=await fetch(url(file)+'?build='+revision,{cache:'reload',integrity,credentials:'omit'})
  if(response.ok&&!response.redirected){
    // The optional page is useful even if the browser has no storage left.
    await site.put(url(file),response.clone()).catch(()=>{})
  }
  return response
}
async function play(path,v){
  const isPage=path==='play.html'
  try{
    if(!/^[0-9a-f]{24}$/.test(v))throw Error('No installed release')
    const cache=await caches.open(gameName)
    if(!activeManifests.has(v)){
      const stored=await cache.match(manifestKey(v))
      if(!stored)throw Error('No installed data')
      const manifest=await stored.json()
      if(manifest.viewer!==v)throw Error('Inconsistent release')
      activeManifests.set(v,new Map(manifest.files.map(file=>[file.name,file])))
    }
    const file=activeManifests.get(v).get(isPage?'M2.html':path)
    if(!file)throw Error('Missing member')
    const chunks=await Promise.all(file.parts.map(async ([hash,size])=>{
      const hit=await cache.match(url('blocks/'+hash+'.bin'))
      if(!hit)throw Error('Missing block')
      const blob=await hit.blob()
      if(blob.size!==size)throw Error('Block size mismatch')
      return blob
    }))
    const stream=new Blob(chunks).slice(file.offset).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Response(stream,{headers:{
      'Content-Type':fileTypes[file.name.split('.').pop()],
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer'
    }})
  }catch(e){
    if(isPage)return shell('play.html')
    return new Response('Launch again from the garage to repair the game.',{status:503})
  }
}
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET')return
  const target=new URL(req.url)
  if(target.origin!==root.origin||!target.pathname.startsWith(root.pathname))return
  const path=target.pathname.slice(root.pathname.length)
  if(path==='play.html'||path==='Now.js'||/^Mesh\/[0-9a-f]{24}\.js$/.test(path)){
    event.respondWith(play(path,target.searchParams.get('v')))
  }else if(!path||known.has(path)){
    event.respondWith(shell(path))
  }
  // Never intercept arbitrary URLs or network requests for data blocks.
})
