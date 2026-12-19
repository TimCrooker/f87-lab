// No dynamic evaluation of game code. Check every byte before publishing.
import {readFileSync as read,readdirSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const textAudit = (name,s) => {
  assert(!/smb:\/\/|\/volume1\/|\/var\/services\/|\/Users\/|\/home\/[^/ ]+\/|\.local\/|file:\/\/\/|localhost:|127\.0\.0\.1:|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY|gh[pousr]_[\w]{28,}/i.test(s), name+' contains private machine or credential data');
};
export function audit(root='web'){
  const raw = read(join(root,'release.json'));
  const rel = JSON.parse(raw);
  const used = new Set(), names = new Set();
  const all = createHash('sha256');
  let cursor=0, mesh=0, model, compressed=0, unpacked=0;
  const meshFiles = new Map();
  assert.match(rel.viewer,/^[0-9a-f]{24}$/);
  assert.match(rel.sha256,/^[0-9a-f]{64}$/);
  assert(Number.isSafeInteger(rel.id) && rel.id>0);
  assert.equal(rel.zip,'M2-R'+String(rel.id).padStart(3,'0')+'.zip');
  const block = ([key,size,start]) => {
    assert.match(key,/^[a-f0-9]{64}$/);
    assert.equal(start,cursor,'sequence gap');
    assert(size>0 && size<=1024*1024);
    const path=join(root,'blocks',key+'.bin');
    assert(lstatSync(path).isFile());
    const bytes=read(path);
    assert.equal(bytes.length,size);
    assert.equal(sha(bytes),key,'block '+key);
    cursor+=size; used.add(key+'.bin'); all.update(bytes);
    return bytes;
  };
  const expected=new Set(['M2.html','Engine.html','Gearbox.html','Crash.html','Guide.html','Now.js','Read me.txt']);
  for(const file of rel.files){
    const name=file.name, id=/^Mesh\/([a-f0-9]{24})\.js$/.exec(name)?.[1];
    assert(!names.has(name),'duplicate member');
    assert(id||expected.delete(name),'unexpected archive member '+name);
    names.add(name);
    const bytes=Buffer.concat(file.parts.map(block));
    const header=bytes.readUInt16LE(26)+30;
    assert.equal(header+bytes.readUInt16LE(28),file.offset);
    assert.equal(bytes.readUInt32LE(0),0x04034b50);
    assert.equal(bytes.readUInt16LE(8),8);
    assert.equal(bytes.toString('utf8',30,header),'M2 Playground/'+name);
    assert.equal(bytes.readUInt32LE(18),bytes.length-file.offset);
    assert.equal(bytes.readUInt32LE(22),file.size);
    const data=inflateRawSync(bytes.subarray(file.offset),{maxOutputLength:50_000_000});
    compressed+=bytes.length; unpacked+=data.length;
    assert.equal(data.length,file.size);
    const s=data.toString('utf8');
    textAudit(name,s);
    if(id){
      const intro='window.M2mesh("'+id+'",';
      assert(s.startsWith(intro)&&s.endsWith(');\n'));
      assert.equal(sha(data.subarray(intro.length,-3)).slice(0,24),id,'geometry fingerprint');
      meshFiles.set(id,data.length);
      mesh++;
    }else if(name==='M2.html'){
      const stamp='\n<meta name="m2-viewer" content="'+rel.viewer+'">';
      assert(s.includes(stamp));
      assert.equal(sha(s.replace(stamp,'' )).slice(0,24),rel.viewer,'viewer fingerprint');
      for(const token of ['Manuel Contento','creativecommons.org/licenses/by/4.0/','MIT License','id="garage"','window.M2mesh','window.studio'])assert(s.includes(token),token);
      assert(!s.includes('Brake-Lab.html')&&!s.includes('Handbook.html'));
    }else if(name==='Now.js'){
      assert(s.startsWith('window.M2current(')&&s.endsWith(');\n'));
      model=JSON.parse(s.slice(17,-3));
    }else if(name==='Guide.html'){
      assert(s.includes('Manuel Contento')&&s.includes('Creative Commons Attribution 4.0'));
      assert(data.equals(read(join(root,name))));
    }
  }
  assert(!expected.size);
  const tail=Buffer.concat(rel.tail.map(block));
  assert.equal(tail.readUInt32LE(0),0x02014b50);
  assert.equal(tail.readUInt32LE(tail.length-22),0x06054b50);
  assert.equal(tail.readUInt16LE(tail.length-12),names.size);
  assert.equal(tail.readUInt32LE(tail.length-6),compressed);
  assert.equal(cursor,rel.bytes);
  assert.equal(all.digest('hex'),rel.sha256,'archive SHA-256');
  assert.deepEqual(new Set(readdirSync(join(root,'blocks'))),used,'orphan or missing blocks');
  assert.equal(mesh,rel.count);
  assert.equal(model.viewer,rel.viewer);
  assert.equal(model.id,rel.id);
  assert.equal(model.triangles,rel.triangles);
  assert.deepEqual(model.history,[]);
  assert.equal(model.bundles.length,mesh);
  for(const [id,,size] of model.bundles){assert.equal(meshFiles.get(id),size);meshFiles.delete(id)}
  assert(!meshFiles.size);
  console.log('Verified R'+rel.id, rel.viewer, used.size+' blocks,', mesh+' mesh files,', unpacked+' bytes expanded');
  return rel;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) audit(process.argv[2]);
