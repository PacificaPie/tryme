import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OWNER,OTHER,digest,html,handleAPI} from './helpers/router-fixture.mjs';
import {AGENT_CODE_PATTERN} from '../public/agent-handoff-rules.js';
import {UPLOAD_ENGLISH,GENERIC_ENGLISH} from '../lib/funtrack/agent-handoff-service.mjs';

const on=t=>fixture(t,{bindings:{FUNTRACK_AGENT_PUBLISH_ENABLED:'1',APP_ORIGIN:'https://site.test'}});
const create=f=>f.api('/api/agent/handoffs',{method:'POST',body:{}});

test('migration is journaled', () => {
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert(journal.some(entry=>entry.idx===34&&entry.tag==='0034_agent_handoffs'));
});

test('capabilities follow the flag', async t => {
  const f=on(t);
  assert.equal((await f.api('/api/agent/capabilities')).enabled,true);
  const off=fixture(t);
  assert.equal((await off.api('/api/agent/capabilities')).enabled,false);
  const r=await create(off);
  assert.equal(r.status,503);assert.equal(r.error.code,'AGENT_PUBLISH_DISABLED');
  assert.equal((await off.api('/api/agent/handoffs')).error.code,'AGENT_PUBLISH_DISABLED');
});

test('a new code is shown once and only its hash is stored', async t => {
  const f=on(t),r=await create(f);
  assert.equal(r.status,201);
  assert.match(r.code,AGENT_CODE_PATTERN);
  assert.equal(r.handoff.status,'waiting');
  assert.equal(r.handoff.confirmUrl,'https://site.test/site.html#/publish?agent='+r.handoff.id);
  const rows=f.database.prepare('SELECT * FROM ft_agent_handoffs').all();
  assert.equal(rows.length,1);
  assert.equal(Date.parse(rows[0].code_expires_at)-Date.parse(rows[0].created_at),7200000);
  assert.equal(rows[0].code_hash,digest(r.code));
  for(const value of Object.values(rows[0]))assert(!String(value).includes(r.code));
  assert(!JSON.stringify(await f.api('/api/agent/handoffs/'+r.handoff.id)).includes(r.code));
});

test('a new code replaces the waiting one', async t => {
  const f=on(t),first=await create(f),second=await create(f);
  assert.equal((await f.api('/api/agent/handoffs/'+first.handoff.id)).handoff.status,'replaced');
  assert.equal((await f.api('/api/agent/handoffs/'+second.handoff.id)).handoff.status,'waiting');
});

test('twenty codes a day', async t => {
  const f=on(t);
  for(let i=0;i<20;i++)assert.equal((await create(f)).status,201);
  const over=await create(f);
  assert.equal(over.status,429);assert.equal(over.error.code,'AGENT_CODE_LIMIT');
  assert.equal(f.count('ft_agent_handoffs'),20);
  f.database.prepare("UPDATE ft_agent_handoffs SET created_at='2020-01-01T00:00:00.000Z'").run();
  assert.equal((await create(f)).status,201);
});

test('status is owner-only', async t => {
  const f=on(t),r=await create(f);
  const other=await f.api('/api/agent/handoffs/'+r.handoff.id,{owner:OTHER});
  assert.equal(other.status,404);assert.equal(other.error.code,'HANDOFF_NOT_FOUND');
  assert.equal((await f.api('/api/agent/handoffs/nope',{})).error.code,'HANDOFF_NOT_FOUND');
});

test('a waiting code past two hours reads expired', async t => {
  const f=on(t),r=await create(f);
  f.database.prepare("UPDATE ft_agent_handoffs SET created_at='2020-01-01T00:00:00.000Z',code_expires_at='2020-01-01T02:00:00.000Z'").run();
  assert.equal((await f.api('/api/agent/handoffs/'+r.handoff.id)).handoff.status,'expired');
});

test('pending is the newest unexpired upload', async t => {
  const f=on(t),a=await create(f),b=await create(f);
  assert.equal((await f.api('/api/agent/handoffs')).pending,null);
  const up=(id,at,keep)=>f.database.prepare("UPDATE ft_agent_handoffs SET status='uploaded',name='N',uploaded_at=?,keep_until=? WHERE id=?").run(at,keep,id);
  up(a.handoff.id,'2099-01-01T00:00:00.000Z','2099-01-02T00:00:00.000Z');
  assert.equal((await f.api('/api/agent/handoffs')).pending.id,a.handoff.id);
  up(b.handoff.id,'2099-01-01T01:00:00.000Z','2020-01-01T00:00:00.000Z');
  assert.equal((await f.api('/api/agent/handoffs')).pending.id,a.handoff.id);
  assert.equal((await f.api('/api/agent/handoffs/'+b.handoff.id)).handoff.status,'expired');
});

test('the list also names the code still waiting, never the code itself', async t => {
  const f=on(t);
  assert.equal((await f.api('/api/agent/handoffs')).waiting,null);
  const a=await create(f);
  let list=await f.api('/api/agent/handoffs');
  assert.deepEqual([list.waiting.id,list.waiting.status,list.waiting.codeExpiresAt],[a.handoff.id,'waiting',a.handoff.codeExpiresAt]);
  assert(!JSON.stringify(list).includes(a.code));assert(!('code' in list)&&!('code' in list.waiting));
  // Another account never sees it.
  assert.equal((await f.api('/api/agent/handoffs',{owner:OTHER})).waiting,null);
  // A new code replaces it; only the newest is named.
  const b=await create(f);
  assert.equal((await f.api('/api/agent/handoffs')).waiting.id,b.handoff.id);
  // Past its time, or uploaded, it is no longer waiting.
  f.database.prepare("UPDATE ft_agent_handoffs SET code_expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(b.handoff.id);
  assert.equal((await f.api('/api/agent/handoffs')).waiting,null);
  const c=await create(f);
  assert.equal((await upload(c.code)).status,201);
  list=await f.api('/api/agent/handoffs');
  assert.equal(list.waiting,null);assert.equal(list.pending.id,c.handoff.id);
});

test('create without the same-site header is refused', async t => {
  const f=on(t);
  const response=await handleAPI(f.request('/api/agent/handoffs',{method:'POST',body:{},extraHeaders:{Origin:'https://evil.test'}}));
  assert.equal(response.status,403);assert.equal((await response.json()).error.code,'CSRF_REJECTED');
  assert.equal(f.count('ft_agent_handoffs'),0);
});

const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
const page=label=>new File([html(label)],'game.html',{type:'text/html'});
const CODE_ERRORS={
  CODE_INVALID:[401,'这个码不对。请回到 TryMe 发布页复制新的提示词。'],
  CODE_EXPIRED:[410,'这个码已经过期或换成了新码。请让我在发布页点「换一个码」，再把新码告诉你。'],
  CODE_USED:[409,'这个码已经用过了，作品已经传上去。'],
  TOO_MANY_ATTEMPTS:[429,'这个码失败次数太多，已经作废。请让我在发布页换一个码。'],
};
// What an Agent's curl sends: no identity, Origin or CSRF headers. null leaves a field out.
async function upload(code,{file=page('agent'),name='Agent game',desc='Made by an Agent',category='game',cover=null,headers={},extra={}}={}){
  const form=new FormData();
  for(const [key,value] of Object.entries({file,name,desc,category,cover,...extra}))if(value!==null)form.set(key,value);
  const response=await handleAPI(new Request('https://site.test/api/agent/upload',{method:'POST',headers:{...code===null?{}:{Authorization:'Bearer '+code},...headers},body:form}));
  return {status:response.status,headers:response.headers,...await response.json()};
}
const handoffRow=(f,id)=>f.database.prepare('SELECT * FROM ft_agent_handoffs WHERE id=?').get(id);
function refused(r,code){
  assert.equal(r.status,CODE_ERRORS[code][0],JSON.stringify(r));
  assert.equal(r.error.code,code);assert.equal(r.error.message,CODE_ERRORS[code][1]);
  assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
}

test('a good upload stores the work for its owner and spends the code', async t => {
  const f=on(t),{code,handoff}=await create(f),before=Date.now();
  const r=await upload(code,{file:page('mine'),cover:new File([png],'cover.png',{type:'image/png'}),
    headers:{'oai-authenticated-user-id':OTHER,'oai-authenticated-user-email':OTHER+'@example.test','oai-authenticated-user-full-name':OTHER}});
  assert.equal(r.status,201,JSON.stringify(r));
  assert.deepEqual({ok:r.ok,confirmUrl:r.confirmUrl,message:r.message},{ok:true,confirmUrl:'https://site.test/site.html#/publish?agent='+handoff.id,message:'已上传。请回到 TryMe 发布页检查，然后点「确认并发布」。'});
  assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert(!JSON.stringify(r).includes(code));
  const row=handoffRow(f,handoff.id);
  assert.equal(row.status,'uploaded');assert.equal(row.owner_id,OWNER);
  assert.deepEqual([row.name,row.description,row.category,row.filename,row.game_bytes,row.cover_mime],['Agent game','Made by an Agent','game','game.html',html('mine').length,'image/png']);
  assert(Date.parse(row.uploaded_at)>=before&&Date.parse(row.uploaded_at)<=Date.now());
  assert.equal(Date.parse(row.keep_until)-Date.parse(row.uploaded_at),24*3600000);
  assert.match(row.game_key,new RegExp(`^agent-handoffs/${handoff.id}/[0-9a-f-]{36}\\.html$`));
  assert.match(row.cover_key,new RegExp(`^agent-handoffs/${handoff.id}/[0-9a-f-]{36}\\.cover$`));
  assert.equal(row.content_hash,digest(html('mine')));
  assert.deepEqual(f.objects.get(row.game_key),new TextEncoder().encode(html('mine')));
  assert.deepEqual(f.objects.get(row.cover_key),png);
  assert.equal(f.objects.size,2);
  assert.equal((await f.api('/api/agent/handoffs')).pending.id,handoff.id);
  assert.equal((await f.api('/api/agent/handoffs/'+handoff.id,{owner:OTHER})).error.code,'HANDOFF_NOT_FOUND');
  assert.equal((await f.api('/api/agent/handoffs',{owner:OTHER})).pending,null);
});

test('code errors', async t => {
  const f=on(t);
  refused(await upload(null),'CODE_INVALID');
  refused(await upload('nope'),'CODE_INVALID');
  refused(await upload('tma_'+'A'.repeat(43)),'CODE_INVALID');
  const replaced=await create(f),late=await create(f);
  refused(await upload(replaced.code),'CODE_EXPIRED');
  f.database.prepare("UPDATE ft_agent_handoffs SET code_expires_at='2020-01-01T02:00:00.000Z' WHERE id=?").run(late.handoff.id);
  refused(await upload(late.code),'CODE_EXPIRED');
  assert.deepEqual([handoffRow(f,replaced.handoff.id).failed_attempts,handoffRow(f,late.handoff.id).failed_attempts],[0,0]);
  const used=await create(f);
  refused(await upload(null,{headers:{Authorization:'Token '+used.code}}),'CODE_INVALID');
  assert.equal((await upload(null,{headers:{Authorization:'bearer  '+used.code}})).status,201);
  const again=await upload(used.code);
  refused(again,'CODE_USED');assert.equal(again.error.confirmUrl,'https://site.test/site.html#/publish?agent='+used.handoff.id);
  assert(!JSON.stringify(again).includes(used.code));
  const locked=await create(f),keys=f.objects.size;
  for(let i=1;i<=10;i++){
    const r=await upload(locked.code,{desc:null});
    assert.equal(r.status,422);assert.equal(r.error.code,'INVALID_FIELD');
    assert.equal(handoffRow(f,locked.handoff.id).failed_attempts,i);
  }
  assert.equal(handoffRow(f,locked.handoff.id).status,'locked');
  refused(await upload(locked.code),'TOO_MANY_ATTEMPTS');
  assert.equal(handoffRow(f,locked.handoff.id).failed_attempts,10);
  assert.equal(f.objects.size,keys);
});

test('fields are checked like publication', async t => {
  const f=on(t),{code,handoff}=await create(f);
  const cases=[
    [{desc:null},422,'INVALID_FIELD'],
    [{category:'other'},422,'INVALID_CATEGORY','分类只能是 game 或 website。'],
    [{file:new File([new Uint8Array(16*1024*1024+1)],'game.html',{type:'text/html'})},413,'HTML_TOO_LARGE'],
    [{file:new File([html('plain')],'game.html',{type:'text/plain'})},415,'INVALID_HTML'],
    [{cover:new File([png],'cover.webp',{type:'image/webp'})},415,'INVALID_COVER'],
  ];
  for(const [index,[options,status,errorCode,message]] of cases.entries()){
    const r=await upload(code,options);
    assert.equal(r.status,status,JSON.stringify(r.error));assert.equal(r.error.code,errorCode);
    if(message)assert.equal(r.error.message,message);
    assert.equal(r.headers.get('cache-control'),'private, no-store');
    const row=handoffRow(f,handoff.id);
    assert.equal(row.failed_attempts,index+1);assert.equal(row.status,'waiting');
  }
  assert.equal(f.objects.size,0);
  assert.equal((await upload(code)).status,201);
});

test('extra form fields cannot reach other uploads', async t => {
  const f=on(t),{code,handoff}=await create(f);
  f.testBuilds.set('build-0123456789',{owner:OWNER,bytes:new TextEncoder().encode(html('build')),provenance:{}});
  const r=await upload(code,{file:page('file'),extra:{uploadId:'upload-0123456789',buildId:'build-0123456789'}});
  assert.equal(r.status,201,JSON.stringify(r));
  assert.deepEqual(f.objects.get(handoffRow(f,handoff.id).game_key),new TextEncoder().encode(html('file')));
});

test('two uploads at once', async t => {
  const f=on(t),{code,handoff}=await create(f),cover=()=>new File([png],'cover.png',{type:'image/png'});
  const results=await Promise.all([upload(code,{file:page('first'),cover:cover()}),upload(code,{file:page('second'),cover:cover()})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const loser=results.find(r=>r.status===409),winner=results.indexOf(results.find(r=>r.status===201));
  refused(loser,'CODE_USED');assert.equal(loser.error.confirmUrl,'https://site.test/site.html#/publish?agent='+handoff.id);
  const row=handoffRow(f,handoff.id);
  assert.deepEqual([...f.objects.keys()].sort(),[row.game_key,row.cover_key].sort());
  assert.deepEqual(f.objects.get(row.game_key),new TextEncoder().encode(html(['first','second'][winner])));
  assert.equal(f.deleted.length,2,'the loser wrote its objects and then deleted them');
  assert.equal(row.failed_attempts,0);
});

test('the flag off', async t => {
  const f=fixture(t),code='tma_'+'B'.repeat(43);
  f.database.prepare("INSERT INTO ft_agent_handoffs(id,owner_id,code_hash,created_at,code_expires_at) VALUES('h1',?,?,?,?)").run(OWNER,digest(code),new Date().toISOString(),new Date(Date.now()+3600000).toISOString());
  for(const value of [code,'nope',null]){
    const r=await upload(value);
    assert.equal(r.status,503);assert.equal(r.error.code,'AGENT_PUBLISH_DISABLED');assert.equal(r.headers.get('cache-control'),'private, no-store');
  }
  const row=handoffRow(f,'h1');
  assert.deepEqual([row.status,row.failed_attempts],['waiting',0]);
  assert.equal(f.objects.size,0);
});

test('GET /api/agent/upload is not allowed', async t => {
  on(t);
  const response=await handleAPI(new Request('https://site.test/api/agent/upload'));
  assert.equal(response.status,405);assert.equal((await response.json()).error.code,'METHOD_NOT_ALLOWED');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
});

const send=(f,path,{method='GET',owner}={})=>handleAPI(f.request(path,{method,body:method==='POST'?{}:undefined,owner}));
const NOT_FOUND='找不到这次交接，请用生成码的账号登录。',EXPIRED='Agent 传来的作品已经过期了，请重新生成码。';
async function uploaded(f,options){const made=await create(f);assert.equal((await upload(made.code,options)).status,201);return made.handoff.id;}

test('downloads are owner-only attachments', async t => {
  const f=on(t),id=await uploaded(f,{file:page('dl'),cover:new File([png],'cover.png',{type:'image/png'})});
  for(const [part,name,bytes] of [['file','work.html',new TextEncoder().encode(html('dl'))],['cover','cover',png]]){
    const r=await send(f,`/api/agent/handoffs/${id}/${part}`);
    assert.equal(r.status,200);
    assert.deepEqual([...r.headers].sort(([a],[b])=>a<b?-1:1).filter(([k])=>['content-type','content-disposition','x-content-type-options','cache-control','referrer-policy'].includes(k)),
      [['cache-control','private, no-store'],['content-disposition',`attachment; filename="${name}"`],['content-type','application/octet-stream'],['referrer-policy','no-referrer'],['x-content-type-options','nosniff']]);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
    const other=await send(f,`/api/agent/handoffs/${id}/${part}`,{owner:OTHER});
    assert.equal(other.status,404);const body=await other.json();assert.deepEqual([body.error.code,body.error.message],['HANDOFF_NOT_FOUND',NOT_FOUND]);
  }
  assert.equal((await send(f,'/api/agent/handoffs/nope/file')).status,404);
  const bare=await uploaded(f);
  assert.equal((await send(f,`/api/agent/handoffs/${bare}/cover`)).status,404);
  assert.equal((await send(f,`/api/agent/handoffs/${bare}/file`)).status,200);
});

test('a bare POST on an id falls through', async t => {
  const f=on(t),made=await create(f);
  const r=await send(f,'/api/agent/handoffs/'+made.handoff.id,{method:'POST'});
  assert.notEqual(r.status,201);assert.notEqual(r.status,200);
  assert.equal((await send(f,`/api/agent/handoffs/${made.handoff.id}/file`,{method:'POST'})).status>=400,true);
});

test('waiting, replaced, locked and expired rows are gone for downloads and claims', async t => {
  const f=on(t),id=await uploaded(f);
  for(const state of ["status='waiting'","status='replaced'","status='locked'","keep_until='2020-01-01T00:00:00.000Z'"]){
    f.database.prepare(`UPDATE ft_agent_handoffs SET status='uploaded',keep_until='2099-01-01T00:00:00.000Z' WHERE id=?`).run(id);
    f.database.prepare(`UPDATE ft_agent_handoffs SET ${state} WHERE id=?`).run(id);
    for(const [path,method] of [['file','GET'],['cover','GET'],['claim','POST']]){
      const r=await send(f,`/api/agent/handoffs/${id}/${path}`,{method});
      assert.equal(r.status,410,state+path);const body=await r.json();assert.deepEqual([body.error.code,body.error.message],['HANDOFF_EXPIRED',EXPIRED]);
    }
  }
  assert.equal(f.objects.size,1);
});

test('one claim wins', async t => {
  const f=on(t),id=await uploaded(f,{cover:new File([png],'cover.png',{type:'image/png'})});
  assert.equal(f.objects.size,2);
  const results=await Promise.all([send(f,`/api/agent/handoffs/${id}/claim`,{method:'POST'}),send(f,`/api/agent/handoffs/${id}/claim`,{method:'POST'})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const bodies=await Promise.all(results.map(r=>r.json())),won=bodies.find(b=>b.handoff),lost=bodies.find(b=>b.error);
  assert.equal(won.handoff.status,'claimed');
  assert.deepEqual([lost.error.code,lost.error.message],['HANDOFF_CLAIMED','已经在另一个页面载入了。']);
  assert.equal(f.objects.size,0);
  const row=handoffRow(f,id);
  assert.deepEqual([row.status,row.game_key,row.cover_key],['claimed',null,null]);assert(row.claimed_at);
  for(const part of ['file','cover']){
    const r=await send(f,`/api/agent/handoffs/${id}/${part}`);
    assert.equal(r.status,410);assert.equal((await r.json()).error.code,'HANDOFF_EXPIRED');
  }
  const other=await send(f,`/api/agent/handoffs/${id}/claim`,{method:'POST',owner:OTHER});
  assert.equal(other.status,404);
});

test('cleanup', async t => {
  const f=on(t),past='2020-01-01T00:00:00.000Z',future='2099-01-01T00:00:00.000Z',now=new Date().toISOString();
  const insert=f.database.prepare("INSERT INTO ft_agent_handoffs(id,owner_id,code_hash,status,created_at,code_expires_at,keep_until,game_key,cover_key) VALUES(?,?,?,?,?,?,?,?,?)");
  const rows=[['expired','uploaded',now,past],['claimed','claimed',now,future],['replaced','replaced',now,future],['locked','locked',now,future],['fresh','uploaded',now,future]];
  for(const [id,state,created,keep] of rows){
    insert.run(id,OWNER,digest(id),state,created,future,keep,`agent-handoffs/${id}/g.html`,`agent-handoffs/${id}/c.cover`);
    f.objects.set(`agent-handoffs/${id}/g.html`,png);f.objects.set(`agent-handoffs/${id}/c.cover`,png);
  }
  insert.run('old-bare',OWNER,digest('old-bare'),'waiting',past,past,null,null,null);
  insert.run('recent-bare',OWNER,digest('recent-bare'),'waiting',now,future,null,null,null);
  insert.run('old-holding',OWNER,digest('old-holding'),'claimed',past,past,null,'agent-handoffs/old-holding/g.html',null);
  f.objects.set('agent-handoffs/old-holding/g.html',png);
  const {createAgentHandoffService}=await import('../lib/funtrack/agent-handoff-service.mjs');
  const service=createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket,enabled:()=>true});
  await service.cleanup();
  assert.deepEqual([...f.objects.keys()].sort(),['agent-handoffs/fresh/c.cover','agent-handoffs/fresh/g.html']);
  const left=f.database.prepare('SELECT id,game_key FROM ft_agent_handoffs ORDER BY id').all().map(r=>[r.id,r.game_key===null]);
  assert.deepEqual(left,[['claimed',true],['expired',true],['fresh',false],['locked',true],['recent-bare',true],['replaced',true]]);
});

test('cleanup takes fifty rows a run', async t => {
  const f=on(t),insert=f.database.prepare("INSERT INTO ft_agent_handoffs(id,owner_id,code_hash,status,created_at,code_expires_at,game_key) VALUES(?,?,?,'replaced','2020-01-01T00:00:00.000Z','2020-01-01T00:00:00.000Z',?)");
  for(let i=0;i<60;i++){insert.run('r'+i,OWNER,digest('r'+i),`agent-handoffs/r${i}/g.html`);f.objects.set(`agent-handoffs/r${i}/g.html`,png);}
  const {createAgentHandoffService}=await import('../lib/funtrack/agent-handoff-service.mjs');
  await createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket,enabled:()=>true}).cleanup();
  assert.equal(f.objects.size,10);
});

test('the scheduled worker runs agent cleanup', () => {
  const source=readFileSync('worker/standalone.ts','utf8');
  assert(source.includes('createAgentHandoffService('));
  assert(/try\s*\{\s*await \w+\.cleanup\(\);\s*\}\s*catch\s*\{\s*console\.warn\('Agent handoff cleanup deferred\.'\);\s*\}/.test(source));
  assert(/createAgentHandoffService\(\{db:\(\)=>bindings\.DB,bucket:\(\)=>bindings\.BUCKET,enabled:\(\)=>true\}/.test(source));
});

// An Agent reads messageEn; the creator's Chinese message stays as it was.
const CJK=/[　-〿㐀-鿿＀-￯]/;
const english=value=>assert(typeof value==='string'&&value.trim()&&!CJK.test(value),JSON.stringify(value));

test('every upload response carries an English line', async t => {
  const f=on(t),ok=await create(f),good=await upload(ok.code);
  assert.equal(good.status,201);english(good.messageEn);assert.equal(good.message,'已上传。请回到 TryMe 发布页检查，然后点「确认并发布」。');
  const again=await upload(ok.code);
  assert.equal(again.error.code,'CODE_USED');english(again.error.messageEn);assert.equal(again.error.message,CODE_ERRORS.CODE_USED[1]);
  assert(!JSON.stringify(again).includes(ok.code));
  english((await upload('nope')).error.messageEn);
  const old=await create(f),fresh=await create(f);
  const expired=await upload(old.code);assert.equal(expired.error.code,'CODE_EXPIRED');english(expired.error.messageEn);
  for(const options of [{desc:null},{category:'other'},{file:new File([html('plain')],'game.html',{type:'text/plain'})},{cover:new File([png],'cover.webp',{type:'image/webp'})},{file:null}]){
    const r=await upload(fresh.code,options);assert(r.status>=400&&r.status<500);english(r.error.messageEn);
    assert.notEqual(r.error.messageEn,GENERIC_ENGLISH,r.error.code);assert(r.error.message);
  }
  const {createAgentHandoffService}=await import('../lib/funtrack/agent-handoff-service.mjs'),{ApiError}=await import('../lib/funtrack/rules.mjs');
  const row=await create(f),service=(readForm)=>createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket,putObject:async()=>{},readForm,hash:async v=>digest(v),enabled:()=>true,origin:()=>'https://site.test'});
  const call=service(async()=>{throw new ApiError(422,'SOME_NEW_CODE','新的错误');});
  const unknown=await call.upload(new Request('https://site.test/api/agent/upload',{method:'POST',headers:{Authorization:'Bearer '+row.code},body:new FormData()}));
  const body=await unknown.json();assert.equal(body.error.code,'SOME_NEW_CODE');assert.equal(body.error.messageEn,GENERIC_ENGLISH);english(body.error.messageEn);assert.equal(body.error.message,'新的错误');
  const broken=await service(async()=>{throw new Error('boom');}).upload(new Request('https://site.test/api/agent/upload',{method:'POST',headers:{Authorization:'Bearer '+row.code},body:new FormData()}));
  const down=await broken.json();assert.equal(broken.status,500);assert.equal(down.error.code,'INTERNAL_ERROR');english(down.error.messageEn);assert.equal(down.error.message,'服务暂不可用，请保留内容后重试');
});

test('the English map has a plain line for every code', () => {
  assert(Object.keys(UPLOAD_ENGLISH).length>=20);
  for(const code of ['CODE_INVALID','CODE_EXPIRED','CODE_USED','TOO_MANY_ATTEMPTS','AGENT_PUBLISH_DISABLED','INVALID_FIELD','INVALID_CATEGORY','FILE_REQUIRED','HTML_TOO_LARGE','INVALID_HTML','COVER_TOO_LARGE','INVALID_COVER','BODY_TOO_LARGE','FORM_REQUIRED','INVALID_FORM','INTERNAL_ERROR','OK'])assert(code in UPLOAD_ENGLISH,code);
  for(const [code,line] of Object.entries(UPLOAD_ENGLISH)){english(line);assert(/^[A-Z_]+$/.test(code),code);}
  english(GENERIC_ENGLISH);
});

test('a very long file name is stored short and still ends in .html', async t => {
  const f=on(t),{code,handoff}=await create(f);
  const r=await upload(code,{file:new File([html('long')],'a'.repeat(4990)+'.html',{type:'text/html'})});
  assert.equal(r.status,201,JSON.stringify(r));
  const name=handoffRow(f,handoff.id).filename;
  assert(name.length<=200,String(name.length));assert(/\.html?$/i.test(name),name);
  const short=await create(f);assert.equal((await upload(short.code,{file:new File([html('s')],'ok.htm',{type:'text/html'})})).status,201);
  assert.equal(handoffRow(f,short.handoff.id).filename,'ok.htm');
});

test('a failed count update still answers with the original refusal', async t => {
  const f=on(t),{code,handoff}=await create(f),prepare=f.db.prepare.bind(f.db);
  f.db.prepare=query=>{if(/failed_attempts=failed_attempts\+1/.test(query))throw Error('D1 unavailable');return prepare(query);};
  const r=await upload(code,{desc:null});
  assert.equal(r.status,422);assert.equal(r.error.code,'INVALID_FIELD');english(r.error.messageEn);
  assert.equal(handoffRow(f,handoff.id).failed_attempts,0);
});

test('a failed object delete is warned about without secrets', async t => {
  const f=on(t),made=await create(f);assert.equal((await upload(made.code,{cover:new File([png],'cover.png',{type:'image/png'})})).status,201);
  const warnings=[];t.mock.method(console,'warn',(...args)=>warnings.push(args.map(String).join(' ')));
  f.bucket.delete=async()=>{throw Error('R2 unavailable for '+OWNER+' '+made.code);};
  const r=await send(f,`/api/agent/handoffs/${made.handoff.id}/claim`,{method:'POST'});
  assert.equal(r.status,200);
  assert.equal(warnings.length,1);
  for(const secret of [made.code,OWNER,made.handoff.id,digest(made.code)])assert(!warnings[0].includes(secret));
  assert(handoffRow(f,made.handoff.id).game_key,'the keys stay so cleanup retries');
});

test('a dual-device handoff stores two independent images with owner-only downloads and claim cleanup',async t=>{
  const f=on(t),vertical=new Uint8Array([...png,4]);
  const id=await uploaded(f,{cover:new File([png],'desk.png',{type:'image/png'}),
    extra:{devices:'both',portrait:new File([vertical],'phone.png',{type:'image/png'})}});
  const path='/api/agent/handoffs/'+id;
  const {handoff}=await f.api(path);
  assert.deepEqual([handoff.devices,handoff.hasCover,handoff.hasPortrait,handoff.portraitMime],['both',true,true,'image/png']);
  assert.equal((await send(f,path+'/portrait',{owner:OTHER})).status,404);
  assert.deepEqual(new Uint8Array(await (await send(f,path+'/portrait')).arrayBuffer()),vertical);
  assert.deepEqual(new Uint8Array(await (await send(f,path+'/cover')).arrayBuffer()),png);
  assert.equal((await f.api(path+'/claim',{method:'POST',body:{}})).handoff.devices,'both');
  assert.equal((await send(f,path+'/portrait')).status,410);
  assert.equal(handoffRow(f,id).portrait_key,null);
  assert.equal(f.objects.size,0);
});

test('pending skips earlier copies published by this author, not different bytes or another author',async t=>{
  const f=on(t),name='Same title',pending=async()=>(await f.api('/api/agent/handoffs')).pending;
  const different=await uploaded(f,{file:page('different'),name});
  const first=await uploaded(f,{file:page('same'),name}),second=await uploaded(f,{file:page('same'),name});
  assert.equal((await pending()).id,second);
  await f.api('/api/agent/handoffs/'+second+'/claim',{method:'POST',body:{}});
  await f.publish({owner:OTHER,name,bytes:html('same'),category:'game'});
  assert.equal((await pending()).id,first);
  assert.equal((await f.publish({name,bytes:html('same'),category:'game'})).status,201);
  assert.equal((await pending()).id,different);
  assert.equal((await f.api('/api/agent/handoffs/'+first)).handoff.alreadyPublished,true);
  await f.api('/api/agent/handoffs/'+different+'/claim',{method:'POST',body:{}});
  assert.equal(await pending(),null);
});

test('phone-only handoffs validate device declarations and each image before spending the code',async t=>{
  const f=on(t),{code,handoff}=await create(f),portrait=new File([png],'p.png',{type:'image/png'});
  for(const [category,extra,error] of [
    ['game',{devices:'tv'},'INVALID_DEVICES'],
    ['website',{devices:'mobile',portrait},'INVALID_DEVICES'],
    ['game',{devices:'desktop',portrait},'INVALID_DEVICES'],
    ['game',{devices:'both',portrait:new File([png],'bad.jpg',{type:'image/jpeg'})},'INVALID_COVER'],
    ['game',{devices:'mobile',portrait:new File([new Uint8Array(4*1024*1024+1)],'p.png',{type:'image/png'})},'COVER_TOO_LARGE']
  ])assert.equal((await upload(code,{category,extra})).error.code,error);
  assert.equal(f.objects.size,0);
  assert.equal((await upload(code,{extra:{devices:'mobile',portrait}})).status,201);
  const row=handoffRow(f,handoff.id);
  assert.equal(row.devices,'mobile');assert.equal(row.cover_key,null);assert.ok(row.portrait_key);
  f.database.prepare("UPDATE ft_agent_handoffs SET keep_until='2020-01-01' WHERE id=?").run(handoff.id);
  const {createAgentHandoffService}=await import('../lib/funtrack/agent-handoff-service.mjs');
  await createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket}).cleanup();
  assert.equal(f.objects.size,0);
});
