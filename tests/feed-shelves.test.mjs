import test from 'node:test';
import assert from 'node:assert/strict';
import {mountFeedShelves,isShelfView,clearFeedShelves} from '../public/feed-shelves.js';

const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
const works=(prefix,count)=>Array.from({length:count},(_,i)=>({id:`${prefix}-${i}`,name:`${prefix} ${i}`}));
function host(){
  const listeners=[];
  return {html:'',hidden:false,listeners,
    set innerHTML(value){this.html=value;},get innerHTML(){return this.html;},
    querySelectorAll(){return [];},addEventListener(type,handler){listeners.push(handler);}};
}
function mount(responses,{guest=true}={}){
  clearFeedShelves();
  const calls=[],picked=[],synced=[],target=host();
  const api=url=>{calls.push(url);const params=new URLSearchParams(url.split('?')[1]);return Promise.resolve({works:responses[params.get('sort')==='likes'?'featured':params.get('category')]||[]});};
  const panel=mountFeedShelves(target,{api,guest,esc:String,workTile:(work,options)=>`<article data-work="${work.id}" data-options='${JSON.stringify(options)}'></article>`,syncSocial:work=>synced.push(work.id),onCategory:id=>picked.push(id)});
  return {panel,target,calls,picked,synced};
}
const base={q:'',category:'all',sort:'recommended',following:'0',type:'works'};

test('shelves belong to the default Feed only: any category, search, order or following hides them',()=>{
  assert.equal(isShelfView(base),true);
  for(const change of [{category:'game'},{q:'rain'},{sort:'newest'},{following:'1'},{type:'cards'}])assert.equal(isShelfView({...base,...change}),false,JSON.stringify(change));
});

test('most liked opens as one large and four small tiles, then one row per category with 看全部',async()=>{
  const f=mount({featured:works('hot',5),game:works('game',8),website:works('web',2),other:works('fun',3)});
  f.panel.update(base);await settle();
  assert.equal(f.calls.length,4);assert(f.calls.every(url=>url.startsWith('/api/public/discover?')),'Guests read the public endpoint');
  assert(f.calls.some(url=>/sort=likes/.test(url)&&/limit=5/.test(url)));
  const html=f.target.innerHTML;
  assert.match(html,/feed-featured/);assert.equal((html.match(/data-work="hot-/g)||[]).length,5);
  assert.match(html,/data-shelf-category="game"/);assert.match(html,/data-shelf-category="other"/);
  assert.doesNotMatch(html,/data-shelf-category="website"/,'A category with fewer than three works gets no row');
  assert(html.indexOf('data-shelf-category="game"')<html.indexOf('data-shelf-category="other"'),'Rows follow the chip order');
  assert.match(html,/feed-shelf-all/);assert.match(html,/"feed":true/);
  f.target.listeners[0]({target:{closest:selector=>selector==='[data-shelf-category]'?{dataset:{shelfCategory:'game'}}:null}});
  assert.deepEqual(f.picked,['game']);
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
  assert.equal(f.target.innerHTML,'');
  f.panel.dispose();
});
