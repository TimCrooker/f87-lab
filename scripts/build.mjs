import {createHash} from 'node:crypto'
import {readFileSync as read, writeFileSync as write, rmSync, lstatSync, mkdirSync, copyFileSync, readdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {audit} from './audit.mjs'
import assert from 'node:assert/strict'

const game=audit()
const target='dist'
const allow=/^(?:(?:index|Guide|play|laps)\.html|(?:garage|store)\.js|garage\.css|mark\.svg|game\.webmanifest|release\.json|media\/[a-z0-9-]+\.(?:webp|png|jpg|webm)|fonts\/[a-zA-Z0-9.-]+\.(?:woff2|ttf|OFL\.txt))$/
const shell=[]
rmSync(target,{recursive:true,force:true})
function emit(file,data){
  const path=join(target,file)
  mkdirSync(dirname(path),{recursive:true})
  if(data===undefined)copyFileSync(join('web',file),path)
  else write(path,data)
}
for(const file of readdirSync('web',{recursive:true}).sort()){
  const path=join('web',file)
  const stats=lstatSync(path)
  if(stats.isDirectory())continue
  assert(stats.isFile(),file+' must be a regular file')
  if(file==='worker.js')continue
  if(/^blocks\/[0-9a-f]{64}\.bin$/.test(file)){emit(file);continue}
  assert(allow.test(file),'review new public file '+file)
  let data=read(path)
  if(file==='index.html')data=Buffer.from(data.toString().replace(/id="revision">R\d+/, 'id="revision">R'+String(game.id).padStart(3,'0')).replace(/First play · \d+ MB/,'First play · '+Math.round(game.bytes/1e6)+' MB'))
  emit(file,data)
  shell.push([file,'sha256-'+createHash('sha256').update(data).digest('base64')])
}
const includes=new Set(shell.map(([path])=>path))
for(const item of ['release.json','laps.html','Guide.html','play.html','garage.js','store.js','index.html','media/cover.jpg','media/icon-512.png','media/icon-192.png'])assert(includes.has(item),item)
for(const file of ['index.html','laps.html','garage.css']){
  for(const m of read(join(target,file),'utf8').matchAll(/(?:src="|href="|url\()([^"()#\s]+)/g)){
    if(m[1]==='./'||m[1].startsWith('https://'))continue
    assert(includes.has(m[1]),'Unknown local link '+m[1])
  }
}
const source=read('web/worker.js','utf8')
const revision=createHash('sha256').update(JSON.stringify(shell)).update(source).digest('hex').slice(0,20)
emit('worker.js',source.replace('/*SHELL*/[]',JSON.stringify(shell)).replace('__SHELL_VERSION__',revision))
emit('version.json',JSON.stringify({shell:revision,id:game.id,viewer:game.viewer,archive:game.sha256,bytes:game.bytes}))
console.log('Built',revision,'·',shell.length,'verified resources')
