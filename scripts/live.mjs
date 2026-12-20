import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'

const game=JSON.parse(readFileSync('web/release.json'))
const base=new URL(process.argv[2]||'https://timcrooker.github.io/f87-lab/')
assert.equal(base.protocol,'https:')
async function get(path){
 const url=new URL(path,base)
 url.searchParams.set('check',process.env.GITHUB_SHA||game.viewer)
 const response=await fetch(url,{signal:AbortSignal.timeout(30000),cache:'no-store'})
 assert(response.ok,path+' status '+response.status)
 return response
}
for(let tries=0;;tries++){
 try{
   const version=await(await get('version.json')).json()
   assert.equal(version.viewer,game.viewer)
   assert.equal(version.archive,game.sha256)
   const home=await(await get('')).text()
   assert(home.includes('F87 Lab'))
   assert(home.includes('href="laps.html"'))
   const player=await(await get('laps.html')).arrayBuffer()
   assert(Buffer.from(player).equals(readFileSync('web/laps.html')),'wrong lap replay')
   assert(home.includes('id="revision">R'+String(game.id).padStart(3,'0')),'incorrect garage release')
   const metadata=await(await get('release.json')).json()
   assert.deepEqual(metadata,game)
   assert.equal(version.id,game.id)
   assert.equal(version.bytes,game.bytes)
   assert((await(await get('worker.js')).text()).includes(version.shell))
   const blocks=game.files.flatMap(f=>f.parts).concat(game.tail)
   const samples=[blocks[0],blocks[Math.floor(blocks.length/2)],blocks.at(-1)]
   for(const name of ['M2.html','Now.js','Guide.html']){
     const f=game.files.find(f=>f.name===name)
     samples.push(f.parts[0])
     if(f.parts.length>1)samples.push(f.parts.at(-1))
   }
   for(const [key,count] of samples){
     const data=await (await get('blocks/'+key+'.bin')).arrayBuffer()
     assert.equal(data.byteLength,count)
     assert.equal(createHash('sha256').update(new Uint8Array(data)).digest('hex'),key)
   }
   console.log('HTTPS release checks passed',base.href,version)
   break
 }catch(e){
   if(tries>=7)throw e
   console.log('Waiting for distribution',e.message)
   await delay(8000)
 }
}
