import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublishDraftController,publishSourceKey,sourceForm} from '../public/publish-draft.js';
const tick=()=>new Promise(r=>setTimeout(r,2));
async function settled(c){await tick();for(let n=0;n<500;n++){if(['ready','failed','expired'].includes(c.state.status))return;await tick();}assert.fail('draft never settled');}
const input=()=>({source:'html',file:new File(['<!doctype html><html><body>Game</body></html>'],'game.html',{type:'text/html'})});
const ready=id=>({id,source:'html',expiresAt:new Date(Date.now()+86400000).toISOString()});
const failure=(code,status=0)=>Object.assign(new Error(code),{code,status});
function controller(t,options){const c=createPublishDraftController({debounceMs:0,...options});t.after(()=>c.dispose());return c;}

test('a healthy 45 second upload is not aborted at the old 40 second deadline',async t=>{
 const durations=[],timers={setTimeout(fn,ms){durations.push(ms);return setTimeout(fn,ms<3600000?ms/1000:ms);},clearTimeout};
 const c=controller(t,{timers,api:async(path,{body,signal})=>{
  await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,45);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});});return ready(body.get('id'));
 }});
 c.sync(input());await settled(c);assert.equal(c.state.status,'ready');assert(!durations.includes(40000));
});

test('refresh verifies an existing draft without reuploading source bytes or restoring legacy capture gates',async t=>{
 const source=input(),id=crypto.randomUUID(),calls=[];
 const c=controller(t,{saved:{key:await publishSourceKey(source),id,coverChoice:'candidate',videoChoice:'candidate',coverCaptureId:'old'},api:async(path,o)=>{
  calls.push({path,method:o.method||'GET'});if(o.method==='POST')throw failure('offline');return ready(id);
 }});
 c.sync(source);await settled(c);assert.equal(c.state.status,'ready');assert.deepEqual(calls,[{path:'/api/publish-drafts/'+id,method:'GET'}]);assert.deepEqual(c.choices(true),{draftId:id,coverChoice:'manual',videoChoice:'skip'});
});

test('lost creation response reconciles the same draft before sending the file again',async t=>{
 let stored,posts=0,gets=0;
 const c=controller(t,{api:async(path,o)=>{
  if(o.method==='POST'){posts++;stored=ready(o.body.get('id'));throw failure('NETWORK');}
  gets++;return stored;
 }});c.sync(input());await settled(c);assert.equal(c.state.status,'ready');assert.equal(posts,1);assert.equal(gets,1);
});

test('a resumed large draft retains its upload reference for the final publication',async t=>{
 const source={source:'html',file:new File([' '.repeat(16*1024*1024+1)],'large.html')},id=crypto.randomUUID(),calls=[];
 const c=controller(t,{saved:{key:await publishSourceKey(source),id},api:async(path,o)=>{calls.push(path);if(o.method==='POST')throw failure('unexpected upload');return {...ready(id),uploadId:id};}});
 c.sync(source);await settled(c);assert.equal(c.state.status,'ready');assert.equal(c.state.uploadId,id);assert.equal(calls.length,1);assert.equal(sourceForm({...source,uploadId:c.state.uploadId}).has('file'),false);
});

test('missing server draft retries creation with the saved ID, but 401 does not retransmit',async t=>{
 const source=input(),id=crypto.randomUUID(),key=await publishSourceKey(source),calls=[];
 let auth=false;
 const c=controller(t,{saved:{key,id},api:async(path,o)=>{
  calls.push(o.method||'GET');if(auth)throw failure('UNAUTHORIZED',401);
  if(!o.method)throw failure('DRAFT_EXPIRED',404);return ready(o.body.get('id'));
 }});c.sync(source);await settled(c);assert.equal(c.state.id,id);assert.deepEqual(calls,['GET','POST']);
 auth=true;c.sync({...source,file:new File([await source.file.arrayBuffer()],'same.html')});await settled(c);
 assert.equal(c.state.errorCode,'AUTH_REQUIRED');assert.equal(c.canPublish,false);assert.deepEqual(calls,['GET','POST','GET']);
 auth=false;c.retry();await settled(c);assert.equal(c.state.id,id);assert.equal(c.canPublish,true);
});

test('changing source while recovery GET is pending aborts it and ignores its late response',async t=>{
 const source=input(),id=crypto.randomUUID();let finish,signal;
 const c=controller(t,{saved:{key:await publishSourceKey(source),id},api:async(path,o)=>{
  if(!o.method){signal=o.signal;return new Promise(resolve=>{finish=()=>resolve(ready(id));});}return ready(o.body.get('id'));
 }});c.sync(source);while(!finish)await tick();c.sync({source:'url',url:'https://example.com/new'});assert.equal(signal.aborted,true);
 await settled(c);const nextId=c.state.id;finish();await tick();assert.equal(c.state.id,nextId);assert.notEqual(nextId,id);assert.equal(c.canPublish,true);
});

test('expired recovered draft needs a new ID, and failed reads never silently create another draft',async t=>{
 const source=input(),id=crypto.randomUUID();let expired=true,posts=0;
 const c=controller(t,{saved:{key:await publishSourceKey(source),id},api:async(path,o)=>{
  if(!o.method)throw failure('DRAFT_EXPIRED',404);posts++;if(expired)throw failure('DRAFT_EXPIRED',404);return ready(o.body.get('id'));
 }});c.sync(source);await settled(c);assert.equal(c.state.status,'expired');expired=false;c.retry();await settled(c);assert.notEqual(c.state.id,id);assert.equal(posts,2);
 const offline=controller(t,{saved:{key:await publishSourceKey(source),id},api:async(path,o)=>{assert.equal(o.method,undefined);throw failure('NETWORK');}});
 offline.sync(source);await settled(offline);assert.equal(offline.state.status,'failed');assert.equal(offline.state.id,id);
});
