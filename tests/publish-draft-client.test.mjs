import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublishDraftController,publishSourceKey} from '../public/publish-draft.js';
const flush=()=>new Promise(r=>setTimeout(r,2));
async function until(fn){for(let n=0;n<100;n++){if(fn())return;await flush();}assert.fail('draft did not settle');}
const ready=id=>({id,expiresAt:new Date(Date.now()+86400000).toISOString(),cover:{status:'running'},video:{status:'failed'},videoGenerationEnabled:true});
function setup(t,extra={}){
 const calls=[];let saved;const c=createPublishDraftController({debounceMs:0,api:async(path,o)=>{calls.push({path,o});assert.match(path,/^\/api\/publish-drafts(?:\/[^/]+)?$/);return ready(o.method==='POST'?o.body.get('id'):path.split('/').at(-1));},onPersist:value=>saved=value,...extra});t.after(()=>c.dispose());return {c,calls,get saved(){return saved;}};
}
test('every source publishes with optional cover, without capture or media confirmation',async t=>{
 for(const input of [{source:'url',url:'https://example.com'},{source:'html',file:new File(['game'],'game.html')},{source:'github',buildId:'build-1'},{source:'github',file:new File(['github'],'game.html')}]){
  const {c,calls}=setup(t);c.sync(input);await until(()=>c.canPublish);
  assert.deepEqual(c.choices(false),{draftId:c.state.id,coverChoice:'skip',videoChoice:'skip'});
  assert.equal(c.choices(true).coverChoice,'manual');assert.equal(c.choices(false).coverChoice,'skip');
  assert.equal(calls.length,1);assert(!('cover' in c.state));assert(!('video' in c.state));
 }
});
test('old saved candidates, failed captures and missing choices cannot block resumed drafts',async t=>{
 const input={source:'html',file:new File(['same'],'a.html')},key=await publishSourceKey(input);
 const {c}=setup(t,{saved:{key,id:'saved-id',coverChoice:'candidate',videoChoice:'candidate',coverCaptureId:'gone',videoCaptureId:'gone',coverAttempt:{id:'old'}}});
 c.sync(input);await until(()=>c.canPublish);assert.equal(c.state.id,'saved-id');assert.deepEqual(Object.keys(c.state).sort(),['expiresAt','id','key','manualMediaOnly','progress','status']);
 assert.equal(c.choices(false).videoChoice,'skip');
});
test('same bytes reuse a draft, same name/size with changed bytes revoke it',async t=>{
 const {c}=setup(t);c.sync({source:'html',file:new File(['aaaa'],'same.html')});await until(()=>c.canPublish);const id=c.state.id;
 c.sync({source:'html',file:new File(['aaaa'],'same.html')});await until(()=>c.canPublish);assert.equal(c.state.id,id);
 c.sync({source:'html',file:new File(['bbbb'],'same.html')});assert.equal(c.canPublish,false);await until(()=>c.canPublish);assert.notEqual(c.state.id,id);
});
test('lost responses replay a draft ID; failures retry without captures',async t=>{
 const ids=[];let fail=true;const {c}=setup(t,{api:async(path,o)=>{if(o.method==='POST')ids.push(o.body.get('id'));if(fail)throw Error('response lost');return ready(o.method==='POST'?o.body.get('id'):path.split('/').at(-1));}});
 c.sync({source:'html',file:new File(['game'],'a.html')});await until(()=>c.state.status==='failed');fail=false;c.retry();await until(()=>c.canPublish);assert.equal(new Set(ids).size,1);
});
test('source changes and disposal reject late responses, expiry retries with a fresh ID',async t=>{
 let resolve,first=true;const {c}=setup(t,{api:async(path,o)=>{const value=ready(o.body.get('id'));if(first){first=false;return new Promise(r=>resolve=()=>r(value));}return value;}});
 c.sync({source:'url',url:'https://a.com'});await until(()=>resolve);c.sync({source:'url',url:'https://b.com'});await until(()=>c.canPublish);const id=c.state.id;resolve();await flush();assert.equal(c.state.id,id);
 c.sync({source:'html',file:null});await until(()=>c.state.status==='empty');assert.equal(c.canPublish,false);
 const expired=setup(t,{api:async(path,o)=>({...ready(o.body.get('id')),expiresAt:new Date(Date.now()-1000).toISOString()})});expired.c.sync({source:'url',url:'https://expired.com'});await until(()=>expired.c.state.status==='expired');const old=expired.c.state.id;expired.c.retry();assert.notEqual(expired.c.state.id,old);
});

test('capture eligibility comes from the current server draft and clears on source change',async t=>{
 const {c}=setup(t,{api:async(path,o)=>({...ready(o.method==='POST'?o.body.get('id'):path.split('/').at(-1)),manualMediaOnly:o.body?.get('url')==='https://connected.example'})});
 c.sync({source:'url',url:'https://connected.example'});await until(()=>c.canPublish);assert.equal(c.state.manualMediaOnly,true);
 c.sync({source:'url',url:'https://ordinary.example'});assert.equal(c.state.manualMediaOnly,undefined);await until(()=>c.canPublish);assert.equal(c.state.manualMediaOnly,false);
});
