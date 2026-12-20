import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {Script} from 'node:vm'
import {gunzipSync} from 'node:zlib'

const page=readFileSync('web/laps.html','utf8')
const scripts=page.split('<script>')
const source=scripts[1].split('</script>')[0]
function record(key){
  const marker='const '+key+'='
  const lines=source.split('\n').filter(q=>q.startsWith(marker))
  assert.equal(lines.length,1)
  return JSON.parse(lines[0].slice(marker.length))
}
const laps=record('film'),corner=record('packet'),loop=record('log')
function unpack({size,columns,scale,packed}){
  const raw=gunzipSync(Buffer.from(packed,'base64'))
  assert.equal(raw.length,size*columns.length*2)
  assert.equal(scale.length,columns.length)
  const data={}
  let pos=0
  for(const [j,name] of columns.entries()){
    let a=0
    assert(scale[j]>0)
    data[name]=Array.from({length:size},()=>{
      a+=raw.readInt16LE(pos)
      pos+=2
      return a/scale[j]
    })
  }
  return data
}

test('optional replay is a small local document independent of game blocks',()=>{
  assert.equal(scripts.length,2)
  new Script(source,{filename:'laps.html'})
  assert.ok(Buffer.byteLength(page)<2_400_000)
  assert.doesNotMatch(page,/file:\/\/|\/volume1\/|\/Users\/|<video|<iframe|<script src|\/blocks\/|\.zip\b|fetch\(|XMLHttpRequest/)
  assert.ok(readFileSync('web/index.html','utf8').includes('href="laps.html"'))
})
test('lap, steering and control records share the same finish and sample clocks',()=>{
  assert.deepEqual(laps.map(x=>x.name),['DSC on','MDM','DSC off','Drift lap'])
  assert.equal(loop.rate,480)
  assert.equal(loop.runs.length,4)
  assert.equal(corner.laps.length,4)
  const road=unpack(corner.track.path)
  assert(road.s.length>500)
  for(let i=0;i<4;i++){
    const run=laps[i],line=corner.laps[i],sensor=loop.runs[i],q=unpack(line)
    const raw=gunzipSync(Buffer.from(sensor.buf,'base64'))
    assert.equal(raw.length,2*sensor.n*Object.keys(loop.scales).length)
    assert.equal(run.first,line.first)
    assert.equal(run.hits,0)
    assert.equal(run.record.length,line.size)
    assert.equal(run.slides.length,i===3?8:0)
    assert.equal(run.record.at(-1)[0],run.time)
    assert.equal(run.time,Math.round(line.finish*1000))
    assert.ok(Math.abs(q.s.at(-1)-corner.track.length)<.5)
    for(const [k,row] of run.record.entries()){
      assert.equal(row.length,14)
      assert.ok(row.every(Number.isFinite))
      assert.ok(Math.abs(q.s[k]-row[1])<=.501)
      assert.ok(Math.abs(q.time[k]*1000-row[0])<=.56)
      if(k)assert.ok(q.s[k]>q.s[k-1]&&row[0]>run.record[k-1][0])
    }
    for(const [start,length,peak,end] of run.slides)assert(start<peak&&peak<end&&length>9)
  }
})
