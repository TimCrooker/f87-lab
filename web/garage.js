import {cacheName,installed,download,fileSize,localID,revision,validate} from './store.js'

const base=new URL('./',location.href)
const $=s=>document.querySelector(s)
const all=s=>Array.from(document.querySelectorAll(s))
const labels={drive:'Drive Ridgefield',hotlap:'Hot lap',drift:'Drift lap',inspect:'Inspect car',engine:'S55 engine',gearbox:'M DCT',differential:'Active diff',suspension:'Suspension',crash:'Crash lab',zip:'Offline ZIP'}
const box=$('#install')
const size=$('#size'), activity=$('#activity'), numbers=$('#numbers'), rate=$('#rate'), note=$('#note'), progress=$('progress')
const start=$('#continue'),stop=$('#stop'),zip=$('#fallback')
const images=all('.photos img')
const views=['Hockenheim Silver','Carbon rear spoiler','Driver’s seat']
let shot=0,timer,session,mode,release,saved=0,previous
const priorButton=$('#previous'), playOld=$('#playOld')
const query=new URL(location.href).searchParams.get('mode')
const selected=query && query!=='zip' && Object.hasOwn(labels,query)?query:'drive'
const preferred=$('#primaryMode')
const shared=new URL(base)
if(selected!=='drive'){
  const lane=$('[data-mode="'+selected+'"]')
  lane.dataset.mode='drive'
  if(selected==='inspect'||selected==='hotlap'||selected==='drift'){
    const label=lane.title
    lane.innerHTML=preferred.innerHTML
    lane.title='Drive Ridgefield'
    preferred.title=label
  }
  else{
    lane.querySelector('span').textContent='Drive now'
    lane.querySelector('img').src='media/ride.webp'
  }
  preferred.dataset.mode=selected
  preferred.lastChild.textContent=labels[selected]
  shared.searchParams.set('mode',selected)
}
priorButton.onclick=()=>launch(selected,previous)
playOld.onclick=()=>launch(mode,previous)
function notify(message){
  clearTimeout(timer)
  $('#notice').textContent=message
  $('#notice').hidden=false
  timer=setTimeout(()=>$('#notice').hidden=true,4200)
}
function photo(delta){
  shot=(shot+delta+images.length)%images.length
  images.forEach((img,i)=>{
    img.classList.toggle('shown',i===shot)
    img.setAttribute('aria-hidden',String(i!==shot))
    all('.dots i')[i].classList.toggle('active',i===shot)
  })
  $('#photoLabel').textContent=views[shot]
}
photo(0)
$('#prev').onclick=()=>photo(-1)
$('#nextView').onclick=()=>photo(1)
document.addEventListener('keydown',e=>{
  if($('dialog[open]')||e.ctrlKey||e.altKey||e.metaKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')photo(e.key==='ArrowLeft'?-1:1)
})
$('#keysBtn').onclick=()=>$('#controls').showModal()
for(const dlg of all('dialog')){
  dlg.querySelector('.close').onclick=()=>dlg.close()
  dlg.addEventListener('click',e=>{
    if(e.target!==dlg)return
    const r=dlg.getBoundingClientRect()
    if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)dlg.close()
  })
}
$('#copy').onclick=async()=>{
  try{
    if(navigator.share&&matchMedia('(pointer:coarse)').matches){
      await navigator.share({title:'F87 Lab · M2 Competition',url:shared.href})
    }else{
      await navigator.clipboard.writeText(shared.href)
      notify('Game link copied')
    }
  }catch(e){
    if(e.name!=='AbortError')prompt('Copy this link to share F87 Lab',shared.href)
  }
}
const cache=async()=>{
  try{return await caches.open(cacheName(base))}
  catch{return null}
}
function status(count){
  if(!release)return
  saved=Math.min(count,release.bytes)
  priorButton.hidden=!previous||saved===release.bytes
  if(!priorButton.hidden){
    priorButton.textContent='Play saved version · '+revision(previous)
    size.textContent='Update · '+fileSize(release.bytes-saved)
    return
  }
  size.textContent=saved===release.bytes?'Game installed · Ready to play':saved>0?
    'Resume · '+fileSize(release.bytes-saved)+' left':'First play · '+Math.round(release.bytes/1e6)+' MB'
}
async function describe(){
  if(!release||session)return
  const game=await cache()
  if(!game)return
  const info=await installed(release,game,base).catch(()=>null)
  if(!session&&info){
    previous=info.previous
    status(info.count)
    if(!info.ready&&info.count===release.bytes)size.textContent='Files saved · Verify on launch'
  }
}
function installWorker(){
  if(!('serviceWorker' in navigator)||!window.isSecureContext)return Promise.resolve(false)
  const sw=navigator.serviceWorker
  return sw.register('./worker.js',{scope:'./',updateViaCache:'none'}).then(async reg=>{
    function current(){return sw.controller?.scriptURL===new URL('worker.js',base).href}
    const existed=current()
    sw.addEventListener('controllerchange',()=>{
      if(existed&&current()){
        if(!session)location.reload()
        else notify('Garage update ready. Reload after playing.')
      }
    })
    if(existed)return true
    if(current())return true
    return new Promise(resolve=>{
      const onReady=()=>{if(current()){clearTimeout(timer);resolve(true)}}
      const timer=setTimeout(()=>resolve(current()),65000)
      sw.addEventListener('controllerchange',onReady,{once:true})
      reg.installing?.addEventListener('statechange',e=>{
        if(e.target.state==='redundant'&&!current()){clearTimeout(timer);resolve(false)}
      })
    })
  }).catch(()=>false)
}
let worker=installWorker()
let pending
async function loadRelease(){
  if(release)return release
  if(!pending)pending=(async()=>{
    try{
      const response=await fetch('./release.json',{credentials:'omit',cache:'no-cache'})
      if(!response.ok)throw Error('Unavailable')
      release=validate(await response.json())
      $('#revision').textContent=revision(release)
      $('#revision').title=release.title
      status(0)
      return release
    }catch{
      throw Error('The release list is unavailable. Connect to the internet and try again.')
    }finally{pending=null}
  })()
  return pending
}
function graphics(){
  try{
    const gl=document.createElement('canvas').getContext('webgl2')
    if(gl)gl.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  }catch{return false}
}
let hasGl
function supportsInflate(){
  try{return !!new DecompressionStream('deflate-raw')}catch{return false}
}
const supported=supportsInflate()
function mark(bytes,net,started){
  const total=release.bytes
  const elapsed=(performance.now()-started)/1000
  const pct=Math.floor(100*bytes/total)
  numbers.textContent=fileSize(bytes)+' / '+fileSize(total)
  progress.max=total;progress.value=bytes
  rate.textContent=(net&&elapsed>1.5?(net/elapsed/1e6).toFixed(1)+' MB/s · ':'')+pct+'%'
}
let zipURL=null
function releaseZip(){
  if(zipURL){URL.revokeObjectURL(zipURL);zipURL=null}
  zip.hidden=true
  zip.removeAttribute('download')
  zip.textContent='Offline ZIP'
  zip.href='#'
}
function halt(){
  if(session)session.abort()
  session=null
}
function pause(){
  halt()
  activity.textContent='Download paused'
  note.textContent=storageFull?'Save an offline ZIP in one session when storage is full.':'Resume when you’re ready. Saved files will be checked again.'
  start.textContent='Resume';start.hidden=false
  stop.textContent='Close'
  if(previous&&mode!=='zip'&&!lastVersion)playOld.hidden=false
  describe()
}
box.addEventListener('close',()=>{
  // The close event is queued. A new launch can already own this
  // dialog by the time the previous session's event reaches us.
  if(box.open)return
  halt()
  describe()
})
stop.onclick=()=>session?pause():box.close()
let lastVersion
start.onclick=()=>launch(mode,lastVersion)
zip.onclick=e=>{
  if(!zipURL){e.preventDefault();launch('zip')}
}
let storageFull=false
async function launch(target,snapshot){
  if(!snapshot&&previous&&navigator.onLine===false&&target!=='zip')snapshot=previous
  if(!Object.hasOwn(labels,target))return
  halt()
  releaseZip()
  mode=target;lastVersion=snapshot
  const job=session=new AbortController()
  const signal=job.signal
  const offline=target==='zip'
  $('#loadTitle').textContent=labels[target]+(snapshot?' · '+revision(snapshot):'')
  playOld.hidden=!previous||!!snapshot||offline
  if(!playOld.hidden)playOld.textContent='Play saved version · '+revision(previous)
  progress.value=0;progress.max=100
  numbers.textContent='Checking files';rate.textContent=''
  activity.textContent='Preparing'
  note.textContent='Checking this browser for saved game data.'
  start.hidden=true
  stop.hidden=false
  stop.textContent='Pause'
  if(!box.open)box.showModal()
  try{
    const data=snapshot||await loadRelease()
    const game=storageFull&&offline?null:await cache()
    signal.throwIfAborted()
    if(!crypto.subtle)throw Error('Open the secure HTTPS site to verify downloads.')
    if(!offline){
      if(!game||!supported||!('serviceWorker' in navigator))throw Error('Use a current desktop browser with site storage enabled, or download the offline ZIP.')
      if(!(hasGl??=graphics()))throw Error('WebGL 2 is unavailable. Enable hardware acceleration on a desktop browser and reload.')
    }
    const started=performance.now()
    const full=!!snapshot||saved===data.bytes
    activity.textContent=full?'Checking installation':'Downloading game'
    note.textContent=game?'You can pause or close this window. Each verified block is saved for your next visit.':'Keep this tab open. Browser storage is unavailable, so this ZIP will download in memory.'
    mark(0,0,started)
    const blob=await download({
      release:data,cache:game,signal,keep:offline,base,
      progress:(done,net)=>{
        if(signal.aborted)return
        mark(done,net,started)
        if(net)activity.textContent='Downloading game'
      },
      waiting:()=>{if(!signal.aborted)activity.textContent='Reconnecting'}
    })
    signal.throwIfAborted()
    if(game&&!snapshot){previous=undefined;playOld.hidden=true;status(data.bytes)}
    if(offline){
      zipURL=URL.createObjectURL(blob)
      zip.href=zipURL;zip.download=data.zip;zip.textContent='Save ZIP again';zip.hidden=false
      session=null
      activity.textContent='Ready'
      stop.textContent='Done'
      note.textContent='Extract the entire folder and open M2.html in Chrome. Keep the Mesh folder beside it.'
      zip.click()
      return
    }
    activity.textContent='Starting game'
    note.textContent='Loading the simulation from this device.'
    if(!await worker){
      worker=installWorker()
      if(!await worker)throw Error('The offline player could not start. Allow site data and reload, or save an offline ZIP.')
    }
    signal.throwIfAborted()
    const view=(mode==='differential'||mode==='hotlap'||mode==='drift')&&data.id<89?'drive':mode
    location.assign('./play.html?v='+data.viewer+'#'+view)
  }catch(e){
    if(signal.aborted)return
    job.abort();session=null
    storageFull||=e.name==='QuotaExceededError'
    activity.textContent='Launch paused'
    note.textContent=storageFull?'Free some browser storage or choose Offline ZIP to save the game directly.':e.message
    stop.textContent='Close'
    start.textContent='Try again'
    start.hidden=false
    zip.hidden=offline
    describe()
  }
}
all('[data-mode]').forEach(button=>button.onclick=()=>launch(button.dataset.mode))
$('#zip').onclick=()=>launch('zip')
addEventListener('pageshow',e=>{
  if(e.persisted){box.close();halt();describe()}
})
addEventListener('pagehide',()=>{halt();releaseZip()})
loadRelease().then(describe).catch(()=>{size.textContent='Connect to load the game'})
