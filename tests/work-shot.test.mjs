import test from 'node:test';
import assert from 'node:assert/strict';
import {shootInFrame,shootOnServer} from '../public/work-shot.js';

// A PNG header that says 1200×750, which is all shotDataURL looks at before anything decodes it.
const pngHeader=()=>{
  const bytes=new Uint8Array(33);bytes.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52]);
  const view=new DataView(bytes.buffer);view.setUint32(16,1200);view.setUint32(20,750);
  return 'data:image/png;base64,'+Buffer.from(bytes).toString('base64');
};

function fakePage(){
  const timers=[],listeners=new Set(),revoked=[],posted=[];
  const contentWindow={postMessage:(message,target)=>posted.push([message,target])};
  const frame={attributes:{},style:{cssText:''},listeners:{},removed:false,contentWindow,
    setAttribute(name,value){this.attributes[name]=value;},
    addEventListener(type,fn){this.listeners[type]=fn;},
    remove(){this.removed=true;}};
  let appended=null,srcSetAfterAppend=false;
  Object.defineProperty(frame,'src',{set(value){srcSetAfterAppend=!!appended;frame._src=value;},get(){return frame._src;}});
  const doc={createElement:tag=>{assert.equal(tag,'iframe');return frame;},body:{append:node=>{appended=node;}}};
  const win={location:{origin:'https://tryme.test'},
    setTimeout:(fn,ms)=>{const timer={fn,ms,cleared:false};timers.push(timer);return timer;},
    clearTimeout:timer=>{if(timer)timer.cleared=true;},
    addEventListener:(type,fn)=>{assert.equal(type,'message');listeners.add(fn);},
    removeEventListener:(type,fn)=>listeners.delete(fn),
    URL:{createObjectURL:()=>'blob:work',revokeObjectURL:url=>revoked.push(url)}};
  const fire=ms=>{for(const timer of timers.filter(timer=>timer.ms===ms&&!timer.cleared)){timer.cleared=true;timer.fn();}};
  const send=(data,source=contentWindow)=>{for(const fn of [...listeners])fn({source,data});};
  return {frame,doc,win,timers,listeners,revoked,posted,fire,send,get appended(){return appended;},get srcSetAfterAppend(){return srcSetAfterAppend;}};
}
const file=new Blob(['<canvas></canvas>'],{type:'text/html'});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('the frame is sandboxed, invisible and asked for one shot after it settles',async()=>{
  const page=fakePage(),done=shootInFrame(file,{doc:page.doc,win:page.win,uuid:()=>'shot-1'});
  await tick();
  const {frame}=page;
  assert.equal(page.appended,frame);assert.equal(page.srcSetAfterAppend,true,'The frame is in the page before it loads the work');
  assert.equal(frame.attributes.sandbox,'allow-scripts allow-pointer-lock');
  assert.equal(frame.attributes['aria-hidden'],'true');assert.equal(frame.attributes.tabindex,'-1');assert.equal(frame.attributes.inert,'');
  assert.equal(frame.style.cssText,'position:fixed;left:0;top:0;width:1200px;height:750px;opacity:0;pointer-events:none;z-index:-1;border:0');
  assert.equal(page.posted.length,0);
  frame.listeners.load();
  assert.equal(page.posted.length,0,'Nothing is asked before the work settles');
  page.fire(2000);
  assert.deepEqual(page.posted,[[{type:'tryme-capture',id:'shot-1'},'*']]);
  page.fire(8000);assert.equal(await done,null);
});

test('a matching answer resolves to a PNG blob and cleans up',async()=>{
  const page=fakePage(),done=shootInFrame(file,{doc:page.doc,win:page.win,uuid:()=>'shot-2'});
  await tick();page.frame.listeners.load();page.fire(2000);
  page.send({type:'tryme-capture-result',id:'shot-2',ok:true,dataURL:pngHeader()});
  const blob=await done;
  assert(blob instanceof Blob);assert.equal(blob.type,'image/png');assert.equal(blob.size,33);
  assert.equal(page.frame.removed,true);assert.deepEqual(page.revoked,['blob:work']);assert.equal(page.listeners.size,0);
  assert(page.timers.every(timer=>timer.cleared),'No timer is left running');
});

test('answers from elsewhere, blank shots and silence give null',async()=>{
  for(const [name,act] of [
    ['blank',page=>page.send({type:'tryme-capture-result',id:'shot-3',ok:false,reason:'blank'})],
    ['wrong size',page=>page.send({type:'tryme-capture-result',id:'shot-3',ok:true,dataURL:'data:image/png;base64,AAAA'})],
    ['silence',page=>page.fire(8000)],
  ]){
    const page=fakePage(),done=shootInFrame(file,{doc:page.doc,win:page.win,uuid:()=>'shot-3'});
    await tick();page.frame.listeners.load();page.fire(2000);
    page.send({type:'tryme-capture-result',id:'shot-3',ok:true,dataURL:pngHeader()},{});
    page.send({type:'tryme-capture-result',id:'other',ok:true,dataURL:pngHeader()});
    act(page);
    assert.equal(await done,null,name);
    assert.equal(page.frame.removed,true,name);assert.deepEqual(page.revoked,['blob:work'],name);assert.equal(page.listeners.size,0,name);
  }
});

test('a work that cannot be read gives null without a frame',async()=>{
  const page=fakePage(),broken={text:async()=>{throw new Error('gone');}};
  assert.equal(await shootInFrame(broken,{doc:page.doc,win:page.win}),null);assert.equal(page.appended,null);
});

test('the server shot resolves with the capture file and gives up quietly',async()=>{
  const timers={setTimeout:()=>({}),clearTimeout(){}},draft=()=>({status:'ready',id:'d1'});
  const jpeg=new Blob(['jpeg'],{type:'image/jpeg'});
  const ready=async(path,{body})=>({id:body.id,kind:'cover',status:'ready',url:'/api/publish-drafts/d1/media/'+body.id});
  const got=await shootOnServer({api:ready,draft,fetchImage:async()=>jpeg,timers});
  assert(got instanceof Blob);assert.equal(got.type,'image/jpeg');
  const failed=async(path,{body})=>({id:body.id,kind:'cover',status:'failed'});
  assert.equal(await shootOnServer({api:failed,draft,fetchImage:async()=>jpeg,timers}),null);
  const limited=async()=>{throw Object.assign(new Error('limit'),{code:'CAPTURE_LIMIT'});};
  assert.equal(await shootOnServer({api:limited,draft,fetchImage:async()=>jpeg,timers}),null);
  let asked=0;const local=async()=>{asked++;throw Object.assign(new Error('off'),{status:503,code:'CAPTURE_UNAVAILABLE'});};
  assert.equal(await shootOnServer({api:local,draft,fetchImage:async()=>jpeg,timers}),null);assert.equal(asked,1,'A failure is not retried');
});

test('the server shot gives up at its deadline and stops the capture',async()=>{
  const pending=[];const timers={setTimeout:(fn,ms)=>{const timer={fn,ms};pending.push(timer);return timer;},clearTimeout(timer){const i=pending.indexOf(timer);if(i>=0)pending.splice(i,1);}};
  let calls=0;const done=shootOnServer({api:async()=>{calls++;return new Promise(()=>{});},draft:()=>({status:'ready',id:'d1'}),fetchImage:async()=>null,timers,timeoutMs:60000});
  await tick();
  const deadline=pending.find(timer=>timer.ms===60000);assert(deadline);deadline.fn();
  assert.equal(await done,null);assert.equal(calls,1);
  assert.equal(pending.filter(timer=>timer.ms!==60000).length,0,'The capture is disposed: its own timers are cleared');
});
