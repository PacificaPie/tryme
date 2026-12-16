import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OTHER} from './helpers/router-fixture.mjs';

async function setup(t){
  const f=fixture(t),ids=[f.seed().id];
  const publish=(extra={})=>f.api('/api/cards',{method:'POST',key:randomUUID(),body:{name:'A maker',template:'city',workIds:ids,...extra}});
  const old=(await publish({signature:'old'})).card;
  const now=(await publish({signature:'now'})).card;
  const read=(owner)=>f.api('/api/card-history',owner?{owner}:{});
  const restore=(head=now.id,owner)=>f.api('/api/card-history',{method:'POST',...owner?{owner}:{},body:{action:'restore',id:old.id,head}});
  const edit={expectedCardId:old.id,historyHead:now.id,workRefs:old.works.map(w=>({id:w.id,workId:w.id,versionId:w.versionId,metadataId:w.metadataId,expectedRevision:w.revision}))};
  return {f,ids,old,now,publish,read,restore,edit};
}
test('private history and guarded restore keep both original links intact',async t=>{
  const {f,read,old,now,restore}=await setup(t);
  assert.deepEqual((await read()).cards.map(c=>c.id),[old.id]);
  assert.deepEqual((await read(OTHER)).cards,[]);
  assert.equal((await restore(now.id,OTHER)).status,404);
  const saved=await restore();
  assert.equal(saved.status,201);
  assert.notEqual(saved.id,old.id);
  assert.equal((await restore()).status,409);
  assert.equal((await f.api('/api/cards/me')).card.signature,'old');
  assert.deepEqual((await read()).cards.map(c=>c.id),[now.id,old.id]);
  for(const c of [old,now])assert.equal((await f.api('/api/cards/'+c.id)).card.signature,c.signature);
});
test('only deliberate historical edits can use a different base, stale saves rejected',async t=>{
  const {f,old,edit,publish}=await setup(t);
  const {historyHead,...plain}=edit;
  assert.equal((await publish(plain)).status,409);
  const res=await publish({...edit,signature:'new'});
  assert.equal(res.status,201);
  assert.equal(res.card.works[0].versionId,old.works[0].versionId);
  assert.equal((await publish(edit)).status,409);
  assert.equal(f.count('ft_cards'),3);
});
test('a historical edit can be saved separately, stale publish keeps draft',async t=>{
  const {f,read,old,edit,ids,publish}=await setup(t);
  const id=randomUUID(),sourceDraft={id,revision:1};
  const save=await f.api('/api/card-drafts',{method:'POST',body:{action:'save',id,revision:0,draft:{ids,signature:'copy',baseId:old.id,fromHistory:true}}});
  assert.equal(save.status,200);
  const drafts=async()=>(await f.api('/api/card-drafts')).drafts;
  assert.equal((await drafts())[0].draft.fromHistory,true);
  await publish();
  assert.equal((await publish({...edit,sourceDraft})).status,409);
  assert.equal((await drafts()).length,1);
  assert.equal((await publish({...edit,sourceDraft,historyHead:(await read()).head})).status,201);
  assert.equal((await drafts()).length,0);
});
test('deleting current does not select an older card or permit stale restore',async t=>{
  const {f,read,now,restore}=await setup(t);
  await f.api('/api/cards/'+now.id+'/delete',{method:'POST'});
  assert.equal((await f.api('/api/cards/me')).status,404);
  assert.equal((await restore()).status,409);
  assert.equal((await restore((await read()).head)).status,201);
});
test('pagination has no gaps and excludes deleted snapshots',async t=>{
  const {f,old,now,publish,read}=await setup(t);
  const ids=[old.id,now.id];
  for(let i=0;i<10;i++)ids.push((await publish()).card.id);
  await f.api('/api/cards/'+now.id+'/delete',{method:'POST'});
  const first=await read();
  assert.equal(first.cards.length,9);
  const second=await f.api('/api/card-history?before='+first.next);
  assert.equal(second.next,null);
  assert.deepEqual([...first.cards,...second.cards].map(c=>c.id),ids.slice(0,-1).reverse().filter(id=>id!==now.id));
});
