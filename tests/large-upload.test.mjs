import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,handleAPI} from './helpers/router-fixture.mjs';
import {createLargeUploadService} from '../lib/funtrack/large-upload-service.mjs';
import {UPLOAD_PART_BYTES} from '../lib/funtrack/upload-guardrails-policy.mjs';

// Node-only stream seam; a separate workerd/R2 test uses the real FixedLengthStream.
globalThis.FixedLengthStream=class extends TransformStream{constructor(){super();}};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function setup(t,vars={}){
  const bindings={FUNTRACK_LARGE_UPLOAD_ENABLED:'1',...vars},f=fixture(t,{bindings}),multipart=new Map(),metadata=new Map();let created=0;
  f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
  const originalGet=f.bucket.get.bind(f.bucket);
  f.bucket.head=async key=>f.objects.has(key)?{key,size:f.objects.get(key).length,customMetadata:metadata.get(key)||{}}:null;
  f.bucket.get=async key=>{const object=await originalGet(key);return object?{...object,body:new Blob([f.objects.get(key)]).stream(),customMetadata:metadata.get(key)||{}}:null;};
  f.bucket.createMultipartUpload=async(key,options)=>{const uploadId=randomUUID();multipart.set(uploadId,{key,options,parts:new Map()});created++;return f.bucket.resumeMultipartUpload(key,uploadId);};
  f.bucket.resumeMultipartUpload=(key,uploadId)=>({uploadId,
    async uploadPart(number,stream){const upload=multipart.get(uploadId);if(!upload||upload.key!==key)throw Error('NoSuchUpload');const bytes=new Uint8Array(await new Response(stream).arrayBuffer());if(!multipart.has(uploadId))throw Error('NoSuchUpload');const etag=digest(bytes);upload.parts.set(number,{bytes,etag});return {partNumber:number,etag};},
    async complete(parts){const upload=multipart.get(uploadId);if(!upload)throw Error('NoSuchUpload');const bytes=[];for(const p of parts){const part=upload.parts.get(p.partNumber);assert.equal(part.etag,p.etag);bytes.push(part.bytes);}f.objects.set(key,new Uint8Array(await new Blob(bytes).arrayBuffer()));metadata.set(key,upload.options.customMetadata);multipart.delete(uploadId);return f.bucket.head(key);},
    async abort(){if(!multipart.delete(uploadId))throw Error('NoSuchUpload');},
  });
  const service=createLargeUploadService({db:()=>f.db,bucket:()=>f.bucket,env:()=>bindings,bodyJSON:r=>r.json()});
  const body=text=>new TextEncoder().encode('<!doctype html><html><body>'+text+'</body></html>');
  const manifest=bytes=>Array.from({length:Math.ceil(bytes.length/UPLOAD_PART_BYTES)},(_,i)=>digest(bytes.slice(i*UPLOAD_PART_BYTES,(i+1)*UPLOAD_PART_BYTES)));
  const api=async(path,options)=>{const r=await handleAPI(f.request(path,options));return {...await r.json(),httpStatus:r.status};};
  const create=(bytes,owner=OWNER,id=randomUUID())=>api('/api/uploads',{method:'POST',owner,body:{id,name:'work.html',size:bytes.length,parts:manifest(bytes)}});
  async function part(id,n,bytes,owner=OWNER){const response=await handleAPI(new Request('https://site.test/api/uploads/'+id+'/parts/'+n,{method:'POST',headers:{'oai-authenticated-user-id':owner,'oai-authenticated-user-email':owner+'@example.test',Origin:'https://site.test','X-Funtrack-CSRF':'1','Content-Type':'application/octet-stream','Content-Length':String(bytes.length)},body:bytes}));return {status:response.status,...await response.json()};}
  const complete=(id,owner=OWNER)=>api('/api/uploads/'+id+'/complete',{method:'POST',owner,body:{}});
  const upload=async bytes=>{const row=await create(bytes);assert.equal(row.httpStatus,201,JSON.stringify(row));for(let i=0;i<Math.ceil(bytes.length/UPLOAD_PART_BYTES);i++)assert.equal((await part(row.id,i+1,bytes.slice(i*UPLOAD_PART_BYTES,(i+1)*UPLOAD_PART_BYTES))).status,200);const ready=await complete(row.id);assert.equal(ready.httpStatus,200,JSON.stringify(ready));return row.id;};
  return {...f,service,bindings,body,create,part,complete,upload,multipart,created:()=>created};
}

test('large uploads are explicitly gated and inventory is verified before R2 allocation',async t=>{
  const f=setup(t,{FUNTRACK_LARGE_UPLOAD_ENABLED:'0'}),bytes=f.body('hello');
  assert.equal((await f.create(bytes)).httpStatus,503);assert.equal(f.created(),0);
  assert.equal((await f.api('/api/uploads/capabilities')).uploads.maxBytes,16*1024*1024);
  f.bindings.FUNTRACK_LARGE_UPLOAD_ENABLED='1';
  f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=0 WHERE owner_id='*'").run();
  assert.equal((await f.create(bytes)).httpStatus,503);assert.equal(f.created(),0);
});
test('parts resume out of order, validate bytes, and replay without charging a second transfer',async t=>{
  const f=setup(t),bytes=f.body('x'.repeat(UPLOAD_PART_BYTES+200)),row=await f.create(bytes);
  assert.equal(row.httpStatus,201);assert.equal((await f.part(row.id,2,bytes.slice(UPLOAD_PART_BYTES))).status,200);
  assert.equal((await f.complete(row.id)).httpStatus,409);
  assert.equal((await f.part(row.id,1,bytes.slice(0,UPLOAD_PART_BYTES-1))).status,413);
  const changed=bytes.slice(0,UPLOAD_PART_BYTES);changed[50]^=1;
  assert.equal((await f.part(row.id,1,changed)).status,422);
  assert.equal((await f.part(row.id,1,bytes.slice(0,UPLOAD_PART_BYTES))).status,200);
  const charged=f.database.prepare('SELECT transferred_bytes FROM ft_upload_guard_reservations WHERE id=?').get(row.id).transferred_bytes;
  assert.equal((await f.part(row.id,1,bytes.slice(0,UPLOAD_PART_BYTES))).status,200);
  assert.equal(f.database.prepare('SELECT transferred_bytes FROM ft_upload_guard_reservations WHERE id=?').get(row.id).transferred_bytes,charged);
  assert.equal((await f.complete(row.id)).contentHash,digest(bytes));assert.equal((await f.complete(row.id)).httpStatus,200);
});
test('ownership and changed manifests are rejected; data is never accepted without the proper CSRF header',async t=>{
  const f=setup(t),bytes=f.body('first'),row=await f.create(bytes);
  assert.equal((await f.create(f.body('other'),OWNER,row.id)).httpStatus,409);
  assert.equal((await f.part(row.id,1,bytes,OTHER)).status,404);
  assert.equal((await f.complete(row.id,OTHER)).httpStatus,404);
  assert.equal((await f.api('/api/uploads/'+row.id,{owner:OTHER})).status,404);
  const response=await handleAPI(new Request('https://site.test/api/uploads/'+row.id+'/parts/1',{method:'POST',headers:{'oai-authenticated-user-id':OWNER,'oai-authenticated-user-email':'test@example.test'},body:bytes}));
  assert.equal(response.status,403);
});
test('invalid UTF-8 or non-HTML cannot become ready; cleanup aborts and frees only confirmed deletions',async t=>{
  const f=setup(t);
  for(const bytes of [new Uint8Array([255,254,1]),new TextEncoder().encode('not html')]){
    const row=await f.create(bytes);assert.equal((await f.part(row.id,1,bytes)).status,200);assert.equal((await f.complete(row.id)).httpStatus,422);
    await f.service.cleanup();assert.equal(f.database.prepare('SELECT state FROM ft_upload_guard_reservations WHERE id=?').get(row.id).state,'deleted');
  }
  const row=await f.create(f.body('cancel'));await f.api('/api/uploads/'+row.id+'/cancel',{method:'POST',body:{}});await f.service.cleanup();assert.equal(f.multipart.size,0);
});
test('a large HTML is referenced by a private draft and publication without copying or buffering it again',async t=>{
  const f=setup(t),bytes=f.body('x'.repeat(16*1024*1024+1)),id=await f.upload(bytes),draftId=randomUUID();
  const draft=new FormData();draft.set('id',draftId);draft.set('source','html');draft.set('uploadId',id);
  const result=await f.api('/api/publish-drafts',{method:'POST',body:draft});assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.manualMediaOnly,true);
  assert.equal((await f.api('/api/publish-drafts/'+draftId+'/capture',{method:'POST',body:{id:randomUUID(),kind:'cover'}})).error.code,'LARGE_UPLOAD_MANUAL_MEDIA');
  const form=new FormData();for(const [key,value]of Object.entries({name:'Large work',desc:'A complete playable HTML',source:'html',uploadId:id,draftId,coverChoice:'skip',videoChoice:'skip'}))form.set(key,value);
  const work=await f.api('/api/works',{method:'POST',body:form});assert.equal(work.status,201,JSON.stringify(work));
  const v=f.database.prepare('SELECT game_key,content_hash FROM ft_work_versions WHERE id=?').get(work.work.versionId);
  assert.equal(v.game_key,'games/uploads/'+id+'.html');assert.equal(v.content_hash,digest(bytes));
  assert.equal(f.objects.size,1);assert.equal(f.database.prepare('SELECT state FROM ft_upload_guard_reservations WHERE id=?').get(id).state,'retained');
  await f.api('/api/uploads/'+id+'/cancel',{method:'POST',body:{}});await f.service.cleanup();assert.equal(f.objects.size,1,'published objects are never temporary cleanup targets');
});
test('cleanup wins before publication and rolls back every work row instead of retaining a deleted object',async t=>{
  const f=setup(t),id=await f.upload(f.body('race'));
  await f.api('/api/uploads/'+id+'/cancel',{method:'POST',body:{}});
  const form=new FormData();for(const [key,value]of Object.entries({name:'Race',desc:'test',source:'html',uploadId:id}))form.set(key,value);
  const r=await f.api('/api/works',{method:'POST',body:form});assert.equal(r.status,409);assert.equal(f.count('ft_works'),0);
});
test('cancellation after artifact validation still fences the atomic publication batch',async t=>{
 const f=setup(t),id=await f.upload(f.body('transaction race')),batch=f.db.batch.bind(f.db);let intercepted=false;
 f.db.batch=async statements=>{
   if(!intercepted&&statements.some(s=>s.query.startsWith('INSERT INTO ft_works '))){intercepted=true;await f.service.guard.requestCleanup({uploadId:id,owner:OWNER});}
   return batch(statements);
 };
 const form=new FormData();for(const[k,v]of Object.entries({name:'Race',desc:'test',source:'html',uploadId:id}))form.set(k,v);
 const result=await f.api('/api/works',{method:'POST',body:form});assert.notEqual(result.status,201);assert.equal(intercepted,true);
 assert.equal(f.count('ft_works'),0);assert.equal(f.count('ft_work_versions'),0);await f.service.cleanup();assert.equal(f.objects.size,0);
});
test('a version references the completed upload, retains CAS, and survives temporary cleanup',async t=>{
 const f=setup(t),first=await f.publish(),id=await f.upload(f.body('new version'));
 assert.equal(first.status,201);const form=new FormData();form.set('uploadId',id);form.set('expectedRevision','1');form.set('releaseNotes','Updated');
 const key=randomUUID(),result=await f.api('/api/works/'+first.work.id+'/versions',{method:'POST',body:form,key});
 assert.equal(result.status,201,JSON.stringify(result));assert.equal((await f.api('/api/works/'+first.work.id+'/versions',{method:'POST',body:form,key})).status,200);
 assert.equal((await f.api('/api/works/'+first.work.id+'/versions',{method:'POST',body:form})).status,409);
 await f.api('/api/uploads/'+id+'/cancel',{method:'POST',body:{}});await f.service.cleanup();assert(f.objects.has('games/uploads/'+id+'.html'));
});

test('completed multipart uploads accept a 4 MiB cover for publication and version replacement',async t=>{
 const f=setup(t),cover=new Uint8Array(4*1024*1024);cover.set([137,80,78,71,13,10,26,10]);
 const coverFile=new File([cover],'cover.png',{type:'image/png'}),id=await f.upload(f.body('multipart with cover'));
 const draft=new FormData();draft.set('id',randomUUID());draft.set('source','html');draft.set('uploadId',id);draft.set('cover',coverFile);
 const prepared=await f.api('/api/publish-drafts',{method:'POST',body:draft});assert.equal(prepared.status,200,JSON.stringify(prepared));
 const form=new FormData();for(const [key,value] of Object.entries({source:'html',name:'Large cover',desc:'Exact boundary',uploadId:id,draftId:prepared.id,coverChoice:'manual',videoChoice:'skip'}))form.set(key,value);form.set('cover',coverFile);
 const result=await f.api('/api/works',{method:'POST',body:form});assert.equal(result.status,201,JSON.stringify(result));
 const next=await f.upload(f.body('next multipart'));const version=new FormData();version.set('uploadId',next);version.set('expectedRevision','1');version.set('releaseNotes','next');version.set('cover',coverFile);
 assert.equal((await f.api('/api/works/'+result.work.id+'/versions',{method:'POST',body:version})).status,201);
 const oversized=new Uint8Array(cover.length+1);oversized.set(cover);version.set('cover',new File([oversized],'cover.png',{type:'image/png'}));version.set('expectedRevision','2');
 assert.equal((await f.api('/api/works/'+result.work.id+'/versions',{method:'POST',body:version})).error.code,'COVER_TOO_LARGE');
});

test('only the final purge releases a retained multipart upload through verified cleanup',async t=>{
  const f=setup(t),id=await f.upload(f.body('shared upload'));
  const state=()=>f.database.prepare('SELECT state FROM ft_upload_guard_reservations WHERE id=?').get(id).state;
  const publish=async name=>{
    const form=new FormData();
    for(const [key,value] of Object.entries({name,desc:'A complete playable HTML',source:'html',uploadId:id}))form.set(key,value);
    const result=await f.api('/api/works',{method:'POST',body:form});
    assert.equal(result.status,201,JSON.stringify(result));
    return result.work;
  };
  const a=await publish('first'),{work:b}=await f.publish({bytes:'<!doctype html><html>other</html>'});
  // Model a shared historical reference without publishing duplicate content.
  const key='games/uploads/'+id+'.html';
  f.database.prepare('UPDATE ft_work_versions SET game_key=? WHERE work_id=?').run(key,b.id);
  const purge=async work=>{
    const path='/api/works/'+work.id;
    await f.api(path+'/archive',{method:'POST',body:{action:'archive',expectedRevision:work.revision}});
    const impact=await f.api(path+'/purge');
    const result=await f.api(path+'/purge',{method:'POST',body:{...impact,action:'purge'}});
    assert.equal(result.status,200,JSON.stringify(result));
  };
  await purge(a);
  assert.equal(state(),'retained');
  await f.service.cleanup();
  assert.ok(f.objects.has(key));
  await purge(b);
  assert.equal(state(),'cleanup');
  await f.service.cleanup();
  assert.equal(state(),'deleted');
  assert.ok(!f.objects.has(key));
});
