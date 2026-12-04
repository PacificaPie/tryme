import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {fixture,OWNER,OTHER,html,gameResponse,handleAPI} from './helpers/router-fixture.mjs';
import {gameDocument} from '../lib/funtrack/rules.mjs';
import {normalizeSave,inlineSaveLiteral,SAVE_MAX_BYTES,SAVE_MAX_KEYS,SAVE_MAX_KEY_LENGTH} from '../public/game-save-rules.js';
import {createSaveSync} from '../public/game-saves.js';

// ---------------------------------------------------------------- rules

test('a save is a bounded flat map of strings; anything else is refused with a reason',()=>{
  const ok=normalizeSave({level:'3',name:'雨'});
  assert.equal(ok.ok,true);assert.equal(ok.json,'{"level":"3","name":"雨"}');assert.equal(ok.bytes,Buffer.byteLength(ok.json));assert.equal(ok.empty,false);
  assert.equal(normalizeSave({}).empty,true);assert.equal(normalizeSave({'':'empty key is a key'}).ok,true);
  for(const value of [null,undefined,'text',7,[],['a']])assert.deepEqual(normalizeSave(value),{ok:false,reason:'shape'});
  for(const value of [{a:1},{a:null},{a:{b:'c'}},{a:['x']},{a:true}])assert.equal(normalizeSave(value).reason,'value',JSON.stringify(value));
  assert.equal(normalizeSave({['k'.repeat(SAVE_MAX_KEY_LENGTH)]:'v'}).ok,true);assert.equal(normalizeSave({['k'.repeat(SAVE_MAX_KEY_LENGTH+1)]:'v'}).reason,'key');
  const many=count=>Object.fromEntries(Array.from({length:count},(_,index)=>['k'+index,'v']));
  assert.equal(normalizeSave(many(SAVE_MAX_KEYS)).ok,true);assert.equal(normalizeSave(many(SAVE_MAX_KEYS+1)).reason,'keys');
  // The limit is on bytes, not characters: 中 is three bytes.
  const overhead=Buffer.byteLength('{"a":""}');
  assert.equal(normalizeSave({a:'x'.repeat(SAVE_MAX_BYTES-overhead)}).ok,true);assert.equal(normalizeSave({a:'x'.repeat(SAVE_MAX_BYTES-overhead+1)}).reason,'size');
  assert.equal(normalizeSave({a:'中'.repeat(Math.ceil(SAVE_MAX_BYTES/3))}).reason,'size');
  // "__proto__" is an ordinary key and never reaches a prototype.
  const hostile=normalizeSave(JSON.parse('{"__proto__":"polluted","constructor":"c"}'));
  assert.equal(hostile.ok,true);assert.equal(hostile.json,'{"__proto__":"polluted","constructor":"c"}');assert.equal(Object.getPrototypeOf(hostile.data),null);assert.equal({}.polluted,undefined);
});

test('a save written into the game document cannot end or comment out its script',()=>{
  assert.equal(inlineSaveLiteral(null),'null');assert.equal(inlineSaveLiteral({}),'null');assert.equal(inlineSaveLiteral({a:1}),'null','An invalid stored save is not served');
  const literal=inlineSaveLiteral({note:'</script><script>alert(1)</script><!-- & \u2028\u2029'});
  for(const forbidden of ['<','>','&','\u2028','\u2029'])assert(!literal.includes(forbidden),JSON.stringify(forbidden));
  assert.deepEqual({...vm.runInNewContext('('+literal+')')},{note:'</script><script>alert(1)</script><!-- & \u2028\u2029'});
});

// ---------------------------------------------------------------- inside the sandboxed frame

function frame(save,{bridge='frame-bridge'}={}){
  const messages=[],timers=new Map(),listeners=new Map(),windowListeners=new Map();let next=0;
  const doc=gameDocument('<html><body>game</body></html>','https://funtrack.example',save),script=doc.match(/<script>([\s\S]*?)<\/script>/)[1];
  const context={location:{hash:'#bridge='+bridge},URLSearchParams,parent:{postMessage:(message,origin)=>messages.push({message,origin})},
    window:{addEventListener:(type,handler)=>windowListeners.set(type,handler)},
    document:{readyState:'complete',visibilityState:'visible',addEventListener:(type,handler)=>listeners.set(type,handler)},
    setTimeout:(callback,delay)=>{const id=++next;timers.set(id,{callback,delay});return id;},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(script,context);
  const run=()=>{for(const [id,timer] of [...timers]){timers.delete(id);timer.callback();}};
  const saves=()=>messages.filter(entry=>entry.message.type==='save').map(entry=>JSON.parse(JSON.stringify(entry.message.save)));
  return {doc,script,context,messages,timers,listeners,windowListeners,run,saves,local:context.window.localStorage,session:context.window.sessionStorage,sdk:context.window.funtrack};
}

test('the game finds a working localStorage that already holds the player’s save',()=>{
  const f=frame({level:'3',name:'雨'}),local=f.local;
  assert.equal(local.getItem('level'),'3');assert.equal(local.level,'3');assert.equal(local['name'],'雨');
  assert.equal(local.getItem('missing'),null);assert.equal(local.missing,undefined);
  assert.equal(local.length,2);assert.equal(local.key(0),'level');assert.equal(local.key(1),'name');assert.equal(local.key(2),null);assert.equal(local.key(-1),null);
  assert('level' in local);assert(!('missing' in local));assert.deepEqual(Object.keys(local),['level','name']);assert.equal(JSON.stringify(local),'{"level":"3","name":"雨"}');
  assert.equal(f.saves().length,0,'Reading reports nothing');assert.equal(f.timers.size,0);
  assert.equal(f.messages[0].message.type,'ready');assert.equal(f.messages[0].origin,'https://funtrack.example');
  const empty=frame(null);assert.equal(empty.local.length,0);assert.equal(empty.local.getItem('level'),null);assert.match(empty.script,/kept=null,/);
});

test('every way of writing behaves like localStorage, and each change is reported once, as the whole save',()=>{
  const f=frame({level:'1'}),local=f.local;
  local.setItem('level','2');local.score=40;local['name']='雨';local.setItem('count',7);local.setItem('flag',true);
  assert.equal(local.level,'2');assert.equal(local.getItem('score'),'40');assert.equal(local.count,'7');assert.equal(local.flag,'true','Values are stored as strings');
  assert.equal(f.timers.size,1,'A burst of writes waits for one report');assert.equal([...f.timers.values()][0].delay,0);assert.equal(f.saves().length,0);
  f.run();assert.deepEqual(f.saves(),[{data:{level:'2',score:'40',name:'雨',count:'7',flag:'true'}}]);
  const report=f.messages.at(-1);assert.equal(report.origin,'https://funtrack.example');assert.deepEqual(Object.keys(report.message).sort(),['bridge','channel','save','type','version']);
  // Writing what is already there is not a change: a game that saves every frame stays silent.
  local.setItem('level','2');local.score='40';assert.equal(f.timers.size,0);
  delete local.score;local.removeItem('flag');local.removeItem('never-there');f.run();
  assert.deepEqual(f.saves().at(-1),{data:{level:'2',name:'雨',count:'7'}});assert.equal(f.saves().length,2);
  local.clear();f.run();assert.deepEqual(f.saves().at(-1),{data:{}});assert.equal(local.length,0);local.clear();assert.equal(f.timers.size,0);
  // Built-in names stay methods even if a game stores a key with the same name.
  local.setItem('getItem','x');local.length='9';assert.equal(typeof local.getItem,'function');assert.equal(local.getItem('getItem'),'x');assert.equal(local.length,2);
  local.setItem('__proto__','p');assert.equal(local.getItem('__proto__'),'p');assert.equal(typeof local.setItem,'function');
  f.run();const reported=f.messages.at(-1).message.save.data;assert.equal(Object.getOwnPropertyDescriptor(reported,'__proto__')?.value,'p','A key named __proto__ is reported like any other');
});

test('sessionStorage works in memory and is never reported; funtrack.save and load keep one JSON value in the same save',()=>{
  const f=frame({'funtrack:state':'{"level":4}'});
  f.session.setItem('tab','1');f.session.draft='x';assert.equal(f.session.getItem('tab'),'1');assert.equal(f.session.length,2);assert.equal(f.timers.size,0);assert.equal(f.local.getItem('tab'),null);
  assert.deepEqual(JSON.parse(JSON.stringify(f.sdk.load())),{level:4});
  assert.equal(f.sdk.save({level:5,items:['key']}),true);f.run();assert.deepEqual(f.saves().at(-1),{data:{'funtrack:state':'{"level":5,"items":["key"]}'}});
  assert.equal(f.sdk.save(undefined),false);const loop={};loop.self=loop;assert.equal(f.sdk.save(loop),false);
  assert.equal(frame(null).sdk.load(),null);assert.equal(frame({'funtrack:state':'not json'}).sdk.load(),null);
  assert.equal(typeof f.sdk.complete,'function');assert(Object.isFrozen(f.sdk));
});

test('an oversized save is announced instead of sent, and hiding the page reports at once',()=>{
  const f=frame(null);f.local.setItem('world','x'.repeat(SAVE_MAX_BYTES+500));f.run();
  assert.deepEqual(f.saves(),[{tooLarge:true}]);assert.equal(f.local.getItem('world').length,SAVE_MAX_BYTES+500,'The game keeps working with what it stored');
  f.local.removeItem('world');f.local.setItem('level','2');
  assert.equal(f.timers.size,1);f.windowListeners.get('pagehide')();assert.equal(f.timers.size,0);assert.deepEqual(f.saves().at(-1),{data:{level:'2'}});
  f.local.setItem('level','3');f.context.document.visibilityState='hidden';f.listeners.get('visibilitychange')();assert.deepEqual(f.saves().at(-1),{data:{level:'3'}});
  const count=f.saves().length;f.windowListeners.get('pagehide')();assert.equal(f.saves().length,count,'Nothing new, nothing sent');
});

test('the injected script stays inside its limits: no bridge, no report; hostile saves stay data',()=>{
  const silent=frame({level:'1'},{bridge:''});silent.local.setItem('level','2');silent.run();assert.equal(silent.messages.length,0);
  const hostile=frame({'</script><script>window.escaped=1</script>':'</script><!--'});
  assert.equal((hostile.doc.match(/<script>/g)||[]).length,1,'The save cannot open a second script');assert.equal(hostile.context.escaped,undefined);
  assert.equal(hostile.local.getItem('</script><script>window.escaped=1</script>'),'</script><!--');
  assert(!frame(null).doc.includes('token'));assert(!frame(null).doc.includes('oai-authenticated'));
});

// ---------------------------------------------------------------- server

const savePath=id=>'/api/works/'+id+'/save';
const kept=async(f,versionId,owner=OWNER)=>{
  const response=await gameResponse(f.request('/game/'+versionId,{owner}),versionId);assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const text=await response.text();return vm.runInNewContext('('+text.match(/,kept=(null|\{.*?\}),cap=\d+,/)[1]+')');
};

test('a save belongs to one player and one work, and comes back inside that player’s game document',async t=>{
  const f=fixture(t),{work}=await f.publish({category:'game'}),{work:second}=await f.publish({bytes:html('second'),name:'Second'});
  assert.deepEqual(await f.api(savePath(work.id)),{status:200,save:null});assert.equal(await kept(f,work.versionId),null);
  const written=await f.api(savePath(work.id),{method:'POST',body:{data:{level:'3',name:'雨'}}});
  assert.equal(written.status,200);assert.deepEqual(written.save.data,{level:'3',name:'雨'});assert.equal(written.save.revision,1);assert.equal(written.save.bytes,Buffer.byteLength('{"level":"3","name":"雨"}'));
  assert.deepEqual((await f.api(savePath(work.id))).save.data,{level:'3',name:'雨'});
  assert.deepEqual({...await kept(f,work.versionId)},{level:'3',name:'雨'});
  // Another player, and the same player in another work, see nothing of it.
  assert.equal((await f.api(savePath(work.id),{owner:OTHER})).save,null);assert.equal(await kept(f,work.versionId,OTHER),null);
  assert.equal((await f.api(savePath(second.id))).save,null);assert.equal(await kept(f,second.versionId),null);
  await f.api(savePath(work.id),{method:'POST',owner:OTHER,body:{data:{level:'9'}}});
  assert.deepEqual((await f.api(savePath(work.id))).save.data,{level:'3',name:'雨'});assert.deepEqual({...await kept(f,work.versionId,OTHER)},{level:'9'});
  // The whole save is replaced, and the revision counts writes.
  const replaced=await f.api(savePath(work.id),{method:'POST',body:{data:{level:'4'}}});assert.deepEqual(replaced.save.data,{level:'4'});assert.equal(replaced.save.revision,2);
  assert.equal(f.count('ft_work_saves'),2);
});

test('saving is not playing: no session, no event, and a new version still finds the save',async t=>{
  const f=fixture(t),{work}=await f.publish({category:'game'});
  for(const level of ['1','2','3'])await f.api(savePath(work.id),{method:'POST',body:{data:{level}}});await f.api(savePath(work.id));await kept(f,work.versionId);
  assert.equal(f.count('ft_play_sessions'),0);assert.equal(f.count('ft_events'),0);
  const updated=await f.version(work.id);assert.equal(updated.status,201,JSON.stringify(updated));assert.notEqual(updated.version.id,work.versionId);
  assert.deepEqual({...await kept(f,updated.version.id)},{level:'3'});assert.deepEqual({...await kept(f,work.versionId)},{level:'3'},'An older version reads the same save');
});

test('reset and an emptied storage both remove the save',async t=>{
  const f=fixture(t),{work}=await f.publish();
  await f.api(savePath(work.id),{method:'POST',body:{data:{level:'3'}}});
  assert.deepEqual(await f.api(savePath(work.id),{method:'POST',body:{reset:true}}),{status:200,save:null});assert.equal(f.count('ft_work_saves'),0);assert.equal(await kept(f,work.versionId),null);
  assert.deepEqual(await f.api(savePath(work.id),{method:'POST',body:{reset:true}}),{status:200,save:null},'Resetting twice is harmless');
  await f.api(savePath(work.id),{method:'POST',body:{data:{level:'3'}}});
  assert.deepEqual(await f.api(savePath(work.id),{method:'POST',body:{data:{}}}),{status:200,save:null});assert.equal(f.count('ft_work_saves'),0);
});

test('invalid, oversized and misplaced saves are refused without changing what is stored',async t=>{
  const f=fixture(t),{work}=await f.publish(),{work:external}=await f.publish({source:'url',url:'https://example.com/site'});
  await f.api(savePath(work.id),{method:'POST',body:{data:{level:'3'}}});
  for(const body of [{},{data:null},{data:'text'},{data:[]},{data:{level:3}},{data:{nested:{a:'b'}}},{reset:'yes'}]){const result=await f.api(savePath(work.id),{method:'POST',body});assert.equal(result.status,422,JSON.stringify(body));assert.equal(result.error.code,'INVALID_SAVE');}
  const large=await f.api(savePath(work.id),{method:'POST',body:{data:{world:'x'.repeat(SAVE_MAX_BYTES)}}});assert.equal(large.status,413);assert.equal(large.error.code,'SAVE_TOO_LARGE');
  const huge=await f.api(savePath(work.id),{method:'POST',body:{data:{world:'x'.repeat(70000)}}});assert.equal(huge.status,413);assert.equal(huge.error.code,'SAVE_TOO_LARGE');
  assert.deepEqual((await f.api(savePath(work.id))).save.data,{level:'3'});
  for(const method of ['GET','POST']){const result=await f.api(savePath(external.id),{method,body:{data:{a:'b'}}});assert.equal(result.status,422);assert.equal(result.error.code,'NOT_HOSTED_GAME');}
  assert.equal((await f.api(savePath('missing-work'))).status,404);assert.equal((await f.api(savePath(work.id),{method:'PATCH',body:{data:{a:'b'}}})).status,405);
  // Signed-out and cross-site requests never reach the save.
  assert.equal((await handleAPI(new Request('https://site.test'+savePath(work.id)))).status,401);
  const forged=await f.api(savePath(work.id),{method:'POST',body:{reset:true},extraHeaders:{Origin:'https://elsewhere.test'}});assert.equal(forged.status,403);assert.equal(forged.error.code,'CSRF_REJECTED');
  assert.deepEqual((await f.api(savePath(work.id))).save.data,{level:'3'});
});

test('failed or invalid save reads refuse to start a fresh game over existing progress',async t=>{
  const f=fixture(t),{work}=await f.publish();
  await f.api(savePath(work.id),{method:'POST',body:{data:{level:'3'}}});
  for(const json of ['{not json','[1,2]']){
    f.database.prepare('UPDATE ft_work_saves SET data_json=?').run(json);
    assert.equal((await gameResponse(f.request('/game/'+work.versionId),work.versionId)).status,503);
  }
  f.database.exec('DROP TABLE ft_work_saves');
  assert.equal((await gameResponse(f.request('/game/'+work.versionId),work.versionId)).status,503);
});

// ---------------------------------------------------------------- the page between frame and server

function sync(reply=async()=>({})){
  let now=0,next=0;const timers=new Map(),calls=[],states=[];
  const api=(path,options)=>{const call={path,options,body:options.body};calls.push(call);return reply(call,calls.length);};
  const saves=createSaveSync({api,workId:'work/1',interval:2500,setTimer:(callback,delay)=>{const id=++next;timers.set(id,{callback,at:now+delay});return id;},clearTimer:id=>timers.delete(id),onState:state=>states.push(state)});
  const tick=async ms=>{now+=ms;for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.callback();}for(let i=0;i<6;i++)await Promise.resolve();};
  return {saves,calls,states,timers,tick};
}

test('the page writes rarely: one request for a burst, none for unchanged data, and the address is fixed by the opened work',async()=>{
  const f=sync();
  for(const level of ['1','2','3'])f.saves.receive({data:{level}});
  assert.equal(f.calls.length,0);assert.equal(f.timers.size,1);await f.tick(2499);assert.equal(f.calls.length,0);await f.tick(1);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/works/work%2F1/save');assert.equal(f.calls[0].options.method,'POST');assert.deepEqual({...f.calls[0].body.data},{level:'3'});assert.equal(f.calls[0].options.keepalive,true);
  assert.deepEqual(f.states,['saved']);assert.equal(f.saves.state,'saved');
  f.saves.receive({data:{level:'3'}});assert.equal(f.timers.size,0,'Identical to what the server has');await f.tick(5000);assert.equal(f.calls.length,1);
  f.saves.receive({data:{level:'4'}});f.saves.receive({data:{level:'3'}});await f.tick(5000);assert.equal(f.calls.length,1,'Changed and changed back');
  // Whatever the frame sends, it cannot choose another work, and malformed reports are dropped.
  for(const bad of [null,'text',{},{data:null},{data:{level:3}},{data:[]},{workId:'other',path:'/api/works/other/save',data:{level:{}}}])f.saves.receive(bad);
  assert.equal(f.timers.size,0);assert.equal(f.calls.length,1);
});

test('what the server already has is not written again; large saves skip keepalive; an emptied storage returns to idle',async()=>{
  const f=sync();f.saves.prime({level:'3'});f.saves.receive({data:{level:'3'}});await f.tick(5000);assert.equal(f.calls.length,0);
  f.saves.receive({data:{world:'x'.repeat(40000)}});await f.tick(2500);assert.equal(f.calls.length,1);assert.equal(f.calls[0].options.keepalive,false);
  f.saves.receive({data:{}});await f.tick(2500);assert.deepEqual({...f.calls[1].body.data},{});assert.deepEqual(f.states,['saved','idle']);
});

test('a failed write is retried with the newest data; a save that is too large is said once and not retried',async()=>{
  let fail=2;const f=sync(async()=>{if(fail-->0){const error=new Error('offline');error.code='NETWORK';throw error;}return {};});
  f.saves.receive({data:{level:'1'}});await f.tick(2500);assert.equal(f.calls.length,1);assert.deepEqual(f.states,['failed']);
  f.saves.receive({data:{level:'2'}});await f.tick(5000);assert.equal(f.calls.length,2);assert.deepEqual({...f.calls[1].body.data},{level:'2'},'The retry carries the newest save');
  await f.tick(7500);assert.equal(f.calls.length,3);assert.deepEqual(f.states,['failed','saved']);await f.tick(60000);assert.equal(f.calls.length,3);
  const large=sync(async()=>{const error=new Error('too large');error.code='SAVE_TOO_LARGE';throw error;});
  large.saves.receive({data:{level:'1'}});await large.tick(2500);assert.deepEqual(large.states,['too-large']);await large.tick(60000);assert.equal(large.calls.length,1);
  const announced=sync();announced.saves.receive({data:{level:'1'}});announced.saves.receive({tooLarge:true});assert.deepEqual(announced.states,['too-large']);await announced.tick(60000);assert.equal(announced.calls.length,0);
  const exact=sync();exact.saves.receive({data:{world:'中'.repeat(SAVE_MAX_BYTES)}});assert.deepEqual(exact.states,['too-large'],'The page checks bytes before sending');
  const crowded=sync();crowded.saves.receive({data:Object.fromEntries(Array.from({length:SAVE_MAX_KEYS+1},(_,index)=>['k'+index,'v']))});assert.deepEqual(crowded.states,['too-large'],'Too many keys is said as well, not silently dropped');await crowded.tick(60000);assert.equal(crowded.calls.length,0);
});

test('closing writes what is still waiting, once; resetting discards it, removes the save and accepts nothing more',async()=>{
  const f=sync();f.saves.receive({data:{level:'5'}});await f.saves.close();
  assert.equal(f.calls.length,1);assert.deepEqual({...f.calls[0].body.data},{level:'5'});assert.equal(f.timers.size,0);
  f.saves.receive({data:{level:'6'}});await f.saves.close();await f.tick(60000);assert.equal(f.calls.length,1,'A closed work is not listened to');
  const quiet=sync();await quiet.saves.close();assert.equal(quiet.calls.length,0);
  let release;const slow=sync((call,count)=>count===1?new Promise(resolve=>{release=resolve;}):Promise.resolve({}));
  slow.saves.receive({data:{level:'1'}});await slow.tick(2500);assert.equal(slow.calls.length,1);
  slow.saves.receive({data:{level:'2'}});const resetting=slow.saves.reset();slow.saves.receive({data:{level:'3'}});release({});await resetting;await slow.tick(60000);
  assert.equal(slow.calls.length,2);assert.deepEqual(slow.calls[1].body,{reset:true},'The reset is the last word');assert.equal(slow.saves.state,'idle');
  await slow.saves.close();assert.equal(slow.calls.length,2);
});

test('a reset that fails leaves the work being listened to, so later progress is still kept',async()=>{
  let failReset=true;const f=sync(async call=>{if(call.body.reset&&failReset){const error=new Error('offline');error.code='NETWORK';throw error;}return {};});
  f.saves.receive({data:{level:'2'}});await f.tick(2500);assert.equal(f.calls.length,1);
  await assert.rejects(f.saves.reset(),/offline/);
  f.saves.receive({data:{level:'3'}});await f.tick(2500);
  assert.deepEqual({...f.calls.at(-1).body.data},{level:'3'},'Saving continues after the failed reset');assert.equal(f.saves.state,'saved');
  failReset=false;await f.saves.reset();f.saves.receive({data:{level:'4'}});await f.tick(60000);
  assert.deepEqual(f.calls.at(-1).body,{reset:true},'After a successful reset this frame is no longer heard');
});

test('conditional saves reject another window, accept a lost-response retry, and keep the latest data on conflict',async t=>{
  const f=fixture(t),{work}=await f.publish(),path=savePath(work.id);
  assert.equal((await f.api(path,{method:'POST',body:{data:{level:'1'},expectedData:null}})).status,200);
  const write=body=>f.api(path,{method:'POST',body});
  assert.equal((await write({data:{level:'2'},expectedData:{level:'1'}})).status,200);
  assert.equal((await write({data:{level:'2'},expectedData:{level:'1'}})).status,200,'Lost response can be retried');
  for(const data of [{level:'9'},{}])assert.equal((await write({data,expectedData:{level:'1'}})).status,409);
  assert.deepEqual((await f.api(path)).save.data,{level:'2'});
  assert.equal((await write({data:{},expectedData:{level:'2'}})).status,200);
  assert.equal((await write({data:{level:'3'},expectedData:{level:'2'}})).status,409,'Do not resurrect progress after reset');
});

test('a full 48 KiB save can be replaced conditionally without exceeding the request envelope',async t=>{
  const f=fixture(t),{work}=await f.publish(),path=savePath(work.id),first={a:'x'.repeat(48000)},second={a:'y'.repeat(48000)};
  assert.equal((await f.api(path,{method:'POST',body:{data:first,expectedData:null}})).status,200);
  assert.equal((await f.api(path,{method:'POST',body:{data:second,expectedData:first}})).status,200);
});

test('unsynced progress survives a new controller and remains isolated by player and work',async()=>{
  const {createSaveOutbox}=await import('../public/game-save-outbox.js');
  const values=new Map(),storage={get length(){return values.size;},key:i=>[...values.keys()][i],getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const outbox=createSaveOutbox('alice','game',storage);
  const first=createSaveSync({api:async()=>{throw Error('offline');},workId:'game',outbox});first.prime({level:'1'});first.receive({data:{level:'2'}});await first.close();
  assert.equal(outbox.read().data.level,'2');assert.equal(createSaveOutbox('bob','game',storage).read(),null);assert.equal(createSaveOutbox('alice','other',storage).read(),null);
  const calls=[],second=createSaveSync({api:async(_,options)=>{calls.push(options.body);},workId:'game',outbox});
  assert.equal(await second.flush(),true);assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{data:{level:'2'},expectedData:{level:'1'}}]);assert.equal(outbox.read(),null);await second.close();
  const pending=createSaveSync({api:async()=>({}),workId:'game',outbox});pending.prime({level:'2'});pending.receive({data:{level:'3'}});await pending.reset();assert.equal(outbox.read(),null);
});

test('local recovery never overwrites cloud progress silently and unavailable local storage is harmless',async()=>{
  const {createSaveOutbox}=await import('../public/game-save-outbox.js');
  const denied=createSaveOutbox('a','w',{getItem(){throw Error('denied');},setItem(){throw Error('denied');}});
  assert.equal(denied.read(),null);assert.equal(denied.put({x:'1'},null),false);
  let backup={data:{level:'2'},base:{level:'1'}};
  const outbox={read:()=>backup,put:(data,base)=>{backup={data,base};},reset:()=>{backup=null;}};
  const saves=createSaveSync({api:async()=>{throw Object.assign(Error('conflict'),{code:'SAVE_CONFLICT'});},workId:'w',outbox});
  assert.equal(await saves.flush(),false);assert.equal(saves.state,'conflict');assert.equal(backup.data.level,'2');
  saves.receive({data:{level:'0'}});assert.equal(backup.data.level,'2');saves.discardPending();assert.equal(backup,null);
});
