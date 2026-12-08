import test from 'node:test';
import assert from 'node:assert/strict';
import {captureDocument,acceptResult,toCoverFile,createServerCapture,shotDataURL,loadFrame,openCaptureWindow,CAPTURE_MESSAGES,SHOT_MAX_CHARS} from '../public/capture-window.js';
import {t,setLocale,getLocale} from '../public/i18n.js';

const png=(w=1200,h=750)=>{const b=new Uint8Array(33);b.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);new DataView(b.buffer).setUint32(16,w);new DataView(b.buffer).setUint32(20,h);return 'data:image/png;base64,'+Buffer.from(b).toString('base64');};

test('the capture document puts the policy, the platform, the agent and then the work in order',()=>{
  const doc=captureDocument('<canvas></canvas>','https://trymecard.com');
  assert.ok(doc.startsWith('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"'));
  const csp=doc.indexOf('Content-Security-Policy'),sdk=doc.indexOf("window,'funtrack'"),agent=doc.indexOf('tryme-capture'),work=doc.indexOf('<canvas>');
  assert.ok(csp>=0&&sdk>csp&&agent>sdk&&work>agent,JSON.stringify({csp,sdk,agent,work}));
});

// A fake frame that behaves like a browser iframe: inserting it without a src loads about:blank at once.
function fakeFrame(steps){
  const listeners=[];
  const fire=src=>listeners.splice(0).forEach(({fn})=>fn({type:'load',src}));
  const frame={style:{},
    addEventListener:(type,fn,options)=>{steps.push('listen');if(type==='load')listeners.push({fn,once:options?.once});},
    get offsetWidth(){steps.push('layout');return 1200;},
    set src(value){steps.push('src');this._src=value;},get src(){return this._src||'';},
    fireLoad:()=>fire(frame._src)};
  Object.defineProperty(frame.style,'transform',{set(v){steps.push('fit');this._t=v;},get(){return this._t;}});
  const view={append:node=>{steps.push('append');if(!node._src)fire('about:blank');}};
  return {frame,view};
}
test('the work frame is laid out before it loads, so the work sees its real size',()=>{
  const steps=[],loads=[],{frame,view}=fakeFrame(steps);
  loadFrame(view,frame,'blob:work',{fit:()=>{frame.style.transform='scale(0.5)';},onLoad:()=>loads.push(frame.src)});
  assert.deepEqual(steps,['append','fit','layout','listen','src']);
  // The about:blank load on insertion must not mark the frame ready before the agent exists.
  assert.deepEqual(loads,[]);
  frame.fireLoad();
  assert.deepEqual(loads,['blob:work']);
});

test('a capture result is accepted only from the frame, for the shot asked for, with a picture',()=>{
  const frame={},data={type:'tryme-capture-result',id:'a',ok:true,dataURL:png()};
  assert.equal(acceptResult({source:frame,data},frame,'a'),data.dataURL);
  assert.equal(acceptResult({source:{},data},frame,'a'),null);
  assert.equal(acceptResult({source:frame,data},frame,'b'),null);
  assert.equal(acceptResult({source:frame,data:{...data,ok:false}},frame,'a'),null);
  assert.equal(acceptResult({source:frame,data:{...data,dataURL:'javascript:alert(1)'}},frame,'a'),null);
  assert.equal(acceptResult({source:frame,data:{...data,type:'other'}},frame,'a'),null);
  assert.equal(acceptResult({source:frame,data:null},frame,'a'),null);
  assert.equal(acceptResult({source:null,data},null,'a'),null);
});

test('a shot is decoded only when it is a 1200 by 750 PNG of bounded size',()=>{
  assert.equal(shotDataURL(png()),png());
  assert.equal(shotDataURL(png(30000,30000)),null);
  assert.equal(shotDataURL('data:image/svg+xml;base64,PHN2Zy8+'),null);
  assert.equal(shotDataURL('data:image/png;base64,'+'A'.repeat(SHOT_MAX_CHARS)),null);
  assert.equal(shotDataURL('data:image/png;base64,!!!!'),null);
  assert.equal(shotDataURL(42),null);
});

const sized=sizes=>{const calls=[];return {calls,encode:async q=>{calls.push(q);return new Blob([new Uint8Array(sizes[calls.length-1])],{type:'image/jpeg'});}};};
test('the cover file is the first quality under the target',async()=>{
  const {calls,encode}=sized([3e6,9e5]);
  const file=await toCoverFile(encode);
  assert.equal(file.size,9e5);assert.equal(file.name,'work-capture.jpg');assert.equal(file.type,'image/jpeg');
  assert.deepEqual(calls,[0.86,0.78]);
});
test('without a quality under the target, the smallest under the limit is used',async()=>{
  const {calls,encode}=sized([3e6,2e6,2.5e6,1.5e6,1.2e6]);
  assert.equal((await toCoverFile(encode)).size,1.2e6);
  assert.deepEqual(calls,[0.86,0.78,0.7,0.6,0.5]);
});
test('a picture too large at every quality is refused',async()=>{
  await assert.rejects(()=>toCoverFile(sized([5e6,5e6,5e6,5e6,5e6]).encode),{message:'COVER_TOO_LARGE'});
});

// A virtual clock: each step lets pending promises settle, then fires the earliest timer.
function clock(){
  let now=0,next=1;const queue=new Map();
  const timers={setTimeout:(fn,ms=0)=>{const id=next++;queue.set(id,{at:now+ms,fn});return id;},clearTimeout:id=>{queue.delete(id);}};
  const settle=()=>new Promise(r=>setImmediate(r));
  async function run(until=600000){
    for(let i=0;i<5000;i++){
      await settle();await settle();
      let first=null;for(const [id,t] of queue)if(!first||t.at<first[1].at)first=[id,t];
      if(!first||first[1].at>until)return;
      queue.delete(first[0]);now=first[1].at;first[1].fn();
    }
    throw new Error('the capture never stopped');
  }
  return {timers,run,get now(){return now;},get pending(){return queue.size;}};
}
function server(replies,{draft=()=>({id:'d1',status:'ready'})}={}){
  const posts=[],c=clock(),seen=[];let i=0;
  const api=async(path,options)=>{posts.push({path,...options});const r=replies[Math.min(i++,replies.length-1)];if(r instanceof Error)throw r;return typeof r==='function'?r(options.body):r;};
  const fetchImage=async url=>{seen.push(url);return new Blob([new Uint8Array([255,216,255,0])],{type:'image/jpeg'});};
  let n=0;const capture=createServerCapture({api,draft,fetchImage,timers:c.timers,uuid:()=>'attempt-'+(++n),onChange:s=>seen.push(s.status)});
  return {capture,posts,clock:c,seen};
}
const fail=code=>Object.assign(new Error(code),{code,status:429});
const ready=body=>({id:body.id,kind:'cover',status:'ready',url:'/api/publish-drafts/d1/media/'+body.id});
const running=body=>({id:body.id,kind:'cover',status:'running'});

test('the server capture waits for the draft, then brings back a JPEG cover',async()=>{
  let polls=0;
  const {capture,posts,clock:c,seen}=server([ready],{draft:()=>(++polls<3?{id:'',status:'preparing'}:{id:'d1',status:'ready'})});
  capture.start();assert.equal(capture.state.status,'preparing');
  await c.run();
  assert.equal(capture.state.status,'ready');assert.equal(capture.state.file.type,'image/jpeg');assert.equal(capture.state.file.name,'work-capture.jpg');
  assert.equal(posts.length,1);assert.equal(posts[0].path,'/api/publish-drafts/d1/capture');assert.equal(posts[0].method,'POST');
  assert.deepEqual(posts[0].body,{kind:'cover',id:'attempt-1',waitMs:5000});
  assert.ok(seen.includes('/api/publish-drafts/d1/media/attempt-1'));
  assert.equal(c.now,2000);
});
test('a draft that never gets ready fails after a minute',async()=>{
  const {capture,posts,clock:c}=server([ready],{draft:()=>({id:'d1',status:'preparing'})});
  capture.start();await c.run();
  assert.equal(capture.state.status,'failed');assert.equal(capture.state.retryable,true);assert.equal(posts.length,0);assert.equal(c.now,60000);
});
test('a busy capture service is retried twelve times, then shown as busy',async()=>{
  const {capture,posts,clock:c}=server([fail('CAPTURE_BUSY')]);
  capture.start();await c.run();
  assert.equal(capture.state.status,'busy');assert.equal(posts.length,13);
  assert.ok(posts.every(p=>p.body.id==='attempt-1'));assert.equal(c.now,24000);assert.equal(c.pending,0);
});
test('the capture limit stops at once and cannot be retried',async()=>{
  const {capture,posts,clock:c}=server([fail('CAPTURE_LIMIT')]);
  capture.start();await c.run();
  assert.equal(capture.state.status,'limit');assert.equal(capture.state.retryable,false);assert.equal(posts.length,1);
});
test('a large upload is treated like the limit',async()=>{
  const {capture,clock:c}=server([fail('LARGE_UPLOAD_MANUAL_MEDIA')]);
  capture.start();await c.run();
  assert.equal(capture.state.status,'limit');assert.equal(capture.state.retryable,false);
});
test('a capture still running is asked again with the same id, twenty-five times at most',async()=>{
  const {capture,posts,clock:c}=server([running]);
  capture.start();await c.run();
  assert.equal(capture.state.status,'failed');assert.equal(capture.state.retryable,true);
  assert.equal(posts.length,26);assert.ok(posts.every(p=>p.body.id==='attempt-1'));assert.equal(c.pending,0);
});
test('a failed capture or an unexpected reply can be retried with a new attempt',async()=>{
  const {capture,posts,clock:c}=server([body=>({id:body.id,kind:'cover',status:'failed',reason:'CAPTURE_TIMEOUT'}),{id:'someone-else',kind:'cover',status:'ready',url:'/x'},ready]);
  capture.start();await c.run();
  assert.equal(capture.state.status,'failed');assert.equal(capture.state.retryable,true);
  capture.retake();await c.run();
  assert.equal(capture.state.status,'failed');
  capture.retake();await c.run();
  assert.equal(capture.state.status,'ready');
  assert.deepEqual(posts.map(p=>p.body.id),['attempt-1','attempt-2','attempt-3']);
});
test('a ready capture whose picture is not a JPEG fails',async()=>{
  const c=clock();
  const capture=createServerCapture({api:async(p,{body})=>ready(body),draft:()=>({id:'d1',status:'ready'}),fetchImage:async()=>new Blob(['<svg/>'],{type:'image/svg+xml'}),timers:c.timers,uuid:()=>'a'});
  capture.start();await c.run();
  assert.equal(capture.state.status,'failed');
});
test('disposing stops every wait and retry',async()=>{
  for(const [replies,draft] of [[[ready],()=>({id:'',status:'preparing'})],[[fail('CAPTURE_BUSY')],undefined],[[running],undefined]]){
    const {capture,posts,clock:c,seen}=server(replies,draft?{draft}:{});
    capture.start();await c.run(1000);
    const before=posts.length,changes=seen.length;
    capture.dispose();assert.equal(c.pending,0);await c.run();
    assert.equal(posts.length,before);assert.equal(seen.length,changes);assert.equal(c.pending,0);
    capture.start();capture.retake();await c.run();assert.equal(posts.length,before);
  }
});

test('every string of the capture window has an English translation',()=>{
  const previous=getLocale();
  try{
    setLocale('en');
    const keys=Object.keys(CAPTURE_MESSAGES);
    for(const required of ['从作品里截一张','取消','用这张','重新截图','正在截第一屏…','这一刻没截到，换个画面再试','现在截不了，稍后再试，或者上传一张图片'])assert.ok(keys.includes(required),required);
    for(const key of keys)assert.doesNotMatch(t(key),/[　-〿㐀-鿿＀-￯]/,key);
    assert.equal(t('正在截第一屏…'),'Capturing the first screen…');
  }finally{setLocale(previous);}
});

// Enough of a page for the window to build itself and load the work into its frame.
function fakePage(){
  class El{
    constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parentNode=null;this.attrs={};this.dataset={};this.style={};this.hidden=false;this.textContent='';this.listeners={};this.className='';}
    setAttribute(name,value){this.attrs[name]=String(value);}
    append(...nodes){for(const node of nodes){node.remove();node.parentNode=this;this.children.push(node);}}
    replaceChildren(...nodes){[...this.children].forEach(node=>node.remove());this.append(...nodes);}
    remove(){if(this.parentNode)this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;}
    addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
    removeEventListener(type,fn){this.listeners[type]=(this.listeners[type]||[]).filter(item=>item!==fn);}
    focus(){}showModal(){this.open=true;}close(){this.open=false;(this.listeners.close||[]).forEach(fn=>fn());}
  }
  const saved={document:globalThis.document,window:globalThis.window,location:globalThis.location},body=new El('body');
  Object.assign(globalThis,{document:{body,createElement:tag=>new El(tag),createElementNS:(ns,tag)=>new El(tag)},window:{addEventListener(){},removeEventListener(){}},location:{origin:'https://trymecard.com'}});
  const find=(node,test)=>test(node)?node:node.children.map(child=>find(child,test)).find(Boolean)||null;
  return {body,find,restore(){Object.assign(globalThis,saved);}};
}
test('先玩一下 opens the same window over the work under its own title, shutter included',async()=>{
  const page=fakePage(),previous=getLocale();
  try{
    const file=new File(['<!doctype html><canvas></canvas>'],'game.html',{type:'text/html'});
    const opened=async options=>{const view=openCaptureWindow({mode:'frame',file,onUse(){},...options});await new Promise(resolve=>setImmediate(resolve));
      return {view,heading:page.find(view.dialog,node=>node.tagName==='H2'),frame:page.find(view.dialog,node=>node.tagName==='IFRAME'),shutter:page.find(view.dialog,node=>node.className==='capture-shutter')};};
    const play=await opened({title:'先玩一下'});
    assert.equal(play.heading.textContent,'先玩一下');assert.equal(play.frame.title,'先玩一下');
    assert.ok(play.shutter);assert.equal(play.shutter.hidden,false);
    play.view.close();assert.equal(page.body.children.length,0);
    // Without a title it is still 从作品里截一张.
    const capture=await opened({});
    assert.equal(capture.heading.textContent,'从作品里截一张');assert.equal(capture.frame.title,'从作品里截一张');
    capture.view.close();
    setLocale('en');
    assert.equal(t('先玩一下'),'Try it first');
    const english=await opened({title:'先玩一下'});
    assert.equal(english.heading.textContent,'Try it first');assert.equal(english.frame.title,'Try it first');
    english.view.close();
  }finally{setLocale(previous);page.restore();}
});
