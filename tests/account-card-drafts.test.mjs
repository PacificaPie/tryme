import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER} from './helpers/router-fixture.mjs';

const endpoint='/api/card-drafts';
function setup(t){
  const f=fixture(t),work=f.seed(),ids=[work.id];
  const save=(id,revision,signature='draft',owner=OWNER,selection=ids)=>f.api(endpoint,{method:'POST',owner,body:{action:'save',id,revision,draft:{signature,ids:selection}}});
  const list=async(owner=OWNER)=>(await f.api(endpoint,{owner})).drafts;
  const publish=(sourceDraft,key=randomUUID())=>f.api('/api/cards',{method:'POST',key,body:{name:'Creator',template:'city',workIds:ids,...sourceDraft?{sourceDraft}:{}}});
  return {f,save,list,publish,work};
}

test('account drafts are private, independent and revision guarded across clients',async t=>{
  const {f,save,list,work}=setup(t),id=randomUUID();
  assert.equal((await save(id,0)).revision,1);
  assert.equal((await save(id,0)).revision,1);
  assert.deepEqual(await list(OTHER),[]);
  assert.equal((await save(id,0,'foreign',OTHER)).status,422);
  assert.equal((await save(id,1,'two')).revision,2);
  assert.equal((await save(id,1,'stale')).status,409);
  assert.equal((await save(randomUUID(),0,'invalid',OWNER,[work.id,work.id])).status,422);
  const remove=(owner,revision)=>f.api(endpoint,{method:'POST',owner,body:{action:'delete',id,revision}});
  assert.equal((await remove(OTHER,2)).status,409);
  assert.equal((await remove(OWNER,1)).status,409);
  assert.equal((await list())[0].draft.signature,'two');
  assert.equal((await remove(OWNER,2)).status,200);
  assert.equal((await save(id,0)).status,409);
  assert.deepEqual(await list(),[]);
});
test('publishing consumes only the selected revision, not history or other drafts',async t=>{
  const {f,save,list,publish}=setup(t),a=randomUUID(),b=randomUUID();
  const old=await publish();
  assert.equal(old.status,201);
  await save(a,0);await save(b,0);await save(a,1,'changed');
  assert.equal((await publish({id:a,revision:1})).status,409);
  assert.equal(f.count('ft_cards'),1);
  assert.equal((await list()).length,2);
  const key=randomUUID(),ref={id:a,revision:2};
  const next=await publish(ref,key);
  assert.equal(next.status,201);
  assert.equal((await publish(ref,key)).card.id,next.card.id);
  assert.equal((await publish(ref)).status,409);
  assert.equal((await f.api('/api/cards/me')).card.id,next.card.id);
  assert.equal((await f.api('/api/cards/'+old.card.id)).card.id,old.card.id);
  assert.deepEqual((await list()).map(x=>x.id),[b]);
  assert.equal(f.count('ft_cards'),2);
});
test('failed publication preserves the draft, no card is created',async t=>{
  const {f,save,list,publish}=setup(t),id=randomUUID();
  await save(id,0);
  f.faults.beforeCommit=true;
  assert.equal((await publish({id,revision:1})).status,500);
  assert.equal(f.count('ft_cards'),0);
  assert.equal((await list())[0].id,id);
});

test('draft edits from an older device fork without losing the newer revision',async t=>{
  const {f,list,work}=setup(t),id=randomUUID();
  const {saveAccountDraft}=await import('../public/account-drafts.js');
  const api=async(path,options)=>{
    const result=await f.api(path,options);
    if(result.error)throw Object.assign(Error(result.error.message),result.error);
    return result;
  };
  const draft={ids:[work.id],signature:'Start'};
  const ref={id,revision:1};
  await saveAccountDraft(api,{id,revision:0},draft);
  await saveAccountDraft(api,ref,{...draft,signature:'Device A'});
  const copy=await saveAccountDraft(api,ref,{...draft,signature:'Device B'});
  assert.equal(copy.copy,true);
  assert.notEqual(copy.id,id);
  assert.deepEqual((await list()).map(x=>x.draft.signature).sort(),['Device A','Device B']);
});

test('publishing an update draft against a changed head is atomic and keeps the draft',async t=>{
  const {f,work,publish,list}=setup(t);
  const old=await publish(),id=randomUUID();
  const saved=await f.api(endpoint,{method:'POST',body:{action:'save',id,revision:0,draft:{baseId:old.card.id,ids:[work.id]}}});
  assert.equal(saved.revision,1);
  assert.equal((await list())[0].draft.update.works[0].versionId,old.card.works[0].versionId);
  await publish();
  const result=await f.api('/api/cards',{method:'POST',body:{name:'Updated',template:'city',workIds:[work.id],
    workRefs:[{workId:work.id,versionId:old.card.works[0].versionId}],expectedCardId:old.card.id,sourceDraft:{id,revision:1}}});
  assert.equal(result.status,409);
  assert.equal(f.count('ft_cards'),2);
  assert.equal((await list())[0].revision,1);
});

test('added works keep the selected version and metadata across a later upload and draft sync',async t=>{
  const {f,publish,list}=setup(t),base=(await publish()).card;
  const added=(await f.publish({name:'Original',cover:true})).work;
  const {saveAccountDraft}=await import('../public/account-drafts.js');
  const api=(path,options)=>f.api(path,options);
  const draft={ids:[...base.workIds,added.id],update:{baseId:base.id,works:[...base.works,added]}};
  await f.version(added.id);
  const result=await saveAccountDraft(api,{id:randomUUID(),revision:0},draft);
  assert.equal(result.revision,1);
  const pin=(await list())[0].draft.update.works.at(-1);
  for(const key of ['id','name','versionId','metadataId','coverUrl'])assert.equal(pin[key],added[key],key);
  added.versionId=base.works[0].versionId;
  assert.equal((await saveAccountDraft(api,{id:randomUUID(),revision:0},draft)).status,409);
  assert.equal((await list()).length,1);
});
