export const fileSize = bytes => (Math.max(0,bytes)/1e6).toFixed(1)+' MB'
export const chunks = rel => rel.files.flatMap(file=>file.parts).concat(rel.tail)
export const blockPath = hash => 'blocks/'+hash+'.bin'
export const localID = id => 'local/'+id+'.json'
export const cacheName = base => 'f87:'+base.pathname+':game:1'
export const revision = data => 'R'+String(data.id).padStart(3,'0')
export async function sha(bytes){
  const raw=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
}
export function validate(release){
  if(!/^[0-9a-f]{24}$/.test(release.viewer)||!/^[0-9a-f]{64}$/.test(release.sha256)||!Number.isSafeInteger(release.id))throw Error('Unknown game release.')
  const list=chunks(release)
  let cursor=0
  for(const [hash,count,offset] of list){
    if(!/^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(count)||count<1||count>1024*1024||cursor!==offset)throw Error('Incomplete game release.')
    cursor+=count
  }
  if(cursor!==release.bytes||cursor<1||cursor>850e6)throw Error('Incomplete game files.')
  return release
}
export async function verified(data,hash,size){
  return data.byteLength===size && (await sha(data))===hash
}
const sleep=(ms,signal)=>new Promise((resolve,reject)=>{
  signal.throwIfAborted()
  function abort(){clearTimeout(t);reject(signal.reason)}
  const t=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms)
  signal.addEventListener('abort',abort,{once:true})
})
export async function download({release,cache,signal,keep=false,base,progress,waiting,fetcher=fetch,parallel=5}){
  const list=chunks(validate(release))
  const copy=keep?new Array(list.length):null
  let next=0,saved=0,net=0,failed=null
  async function worker(){
    while(next<list.length&&!failed){
      signal.throwIfAborted()
      const index=next++, [hash,size]=list[index]
      const url=new URL(blockPath(hash),base).href
      let data, response=await cache?.match(url)
      if(response){
        const old=await response.arrayBuffer()
        if(await verified(old,hash,size))data=old
        else await cache.delete(url)
      }
      signal.throwIfAborted()
      for(let attempt=0;!data;attempt++){
        let bytes
        const timeout=new AbortController()
        const stop=()=>timeout.abort()
        signal.addEventListener('abort',stop,{once:true})
        const timer=setTimeout(stop,90000)
        try{
          const request=await fetcher(url,{signal:timeout.signal,cache:attempt?'reload':'default',credentials:'omit'})
          if(!request.ok)throw Error('HTTP '+request.status)
          bytes=await request.arrayBuffer()
          if(!await verified(bytes,hash,size))throw Error('Damaged block')
        }catch(e){
          signal.throwIfAborted()
          if(attempt>=3||globalThis.navigator?.onLine===false)throw Error('Connection interrupted. Reconnect and resume to check the remaining game files.')
          waiting(attempt)
          await sleep(700*2**attempt,signal)
          continue
        }finally{
          clearTimeout(timer)
          signal.removeEventListener('abort',stop)
        }
        signal.throwIfAborted()
        if(cache)await cache.put(url,new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(size)}}))
        data=bytes
        net+=size
      }
      if(keep)copy[index]=new Blob([data])
      saved+=size
      signal.throwIfAborted()
      progress(saved,net)
    }
  }
  await Promise.all(Array.from({length:parallel},()=>worker().catch(e=>{failed??=e})))
  signal.throwIfAborted()
  if(failed)throw failed
  if(saved!==release.bytes)throw Error('Missing game data. Please resume.')
  // Publish the version last. A partial install never replaces a working copy.
  if(cache)await cache.put(new URL(localID(release.viewer),base).href,Response.json(release))
  if(keep)return new Blob(copy,{type:'application/zip'})
}

// Only complete installs may be offered for offline play. Presence gives us
// a fast estimate. Launch still verifies the digest of every saved block.
export async function installed(release,cache,base){
  const urls=new Set((await cache.keys()).map(req=>req.url))
  const has=path=>urls.has(new URL(path,base).href)
  const total=rel=>chunks(rel).reduce((n,[key,size])=>n+(has(blockPath(key))?size:0),0)
  const count=total(release)
  const ready=count===release.bytes&&has(localID(release.viewer))
  let previous
  if(!ready){
    for(const url of urls){
      const prefix=new URL('local/',base).href
      if(!url.startsWith(prefix)||!/^([0-9a-f]{24})\.json$/.test(url.slice(prefix.length)))continue
      try{
        const hit=await cache.match(url)
        if(!hit)continue
        const candidate=validate(await hit.json())
        if(candidate.viewer===release.viewer||new URL(localID(candidate.viewer),base).href!==url)continue
        if(candidate.id>release.id||candidate.id<(previous?.id??0))continue
        if(total(candidate)===candidate.bytes)previous=candidate
      }catch{/* A discarded or incomplete manifest can't displace a working one. */}
    }
  }
  return {count,ready,previous}
}
