import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OWNER,OTHER,digest,html,handleAPI} from './helpers/router-fixture.mjs';
import {AGENT_CODE_PATTERN} from '../public/agent-handoff-rules.js';

const on=t=>fixture(t,{bindings:{FUNTRACK_AGENT_PUBLISH_ENABLED:'1',APP_ORIGIN:'https://site.test'}});
const create=f=>f.api('/api/agent/handoffs',{method:'POST',body:{}});

test('migration is journaled', () => {
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert(journal.some(entry=>entry.idx===33&&entry.tag==='0033_agent_handoffs'));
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
