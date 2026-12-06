import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI} from './helpers/router-fixture.mjs';
import {testPNG} from '../diagnostics/ai-smoke.mjs';
const setup=t=>fixture(t,{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
const inspect=(f,id)=>f.api('/api/operations/works/'+id,{owner:REVIEWER});
const form=(expected,{bytes=testPNG(),mime='image/png',reason='核对作品后更换首页封面'}={})=>{const f=new FormData();f.set('expected',JSON.stringify(expected));f.set('reason',reason);f.set('cover',new File([bytes],'cover.png',{type:mime}));return f;};
const replace=(f,id,expected,options={})=>f.api('/api/operations/works/'+id+'/cover',{method:'POST',owner:REVIEWER,body:form(expected),...options});

test('admin replacement updates live discovery, preserves original assets, cards and gameplay, and records immutable audit',async t=>{
  const f=setup(t),w=(await f.publish({cover:true})).work,original=f.readWork(w.id),objects=[...f.objects.keys()];
  const card=(await f.api('/api/cards',{method:'POST',body:{name:'Author',bio:'Games',template:'city',workIds:[w.id]}})).card;
  const snapshot=f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(card.id).snapshot_json;
  const expected=(await inspect(f,w.id)).work.revisions;
  const options={key:'same-cover-request'},result=await replace(f,w.id,expected,options);assert.equal(result.status,200,JSON.stringify(result));
  assert.equal(result.work.revisions.work,2);assert.equal(result.work.revisions.operations,1);assert.equal(result.work.versionId,w.versionId);assert.notEqual(result.work.coverUrl,w.coverUrl);
  const after=f.readWork(w.id);for(const field of ['name','description','author_id','current_version_id','initial_metadata_id'])assert.equal(after[field],original[field]);
  for(const key of objects)assert(f.objects.has(key));assert.equal(f.deleted.length,0);
  assert.equal(f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(card.id).snapshot_json,snapshot);
  assert.equal((await f.api('/api/discover')).works[0].coverUrl,result.work.coverUrl);
  const guestCover=await handleAPI(new Request('https://site.test/api/public/works/'+w.id+'/cover'));assert.equal(guestCover.status,200);assert.deepEqual(new Uint8Array(await guestCover.arrayBuffer()),testPNG());
  const history=(await inspect(f,w.id)).history;assert.equal(history[0].action,'cover');assert.equal(history[0].actorId,REVIEWER);assert.equal(history[0].before.metadataId,w.metadataId);assert.equal(history[0].after.workRevision,2);
  assert.throws(()=>f.database.exec("UPDATE ft_operation_cover_actions SET reason='changed'"),/IMMUTABLE/);assert.throws(()=>f.database.exec('DELETE FROM ft_operation_cover_actions'),/IMMUTABLE/);
  const replay=await replace(f,w.id,expected,options);assert.equal(replay.status,200);assert(replay.duplicate);assert.equal(f.count('ft_operation_cover_actions'),1);assert.equal(f.objects.size,objects.length+1);
  assert.equal((await replace(f,w.id,expected,{...options,body:form(expected,{reason:'changed'})})).status,409);
});

test('only allowed admins can replace covers, with CSRF, account match, bounded image and exact fields',async t=>{
  const f=setup(t),w=(await f.publish()).work,expected=(await inspect(f,w.id)).work.revisions;
  for(const owner of [OWNER,OTHER])assert.equal((await replace(f,w.id,expected,{owner})).status,403);
  for(const extraHeaders of [{Origin:'https://evil.test'},{'X-Funtrack-CSRF':''}])assert.equal((await replace(f,w.id,expected,{extraHeaders})).status,403);
  assert.equal((await replace(f,w.id,expected,{extraHeaders:{'X-Funtrack-Expected-User':OTHER}})).status,409);
  for(const [options,status] of [[{bytes:new Uint8Array([1,2,3])},415],[{mime:'image/svg+xml'},415],[{bytes:new Uint8Array(4*1024*1024+1)},413],[{reason:''},422]])assert.equal((await replace(f,w.id,expected,{body:form(expected,options)})).status,status);
  const extra=form(expected);extra.set('name','changed');assert.equal((await replace(f,w.id,expected,{body:extra})).status,422);
  const duplicate=form(expected);duplicate.append('reason','twice');assert.equal((await replace(f,w.id,expected,{body:duplicate})).status,422);
  assert.equal(f.count('ft_operation_cover_actions'),0);
});

test('stale cover writes cannot overwrite concurrent author/admin edits; uncommitted upload is cleaned',async t=>{
  const f=setup(t),w=(await f.publish()).work,expected=(await inspect(f,w.id)).work.revisions;
  const put=f.bucket.put;f.bucket.put=async(...args)=>{await put(...args);f.database.prepare('UPDATE ft_work_discovery SET revision=revision+1 WHERE work_id=?').run(w.id);};
  const result=await replace(f,w.id,expected);assert.equal(result.status,409);assert.equal(f.count('ft_operation_cover_actions'),0);assert.equal(f.readWork(w.id).revision,1);assert.equal(f.deleted.length,1);
  f.bucket.put=put;const fresh=(await inspect(f,w.id)).work.revisions;
  await f.api('/api/operations/works/'+w.id,{method:'POST',owner:REVIEWER,body:{action:'recommend',boost:75,excluded:false,reason:'featured',expected:fresh}});
  assert.equal((await replace(f,w.id,fresh)).status,409);
  const success=await replace(f,w.id,(await inspect(f,w.id)).work.revisions);assert.equal(success.status,200);assert.equal(success.work.operations.boost,75);
  assert.deepEqual((await inspect(f,w.id)).history.map(h=>h.action),['cover','recommend']);
});

test('lost DB write response retains committed image; R2 failure leaves work and audit intact',async t=>{
  const f=setup(t),w=(await f.publish()).work,expected=(await inspect(f,w.id)).work.revisions;
  f.faults.put=true;assert.equal((await replace(f,w.id,expected)).status,500);assert.equal(f.readWork(w.id).revision,1);assert.equal(f.count('ft_operation_cover_actions'),0);
  const prepare=f.db.prepare;let dropped=false;
  f.db.prepare=function(query){const statement=prepare(query);if(query.startsWith('INSERT INTO ft_operation_cover_actions')){const run=statement.run;statement.run=async function(){const result=await run.call(this);if(!dropped){dropped=true;throw Error('lost response');}return result;};}return statement;};
  const result=await replace(f,w.id,expected);assert.equal(result.status,200);assert.equal(f.count('ft_operation_cover_actions'),1);
  const row=f.database.prepare('SELECT cover_key FROM ft_operation_cover_actions').get();assert(f.objects.has(row.cover_key));
});

test('0030 migration preserves all existing data and legacy work cover snapshot remains readable',async t=>{
  const f=fixture(t,{through:29,bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}}),w=f.seed();
  const tables=f.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),read=()=>tables.map(name=>f.database.prepare('SELECT * FROM '+name).all()),before=read();
  f.database.exec(readFileSync('drizzle/0030_operations_covers.sql','utf8'));assert.deepEqual(read(),before);
  const result=await replace(f,w.id,(await inspect(f,w.id)).work.revisions);assert.equal(result.status,200,JSON.stringify(result));assert(f.readWork(w.id).initial_metadata_id);
});

test('cover idempotency remains global across action types and works during a race',async t=>{
  const f=setup(t),a=(await f.publish()).work,b=(await f.publish({bytes:'<!doctype html><html><body>Second game</body></html>'})).work,expected=(await inspect(f,a.id)).work.revisions;
  const put=f.bucket.put;
  f.bucket.put=async(...args)=>{await put(...args);const state=(await inspect(f,b.id)).work.revisions;assert.equal((await f.api('/api/operations/works/'+b.id,{method:'POST',owner:REVIEWER,key:'cross-action-key',body:{action:'hide',reason:'concurrent action',expected:state}})).status,200);};
  const result=await replace(f,a.id,expected,{key:'cross-action-key'});assert.equal(result.status,409);assert.equal(result.error.code,'IDEMPOTENCY_CONFLICT');assert.equal(f.count('ft_operation_cover_actions'),0);assert.equal(f.readWork(a.id).revision,1);
  f.bucket.put=put;
  assert.equal((await replace(f,a.id,expected,{key:'cover-first'})).status,200);
  assert.equal((await f.api('/api/operations/works/'+b.id,{method:'POST',owner:REVIEWER,key:'cover-first',body:{action:'restore',reason:'key reused',expected:(await inspect(f,b.id)).work.revisions}})).status,409);
});

test('archived works reject cover replacement and author edits supersede an admin cover',async t=>{
  const f=setup(t),w=(await f.publish()).work;
  await f.api('/api/works/'+w.id+'/archive',{method:'POST',body:{action:'archive',expectedRevision:1}});
  assert.equal((await replace(f,w.id,(await inspect(f,w.id)).work.revisions)).status,409);assert.equal(f.count('ft_operation_cover_actions'),0);
  await f.api('/api/works/'+w.id+'/archive',{method:'POST',body:{action:'restore',expectedRevision:f.readWork(w.id).revision}});
  const result=await replace(f,w.id,(await inspect(f,w.id)).work.revisions);assert.equal(result.status,200);
  const body=new FormData();body.set('name',w.name);body.set('desc',w.desc);body.set('expectedRevision',String(result.work.revisions.work));body.set('cover',new File([testPNG(320,200)],'author.png',{type:'image/png'}));
  const edit=await f.api('/api/works/'+w.id,{method:'PATCH',body});assert.equal(edit.status,200);assert.notEqual(edit.work.coverUrl,result.work.coverUrl);await f.discovery(w.id,'restore');assert.equal((await f.api('/api/discover')).works[0].coverUrl,edit.work.coverUrl);
});
