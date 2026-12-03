import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,OWNER} from './helpers/router-fixture.mjs';
import {createStorageBudget} from '../lib/funtrack/storage-budget.mjs';

function setup(t,extra={}){
 const vars={FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:'1',...extra},f=fixture(t,{bindings:vars});
 f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
 f.bucket.head=async key=>f.objects.has(key)?{size:f.objects.get(key).length}:null;
 const service=createStorageBudget({db:()=>f.db,bucket:()=>f.bucket,env:()=>vars});
 return {...f,service,vars};
}
test('legacy publication and media use the same storage and daily budget as multipart',async t=>{
 const f=setup(t),r=await f.publish({cover:true});assert.equal(r.status,201,JSON.stringify(r));
 const bytes=[...f.objects.values()].reduce((n,b)=>n+b.length,0),usage=await f.service.usage();
 assert.equal(usage.storage,bytes);assert.equal(usage.daily,bytes);assert.equal(usage.sessions,0);
 assert.equal(f.database.prepare("SELECT COUNT(*) n FROM ft_upload_guard_reservations WHERE state='retained'").get().n,2);
});
test('legacy writers cannot bypass an unverified inventory, pause, or owner/site budget',async t=>{
 const f=setup(t,{FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:'10'});const r=await f.publish();assert.equal(r.status,429);assert.equal(f.objects.size,0);
 f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=0 WHERE owner_id='*'").run();
 const unavailable=await f.publish();assert.equal(unavailable.status,503);assert.equal(f.objects.size,0);
});
test('confirmed deleted objects release storage, while consumed daily bytes remain charged',async t=>{
 const f=setup(t);await f.service.put(OWNER,'test/success',new Uint8Array(10),{});
 await f.service.cleanup();assert.equal((await f.service.usage()).storage,10);
 await f.bucket.delete('test/success');await f.service.cleanup();
 const usage=await f.service.usage();assert.equal(usage.storage,0);assert.equal(usage.daily,10);
});
test('uncertain write results remain charged even if a HEAD currently sees nothing',async t=>{
 const f=setup(t);f.bucket.put=async()=>{throw Error('lost response');};
 await assert.rejects(f.service.put(OWNER,'test/uncertain',new Uint8Array(10),{}));
 await f.service.cleanup();const usage=await f.service.usage();assert.equal(usage.storage,10);assert.equal(usage.sessions,0);
});
test('existing inventory and retained multipart reservations participate in ordinary writes',async t=>{
 const f=setup(t,{FUNTRACK_UPLOAD_SITE_STORAGE_BYTES:'100'});
 f.database.prepare("UPDATE ft_upload_guard_inventory SET bytes=95 WHERE owner_id='*'").run();
 await assert.rejects(f.service.put(OWNER,'test/over',new Uint8Array(10),{}),e=>e.code==='UPLOAD_BUDGET_LIMIT');
 assert.equal(f.objects.size,0);
});
test('concurrent existing writers reserve before their R2 I/O and honor owner concurrency',async t=>{
 const f=setup(t,{FUNTRACK_UPLOAD_OWNER_SESSIONS:'2'}),release=[];
 f.bucket.put=async()=>new Promise(resolve=>release.push(resolve));
 const first=f.service.put(OWNER,'test/1',new Uint8Array(10),{}),second=f.service.put(OWNER,'test/2',new Uint8Array(10),{});
 await new Promise(r=>setImmediate(r));assert.equal(release.length,2);
 await assert.rejects(f.service.put(OWNER,'test/3',new Uint8Array(10),{}),e=>e.status===429);
 release.forEach(r=>r());await Promise.all([first,second]);assert.equal((await f.service.usage()).sessions,0);
});
