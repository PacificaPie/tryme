import test from 'node:test';
import assert from 'node:assert/strict';
import {mountFeedShelves,isShelfView,clearFeedShelves} from '../public/feed-shelves.js';

const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
const works=(prefix,count)=>Array.from({length:count},(_,i)=>({id:`${prefix}-${i}`,name:`${prefix} ${i}`}));
function host(){
  const listeners=[];
  return {html:'',hidden:false,listeners,grids:[],
    set innerHTML(value){this.html=value;this.grids=[...value.matchAll(/data-feed-sort="([^"]+)"/g)].map(match=>({dataset:{feedSort:match[1]}}));},get innerHTML(){return this.html;},
    querySelectorAll(selector){return selector==='[data-feed-sort]'?this.grids:[];},addEventListener(type,handler){listeners.push(handler);},removeEventListener(type,handler){listeners.splice(listeners.indexOf(handler),1);}};
}
function mount(responses,{guest=true}={}){
  clearFeedShelves();
  const calls=[],picked=[],synced=[],observed=[],ready=[],target=host();
  const api=url=>{calls.push(url);const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:responses[params.get('sort')==='likes'?'featured':params.get('category')]||[]});};
  const panel=mountFeedShelves(target,{api,guest,userId:guest?null:'viewer-a',esc:String,workTile:(work,options)=>`<article data-work="${work.id}" data-options='${JSON.stringify(options)}'></article>`,workHero:work=>`<article data-hero="${work.id}"></article>`,syncSocial:work=>synced.push(work.id),onCategory:id=>picked.push(id),onReady:value=>ready.push(value),impressions:(grid,options)=>{const observer={grid,options,disposed:false,dispose(){this.disposed=true;}};observed.push(observer);return observer;}});
  return {panel,target,calls,picked,synced,observed,ready};
}
const base={q:'',category:'all',sort:'recommended',following:'0',type:'works'};

test('shelves are the Feed front page only: any category, search, order, following or 看全部 hides them',()=>{
  assert.equal(isShelfView(base),true);
  for(const change of [{category:'game'},{q:'rain'},{sort:'newest'},{following:'1'},{type:'cards'},{view:'all'}])assert.equal(isShelfView({...base,...change}),false,JSON.stringify(change));
});

test('本周最受欢迎 turns through the five most liked, then one row per category with 看全部',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',2),website:works('web',8),other:works('fun',8)});
  f.panel.update(base);await settle();
  assert.equal(f.calls.length,3,'Most liked, 网站灵感 and 游戏');assert(f.calls.every(url=>url.startsWith('/api/public/discover?')),'Guests read the public endpoint');
  assert(f.calls.some(url=>/sort=likes/.test(url)&&/limit=5/.test(url)));
  const html=f.target.innerHTML;
  assert.match(html,/本周最受欢迎/);assert.equal((html.match(/data-hero="hot-/g)||[]).length,5);assert.equal((html.match(/data-hero-dot=/g)||[]).length,5);
  assert.match(html,/class="feed-hero-track" data-feed-sort="likes"/,'Slides are counted under their own ranking');
  assert.match(html,/data-shelf-category="website"/);assert.doesNotMatch(html,/data-shelf-category="game"/,'A category with fewer than three works gets no row');
  assert.doesNotMatch(html,/data-shelf-category="other"/,'趣味互动 has no row');assert(!f.calls.some(url=>/category=other/.test(url)));
  assert.doesNotMatch(html,/feed-shelf-all|全部作品/,'The front page ends with the rows; everything else is under 看全部');assert.match(html,/"feed":true/);assert.deepEqual(f.ready,[true]);
  assert.equal(f.observed.length,0,'Anonymous readers do not submit impressions');
  f.target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-category]'?{dataset:{shelfCategory:'website'}}:null}});
  assert.deepEqual(f.picked,['website']);
  f.panel.dispose();
});

test('a filtered view hides the shelves without another request; signed-in reads sync like state',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3)},{guest:false});
  f.panel.update(base);await settle();
  assert(f.calls.every(url=>url.startsWith('/api/discover?')));assert.equal(f.synced.length,8);
  const before=f.calls.length;f.panel.update({...base,category:'game'});
  assert.equal(f.target.hidden,true);assert.equal(f.calls.length,before);
  f.panel.dispose();
});

test('too little content renders nothing rather than half-empty shelves',async()=>{
  const f=mount({featured:works('hot',2),game:works('game',1)});
  f.panel.update(base);await settle();
  assert.equal(f.target.innerHTML,'');assert.deepEqual(f.ready,[false],'With nothing to show, the plain grid stays');
  f.panel.dispose();
});

test('shelf impressions use their actual ranking and stop on hide, replacement and disposal',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)},{guest:false});
  f.panel.update(base);await settle();
  assert.deepEqual(f.observed.map(observer=>observer.options.sort),['likes','recommended','recommended']);
  assert(f.observed.every(observer=>observer.options.userId==='viewer-a'&&observer.options.host===f.target&&!observer.disposed));
  f.panel.update({...base,q:'filtered'});
  assert(f.observed.every(observer=>observer.disposed),'A hidden shelf cannot finish a visibility timer');
  f.panel.update(base);await settle();
  assert.equal(f.observed.filter(observer=>!observer.disposed).length,3,'Cached shelves are observed again');
  f.panel.update(base);await settle();
  assert.equal(f.observed.filter(observer=>!observer.disposed).length,3,'Replacing tiles disposes the previous observers');
  f.panel.dispose();assert(f.observed.every(observer=>observer.disposed));assert.equal(f.target.listeners.length,0);
});

test('本周最受欢迎 needs three works; with fewer it is left out and the rows still show',async()=>{
  const f=mount({featured:works('hot',2),game:works('game',3)});
  f.panel.update(base);await settle();
  assert.doesNotMatch(f.target.innerHTML,/feed-hero/);assert.match(f.target.innerHTML,/data-shelf-category="game"/);
  f.panel.dispose();
});

test('rows follow the Feed tabs: 网站灵感, then 游戏',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',3),website:works('web',3)});
  f.panel.update(base);await settle();
  const html=f.target.innerHTML;
  assert(html.indexOf('data-shelf-category="website"')<html.indexOf('data-shelf-category="game"'));
  f.panel.dispose();
});
