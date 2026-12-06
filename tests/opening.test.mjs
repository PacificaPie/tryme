import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {existsSync,readFileSync} from 'node:fs';
import {createOpening, OPENING_SEEN_KEY} from '../public/opening.js';

const source = file => readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
const classes = () => {const values=new Set();return {add(...v){v.forEach(x=>values.add(x));},remove(...v){v.forEach(x=>values.delete(x));},contains:v=>values.has(v)};};
function harness(t,{guard=true,reduced=false}={}) {
  t.mock.timers.enable({apis:['setTimeout']});
  const listeners=new Map(),messages=[],values=new Map();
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
      const actions=new Element('div');actions.selector='.opening-actions';actions.hidden=true;this.append(actions);
      for(const name of ['explore','flip']){const b=new Element('button');b.selector='[data-'+name+']';actions.append(b);}
    }
    click(){this.events.click?.({currentTarget:this,preventDefault(){},stopPropagation(){}});}
    animate(frames,options){this.animation={frames,options};return {finished:new Promise(()=>{}),cancel(){}};}
  }
  const shell=new Element('div');shell.id='site-shell';
  const main=new Element('main');main.id='main';shell.append(main);
  const body=new Element('body');body.append(shell);
  doc={body,activeElement:null,querySelector:s=>body.querySelector(s),createElement:tag=>new Element(tag)};
  const boot={active:guard,startedAt:0,release(){this.active=false;shell.inert=false;shell.removeAttribute('aria-hidden');}};
  const media={matches:reduced,addEventListener(k,fn){this.listener=fn;},removeEventListener(){}};
  const win={OpeningBoot:boot,performance:{now:()=>0},location:{origin:'https://tryme.test'},matchMedia:()=>media,
    localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},sessionStorage:{getItem:()=>null,setItem(){}},
    addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);}};
  const opening=createOpening({document:doc,window:win});
  const overlay=()=>doc.querySelector('#site-opening');
  const frame=()=>overlay()?.children.find(el=>el.tag==='iframe');
  const emit=(type,extra={})=>listeners.get('message')?.({origin:win.location.origin,source:frame()?.contentWindow,data:{channel:'tryme-opening',type,...extra}});
  return {opening,overlay,frame,emit,win,doc,shell,main,boot,values,listeners,messages,media,
    resolve:(extra={})=>opening.resolve({path:'/feed',authenticated:false,checked:true,...extra})};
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
  const shell=source('site.html');
  assert.match(shell,/html\.opening-pending::before\{[^}]*background:#0b0b0d/);
  assert.doesNotMatch(shell,/\[data-theme="dark"\]\.opening-pending/);
});

test('ready keeps the logo through warmup and the fade before starting playback',t=>{
  const h=harness(t);assert.equal(h.shell.inert,true);h.resolve();
  assert.equal(h.boot.active,false);assert.equal(h.shell.inert,true);assert.equal(h.values.get(OPENING_SEEN_KEY),'1');
  h.emit('ready');t.mock.timers.tick(799);assert.equal(h.messages.length,0);
  t.mock.timers.tick(1);assert.equal(h.overlay().querySelector('.opening-boot').classList.contains('opening-boot-ready'),true);
  t.mock.timers.tick(319);assert.equal(h.messages.length,0);t.mock.timers.tick(1);
  assert.equal(h.messages[0][0].type,'start');assert.equal(h.overlay().querySelector('.opening-boot'),undefined);
  h.opening.cancel();
});

test('complete holds indefinitely; background clicks do not exit, flip stays in place, Explore raises Feed',t=>{
  const h=harness(t);h.resolve();h.emit('ready');t.mock.timers.tick(1120);h.emit('complete');
  const overlay=h.overlay(),actions=overlay.querySelector('.opening-actions');
  assert.equal(actions.hidden,false);t.mock.timers.tick(60000);assert.equal(h.overlay(),overlay);
  overlay.click();assert.equal(h.overlay(),overlay);assert.equal(overlay.animation,undefined);
  const flip=actions.querySelector('[data-flip]');flip.click();assert.equal(flip.disabled,true);assert.equal(h.messages.at(-1)[0].type,'flip');
  h.emit('flipped',{back:false});assert.equal(flip.disabled,false);assert.equal(flip.textContent,'翻到背面');
  actions.querySelector('[data-explore]').click();assert.equal(h.shell.animation.options.duration,900);
  assert.equal(h.shell.animation.frames[0].transform,'translateY(100dvh)');
  t.mock.timers.tick(1100);assert.equal(h.overlay(),undefined);assert.equal(h.shell.inert,false);assert.equal(h.doc.activeElement,h.main);
});

test('skip during playback cancels pending start and ignores late messages',t=>{
  const h=harness(t);h.resolve();h.emit('ready');h.overlay().click();
  h.emit('complete');t.mock.timers.tick(2000);
  assert.equal(h.overlay(),undefined);assert.equal(h.messages.length,0);assert.equal(h.shell.inert,false);
});

test('unknown messages cannot reveal, complete or dismiss another frame',t=>{
  const h=harness(t);h.resolve();const message=h.listeners.get('message');
  message({origin:'https://evil.test',source:h.frame().contentWindow,data:{channel:'tryme-opening',type:'complete'}});
  message({origin:h.win.location.origin,source:{},data:{channel:'tryme-opening',type:'failed'}});
  assert.equal(h.overlay().querySelector('.opening-actions').hidden,true);
  t.mock.timers.tick(12000);assert.equal(h.overlay(),undefined);assert.equal(h.shell.inert,false);
});

test('auth, seen, direct routes, reduced motion and expired guard release the shell without a film',t=>{
  const h=harness(t);h.resolve({authenticated:true});assert.equal(h.overlay(),undefined);assert.equal(h.shell.inert,false);assert.equal(h.boot.active,false);
  assert.equal(h.values.get(OPENING_SEEN_KEY),'1');
});
for(const scenario of ['seen','deep-link','reduced','expired','skipped','unchecked'])test('no film for '+scenario,t=>{
  const h=harness(t,{reduced:scenario==='reduced'});
  if(scenario==='seen')h.values.set(OPENING_SEEN_KEY,'1');if(scenario==='expired')h.boot.expired=true;if(scenario==='skipped')h.boot.skipped=true;
  h.resolve({path:scenario==='deep-link'?'/work/abc':'/feed',checked:scenario!=='unchecked'});
  assert.equal(h.overlay(),undefined);assert.equal(h.shell.inert,false);assert.equal(h.boot.active,false);
});

test('route cancellation and motion preference changes remove loading/film and restore interaction',t=>{
  const h=harness(t);h.resolve();h.media.matches=true;h.media.listener();
  assert.equal(h.overlay(),undefined);assert.equal(h.shell.inert,false);assert.equal(h.listeners.size,0);
  h.opening.cancel();assert.equal(h.boot.active,false);
});

test('head guard blocks first Feed paint, but times out safely if site/auth never boots',()=>{
  const root={classList:classes()},timers=[];const shell={inert:true,removeAttribute(){}};
  const context={window:{},document:{documentElement:root,getElementById:()=>shell,addEventListener(){},removeEventListener(){}},location:{hash:'#/feed'},
    performance:{now:()=>100},localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null},matchMedia:()=>({matches:false}),
    setTimeout:(fn,ms)=>{timers.push({fn,ms});return 1;},clearTimeout(){}};
  vm.runInNewContext(source('opening-init.js'),context);
  assert.equal(root.classList.contains('opening-pending'),true);assert.equal(timers[0].ms,12000);
  timers[0].fn();assert.equal(root.classList.contains('opening-pending'),false);assert.equal(context.window.OpeningBoot.expired,true);assert.equal(shell.inert,false);
  context.location.hash='#/work/abc';timers.length=0;vm.runInNewContext(source('opening-init.js'),context);assert.equal(timers.length,0);
});

for(const action of ['click','Escape'])test('head guard can be skipped before site modules/auth resolve: '+action,()=>{
  const root={classList:classes()},listeners=new Map(),stored=new Map();
  const shell={inert:true,removeAttribute(){}},main={focus(){this.focused=true;}};
  const storage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
  const context={window:{localStorage:storage,sessionStorage:storage},document:{documentElement:root,getElementById:id=>id==='main'?main:shell,addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)},location:{hash:'#/feed'},
    performance:{now:()=>100},localStorage:storage,sessionStorage:storage,matchMedia:()=>({matches:false}),setTimeout:()=>1,clearTimeout(){}};
  vm.runInNewContext(source('opening-init.js'),context);
  if(action==='click')listeners.get('click')({target:{closest:()=>true},preventDefault(){}});
  else listeners.get('keydown')({key:'Escape',preventDefault(){}});
  assert.equal(context.window.OpeningBoot.skipped,true);assert.equal(context.window.OpeningBoot.active,false);
  assert.equal(root.classList.contains('opening-pending'),false);assert.equal(shell.inert,false);assert.equal(main.focused,true);
  assert.equal(stored.get(OPENING_SEEN_KEY),'1');assert.equal(listeners.size,0);
});

test('loading skip is keyboard reachable; ready does not remove it until the final card',t=>{
  const h=harness(t);h.resolve();
  const skip=h.overlay().querySelector('[data-opening-skip]');
  h.listeners.get('keydown')({key:'Tab',preventDefault(){}});assert.equal(h.doc.activeElement,skip);
  h.emit('ready');t.mock.timers.tick(1120);assert.equal(h.overlay().querySelector('[data-opening-skip]'),skip);
  h.emit('complete');assert.equal(h.overlay().querySelector('[data-opening-skip]'),undefined);
  h.opening.cancel();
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
