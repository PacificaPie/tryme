import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountCardFacePreview,mountLiveCardFace,hasPortraitFace} from '../public/card-face-preview.js';
import {mountPortraitLight,portraitLight,REST_LIGHT} from '../public/lit-city/portrait-light.js';

test('the preview follows the same diagonal as the 3D face and releases its light on leave, cancel or disposal',()=>{
  let light;
  const host=Object.assign(new EventTarget(),{
    getBoundingClientRect:()=>({left:10,bottom:120,width:160,height:100}),
    style:{setProperty:(_,value)=>{light=value;},removeProperty:()=>{light=undefined;}},
  });
  const remove=mountPortraitLight({parentElement:host});
  const move=pointerType=>host.dispatchEvent(Object.assign(new Event('pointermove'),{clientX:90,clientY:70,pointerType}));
  assert.equal(portraitLight(host,null),REST_LIGHT);
  assert.equal(portraitLight(host,{clientX:10,clientY:120}),0);
  assert.equal(portraitLight(host,{clientX:170,clientY:20}),1);
  move('touch');assert.equal(light,undefined);
  for(const event of ['pointerleave','pointercancel']){
    move('mouse');assert.equal(light,'50%');
    host.dispatchEvent(new Event(event));assert.equal(light,undefined);
  }
  move('mouse');remove();assert.equal(light,undefined);
  move('mouse');assert.equal(light,undefined);
});

const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const card=(stats={works:8,viewers:2,plays:5})=>({id:'card',template:'city',backStyle:'ink',name:'林间',stats});

// The page around a face: a clock, timers, focus and visibility events, and a face that records the numbers it is given.
function fixture(t,{start=card(),drawn=true}={}){
  let clock=0,id=0;const tasks=new Map(),calls=[],given=[],listeners={focus:0,visibility:0};let disposed=0;
  const counted=(target,key)=>{const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
    target.addEventListener=(...args)=>{listeners[key]++;add(...args);};target.removeEventListener=(...args)=>{listeners[key]--;remove(...args);};return target;};
  const events=counted(new EventTarget(),'focus'),visibility=counted(Object.assign(new EventTarget(),{hidden:false}),'visibility');
  const timers={setTimeout(callback,delay){const key=++id;tasks.set(key,{callback,at:clock+delay});return key;},clearTimeout(key){tasks.delete(key);}};
  const root={isConnected:true};
  const read=()=>new Promise((resolve,reject)=>calls.push({resolve,reject}));
  const mount=(where,which)=>{assert.equal(where,root);assert.equal(which,start);return drawn?{ready:Promise.resolve(),setStats:stats=>given.push(stats),dispose(){disposed++;}}:{dispose(){disposed++;}};};
  const face=mountLiveCardFace(root,start,{read,events,visibility,timers,now:()=>clock,mount});
  t.after(()=>face.dispose());
  const back=()=>{visibility.hidden=false;visibility.dispatchEvent(new Event('visibilitychange'));events.dispatchEvent(new Event('focus'));};
  const away=()=>{visibility.hidden=true;visibility.dispatchEvent(new Event('visibilitychange'));};
  return {face,root,calls,given,tasks,listeners,back,away,disposed:()=>disposed,
    async tick(ms){clock+=ms;for(const [key,task] of [...tasks])if(task.at<=clock){tasks.delete(key);task.callback();}await settle();}};
}

test('the face on the cards page reads its numbers again each hour it stays in view, and redraws only when they moved',async t=>{
  const f=fixture(t);
  await f.tick(3599999);assert.equal(f.calls.length,0,'Nothing is read before the hour');
  await f.tick(1);assert.equal(f.calls.length,1);
  f.calls[0].resolve(card({works:8,viewers:3,plays:9}));await settle();
  assert.deepEqual(f.given,[{works:8,viewers:3,plays:9}],'The new numbers go to the face that is already drawn');
  // The same numbers again: nothing is redrawn.
  await f.tick(3600000);assert.equal(f.calls.length,2);f.calls[1].resolve(card({works:8,viewers:3,plays:9}));await settle();assert.equal(f.given.length,1);
  // And it goes on, hour after hour: a page left open for a day is never a day behind.
  for(let hour=0;hour<22;hour++){await f.tick(3600000);f.calls.at(-1).resolve(card({works:8,viewers:3,plays:10+hour}));await settle();}
  assert.equal(f.calls.length,24);assert.deepEqual(f.given.at(-1),{works:8,viewers:3,plays:31});
  assert.equal(f.disposed(),0,'The face itself is never taken down to show new numbers');
});

test('coming back to the page reads at once, but no more than once a minute; a hidden page reads nothing',async t=>{
  const f=fixture(t);
  await f.tick(59999);f.back();assert.equal(f.calls.length,0,'Back within a minute of loading: what is shown is fresh enough');
  await f.tick(1);f.back();assert.equal(f.calls.length,1,'Focus and visibility arriving together are one reading');
  f.back();assert.equal(f.calls.length,1,'And none is started while one is under way');
  f.calls[0].resolve(card({works:8,viewers:2,plays:6}));await settle();assert.deepEqual(f.given,[{works:8,viewers:2,plays:6}]);
  f.back();assert.equal(f.calls.length,1);await f.tick(60000);f.back();assert.equal(f.calls.length,2);
  f.calls[1].resolve(card({works:8,viewers:2,plays:6}));await settle();
  // Hidden: the hourly reading waits, however long the page is left in the background.
  f.away();assert.equal(f.tasks.size,0);await f.tick(48*3600000);assert.equal(f.calls.length,2);
  f.back();assert.equal(f.calls.length,3,'And the first thing on return is a reading');
});

test('a reading that fails, or that carries no numbers, leaves the ones shown and is tried again',async t=>{
  const f=fixture(t);
  await f.tick(3600000);f.calls[0].reject(new Error('Offline'));await settle();assert.deepEqual(f.given,[]);
  await f.tick(3600000);assert.equal(f.calls.length,2,'The next hour tries again');
  // No card any more, a card without numbers (the server could not count), or nothing at all.
  for(const empty of [null,undefined,{id:'card'},{...card(),stats:null}]){f.calls.at(-1).resolve(empty);await settle();await f.tick(3600000);}
  assert.deepEqual(f.given,[],'Numbers are never blanked by a reading that has none');
  f.calls.at(-1).resolve(card({works:9,viewers:2,plays:5}));await settle();assert.deepEqual(f.given,[{works:9,viewers:2,plays:5}]);
});

test('leaving the page stops everything: no timer, no listener, and a late answer changes nothing',async t=>{
  const f=fixture(t);assert.deepEqual(f.listeners,{focus:1,visibility:1});assert.equal(f.tasks.size,1);
  await f.tick(3600000);assert.equal(f.calls.length,1);
  f.face.dispose();assert.equal(f.disposed(),1);assert.deepEqual(f.listeners,{focus:0,visibility:0});assert.equal(f.tasks.size,0);
  f.calls[0].resolve(card({works:999,viewers:999,plays:999}));await settle();assert.deepEqual(f.given,[]);assert.equal(f.tasks.size,0,'A late answer schedules nothing');
  await f.tick(10*3600000);f.back();assert.equal(f.calls.length,1);
  // A page whose container has been taken out of the document is as good as left.
  const g=fixture(t);g.root.isConnected=false;await g.tick(3600000);g.back();assert.equal(g.calls.length,0);
});

test('where no face is drawn there is nothing to keep current: nothing is read and nothing listens',async t=>{
  const f=fixture(t,{drawn:false});
  assert.deepEqual(f.listeners,{focus:0,visibility:0});assert.equal(f.tasks.size,0);
  await f.tick(5*3600000);f.back();assert.equal(f.calls.length,0);
  f.face.dispose();assert.equal(f.disposed(),1);
  // The real preview draws no face without a card, or for a card that keeps its text back.
  const root={querySelector:()=>({isConnected:true})};
  for(const none of [null,{...card(),backStyle:'ivory'},{...card(),template:'wall'}]){
    assert.equal(hasPortraitFace(none),false);assert.equal(typeof mountCardFacePreview(root,none).setStats,'undefined');
  }
  assert.equal(typeof mountCardFacePreview({querySelector:()=>null},card()).setStats,'undefined','Nor without a canvas to draw on');
});

test('the drawn face takes new numbers in place: the same canvas, the picture it already loaded, no second request',async t=>{
  const original={location:globalThis.location,document:globalThis.document,Image:globalThis.Image,ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
  t.after(()=>{for(const [key,value] of Object.entries(original)){if(value===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}});
  const set=(key,value)=>Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  const text=[],context=()=>({fillStyle:'',globalAlpha:1,font:'',textBaseline:'',textAlign:'',imageSmoothingQuality:'',setTransform(){},beginPath(){},fill(){},arc(){},drawImage(){},fillRect(){},save(){},restore(){},translate(){},scale(){},moveTo(){},lineTo(){},arcTo(){},closePath(){},stroke(){},
    fillText(value){text.push(value);},measureText(value){const size=Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1])||10;return {width:Array.from(value).length*size*0.6};},
    getImageData(x,y,w,h){return {data:new Uint8ClampedArray(w*h*4).fill(160)};}});
  const make=(w=0,h=0)=>{const c=context();return {width:w,height:h,getContext:()=>c};};
  const images=[],frames=[];
  set('location',{origin:'https://trymecard.test'});set('document',{createElement:()=>make()});
  set('Image',class{constructor(){images.push(this);}set src(value){this.source=value;}});
  set('ResizeObserver',class{observe(){}disconnect(){}});
  set('requestAnimationFrame',callback=>{frames.push(callback);return frames.length;});set('cancelAnimationFrame',()=>{});
  const canvas=Object.assign(make(1600,1013),{isConnected:true,dataset:{},getBoundingClientRect:()=>({width:800,height:506})});
  const start={...card({works:8,viewers:2,plays:5}),portraitUrl:'/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11',profileUrl:'/u/7f3a09c2be'};
  const face=mountCardFacePreview({querySelector:selector=>selector==='[data-card-face-preview]'?canvas:null},start);t.after(()=>face.dispose());
  await face.ready;
  // Words are drawn a glyph at a time; each number is drawn whole.
  const printed=()=>{const all=text.join('');return ['件作品','人看过','次试玩'].filter(label=>all.includes(label)).sort((a,b)=>all.indexOf(a)-all.indexOf(b)).join(' ');};
  const numbers=()=>text.filter(value=>/^[\d,]+$/.test(value));
  assert.equal(canvas.dataset.ready,'true');assert.equal(printed(),'件作品 人看过 次试玩');assert.deepEqual(numbers().slice(-3),['8','2','5']);
  assert.equal(images.length,1);assert.equal(images[0].source,'https://trymecard.test/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11');
  // The picture arrives; then the numbers move.
  Object.assign(images[0],{naturalWidth:768,naturalHeight:768});images[0].onload();assert.equal(canvas.dataset.portraitReady,'true');
  text.length=0;face.setStats({works:9,viewers:3,plays:12408,favorites:7});
  assert.equal(frames.length,1,'One redraw is asked for');assert.deepEqual(text,[],'and it waits for the next frame');
  face.setStats({works:9,viewers:3,plays:12408});assert.equal(frames.length,1,'Two changes before a frame are still one redraw');
  frames[0]();assert.deepEqual(numbers(),['9','3','12,408']);assert.equal(printed(),'件作品 人看过 次试玩');
  assert.equal(images.length,1,'The picture is not asked for again');assert.equal(canvas.dataset.portraitReady,'true');
  // Numbers the server stops sending are not drawn as zeros: the row goes.
  text.length=0;face.setStats(null);frames[1]();assert.deepEqual(numbers(),[]);assert.equal(printed(),'');assert(text.join('').includes('林间'),'The rest of the face is still drawn');
  // After the page has moved on, nothing is drawn.
  face.dispose();text.length=0;face.setStats({works:1,viewers:1,plays:1});assert.equal(frames.length,2);assert.deepEqual(text,[]);
});

test('the cards page mounts the live face for its own card and reads it fresh, only while that page and account are current',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/import \{ mountLiveCardFace \} from '\.\/card-face-preview\.js';/);
  const page=site.slice(site.indexOf('async function renderCards(number){'),site.indexOf('function renderTemplateExperience('));
  assert.match(page,/cardFacePreview=mountLiveCardFace\(main,card,\{read:async\(\)=>number===routeNumber&&me\?\.id===owner\?\(await api\('\/api\/cards\/me',\{cache:'no-store'\}\)\)\.card:null\}\);/);
  assert.match(site,/cardFacePreview\?\.dispose\(\);cardFacePreview=null;/,'Leaving the route disposes it');
});
