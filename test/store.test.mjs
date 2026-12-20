import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sha,download,validate,cacheName,installed} from '../web/store.js'

const base=new URL('https://example.org/f87-lab/')
const bytes=[new Uint8Array([0,1,2,3]),new Uint8Array([4,5,6]),new Uint8Array([7,8,9])]
const whole=new Uint8Array(bytes.flatMap(x=>Array.from(x)))
const hashes=await Promise.all(bytes.map(sha))
const data={id:12,viewer:'a'.repeat(24),bytes:10,sha256:await sha(whole),files:[{parts:[[hashes[0],4,0],[hashes[1],3,4]]}],tail:[[hashes[2],3,7]]}
const cacheURL=i=>new URL('blocks/'+hashes[i]+'.bin',base).href
const marker=new URL('local/'+data.viewer+'.json',base).href
function setup(){
 const entries=new Map(),reads=[]
 const cache={
   keys:async()=>Array.from(entries.keys(),url=>({url})),
   match:async path=>entries.get(path)?.clone(),
   put:async(path,response)=>entries.set(path,response),
   delete:async path=>entries.delete(path)
 }
 const params={base,cache,signal:new AbortController().signal,release:data,waiting:()=>{},progress:()=>{},keep:true,
   async fetcher(url){
     const i=hashes.findIndex((_,j)=>url===cacheURL(j))
     assert(i>=0)
     reads.push(i)
     return new Response(bytes[i])
   }}
 return {entries,reads,params}
}
test('version data is constrained to the application origin and the archive order',()=>{
 assert.equal(cacheName(base),'f87:/f87-lab/:game:1')
 assert.throws(()=>validate({...data,viewer:'../x'}))
 assert.throws(()=>validate({...data,bytes:9}))
 assert.throws(()=>validate({...data,tail:[[hashes[2],3,6]]}))
 assert.throws(()=>validate({...data,tail:[['../data',3,7]]}))
})
test('pause, close, resume, offline replay and ZIP reconstruction',async()=>{
 const {entries,reads,params}=setup()
 const abort=new AbortController()
 await assert.rejects(download({...params,parallel:1,signal:abort.signal,progress:()=>abort.abort()}),{name:'AbortError'})
 assert(!entries.has(marker))
 assert.deepEqual(reads,[0])
 const zip=await download(params)
 assert.equal(await sha(await zip.arrayBuffer()),data.sha256)
 assert.deepEqual(reads.sort(),[0,1,2])
 assert(entries.has(marker))
 await download({...params,fetcher:()=>assert.fail('unexpected network')})
 assert.equal(reads.length,3)
})
test('corrupt same-size local data is verified and fetched again',async()=>{
 const {entries,reads,params}=setup()
 entries.set(cacheURL(0),new Response(new Uint8Array(4)))
 entries.set(cacheURL(1),new Response(bytes[1]))
 const zip=await download(params)
 assert.equal(await sha(await zip.arrayBuffer()),data.sha256)
 assert.deepEqual(reads.sort(),[0,2])
})
test('incorrect payload never enters cache and is retried',async()=>{
 const {entries,params}=setup()
 let retries=0
 const zip=await download({...params,waiting:()=>retries++,fetcher:async(url,opts)=>{
   if(url===cacheURL(0)&&!retries)return new Response(new Uint8Array(4))
   return params.fetcher(url,opts)
 }})
 assert.equal(retries,1)
 assert(entries.has(marker))
 assert.equal(await sha(await zip.arrayBuffer()),data.sha256)
})
test('failed storage leaves no completed record and in-memory download remains available',async()=>{
 const {entries,params}=setup()
 await assert.rejects(download({...params,cache:{...params.cache,put:()=>{throw new DOMException('Full','QuotaExceededError')}}}),{name:'QuotaExceededError'})
 assert(!entries.has(marker))
 const zip=await download({...params,cache:null})
 assert.equal(await sha(await zip.arrayBuffer()),data.sha256)
})
test('a partial upgrade preserves a playable release and only pulls new blocks',async()=>{
 const {entries,reads,params}=setup()
 await download(params)
 const newer={...data,id:data.id+1,viewer:'b'.repeat(24)}
 const last=new Uint8Array([10,11,12]),key=await sha(last)
 newer.tail=[[key,3,7]]
 newer.sha256=await sha(new Uint8Array([...whole.subarray(0,7),...last]))
 const get=()=>installed(newer,params.cache,base)
 const partial=await get()
 assert.equal(partial.count,7)
 assert.equal(partial.ready,false)
 assert.deepEqual(partial.previous,data)
 const fromCache=await download({...params,release:partial.previous,fetcher:()=>assert.fail('offline')})
 assert.equal(fromCache.size,10)
 assert.equal(reads.length,3)
 const extra=[]
 await download({...params,release:newer,fetcher:async url=>{extra.push(url);return new Response(last)}})
 assert.deepEqual(extra,[new URL('blocks/'+key+'.bin',base).href])
 assert.deepEqual(await get(),{count:10,ready:true,previous:undefined})
 entries.delete(cacheURL(0))
 assert.deepEqual(await get(),{count:6,ready:false,previous:undefined})
})
test('foreign cache entries, invalid manifests and old builds with gaps are excluded',async()=>{
 const {entries,params}=setup()
 await download(params)
 const version={...data,id:19,viewer:'6'.repeat(24)}
 const get=()=>installed(version,params.cache,base)
 entries.set(new URL('local/'+version.viewer+'.json',base).href.replace('f87-lab','other-acre'),Response.json(version))
 entries.set(new URL('local/'+'9'.repeat(24)+'.json',base).href,Response.json({}))
 assert.deepEqual(await get(),{count:10,ready:false,previous:data})
 entries.delete(marker)
 assert.deepEqual(await get(),{count:10,ready:false,previous:undefined})
})
