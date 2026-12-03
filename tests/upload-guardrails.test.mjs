import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {uploadGuardPolicy,uploadGuardCapabilities,assertUploadAdmission,UPLOAD_PART_BYTES} from '../lib/funtrack/upload-guardrails-policy.mjs';
import {createUploadGuardrails} from '../lib/funtrack/upload-guardrails.mjs';

function harness(t,settings={}){
  const database=new DatabaseSync(':memory:');t.after(()=>database.close());database.exec('PRAGMA foreign_keys=ON');
  database.exec(readFileSync(new URL('../lib/funtrack/upload-guardrails-schema.sql',import.meta.url),'utf8'));
  database.exec('CREATE TABLE publications(id TEXT PRIMARY KEY)');
  const db={prepare(query){return{query,values:[],bind(...values){this.values=values;return this;},
    async first(){return database.prepare(query).get(...this.values)||null;},
    async all(){return {results:database.prepare(query).all(...this.values)};},
    async run(){return {meta:{changes:database.prepare(query).run(...this.values).changes}};}};},
    async batch(statements){database.exec('BEGIN');try{const result=[];for(const s of statements)result.push({meta:{changes:database.prepare(s.query).run(...s.values).changes}});database.exec('COMMIT');return result;}catch(e){database.exec('ROLLBACK');throw e;}}};
  let now=new Date('2026-12-03T10:00:00Z'),vars={...settings};
  const guard=createUploadGuardrails({db:()=>db,env:()=>vars,now:()=>now});
  const row=id=>database.prepare('SELECT * FROM ft_upload_guard_reservations WHERE id=?').get(id);
  const reserve=(id,bytes=100,owner='alice')=>guard.reserve({uploadId:id,bytes,owner});
  const part=(id,partNumber=1,bytes=row(id).bytes,owner='alice')=>guard.acquirePart({uploadId:id,owner,partNumber,bytes});
  const ready=()=>database.exec("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'");
  async function publish(id,owner='alice'){
    const retention=await guard.publicationStatement({uploadId:id,owner});
    return db.batch([db.prepare('INSERT INTO publications VALUES(?)').bind(id),retention]);
  }
  return{database,db,guard,row,reserve,part,ready,publish,setTime:value=>{now=new Date(value);},setEnv:value=>{vars={...value};}};
}
const rejects=(operation,code)=>assert.rejects(operation,e=>e.code===code);

test('policy accepts the agreed units and lower limits without enabling an absent large-upload route',()=>{
  const p=uploadGuardPolicy();assert.equal(p.maxBytes,100_000_000);assert.equal(p.partBytes,8*1024*1024);
  assert.equal(p.ownerDailyBytes,1_000_000_000);assert.equal(p.ownerStorageBytes,2_000_000_000);
  assert.equal(uploadGuardCapabilities(p).maxBytes,16*1024*1024);
  assert.equal(uploadGuardCapabilities(p,{largeRouteReady:true}).maxBytes,100_000_000);
  assert.equal(uploadGuardPolicy({FUNTRACK_UPLOAD_MAX_BYTES:'50000000'}).maxBytes,50_000_000);
  assert.throws(()=>assertUploadAdmission(p,100_000_001),e=>e.code==='UPLOAD_SIZE_LIMIT');
  assertUploadAdmission(p,100_000_000);
});

test('bad configuration fails closed, zero quotas are valid, and private settings do not reach capabilities',()=>{
  for(const value of ['',null,'garbage','-1','1.2','1e8','100000001',Infinity]){
    const p=uploadGuardPolicy({FUNTRACK_UPLOAD_MAX_BYTES:value});assert.equal(p.valid,false);assert.equal(p.paused,true);
    assert.throws(()=>assertUploadAdmission(p,1),e=>e.code==='UPLOAD_CONFIG_INVALID');
  }
  assert.equal(uploadGuardPolicy({FUNTRACK_UPLOAD_OWNER_DAILY_BYTES:'0'}).valid,true);
  const p=uploadGuardPolicy({FUNTRACK_UPLOAD_PAUSED:'false',OPENAI_API_KEY:'not-a-real-key'});
  assert.equal(p.valid,false);assert(!JSON.stringify(uploadGuardCapabilities(p)).includes('not-a-real-key'));
});

test('unverified old inventory blocks admission; known old storage counts toward caps',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_SITE_STORAGE_BYTES:'1000',FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:'500'});
  await rejects(h.reserve('new'),'UPLOAD_INVENTORY_UNVERIFIED');
  h.database.exec("UPDATE ft_upload_guard_inventory SET bytes=900,ready=1 WHERE owner_id='*'; INSERT INTO ft_upload_guard_inventory VALUES('alice',450,1)");
  await rejects(h.reserve('owner',51),'UPLOAD_BUDGET_LIMIT');
  await h.reserve('okay',50);
  await rejects(h.reserve('global',51,'bob'),'UPLOAD_BUDGET_LIMIT');
});

test('simultaneous reservations cannot exceed site slots and all accounts share the limit',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_SITE_SESSIONS:'2'});h.ready();
  const results=await Promise.allSettled(Array.from({length:12},(_,i)=>h.reserve('r'+i,100,'owner'+i)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  assert.equal(h.database.prepare('SELECT COUNT(*) n FROM ft_upload_guard_reservations').get().n,2);
});

test('simultaneous reservations enforce owner and site daily bytes atomically',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_OWNER_DAILY_BYTES:'200',FUNTRACK_UPLOAD_SITE_DAILY_BYTES:'300'});h.ready();
  const results=await Promise.allSettled(Array.from({length:8},(_,i)=>h.reserve('owner'+i)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  await h.reserve('bob',100,'bob');await rejects(h.reserve('eve',1,'eve'),'UPLOAD_BUDGET_LIMIT');
});

test('idempotent reservation does not charge twice or allow another account/size',async t=>{
  const h=harness(t);h.ready();
  const results=await Promise.all(Array.from({length:8},()=>h.reserve('same')));
  assert(results.every(r=>r.id==='same'));assert.equal(h.database.prepare('SELECT SUM(bytes) n FROM ft_upload_guard_reservations').get().n,100);
  await rejects(h.reserve('same',101),'UPLOAD_CONFLICT');await rejects(h.reserve('same',100,'bob'),'UPLOAD_NOT_FOUND');
});

test('failed cleanup holds storage and slots; confirmed deletion frees storage but not daily budget',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:'100',FUNTRACK_UPLOAD_OWNER_DAILY_BYTES:'100'});h.ready();await h.reserve('failed');
  await h.guard.requestCleanup({uploadId:'failed',owner:'alice'});
  await rejects(h.reserve('next'),'UPLOAD_BUDGET_LIMIT');
  await h.guard.confirmDeleted({uploadId:'failed',owner:'alice'});
  await rejects(h.reserve('retry'),'UPLOAD_BUDGET_LIMIT');
  h.setTime('2026-12-04T00:00:00Z');await h.reserve('tomorrow');
});

test('retained storage remains charged after daily reset and is not an active upload slot',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:'200',FUNTRACK_UPLOAD_OWNER_SESSIONS:'1'});h.ready();await h.reserve('saved');await h.publish('saved');
  h.setTime('2026-12-04T00:00:00Z');await h.reserve('second');await h.publish('second');
  await rejects(h.reserve('third',1),'UPLOAD_BUDGET_LIMIT');
  assert.equal((await h.guard.requestCleanup({uploadId:'saved',owner:'alice'})).state,'retained');
  await rejects(h.guard.confirmDeleted({uploadId:'saved',owner:'alice'}),'UPLOAD_STATE_CONFLICT');
});

test('part leases enforce size, numbering, ownership and same-part exclusion before spending bytes',async t=>{
  const h=harness(t);h.ready();await h.reserve('file',UPLOAD_PART_BYTES+10);
  await rejects(h.part('file',0,10),'UPLOAD_PART_INVALID');await rejects(h.part('file',1,100),'UPLOAD_PART_SIZE');
  await rejects(h.part('file',2,10,'bob'),'UPLOAD_NOT_FOUND');
  const lease=await h.part('file',1,UPLOAD_PART_BYTES);
  await rejects(h.part('file',1,UPLOAD_PART_BYTES),'UPLOAD_PART_LIMIT');
  await h.part('file',2,10);assert.equal(h.row('file').transferred_bytes,UPLOAD_PART_BYTES+10);
  await h.guard.releasePart({uploadId:'file',owner:'alice',lease:lease.lease});
});

test('part concurrency is shared across an owner’s sessions, not per tab',async t=>{
  const h=harness(t);h.ready();for(const id of ['a','b','c'])await h.reserve(id);
  const results=await Promise.allSettled(['a','b','c'].map(id=>h.part(id)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  assert.equal(h.database.prepare('SELECT SUM(transferred_bytes) n FROM ft_upload_guard_reservations').get().n,200);
});

test('retries keep their transmitted-byte charge after release and are capped at twice the declaration',async t=>{
  const h=harness(t);h.ready();await h.reserve('retry');
  for(let i=0;i<2;i++){const lease=await h.part('retry');await h.guard.releasePart({uploadId:'retry',owner:'alice',lease:lease.lease});}
  await rejects(h.part('retry'),'UPLOAD_RETRY_EXHAUSTED');assert.equal(h.row('retry').transferred_bytes,200);
});

test('lowering a cap preserves the finite policy granted to in-flight uploads, emergency pause stops parts',async t=>{
  const h=harness(t);h.ready();await h.reserve('existing');
  h.setEnv({FUNTRACK_UPLOAD_MAX_BYTES:'50',FUNTRACK_UPLOAD_OWNER_PARTS:'0'});
  assert.equal((await h.reserve('existing',100)).bytes,100,'Resuming the same reservation keeps its granted policy');
  await rejects(h.reserve('new',100),'UPLOAD_SIZE_LIMIT');const lease=await h.part('existing');
  await h.guard.releasePart({uploadId:'existing',owner:'alice',lease:lease.lease});
  h.setEnv({FUNTRACK_UPLOAD_PAUSED:'1'});await rejects(h.part('existing'),'UPLOAD_PAUSED');
  h.setEnv({FUNTRACK_LARGE_UPLOAD_PAUSED:'1'});await h.reserve('small',100);await rejects(h.reserve('large',20_000_000),'LARGE_UPLOAD_PAUSED');
});

test('expired uploads cannot transfer but keep slots and live leases until abort is confirmed',async t=>{
  const h=harness(t,{FUNTRACK_UPLOAD_SITE_SESSIONS:'1'});h.ready();await h.reserve('expired');await h.part('expired');
  h.setTime('2026-12-04T10:00:01Z');await rejects(h.part('expired'),'UPLOAD_EXPIRED');
  assert.deepEqual(await h.guard.cleanupCandidates(),[]);
  await rejects(h.reserve('blocked',10,'bob'),'UPLOAD_BUDGET_LIMIT');
  await rejects(h.guard.confirmDeleted({uploadId:'expired',owner:'alice'}),'UPLOAD_STATE_CONFLICT');
  await h.guard.confirmMultipartAborted({uploadId:'expired',owner:'alice'});
  assert.equal((await h.guard.cleanupCandidates()).length,1);
  await h.guard.confirmDeleted({uploadId:'expired',owner:'alice'});await h.reserve('after',10,'bob');
});

test('cleanup racing publication causes the whole publication transaction to roll back',async t=>{
  const h=harness(t);h.ready();await h.reserve('racing');
  const retention=await h.guard.publicationStatement({uploadId:'racing',owner:'alice'});
  await h.guard.requestCleanup({uploadId:'racing',owner:'alice'});
  await assert.rejects(h.db.batch([h.db.prepare('INSERT INTO publications VALUES(?)').bind('racing'),retention]),/CHECK/);
  assert.equal(h.database.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  assert.equal(h.row('racing').state,'cleanup');
});

test('publication cannot retain incomplete I/O; a committed publication cannot become cleanup',async t=>{
  const h=harness(t);h.ready();await h.reserve('live');const lease=await h.part('live');
  await assert.rejects(h.publish('live'),/CHECK/);assert.equal(h.row('live').state,'active');
  await h.guard.releasePart({uploadId:'live',owner:'alice',lease:lease.lease});await h.publish('live');
  assert.equal((await h.guard.requestCleanup({uploadId:'live',owner:'alice'})).state,'retained');
  h.setTime('2026-12-05T10:00:00Z');assert.deepEqual(await h.guard.cleanupCandidates(),[]);
});
