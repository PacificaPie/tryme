import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoverSuggestionController} from '../public/publish-cover-ai.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
const picture=new File(['image'],'cover.jpg',{type:'image/jpeg'});
function fixture(options={}){
  const context={key:'html:one',draftId:'draft-one',active:false,reference:'capture-one',choice:'',...options.context};
  const calls=[],files=new Map();let saved=options.saved||{};
  const controller=createCoverSuggestionController({getContext:()=>context,saved,waitMs:10,
    generate:async value=>{calls.push(value);return options.generate?options.generate(value):{file:picture,basis:value.reference?'screenshot':'description'};},
    persist:(value,candidate)=>{saved=structuredClone(value);if(candidate)files.set(candidate.id,candidate.file);},restore:async id=>files.get(id),...options.controller});
  controller.setAvailability(options.available||{enabled:true,remaining:3});
  return {controller,context,calls,files,get saved(){return saved;}};
}
test('no paid call before cover step or when a creator has selected a cover or skipped',async()=>{
  for(const choice of ['', 'manual','candidate','skip']){
    const f=fixture({context:{choice}});await tick();assert.equal(f.calls.length,0);
    if(choice){f.context.active=true;f.controller.sync();await tick();assert.equal(f.calls.length,0);}
    f.controller.dispose();
  }
});
test('an available screenshot is reference, never an implicit selected cover; navigation cannot repeat',async()=>{
  const f=fixture();f.context.active=true;f.controller.sync();f.controller.sync();await tick();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].requestId,'auto:draft-one');assert.equal(f.context.choice,'');assert.equal(f.controller.state.file,picture);
  f.context.active=false;f.controller.sync();f.context.active=true;f.controller.sync();await tick();assert.equal(f.calls.length,1);
  assert.equal(f.controller.accept(),picture);assert.equal(f.controller.accept(),null);f.controller.sync();await tick();assert.equal(f.calls.length,1);
  f.controller.dispose();
});
test('refresh restores a candidate; running, lost and discarded attempts never silently recharge',async()=>{
  const f=fixture({context:{active:true}});await tick();const saved=f.saved;f.controller.dispose();
  const restored=fixture({saved,context:{active:true},controller:{restore:async id=>f.files.get(id)}});await tick();assert.equal(restored.controller.state.file,picture);assert.equal(restored.calls.length,0);restored.controller.discard();restored.controller.sync();await tick();assert.equal(restored.calls.length,0);restored.controller.dispose();
  for(const status of ['running','interrupted','failed','discarded','accepted','ready']){
    const f=fixture({context:{active:true},saved:{'html:one':{status,id:'previous'}}});await tick();assert.equal(f.calls.length,0,status);assert.equal(f.controller.state.busy,false);f.controller.dispose();
  }
});
test('missing or stalled screenshots fall back once after a bounded wait; explicit retries use new IDs',async()=>{
  const f=fixture({context:{active:true,reference:'',capturePending:true}});assert.equal(f.calls.length,0);await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(f.calls.length,1);assert.equal(f.controller.state.record.basis,'description');
  await f.controller.retry();assert.equal(f.calls.length,2);assert.notEqual(f.calls[0].requestId,f.calls[1].requestId);f.controller.dispose();
});
test('failure and quota exhaustion unblock the UI, preserve a previous candidate, and require explicit retry',async()=>{
  for(const code of ['AI_UPSTREAM','AI_LIMIT','AI_TIMEOUT','NETWORK']){
    let fail=false;const f=fixture({context:{active:true},generate:async()=>{if(fail)throw Object.assign(Error(),{code});return {file:picture,basis:'screenshot'};}});await tick();const id=f.controller.state.record.id;fail=true;
    await f.controller.retry();assert.equal(f.controller.state.busy,false);assert.equal(f.controller.state.file,picture);assert.equal(f.saved['html:one'].id,id);
    f.controller.sync();await tick();assert.equal(f.calls.length,2);assert.equal(f.controller.accept(),picture);f.controller.dispose();
  }
});
test('late results cannot belong to a replacement source; a new reference invalidates old suggestions without charging',async()=>{
  let release;const f=fixture({context:{active:true},generate:()=>new Promise(resolve=>{release=resolve;})});await tick();
  f.context.key='';f.controller.sync();release({file:picture,basis:'screenshot'});await tick();assert.equal(f.controller.state.file,null);
  f.context.key='html:one';f.controller.sync();await tick();assert.equal(f.calls.length,1);assert.equal(f.controller.state.record.status,'interrupted');f.controller.dispose();
  const ready=fixture({context:{active:true}});await tick();ready.context.reference='capture-two';ready.controller.sync();await tick();assert.equal(ready.controller.state.file,null);assert.equal(ready.controller.state.record.status,'stale');assert.equal(ready.calls.length,1);ready.controller.dispose();
});
test('selecting an uploaded cover while AI is running preserves the choice; only explicit acceptance can use the result',async()=>{
  let release;const f=fixture({context:{active:true},generate:()=>new Promise(resolve=>{release=resolve;})});await tick();
  f.context.choice='manual';f.controller.sync();release({file:picture,basis:'screenshot'});await tick();assert.equal(f.context.choice,'manual');assert.equal(f.controller.state.file,picture);assert.equal(f.calls.length,1);f.controller.dispose();
});
test('no availability or exhausted quota makes zero automatic calls',async()=>{
  for(const available of [{enabled:false,remaining:3},{enabled:true,remaining:0}]){
    const f=fixture({context:{active:true},available});await tick();await f.controller.retry();assert.equal(f.calls.length,0);assert.equal(f.controller.state.busy,false);f.controller.dispose();
  }
});
test('a manual-only draft never draws by itself but still draws on an explicit click',async()=>{
  const f=fixture({context:{active:true,manualOnly:true}});f.controller.sync();await tick();
  assert.equal(f.calls.length,0);assert.equal(f.controller.state.record,null);
  f.context.active=false;f.controller.sync();f.context.active=true;f.controller.sync();await tick();assert.equal(f.calls.length,0);
  await f.controller.retry();assert.equal(f.calls.length,1);assert.notEqual(f.calls[0].requestId,'auto:draft-one');assert.equal(f.controller.state.file,picture);
  f.controller.dispose();
});
test('a candidate drawn before a draft became manual-only stays; an automatic draft draws once',async()=>{
  const f=fixture({context:{active:true}});await tick();assert.equal(f.calls.length,1);
  f.context.manualOnly=true;f.controller.sync();await tick();assert.equal(f.controller.state.file,picture);assert.equal(f.calls.length,1);
  f.controller.dispose();
  const g=fixture({context:{active:false,manualOnly:true}});g.context.active=true;g.controller.sync();await tick();assert.equal(g.calls.length,0);
  g.context.manualOnly=false;g.controller.sync();await tick();assert.equal(g.calls.length,1);assert.equal(g.calls[0].requestId,'auto:draft-one');
  g.controller.dispose();
});

test('generate is told how the last ready candidate was drawn',async()=>{
  const bases=['screenshot','description'];let fail=false;
  const f=fixture({context:{active:true,manualOnly:true,reference:''},generate:value=>{if(fail)throw Object.assign(new Error('upstream'),{code:'AI_UPSTREAM'});return {file:picture,basis:bases.shift()||'screenshot'};}});
  await f.controller.retry();assert.equal(f.calls[0].previousBasis,'');
  await f.controller.retry();assert.equal(f.calls[1].previousBasis,'screenshot');
  fail=true;await f.controller.retry();assert.equal(f.calls[2].previousBasis,'description');
  await f.controller.retry();assert.equal(f.calls[3].previousBasis,'description','A failed draw does not change the turn');
  f.controller.discard();fail=false;
  await f.controller.retry();assert.equal(f.calls[4].previousBasis,'description','Nor does discarding the picture');
  f.controller.dispose();
  // After a reload the turn comes from the saved record.
  const saved={'html:one':{status:'ready',id:'old',basis:'description',reference:''}};
  const again=fixture({context:{active:true,manualOnly:true,reference:''},saved,controller:{restore:async()=>picture}});await tick();
  assert.equal(again.controller.state.file,picture);
  await again.controller.retry();assert.equal(again.calls[0].previousBasis,'description');
  // A saved picture that could not be restored still counts as drawn that way.
  const lost=fixture({context:{active:true,manualOnly:true,reference:''},saved,controller:{restore:async()=>null}});await tick();
  await lost.controller.retry();assert.equal(lost.calls[0].previousBasis,'description');lost.controller.dispose();
  // An attempt that failed with nothing drawn before it leaves the turn where it was.
  const none=fixture({context:{active:true,manualOnly:true,reference:''},generate:()=>{throw Object.assign(new Error('x'),{code:'AI_CONTEXT_REQUIRED'});}});
  await none.controller.retry();await none.controller.retry();assert.equal(none.calls[1].previousBasis,'');
  again.controller.dispose();none.controller.dispose();
});
