import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,OTHER,digest,handleAPI} from './helpers/router-fixture.mjs';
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
