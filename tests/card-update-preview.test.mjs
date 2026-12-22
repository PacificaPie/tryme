import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,handleAPI} from './helpers/router-fixture.mjs';
import {planCardUpdate,renderCardUpdate,updatePreviewWork,editorWorks,switchDraft,sharedIdentityGate} from '../public/card-update-preview.js';
import {renderCardDraftStart} from '../public/card-draft-flow.js';

const initial=n=>{
  const works=Array.from({length:n+1},(_,i)=>({id:'work-demo-'+i,authorId:OWNER,versionId:'v'+i,metadataId:'m'+i,name:'Work '+i}));
  const card={id:randomUUID(),authorId:OWNER,workIds:works.slice(0,n).map(w=>w.id),works:works.slice(0,n),signature:'My line',portraitUrl:'/portrait',template:'city'};
  return {works,owner:OWNER,workId:works[n].id,card,baseId:card.id};
};
function controls(t){
  const node=dataset=>({dataset,focus(){},addEventListener(type,fn){this[type]=fn;}});
  const save=node(),error=node(),edit=node({adjust:'works'}),state=node(),start=node({addSource:'card'});
  const original=globalThis.document;
  globalThis.document={querySelector:q=>({'#confirm-update':save,'#update-state':state,'[data-adjust="works"]':edit,'#update-error':error})[q],
    querySelectorAll:q=>q==='[data-add-source]'?[start]:[]};
  t.after(()=>{globalThis.document=original;});
  return {save,error,edit,state,start};
}
const route=({baseId,workId})=>({params:new URLSearchParams({baseCard:baseId,append:workId})});
const options=f=>({current:()=>true,owner:OWNER,readMine:async()=>f.works,api:async()=>({card:f.card}),confirm:(_,run)=>run(),
  render:()=>true,esc:String,markup:()=>'',mount(){},profile:c=>({signature:c.signature,backStyle:c.backStyle}),saved(){},applySelection(){return true;},refresh(){}});

test('17 + 1: current card goes to the second works page without committing or resetting a competing draft',async t=>{
  const f=initial(17),ui=controls(t),opts=options(f),draft={ids:['other-work'],signature:'Unfinished'},before=structuredClone(f);
  let start,position,html,edit;
  await renderCardDraftStart({params:new URLSearchParams({addWork:f.workId})},{...opts,getDraft:()=>draft,getPreview:()=>({saveKey:'old'}),
    commit:()=>assert.fail('Should not write the draft'),go:()=>assert.fail('Should not open the builder'),previewCurrent:(...ids)=>{start=ids;}});
  ui.start.click();assert.deepEqual(start,[f.baseId,f.workId]);
  await renderCardUpdate(route(f),{...opts,render:value=>{html=value;return true;},mount:(card,v)=>{position=v;assert.equal(card.works.length,18);assert.equal(card.portraitUrl,'/portrait');},adjust:(_,props)=>{edit=props;}});
  assert.doesNotMatch(html,/18\/30|＋ /);assert.equal(position.open,true);assert.equal(position.addedWorkId,f.workId);assert.doesNotMatch(html,/旧链接|资料与形象|data-adjust="profile"/);assert.match(html,/返回名片选择/);assert.doesNotMatch(html,/制作步骤|已有草稿|尚未保存。保存后/);assert.equal(position.page,1);assert.equal(position.focusWorkId,f.workId);
  await ui.edit.click();assert.deepEqual(edit.selected,[...f.card.workIds,f.workId]);
  assert.deepEqual(f,before);assert.deepEqual(draft.ids,['other-work']);
});
test('local adjustments can be cancelled, then applied in place; only confirmation writes pinned versions in preview order',async t=>{
  const f=initial(9),ui=controls(t),old=f.works[0],extra={...old,id:'extra-work',versionId:'extra-v'};
  f.works[0]={...old,versionId:'newer'};
  f.works.push(extra,{...old,id:'archived-work',archivedAt:'yesterday'},{...old,id:'foreign-work',authorId:OTHER});
  let dialog,confirm,view,position,post;
  const r=route(f);r.params.set('from','published');
  await renderCardUpdate(r,{...options(f),
    render:html=>{assert.match(html,/from=published/);return true;},
    adjust:(_,props)=>{dialog=props;},confirm:(_,save)=>{confirm=save;},
    mount:card=>{view=card;},refresh:(updated,v)=>{assert.equal(updated,view);position=v;},
    api:async(_,init)=>{if(init.method)post=init;return {card:f.card};}});
  ui.edit.click();
  assert.equal(dialog.works.length,11);
  dialog.selected.pop(); // cancelling a private selection leaves the preview intact
  assert.equal(view.workIds.length,10);
  ui.edit.click();
  assert.equal(dialog.selected.length,10);
  for(const invalid of [[],[old.id,old.id],['foreign-work'],['archived-work'],['gone']]){
    dialog.apply(invalid);
    assert.equal(view.workIds.length,10);
    assert.ok(ui.error.textContent);
  }
  dialog.apply(f.card.workIds,old.id);
  assert.equal(ui.save.disabled,true);
  assert.equal(ui.state.hidden,false);
  ui.edit.click();
  const ids=[f.workId,...f.card.workIds,extra.id];
  dialog.apply(ids,extra.id);
  assert.equal(ui.save.disabled,false);
  assert.equal(position.page,1);
  assert.equal(position.focusWorkId,extra.id);
  assert.deepEqual(view.works.map(w=>w.id),ids);
  assert.equal(view.works[1].versionId,old.versionId);
  ui.save.click();assert.equal(post,undefined);
  await confirm();
  assert.deepEqual(post.body.workIds,ids);
  assert.equal(post.body.workRefs[1].metadataId,old.metadataId);
  assert.equal(post.body.workRefs[1].versionId,old.versionId);
  assert.equal(post.body.signature,f.card.signature);
  assert.equal(post.body.expectedCardId,f.baseId);
});

test('adjusting after an ambiguous save rechecks the head and uses a fresh key, never allowing 31 works',async t=>{
  const f=initial(29),ui=controls(t),posts=[];
  f.works.push({...f.works[0],id:'one-too-many'});
  let reads=0,dialog,view;
  await renderCardUpdate(route(f),{...options(f),mount:c=>{view=c;},adjust:(_,props)=>{dialog=props;},
    api:async(_,init)=>{
      if(!init.method){reads++;return {card:f.card};}
      posts.push(init);
      throw Error('offline');
    }});
  await ui.save.click();
  ui.edit.click();
  dialog.apply(f.works.map(w=>w.id));
  assert.equal(view.works.length,30);
  assert.ok(ui.error.textContent);
  dialog.apply(dialog.selected.reverse(),f.workId);
  await ui.save.click();
  assert.equal(reads,3);
  assert.equal(posts.length,2);
  assert.notEqual(posts[0].headers['Idempotency-Key'],posts[1].headers['Idempotency-Key']);
  assert.deepEqual(posts[1].body.workIds,[...posts[0].body.workIds].reverse());
});

test('returning from a preview work keeps adjusted order, validates ownership and does not silently repin the new work',async t=>{
  const f=initial(2),ui=controls(t),resume=planCardUpdate(f).draft;
  resume.ids=[f.workId,f.card.workIds[0]];
  f.works[2]={...f.works[2],versionId:'later'};
  let view,dialog,pins;
  await renderCardUpdate(route(f),{...options(f),resume,mount:c=>{view=c;},adjust:(_,props)=>{dialog=props;},
    applySelection:(_,ids,selectedPins)=>{pins=selectedPins;return true;}});
  assert.deepEqual(view.workIds,resume.ids);
  assert.equal(view.works[0].versionId,'v2');
  assert.equal(ui.save.disabled,false);
  ui.edit.click();
  dialog.apply([...resume.ids].reverse(),f.workId);
  assert.equal(pins.find(w=>w.id===f.workId).versionId,'v2');
  f.works[0].authorId=OTHER;
  await renderCardUpdate(route(f),{...options(f),resume,mount:()=>assert.fail('foreign selection')});
});

test('blocks duplicate, full, stale, foreign, unavailable and incomplete selections',()=>{
  const f=initial(2);
  for(const data of [initial(30),{...f,workId:f.works[0].id},{...f,baseId:randomUUID()},{...f,owner:OTHER},{...f,works:f.works.slice(1)}])assert(planCardUpdate(data).error);
  f.card.works[0].versionId=null;assert(planCardUpdate(f).error);
  assert.equal(planCardUpdate(initial(29)).preview.works.length,30);
});
test('database: only Save creates a new current card. Old link and pinned v1 survive a newer work version',async t=>{
  const f=fixture(t),ui=controls(t);
  await f.api('/api/me/profile',{method:'POST',body:{name:'B',bio:'Bio',avatarPreset:'sun'}});
  const old=(await f.publish({cover:true})).work;
  const first=(await f.api('/api/cards',{method:'POST',key:randomUUID(),body:{workIds:[old.id],name:'B',bio:'Bio',signature:'Keep',template:'city'}})).card;
  await f.version(old.id);
  const updated=(await f.get(old.id)).work,added=(await f.publish({name:'Next',bytes:'<html>Next</html>'})).work;
  const input={works:[updated,added],workId:added.id,baseId:first.id};
  const calls=[];let created;
  await renderCardUpdate(route(input),{...options(input),api:async(path,init)=>{
    if(!init.method)return f.api(path);
    calls.push(init);
    const result=await f.api(path,{method:'POST',body:init.body,key:init.headers['Idempotency-Key']});
    assert.equal(result.status,201,JSON.stringify(result));return result;
  },saved:c=>{created=c;}});
  assert.equal(f.count('ft_cards'),1,ui.error.textContent);
  await Promise.all([ui.save.click(),ui.save.click()]);
  assert.equal(calls.length,1);assert(created,ui.error.textContent);assert.notEqual(first.id,created.id);
  assert.equal(created.signature,'Keep');assert.equal(created.works[0].versionId,old.versionId);assert.notEqual(old.versionId,updated.versionId);
  assert.deepEqual(created.workIds,[old.id,added.id]);assert.equal((await f.api('/api/cards/me')).card.id,created.id);
  const previous=(await (await handleAPI(new Request('https://site.test/api/public/cards/'+first.id))).json()).card;
  assert.deepEqual(previous.works.map(w=>w.id),[old.id]);assert.equal(f.count('ft_cards'),2);
});
test('stale owner or changed current card blocks writes, failed retries keep the same key',async t=>{
  const f=initial(1),ui=controls(t);let active=true,latest=f.card;const keys=[];
  await renderCardUpdate(route(f),{...options(f),current:()=>active,api:async(_,init)=>{
    if(!init.method)return {card:latest};keys.push(init.headers['Idempotency-Key']);throw Error('offline');
  }});
  active=false;await ui.save.click();active=true;latest={...f.card,id:randomUUID()};await ui.save.click();
  assert.equal(keys.length,0);assert.match(ui.error.textContent,/已变化/);
  latest=f.card;await ui.save.click();await ui.save.click();assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
});

test('opening a work uses the update preview, including after refresh, never another account’s draft',async()=>{
  const f=initial(2),from='/cards/me/preview?'+route(f).params.toString();
  f.card.works=structuredClone(f.card.works);
  f.works[0].versionId='newer';
  const snapshot={from,card:planCardUpdate(f).preview},opts=options(f);
  const oldId=f.card.works[0].id;
  assert.equal((await updatePreviewWork(from,oldId,{...opts,snapshot})).versionId,'v0');
  assert.equal((await updatePreviewWork(from,f.workId,opts)).id,f.workId);
  assert.equal((await updatePreviewWork(from,oldId,opts)).versionId,'v0');
  assert.equal(await updatePreviewWork(from,oldId,{...opts,snapshot,owner:OTHER}),undefined);
  assert.equal(await updatePreviewWork(from,oldId,{...opts,api:async()=>({card:null})}),undefined);
});

import {previewReferences} from '../public/versioning-state.js';
import {planCardEdit} from '../public/card-edit-draft.js';
import {withCardIdentity} from '../public/card-identity.js';

async function scenario(t){
  const f=fixture(t);
  await f.api('/api/me/profile',{method:'POST',body:{name:'Author',bio:'Live',avatarPreset:'sun'}});
  const first=(await f.publish({cover:true})).work;
  const card=(await f.api('/api/cards',{method:'POST',body:{workIds:[first.id],name:'Author',template:'city',signature:'Original'}})).card;
  const newWork=(await f.publish({name:'New',bytes:'<html>Next</html>'})).work;
  await f.version(first.id);
  const active=[(await f.get(first.id)).work,newWork];
  const {preview,draft}=planCardUpdate({card,baseId:card.id,workId:newWork.id,works:active,owner:OWNER});
  const body={expectedCardId:card.id,name:'Stale',bio:'Do not overwrite',template:'city',workIds:preview.workIds,workRefs:previewReferences(preview)};
  const save=(data=body,key=randomUUID())=>f.api('/api/cards',{method:'POST',body:data,key});
  return {f,card,active,preview,draft,body,save};
}

test('secondary edit, reorder, resume and save keep pinned versions, metadata and shared identity',async t=>{
  const {f,card,active,preview,draft,body,save}=await scenario(t);
  const old=card.works[0],newWork=active[1];
  assert.notEqual(active[0].versionId,old.versionId);
  draft.ids.shift();draft.ids.push(old.id);
  const resumed=planCardEdit({card,works:active,ownerId:OWNER,draft,preview}).draft;
  const candidates=editorWorks(JSON.parse(JSON.stringify(resumed)),active,OWNER);
  assert.deepEqual(candidates[0],old);
  assert.equal(editorWorks(resumed,[newWork],OWNER),null);
  const selected=resumed.ids.map(id=>candidates.find(w=>w.id===id));
  const profile=await f.api('/api/me/profile',{method:'POST',body:{name:'After',bio:'Shared',avatarPreset:'moon'}});
  const view=withCardIdentity({...preview,workIds:resumed.ids,works:selected},profile.user);
  const result=await save({...body,workIds:view.workIds,workRefs:previewReferences(view),signature:'Edited'});
  assert.equal(result.status,201);assert.equal(result.card.name,'After');assert.equal(result.card.bio,'Shared');
  assert.equal(result.card.works[1].versionId,old.versionId);
  assert.equal(result.card.works[1].metadataId,old.metadataId);
  assert.equal(result.card.works[1].coverUrl,old.coverUrl);
  const original=(await (await handleAPI(new Request('https://site.test/api/public/cards/'+card.id))).json()).card;
  assert.equal(original.name,'After');assert.equal(original.signature,'Original');
  assert.deepEqual(original.works.map(w=>w.versionId),[old.versionId]);
  assert.equal(result.card.signature,'Edited');
});

test('two tabs with the same base yield one new card and one conflict; retry replays the winner',async t=>{
  const {f,card,body,save}=await scenario(t);
  const requests=['A','B'].map(signature=>({data:{...body,signature},key:randomUUID()}));
  const results=await Promise.all(requests.map(({data,key})=>save(data,key)));
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  assert.equal(results.find(r=>r.status===409).error.code,'CARD_CHANGED');
  const i=results.findIndex(r=>r.status===201),winner=results[i].card;
  const replay=await save(requests[i].data,requests[i].key);
  assert.equal(replay.card.id,winner.id);
  assert.equal((await f.api('/api/cards/me')).card.id,winner.id);
  assert.equal((await f.api('/api/cards/'+card.id)).card.signature,'Original');
  assert.equal((await save({...requests[i].data,expectedCardId:winner.id},requests[i].key)).status,409);
  assert.equal(f.count('ft_cards'),2);
});

test('server refuses silently upgraded original works, missing refs, deleted and foreign bases',async t=>{
  const {f,card,body,save,active}=await scenario(t);
  const wrong=structuredClone(body);wrong.workRefs[0].versionId=active[0].versionId;
  assert.equal((await save(wrong)).error.code,'WORK_CONFLICT');
  assert.equal((await save({...body,workRefs:undefined})).status,422);
  const other=(await f.publish({owner:OTHER,name:'Other',bytes:'<html>Other</html>'})).work;
  const otherCard=(await f.api('/api/cards',{method:'POST',owner:OTHER,body:{name:'Other',template:'city',workIds:[other.id]}})).card;
  assert.equal((await save({...body,expectedCardId:otherCard.id})).status,409);
  await f.api('/api/cards/'+card.id+'/delete',{method:'POST'});
  assert.equal((await save()).status,409);assert.equal(f.count('ft_cards'),2);
});

test('switch and restore roll back both storage entries after quota failure',()=>{
  const keys={card:'card',preview:'preview'},values=new Map([['card','prior'],['preview','prior-preview']]);
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>{if(key==='card')throw Error('quota');values.set(key,value);}};
  assert.equal(switchDraft(storage,keys,{ids:['next']},null),false);
  assert.deepEqual([...values.values()],['prior','prior-preview']);
  storage.setItem=(k,v)=>values.set(k,v);
  assert(switchDraft(storage,keys,{signature:'restored'},{saveKey:'original'}));
  assert.equal(JSON.parse(values.get('card')).signature,'restored');assert.equal(JSON.parse(values.get('preview')).saveKey,'original');
});

test('shared profile and portrait controls require explicit opt-in, signature remains local',()=>{
  const consent={checked:false,addEventListener(_,cb){this.toggle=cb;}},portrait={},edit={};
  sharedIdentityGate({querySelector:()=>consent,querySelectorAll:q=>{
    assert.equal(q,'.card-face-portrait,[data-edit-profile]');return [portrait,edit];
  }});
  assert(avatarLocked());
  consent.checked=true;consent.toggle();assert(!portrait.inert&&!edit.inert);
  consent.checked=false;consent.toggle();assert(avatarLocked());
  function avatarLocked(){return portrait.inert&&edit.inert;}
});
