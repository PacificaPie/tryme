import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OWNER} from './helpers/router-fixture.mjs';
import {withMultipart} from './helpers/multipart-bucket.mjs';
import {createStorageBudget} from '../lib/funtrack/storage-budget.mjs';
import {ApiError} from '../lib/funtrack/rules.mjs';

const MiB=1024*1024,PART=8*MiB;
function setup(t,extra={}){
  const vars={FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:'1',FUNTRACK_LARGE_UPLOAD_ENABLED:'1',...extra},f=fixture(t,{bindings:vars});
  f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
  const r2=withMultipart(f),clock={at:Date.parse('2026-12-15T08:00:00.000Z')};
  const service=createStorageBudget({db:()=>f.db,bucket:()=>f.bucket,env:()=>vars,now:()=>new Date(clock.at)});
  const reservations=()=>f.database.prepare("SELECT r.id,r.bytes,r.state,w.succeeded,w.object_key FROM ft_upload_guard_reservations r LEFT JOIN ft_storage_writes w ON w.id=r.id ORDER BY r.created_at,r.id").all().map(row=>({...row}));
  return {...f,service,vars,r2,clock,reservations};
}
const pattern=length=>new Uint8Array(length).map((_,i)=>(i*7+3)%251);
// Hands `bytes` to the writer in uneven pieces, as a network would.
async function pour(writer,bytes,sizes=[MiB-7,3,MiB+11]){let at=0,turn=0;while(at<bytes.length){const size=sizes[turn++%sizes.length];await writer.write(bytes.subarray(at,at+size));at+=size;}}
const refuses=(run,status,code)=>assert.rejects(run,error=>{assert(error instanceof ApiError,String(error?.stack||error));assert.equal(error.code,code);assert.equal(error.status,status);return true;});

test('a streamed object is stored in equal parts as it arrives and charged like any other write',async t=>{
  const f=setup(t),bytes=pattern(20*MiB+123),writer=await f.service.open(OWNER,'test/stream.html',bytes.length,{httpMetadata:{contentType:'text/html'}});
  // Reserved before anything is stored: the upload holds one of the owner's slots while it runs.
  assert.equal((await f.service.usage()).sessions,1);assert.equal(f.r2.log.created,0);
  assert.deepEqual(f.reservations().map(r=>[r.bytes,r.state,r.succeeded,r.object_key]),[[bytes.length,'active',0,'test/stream.html']]);
  await pour(writer,bytes);
  assert.deepEqual(f.r2.log.parts,[PART,PART],'A part goes out as soon as it is full; the rest waits for close');
  assert.equal(f.objects.has('test/stream.html'),false);
  assert.deepEqual(await writer.close(),{size:bytes.length});
  assert.deepEqual(f.r2.log.parts,[PART,PART,4*MiB+123]);assert.deepEqual([f.r2.log.created,f.r2.log.completed,f.r2.log.aborted],[1,1,0]);
  assert.deepEqual(f.objects.get('test/stream.html'),bytes);
  const usage=await f.service.usage();assert.equal(usage.storage,bytes.length);assert.equal(usage.daily,bytes.length);assert.equal(usage.sessions,0);
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['retained',1]]);
  assert.match(f.reservations()[0].id,/^object:stream:[0-9a-f-]{36}$/);
  // Deleted later, its storage is released by the ordinary cleanup; the day's use stays.
  await f.service.cleanup();assert.equal((await f.service.usage()).storage,bytes.length);
  await f.bucket.delete('test/stream.html');await f.service.cleanup();
  const after=await f.service.usage();assert.equal(after.storage,0);assert.equal(after.daily,bytes.length);
  // Closing or discarding again changes nothing.
  await writer.discard();assert.equal(f.r2.log.aborted,0);
});

test('one piece larger than a part, and a size that is an exact number of parts, both store whole',async t=>{
  const f=setup(t),bytes=pattern(2*PART),writer=await f.service.open(OWNER,'test/exact.html',bytes.length+5000,{});
  await writer.write(bytes.subarray(0,PART+PART/2));await writer.write(bytes.subarray(PART+PART/2));
  assert.deepEqual(await writer.close(),{size:bytes.length});
  assert.deepEqual(f.r2.log.parts,[PART,PART],'No empty part trails an exact fit');assert.deepEqual(f.objects.get('test/exact.html'),bytes);
  // Reserved at the most it could be; once stored, charged at what it is.
  assert.equal((await f.service.usage()).storage,bytes.length);assert.equal(f.reservations()[0].bytes,bytes.length);
  const small=await f.service.open(OWNER,'test/small.html',100,{});await small.write(pattern(60));
  assert.deepEqual(await small.close(),{size:60});assert.deepEqual(f.objects.get('test/small.html'),pattern(60));
});

test('nothing is stored unless the budgets allow it',async t=>{
  for(const [vars,ready,bytes,status,code] of [
    [{FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:String(20*MiB)},1,20*MiB+1,429,'UPLOAD_BUDGET_LIMIT'],
    [{FUNTRACK_UPLOAD_OWNER_DAILY_BYTES:String(20*MiB)},1,20*MiB+1,429,'UPLOAD_BUDGET_LIMIT'],
    [{FUNTRACK_UPLOAD_OWNER_SESSIONS:'0'},1,20*MiB,429,'UPLOAD_BUDGET_LIMIT'],
    [{},0,20*MiB,503,'UPLOAD_INVENTORY_UNVERIFIED'],
    [{FUNTRACK_UPLOAD_PAUSED:'1'},1,20*MiB,503,'UPLOAD_PAUSED'],
    [{FUNTRACK_LARGE_UPLOAD_PAUSED:'1'},1,16*MiB+1,503,'LARGE_UPLOAD_PAUSED'],
    [{FUNTRACK_UPLOAD_MAX_BYTES:String(30*MiB)},1,30*MiB+1,413,'UPLOAD_SIZE_LIMIT'],
    [{},1,100_000_001,413,'UPLOAD_SIZE_INVALID'],
    [{},1,0,413,'UPLOAD_SIZE_INVALID'],
  ]){
    const f=setup(t,vars);f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=? WHERE owner_id='*'").run(ready);
    await refuses(()=>f.service.open(OWNER,'test/refused.html',bytes,{}),status,code);
    assert.equal(f.r2.log.created,0,code);assert.equal(f.count('ft_storage_writes'),0,code);
  }
  // With neither switch on there is no accounting, so there is no streamed write either.
  const off=setup(t,{FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:'0',FUNTRACK_LARGE_UPLOAD_ENABLED:'0'});
  await refuses(()=>off.service.open(OWNER,'test/off.html',20*MiB,{}),503,'LARGE_UPLOAD_DISABLED');
  assert.equal(off.r2.log.created,0);
  // The whole 100 MB that an upload may be is accepted.
  const top=setup(t),writer=await top.service.open(OWNER,'test/top.html',100_000_000,{});
  assert.equal(top.reservations()[0].bytes,100_000_000);await writer.discard();
});

test('a write that is given up leaves no object and no storage charge; the day stays used',async t=>{
  const f=setup(t),bytes=pattern(10*MiB),writer=await f.service.open(OWNER,'test/dropped.html',40*MiB,{});
  await pour(writer,bytes);assert.deepEqual(f.r2.log.parts,[PART]);
  await writer.discard();
  assert.deepEqual([f.r2.log.created,f.r2.log.completed,f.r2.log.aborted],[1,0,1]);assert.equal(f.r2.open.size,0);assert.equal(f.objects.size,0);
  const usage=await f.service.usage();assert.equal(usage.storage,0);assert.equal(usage.daily,40*MiB);assert.equal(usage.sessions,0);
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['deleted',null]],'Its reservation is a tombstone; no write stays on the ledger for cleanup to read again');
  // Given up, it takes no more bytes and cannot be closed into an object after all.
  await refuses(()=>writer.write(pattern(10)),410,'UPLOAD_EXPIRED');await refuses(()=>writer.close(),410,'UPLOAD_EXPIRED');
  await writer.discard();assert.equal(f.r2.log.aborted,1);assert.equal(f.objects.size,0);
  // Given up before a single part went out: there is no multipart upload to abort.
  const early=await f.service.open(OWNER,'test/early.html',20*MiB,{});await early.write(pattern(100));await early.discard();
  assert.equal(f.r2.log.created,1);assert.equal((await f.service.usage()).storage,0);
});

test('it takes no more than it reserved, and a storage failure can be given up cleanly',async t=>{
  const f=setup(t),writer=await f.service.open(OWNER,'test/over.html',9*MiB,{});
  await writer.write(pattern(9*MiB));
  await refuses(()=>writer.write(pattern(1)),413,'UPLOAD_PART_SIZE');
  await writer.discard();assert.equal(f.objects.size,0);assert.equal((await f.service.usage()).storage,0);
  // R2 fails on the second part: the error comes out of write, and discarding releases everything.
  const g=setup(t);g.r2.faults.part=2;
  const failing=await g.service.open(OWNER,'test/fails.html',30*MiB,{});
  await assert.rejects(()=>pour(failing,pattern(20*MiB)),/R2 part unavailable/);
  await failing.discard();
  assert.equal(g.r2.open.size,0);assert.equal(g.objects.size,0);assert.equal((await g.service.usage()).storage,0);assert.equal((await g.service.usage()).sessions,0);
  // Nothing written at all: closing stores nothing and frees the reservation.
  const h=setup(t),empty=await h.service.open(OWNER,'test/empty.html',20*MiB,{});
  assert.deepEqual(await empty.close(),{size:0});
  assert.equal(h.r2.log.created,0);assert.equal(h.objects.size,0);assert.equal((await h.service.usage()).storage,0);assert.equal((await h.service.usage()).sessions,0);
});

test('a reservation taken away while the bytes were arriving cannot be closed into an object',async t=>{
  const f=setup(t),writer=await f.service.open(OWNER,'test/fenced.html',20*MiB,{});
  await pour(writer,pattern(10*MiB));
  f.database.prepare("UPDATE ft_upload_guard_reservations SET state='cleanup'").run();
  await refuses(()=>writer.close(),410,'UPLOAD_EXPIRED');
  await writer.discard();
  assert.equal(f.objects.size,0);assert.equal(f.r2.open.size,0);assert.equal((await f.service.usage()).storage,0);
  // The same when it simply ran out of time.
  const g=setup(t),late=await g.service.open(OWNER,'test/late.html',20*MiB,{});
  await pour(late,pattern(10*MiB));g.clock.at+=86400_000+1;
  await refuses(()=>late.close(),410,'UPLOAD_EXPIRED');await late.discard();
  assert.equal(g.objects.size,0);assert.equal(g.r2.open.size,0);
});

const MINUTE=60_000;
test('a write the Worker never finished is settled ten minutes after its last part',async t=>{
  const f=setup(t),abandoned=await f.service.open(OWNER,'test/abandoned.html',50*MiB,{});
  await pour(abandoned,pattern(10*MiB));
  // The Worker stops here: no close, no discard. For as long as a slow upload may take between two parts it is left alone.
  f.clock.at+=9*MINUTE;await f.service.cleanup();
  let usage=await f.service.usage();assert.equal(usage.storage,50*MiB);assert.equal(usage.sessions,1);assert.equal(f.r2.open.size,1);
  f.clock.at+=2*MINUTE;await f.service.cleanup();
  usage=await f.service.usage();assert.equal(usage.storage,0,'Nothing was stored, so nothing stays charged');assert.equal(usage.sessions,0,'And the creator has the slot back');assert.equal(usage.daily,50*MiB,'The day stays used');
  assert.equal(f.r2.open.size,0,'Its multipart upload is aborted, not left for the bucket to expire');assert.equal(f.r2.log.aborted,1);
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['deleted',null]]);
  // Given back, it cannot be written or closed after all should the Worker have been alive.
  await refuses(()=>abandoned.close(),410,'UPLOAD_EXPIRED');assert.equal(f.objects.size,0);
  // A bounded write that never reported back keeps its charge, as before: only streamed writes are settled this way.
  const g=setup(t);g.bucket.put=async()=>{throw Error('lost response');};
  await assert.rejects(g.service.put(OWNER,'test/uncertain',new Uint8Array(10),{}));
  g.clock.at+=86400_000+1;await g.service.cleanup();assert.equal((await g.service.usage()).storage,10);
});

test('an upload that keeps receiving parts is left alone however long it takes',async t=>{
  const f=setup(t),bytes=pattern(33*MiB),slow=await f.service.open(OWNER,'test/slow.html',40*MiB,{});
  // A part every 9 minutes, the cleanup running in between: three quarters of an hour for the whole file.
  for(let at=0;at<bytes.length;at+=PART){f.clock.at+=9*MINUTE;await f.service.cleanup();await slow.write(bytes.subarray(at,at+PART));}
  assert.equal(f.r2.log.aborted,0);assert.deepEqual(f.reservations().map(r=>r.state),['active']);
  assert.deepEqual(await slow.close(),{size:bytes.length});assert.deepEqual(f.objects.get('test/slow.html'),bytes);
  // What counts is a part arriving, not a trickle of bytes: an upload that cannot fill a part in ten minutes is cut off.
  const trickle=await f.service.open(OWNER,'test/trickle.html',40*MiB,{});
  for(let minute=0;minute<14;minute+=2){await trickle.write(pattern(1000));f.clock.at+=2*MINUTE;await f.service.cleanup();}
  await refuses(()=>trickle.close(),410,'UPLOAD_EXPIRED');await trickle.discard();
  assert.equal(f.objects.has('test/trickle.html'),false);assert.equal((await f.service.usage()).sessions,0);
  // Settled before its first part ever went out, it does not start an upload afterwards that nothing would abort.
  const late=await f.service.open(OWNER,'test/late-first-part.html',40*MiB,{}),made=f.r2.log.created;
  await late.write(pattern(1000));f.clock.at+=11*MINUTE;await f.service.cleanup();
  await refuses(()=>late.write(pattern(PART)),410,'UPLOAD_EXPIRED');
  assert.equal(f.r2.log.created,made,'No multipart upload is begun under a reservation already given back');assert.equal(f.r2.open.size,0);
  // Settled with a part already stored, its next part is told the upload was dropped, not that storage failed.
  const cut=await f.service.open(OWNER,'test/cut-midway.html',40*MiB,{});
  await cut.write(pattern(PART+1000));f.clock.at+=11*MINUTE;await f.service.cleanup();assert.equal(f.r2.open.size,0);
  await refuses(()=>cut.write(pattern(PART)),410,'UPLOAD_EXPIRED');await cut.discard();
  assert.equal(f.objects.size,1,'Only the upload that finished');assert.equal((await f.service.usage()).sessions,0);
});

test('settling an unfinished write is tried again until it succeeds; it is never written off as stored',async t=>{
  const f=setup(t),abandoned=await f.service.open(OWNER,'test/retry.html',50*MiB,{});
  await pour(abandoned,pattern(10*MiB));f.clock.at+=11*MINUTE;
  const head=f.bucket.head;let failures=2;f.bucket.head=async key=>{if(failures-->0)throw Error('R2 unavailable');return head(key);};
  await f.service.cleanup();await f.service.cleanup();
  assert(['active','cleanup'].includes(f.reservations()[0].state),'Still unsettled, and still to be settled');assert.equal((await f.service.usage()).storage,50*MiB);
  // Even a day later, past the reservation's own end, it is not turned into a stored object's charge.
  f.clock.at+=86400_000;failures=1;await f.service.cleanup();
  assert(['active','cleanup'].includes(f.reservations()[0].state));
  await f.service.cleanup();
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['deleted',null]]);assert.equal((await f.service.usage()).storage,0);
  // More unfinished writes than one cleanup settles: the rest go the next time round.
  const g=setup(t),old=new Date(g.clock.at-3600_000).toISOString(),later=new Date(g.clock.at+86400_000).toISOString();
  for(let index=0;index<25;index++){
    const id='object:stream:synthetic-'+String(index).padStart(2,'0');
    g.database.prepare("INSERT INTO ft_upload_guard_reservations(id,owner_id,bytes,day,state,expires_at,policy_json,created_at) VALUES(?,?,?,?,'active',?,'{}',?)").run(id,'owner-'+index,1000,old.slice(0,10),later,old);
    g.database.prepare('INSERT INTO ft_storage_writes(id,object_key,succeeded,created_at,active_at) VALUES(?,?,0,?,?)').run(id,'test/synthetic-'+index,old,old);
  }
  await g.service.cleanup();assert.equal(g.reservations().filter(r=>r.state==='deleted').length,20);assert.equal(g.reservations().filter(r=>r.state==='retained').length,0);
  await g.service.cleanup();assert.equal(g.reservations().filter(r=>r.state==='deleted').length,25);
});

test('a reservation whose write was never recorded is given back at once, or by cleanup a few minutes later',async t=>{
  const f=setup(t),prepare=f.db.prepare;
  // The database fails right after the reservation is made, before the write is recorded.
  f.db.prepare=function(query){const statement=prepare.call(this,query);if(/INSERT INTO ft_storage_writes/.test(query))statement.run=async()=>{throw Error('D1 unavailable');};return statement;};
  await assert.rejects(()=>f.service.open(OWNER,'test/unrecorded-open.html',20*MiB,{}),/D1 unavailable/);
  f.db.prepare=prepare;
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['deleted',null]],'Given back in the same request');
  assert.equal(f.r2.log.created,0);assert.equal((await f.service.usage()).sessions,0);
  // The Worker stops between the two statements: nothing is given back in the request.
  const g=setup(t),before=g.db.prepare;
  g.db.prepare=function(query){const statement=before.call(this,query);if(/INSERT INTO ft_storage_writes|UPDATE ft_upload_guard_reservations SET state='cleanup'/.test(query))statement.run=async()=>{throw Error('D1 unavailable');};return statement;};
  await assert.rejects(()=>g.service.open(OWNER,'test/stopped-open.html',20*MiB,{}),/D1 unavailable/);
  g.db.prepare=before;
  assert.deepEqual(g.reservations().map(r=>[r.state,r.succeeded]),[['active',null]]);
  g.clock.at+=4*MINUTE;await g.service.cleanup();assert.equal((await g.service.usage()).sessions,1,'Not while an open could still be recording it');
  g.clock.at+=2*MINUTE;await g.service.cleanup();
  assert.deepEqual(g.reservations().map(r=>r.state),['deleted']);assert.equal((await g.service.usage()).storage,0);assert.equal((await g.service.usage()).sessions,0);
});

test('an object completed just as its reservation was given back does not stay stored',async t=>{
  const f=setup(t),writer=await f.service.open(OWNER,'test/raced.html',20*MiB,{});
  await pour(writer,pattern(10*MiB));
  // Cleanup settles the write in the instant between the last part and the record of it.
  f.r2.hooks.completed=()=>{f.database.prepare("UPDATE ft_upload_guard_reservations SET state='deleted'").run();};
  await refuses(()=>writer.close(),410,'UPLOAD_EXPIRED');
  assert.equal(f.objects.size,0,'Stored with no charge behind it, it is deleted again');assert.equal((await f.service.usage()).storage,0);
  await writer.discard();assert.equal(f.objects.size,0);
});

test('only a few large writes are received at once, since each holds a part in memory',async t=>{
  const f=setup(t,{FUNTRACK_UPLOAD_OWNER_SESSIONS:'10',FUNTRACK_UPLOAD_SITE_SESSIONS:'100'}),open=(owner,n)=>f.service.open(owner,'test/'+owner+'-'+n+'.html',20*MiB,{});
  const first=await open(OWNER,1),second=await open(OWNER,2);
  await refuses(()=>open(OWNER,3),429,'UPLOAD_BUSY');
  const others=[];for(const owner of ['owner-b','owner-c'])for(const n of [1,2])others.push(await open(owner,n));
  await refuses(()=>open('owner-d',1),429,'UPLOAD_BUSY');
  assert.equal(f.count('ft_storage_writes'),6,'A refused one reserves nothing');
  // A write that is over, either way, frees its place.
  await first.discard();const third=await open(OWNER,3);await third.write(pattern(100));assert.deepEqual(await third.close(),{size:100});
  await second.write(pattern(100));await second.close();
  const fourth=await open(OWNER,4),fifth=await open('owner-d',1);
  await refuses(()=>open('owner-d',2),429,'UPLOAD_BUSY');
  for(const writer of [...others,fourth,fifth])await writer.discard();
  assert.equal((await f.service.usage()).sessions,0);
  // Bounded writes are not counted and not held back.
  const g=setup(t);for(let n=0;n<8;n++)await g.service.put(OWNER,'test/small-'+n,new Uint8Array(10),{});
  assert.equal(g.objects.size,8);
  // Openings that arrive in the same instant are counted as each is recorded: no more than the limit gets through.
  const h=setup(t,{FUNTRACK_UPLOAD_OWNER_SESSIONS:'10',FUNTRACK_UPLOAD_SITE_SESSIONS:'100'});
  const together=await Promise.allSettled(Array.from({length:12},(_,n)=>h.service.open('owner-'+n,'test/together-'+n+'.html',20*MiB,{})));
  assert.equal(together.filter(result=>result.status==='fulfilled').length,6);
  for(const result of together.filter(result=>result.status==='rejected')){assert.equal(result.reason.code,'UPLOAD_BUSY');assert.equal(result.reason.status,429);}
  assert.equal(h.count('ft_storage_writes'),6);assert.equal((await h.service.usage()).sessions,6,'The ones turned away hold nothing');
  // Turned away for being busy, a creator has used a byte of the day, not the size of the file.
  assert((await h.service.usage()).daily<6*20*MiB+100,String((await h.service.usage()).daily));
  const same=setup(t,{FUNTRACK_UPLOAD_OWNER_SESSIONS:'10'}),own=await Promise.allSettled(Array.from({length:5},(_,n)=>same.service.open(OWNER,'test/own-'+n+'.html',20*MiB,{})));
  assert.equal(own.filter(result=>result.status==='fulfilled').length,2);
});

test('a multipart upload that could not be aborted is not forgotten',async t=>{
  const f=setup(t),writer=await f.service.open(OWNER,'test/abort-fails.html',40*MiB,{});
  await pour(writer,pattern(10*MiB));
  // R2 does not answer the abort. Given back now, nothing would ever abort those parts.
  f.r2.faults.abort=1;await writer.discard();
  assert.equal(f.r2.open.size,1);assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['active',0]],'Still the cleanup\'s to settle');
  f.clock.at+=11*MINUTE;await f.service.cleanup();
  assert.equal(f.r2.open.size,0);assert.deepEqual(f.reservations().map(r=>r.state),['deleted']);assert.equal((await f.service.usage()).storage,0);
});

test('the older cleanup still runs when streamed writes cannot be settled',async t=>{
  const f=setup(t);await f.service.put(OWNER,'test/bounded',new Uint8Array(1000),{});await f.bucket.delete('test/bounded');
  // As on a database that has not had migration 0036 yet.
  const prepare=f.db.prepare;f.db.prepare=function(query){if(/w\.multipart_id/.test(query))throw Error('D1_ERROR: no such column: w.multipart_id');return prepare.call(this,query);};
  await f.service.cleanup();
  assert.equal((await f.service.usage()).storage,0,'A deleted object is still released');
});

test('migration 0036 is additive: two nullable columns on the write ledger, journaled',async t=>{
  const f=fixture(t,{through:35,bindings:{FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:'1'}});
  f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
  const service=createStorageBudget({db:()=>f.db,bucket:()=>f.bucket,env:()=>({FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:'1'})});
  await service.put(OWNER,'test/before',new Uint8Array(10),{});
  const columns=()=>f.database.prepare('PRAGMA table_info("ft_storage_writes")').all().map(column=>column.name),before=columns(),row={...f.database.prepare('SELECT * FROM ft_storage_writes').get()};
  const tables=()=>f.database.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','trigger','index') ORDER BY name").all().map(item=>item.name),objects=tables();
  f.database.exec(readFileSync('drizzle/0036_streamed_storage_writes.sql','utf8'));
  assert.deepEqual(columns().filter(name=>!before.includes(name)),['multipart_id','active_at']);assert.deepEqual(tables(),objects,'No table, index or trigger is added or dropped');
  assert.deepEqual({...f.database.prepare('SELECT * FROM ft_storage_writes').get()},{...row,multipart_id:null,active_at:null});
  // A bounded write made afterwards leaves both empty.
  await service.put(OWNER,'test/after',new Uint8Array(10),{});
  assert.deepEqual(f.database.prepare('SELECT multipart_id,active_at FROM ft_storage_writes').all().map(item=>[item.multipart_id,item.active_at]),[[null,null],[null,null]]);
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert.equal(journal.find(entry=>entry.idx===36)?.tag,'0036_streamed_storage_writes');assert.equal(journal.at(-1).idx>=36,true);
});

test('a streamed write that did store its object, but never recorded it, stays charged until the object is gone',async t=>{
  const f=setup(t),bytes=pattern(9*MiB),writer=await f.service.open(OWNER,'test/unrecorded.html',bytes.length,{});
  await pour(writer,bytes);
  // The object is completed, then the database fails before the write is recorded.
  const batch=f.db.batch;f.db.batch=async()=>{throw Error('D1 unavailable');};
  await assert.rejects(()=>writer.close(),/D1 unavailable/);
  f.db.batch=batch;
  assert.deepEqual(f.objects.get('test/unrecorded.html'),bytes);assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['active',0]]);
  f.clock.at+=11*MINUTE;await f.service.cleanup();
  assert.deepEqual(f.reservations().map(r=>[r.state,r.succeeded]),[['retained',1]],'Found in the bucket: it was stored after all');
  assert.equal((await f.service.usage()).storage,bytes.length);assert.equal((await f.service.usage()).sessions,0,'And it holds no slot any more');
  await f.bucket.delete('test/unrecorded.html');await f.service.cleanup();
  assert.equal((await f.service.usage()).storage,0);
});
