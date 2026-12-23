import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {existsSync,readFileSync} from 'node:fs';
import {createOpening} from '../public/opening.js';

const source = file => readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
const classes = () => {const values=new Set();return {add(...v){v.forEach(x=>values.add(x));},remove(...v){v.forEach(x=>values.delete(x));},contains:v=>values.has(v)};};
function harness(t,{reduced=false}={}) {
  t.mock.timers.enable({apis:['setTimeout']});
  const listeners=new Map(),messages=[],returns=[];
  let doc;
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.classList=classes();this.style={};this.attributes={};this.events={};this.hidden=false;this.disabled=false;this.contentWindow={postMessage:(...args)=>messages.push(args)};}
    setAttribute(k,v){this.attributes[k]=v;} removeAttribute(k){delete this.attributes[k];}
    addEventListener(k,fn){this.events[k]=fn;}
    append(el){this.children.push(el);el.parent=this;}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.removed=true;}
    focus(){doc.activeElement=this;}
    contains(el){return el===this||this.children.some(c=>c.contains(el));}
    querySelector(selector){return this.children.find(el=>el.selector===selector||el.id===selector.slice(1))||this.children.map(el=>el.querySelector(selector)).find(Boolean);}
    querySelectorAll(selector){return this.children.filter(el=>el.tag==='button'&&!el.disabled&&(selector!=='[data-opening-skip]'||el.selector===selector));}
    set innerHTML(_){
      const cover=new Element('div');cover.selector='.opening-boot';this.append(cover);
      const skip=new Element('button');skip.selector='[data-opening-skip]';this.append(skip);
    }
    click(){this.events.click?.({currentTarget:this,preventDefault(){},stopPropagation(){}});}
    animate(frames,options){this.animation={frames,options};return {finished:new Promise(()=>{}),cancel(){}};}
  }
  const shell=new Element('div');shell.id='site-shell';
  const main=new Element('main');main.id='main';shell.append(main);
  const body=new Element('body');body.append(shell);
  doc={body,activeElement:null,addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k),querySelector:s=>body.querySelector(s),createElement:tag=>new Element(tag)};
  doc.activeElement=main;
  const media={matches:reduced,addEventListener(k,fn){this.listener=fn;},removeEventListener(){}};
  const win={performance:{now:()=>0},location:{origin:'https://tryme.test'},matchMedia:()=>media,
    addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);}};
  const opening=createOpening({document:doc,window:win,onReturn:reason=>returns.push(reason)});
  const overlay=()=>doc.querySelector('#site-opening');
  const frame=()=>overlay()?.children.find(el=>el.tag==='iframe');
  const emit=(type,extra={})=>listeners.get('message')?.({origin:win.location.origin,source:frame()?.contentWindow,data:{channel:'tryme-opening',type,...extra}});
  return {opening,overlay,frame,emit,win,doc,shell,main,returns,listeners,messages,media,play:()=>opening.play()};
}

test('the film plays at its original pace; the front rests two seconds before one 0.85-second flip',()=>{
  const context={window:{},URLSearchParams};vm.runInNewContext(source('opening/timing.js'),context);
  const timing=context.window.OpeningTiming,s=timing.resolve();
  assert.equal(s.preset,'original');assert.ok(Math.abs(s.gallery-9.3/.9)<1e-12);
  // Nothing is sped up: until the card has settled, film time equals elapsed time.
  const settled=s.gallery+s.morph+s.city+s.settle;
  for(const elapsed of [.5,5,10,12,16,20,settled-.01])assert.ok(Math.abs(timing.sourceAt(elapsed,s)-elapsed)<1e-9,String(elapsed));
  // The card stops moving 0.6 s before `settle` ends; with the hold the front is still for 2 s.
  assert.equal(s.hold,1.4);assert.equal(timing.flipAt(settled+1.39,s),0);
  assert.ok(Math.abs(timing.flipAt(settled+1.4+.425,s)-Math.PI/2)<1e-10);
  assert.equal(timing.flipAt(timing.duration(s),s),Math.PI);
  assert.equal(timing.sourceAt(timing.duration(s)+60,s),timing.sourceAt(settled,s));
  assert.match(source('opening/bridge.js'),/preset=original/);
});

test('the film is night-only: no theme files, and its cover, logo and buttons ignore the site theme',()=>{
  assert.doesNotMatch(source('opening/index.html'),/theme-init\.js|theme\.css|theme\.js/);
  for(const file of ['theme-init.js','theme.js','theme.css'])assert.equal(existsSync(new URL('../public/opening/'+file,import.meta.url)),false,file);
  assert.doesNotMatch(source('opening/card/back.js'),/OpeningTheme/);
  const css=source('opening.css');
  assert.match(css,/#site-opening\{[^}]*background:#0b0b0d/);assert.match(css,/\.opening-boot\{[^}]*background:#0b0b0d/);
  assert.doesNotMatch(css,/\[data-theme="dark"\]\s*(#site-opening|\.opening-boot|\.opening-explore)/);
  assert.doesNotMatch(source('site.html'),/opening-guard|opening-pending/);
});

const memoryStore=()=>{
  const values=new Map();
  return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
};
const key='tryme.opening.seen.v1';
test('first visit claims the original marker before loading, skip and replay remain independent',t=>{
  const h=harness(t);
  h.win.localStorage=memoryStore();h.win.sessionStorage=memoryStore();
  const enter=()=>h.opening.play({automatic:true});
  assert.equal(enter(),true);
  assert.equal(h.win.localStorage.getItem(key),'1');
  assert.equal(h.win.sessionStorage.getItem(key),'1');
  h.overlay().click();
  assert.deepEqual(h.returns,['skipped']);
  assert.equal(h.doc.activeElement,h.main);
  h.win.sessionStorage=memoryStore();
  assert.equal(enter(),false);
  assert.equal(h.play(),true);
  h.listeners.get('pagehide')();
  assert.deepEqual(h.returns,['skipped','hidden']);
  assert.equal(h.shell.inert,false);
});

test('reduced motion, existing markers and unavailable storage never force a film',t=>{
  const h=harness(t,{reduced:true});
  const enter=()=>h.opening.play({automatic:true});
  h.win.localStorage=memoryStore();h.win.sessionStorage=memoryStore();
  assert.equal(enter(),false);
  assert.equal(h.win.localStorage.getItem(key),undefined);
  h.media.matches=false;
  Object.defineProperty(h.win,'localStorage',{get(){throw Error('denied');}});
  assert.equal(enter(),true);
  assert.equal(h.win.sessionStorage.getItem(key),'1');
  h.opening.cancel();
  assert.equal(enter(),false);
  h.win.sessionStorage={getItem:()=>null,setItem(){throw Error('read only');}};
  assert.equal(enter(),false);
  assert.equal(h.play(),true);h.opening.cancel();
});

for(const reason of ['timeout','failed'])test('a '+reason+' permits a new first visit without undoing an earlier replay marker',t=>{
  const h=harness(t);
  h.win.localStorage=memoryStore();h.win.sessionStorage=memoryStore();
  const enter=()=>h.opening.play({automatic:true});
  assert.equal(enter(),true);
  if(reason==='failed')h.emit('failed');
  else t.mock.timers.tick(12000);
  assert.equal(h.win.localStorage.getItem(key),undefined);
  assert.equal(h.win.sessionStorage.getItem(key),undefined);
  assert.equal(enter(),true);
  h.overlay().click();
  assert.equal(h.play(),true);
  h.emit('failed');
  assert.equal(enter(),false);
  assert.equal(h.win.localStorage.getItem(key),'1');
});

test('a hidden tab can wait for a visible animation frame without timing out',t=>{
  const h=harness(t);
  h.doc.hidden=true;
  h.play();
  t.mock.timers.tick(20000);assert.ok(h.overlay());
  h.doc.hidden=false;h.listeners.get('visibilitychange')();
  t.mock.timers.tick(11999);assert.ok(h.overlay());
  h.emit('ready');t.mock.timers.tick(350);t.mock.timers.tick(320);
  assert.equal(h.messages[0][0].type,'start');
  h.opening.cancel();
  assert.equal(h.listeners.size,0);
});

test('explicit playback warms up and returns to the interactive card',t=>{
  const h=harness(t);assert.equal(h.overlay(),undefined);assert.ok(!h.shell.inert);
  assert.equal(h.play(),true);assert.equal(h.play(),false);assert.equal(h.shell.inert,true);
  assert.equal(h.doc.activeElement,h.overlay().querySelector('[data-opening-skip]'));
  h.emit('ready');t.mock.timers.tick(349);assert.equal(h.messages.length,0);
  t.mock.timers.tick(1);assert.ok(h.overlay().querySelector('.opening-boot').classList.contains('opening-boot-ready'));
  t.mock.timers.tick(320);assert.equal(h.messages[0][0].type,'start');
  h.emit('complete');assert.equal(h.overlay().style.opacity,'0');
  t.mock.timers.tick(560);assert.equal(h.overlay(),undefined);
  assert.equal(h.shell.inert,false);assert.equal(h.doc.activeElement,h.main);assert.deepEqual(h.returns,['complete']);
  assert.equal(h.play(),true);h.opening.cancel();assert.equal(h.listeners.size,0);
});

for(const action of ['click','Escape','reduced','route','failed'])test('cancel film during loading: '+action,t=>{
  const h=harness(t);h.play();h.emit('ready');
  if(action==='click')h.overlay().click();
  if(action==='Escape')h.listeners.get('keydown')({key:'Escape',preventDefault(){}});
  if(action==='reduced'){h.media.matches=true;h.media.listener();}
  if(action==='route')h.opening.cancel();
  if(action==='failed')h.emit('failed');
  h.emit('complete');t.mock.timers.tick(20000);
  assert.equal(h.messages.length,0);assert.equal(h.overlay(),undefined);assert.equal(h.listeners.size,0);assert.equal(h.shell.inert,false);
  if(action==='route')assert.equal(h.returns.length,0);
});

test('unknown messages cannot reveal, complete or dismiss another frame',t=>{
  const h=harness(t);h.play();const message=h.listeners.get('message');
  message({origin:'https://evil.test',source:h.frame().contentWindow,data:{channel:'tryme-opening',type:'complete'}});
  message({origin:h.win.location.origin,source:{},data:{channel:'tryme-opening',type:'failed'}});
  assert.equal(h.overlay().style.opacity,undefined);
  t.mock.timers.tick(12000);assert.equal(h.overlay(),undefined);assert.deepEqual(h.returns,['timeout']);assert.equal(h.shell.inert,false);
});

test('reduced motion prevents a film and keyboard focus stays on skip',t=>{
  const h=harness(t,{reduced:true});assert.equal(h.play(),false);assert.equal(h.overlay(),undefined);
  h.media.matches=false;h.play();
  h.listeners.get('keydown')({key:'Tab',preventDefault(){}});
  assert.equal(h.doc.activeElement,h.overlay().querySelector('[data-opening-skip]'));h.opening.cancel();
});

test('home is neutral during auth, explicit Feed, works and shared cards are never covered',()=>{
  for(const hash of ['#/','#/intro','#/feed','#/work/abc','#/card/abc','#/publish']){
    const root={classList:classes()};
    root.classList.toggle=(key,on)=>root.classList[on?'add':'remove'](key);
    const context={window:{addEventListener(){},setTimeout(){}},document:{documentElement:root},location:{hash}};
    vm.runInNewContext(source('opening-init.js'),context);
    assert.equal(root.classList.contains('home-pending'),['#/','#/intro'].includes(hash));
    assert.equal(root.classList.contains('feed-route'),['#/','#/feed'].includes(hash));
  }
});

test('bridge starts paused and accepts start/flip only from its own parent',()=>{
  const events={},sent=[],parent={postMessage:data=>sent.push(data)};
  const context={window:{},parent,location:{origin:'https://tryme.test'},URLSearchParams,addEventListener:(type,fn)=>events[type]=fn};
  vm.runInNewContext(source('opening/timing.js'),context);vm.runInNewContext(source('opening/bridge.js'),context);
  const seq=context.window.OpeningSequence;assert.equal(seq.paused,true);
  const message=(type,extra={})=>events.message({source:parent,origin:context.location.origin,data:{channel:'tryme-opening',type},...extra});
  message('start');assert.equal(seq.paused,true);seq.ready=true;
  message('start',{source:{}});assert.equal(seq.paused,true);message('start');assert.equal(seq.paused,false);
  let flipped=0;seq.flip=()=>flipped++;message('flip');assert.equal(flipped,0);seq.completed=true;message('flip');assert.equal(flipped,1);
});
