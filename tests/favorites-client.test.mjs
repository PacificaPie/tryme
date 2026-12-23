import {isIntroRoute} from '../public/landing/route.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {createFavoriteControls,mountFavorites,clearFavorites} from '../public/favorites.js';
import {t,setLocale} from '../public/i18n.js';

// The production controller and page run against a small query/event surface.
// Network, account and layout are fixtures; state, requests and markup are real.
class Element {
  attributes=new Map();dataset={};classes=new Set();listeners=new Map();nodes=[];hidden=false;disabled=false;isConnected=true;textContent='';_html='';
  constructor(tag='div',attributes=''){
    this.tag=tag;const self=this;
    this.classList={toggle(name,on){on?self.classes.add(name):self.classes.delete(name);self.attributes.set('class',[...self.classes].join(' '));},contains:name=>self.classes.has(name)};
    for(const match of attributes.matchAll(/([^\s=/>]+)(?:\s*=\s*"([^"]*)")?/g))this.setAttribute(match[1],decode(match[2]??''));
    this.hidden=this.attributes.has('hidden');
  }
  setAttribute(name,value){this.attributes.set(name,String(value));if(name==='class')this.classes=new Set(String(value).split(/\s+/).filter(Boolean));if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=String(value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  parse(html){return [...html.matchAll(/<([a-z][\w:-]*)(\s[^>]*|)>/gi)].map(match=>new Element(match[1],match[2]));}
  set innerHTML(value){this._html=value;this.nodes=this.parse(value);}
  get innerHTML(){return this._html;}
  insertAdjacentHTML(_position,html){this._html+=html;this.nodes.push(...this.parse(html));}
  get lastElementChild(){return this.nodes.at(-1)||null;}
  matches(selector){return selector[0]==='.'?this.classes.has(selector.slice(1)):selector[0]==='['?this.attributes.has(selector.slice(1,-1)):this.tag===selector;}
  closest(selector){return this.matches(selector)?this:null;}
  querySelectorAll(selector){return this.nodes.flatMap(node=>[...(node.matches(selector)?[node]:[]),...node.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(type,handler){this.listeners.set(type,handler);}
  removeEventListener(type,handler){if(this.listeners.get(type)===handler)this.listeners.delete(type);}
  fire(type,target=this){return this.listeners.get(type)?.({target});}
}
function decode(value){return value.replace(/&(amp|lt|gt|quot|#39);/g,(_,name)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[name]));}
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const failure=(message,status,code)=>Object.assign(new Error(message),{status,code});
const work=(id,patch={})=>({id,name:'Work '+id,desc:'About '+id,favoritedByMe:true,likedByMe:false,likesCount:0,commentsCount:0,...patch});
const page=(works=[],nextCursor=null,extra={})=>({works,nextCursor,total:works.length,unavailableCount:0,...extra});
const query=call=>new URL(call.url,'https://tryme.test').searchParams;

function controls({account='user-a'}={}){
  const root=new Element(),calls=[],notices=[];let owner=account;
  const api=(url,options={})=>new Promise((resolve,reject)=>calls.push({url,method:options.method||'GET',body:options.body,resolve,reject}));
  const controller=createFavoriteControls({api,notify:message=>notices.push(message),owner:()=>owner,root});
  // Render the real button markup and return the parsed node the controller updates.
  const show=item=>{root.innerHTML=controller.button(item);return root.querySelector('[data-favorite]');};
  return {root,calls,notices,controller,show,click:node=>root.fire('click',node),setOwner(value){owner=value;}};
}
const pressed=node=>[node.getAttribute('aria-pressed'),node.classList.contains('favorited'),node.getAttribute('aria-label'),node.getAttribute('title')];

test('the bookmark button names its action, escapes creator text and reflects only a known viewer state',t=>{
  t.after(()=>setLocale('zh-CN'));clearFavorites();
  const f=controls(),hostile={id:'work"1',name:'<b>"Game" & more</b>'},html=f.controller.button(hostile);
  assert.match(html,/^<button type="button" class="favorite-toggle" data-favorite="work&quot;1"/);assert.match(html,/aria-pressed="false"/);
  assert.match(html,/aria-label="收藏 &lt;b&gt;&quot;Game&quot; &amp; more&lt;\/b&gt;"/);assert.match(html,/title="收藏"/);assert.doesNotMatch(html,/<b>/);
  assert.match(html,/<svg viewBox="0 0 24 24" aria-hidden="true"><path d="[^"]+"\/><\/svg><\/button>$/);
  assert.doesNotMatch(html,/<span|count/i,'Unlike the like button, a favourite has no number slot');
  for(const unknown of [{id:'w1'},{id:'w1',favoritedByMe:'true'},{id:'w1',favoritedByMe:1},{id:'w1',favoritedByMe:null},null,undefined]){f.controller.sync(unknown);assert.match(f.controller.button({id:'w1',name:'W'}),/aria-pressed="false"/);}
  f.controller.sync({id:'w1',favoritedByMe:true});
  const saved=f.controller.button({id:'w1',name:'W'});
  assert.match(saved,/class="favorite-toggle favorited"/);assert.match(saved,/aria-pressed="true"/);assert.match(saved,/aria-label="取消收藏 W"/);assert.match(saved,/title="取消收藏"/);
  f.controller.sync({id:'w1',favoritedByMe:false});assert.match(f.controller.button({id:'w1',name:'W'}),/aria-label="收藏 W"/);
  setLocale('en');f.controller.sync({id:'w1',favoritedByMe:true});
  assert.match(f.controller.button({id:'w1',name:'W'}),/aria-label="Unfavorite W"/);assert.match(f.controller.button({id:'w2',name:'W'}),/aria-label="Favorite W"/);
});

test('a click updates the icon before the request, sends an explicit state once and confirms it',async()=>{
  clearFavorites();const f=controls(),node=f.show({id:'w1',name:'Garden'});
  f.click(node);
  assert.deepEqual(pressed(node),['true',true,'取消收藏 Garden','取消收藏'],'The icon answers before the server does');
  assert.equal(f.calls.length,1);assert.deepEqual([f.calls[0].url,f.calls[0].method,f.calls[0].body],['/api/works/w1/favorite','POST',{favorite:true}]);
  f.click(node);f.click(node);assert.equal(f.calls.length,1,'Clicks during the request cannot send a competing intent');assert.deepEqual(f.notices,[]);
  f.calls[0].resolve({workId:'w1',favorite:true});await settle();
  assert.deepEqual(pressed(node),['true',true,'取消收藏 Garden','取消收藏']);assert.deepEqual(f.notices,['已收藏，可在头像菜单的“我的收藏”里找到。']);
  f.click(node);
  assert.deepEqual(pressed(node),['false',false,'收藏 Garden','收藏']);assert.deepEqual(f.calls[1].body,{favorite:false});
  f.calls[1].resolve({workId:'w1',favorite:false});await settle();
  assert.deepEqual(pressed(node),['false',false,'收藏 Garden','收藏']);assert.deepEqual(f.notices.at(-1),'已取消收藏。');assert.equal(f.calls.length,2);
  assert.match(f.controller.button({id:'w1',name:'Garden'}),/aria-pressed="false"/);
  const encoded=f.show({id:'a/b c',name:'Path'});f.click(encoded);assert.equal(f.calls[2].url,'/api/works/a%2Fb%20c/favorite');
});

test('a failed save reverts to the stored state and says why; an unconfirmed commit is kept',async()=>{
  clearFavorites();
  for(const [name,error,message] of [['server',failure('Server unavailable',500),'暂时没能保存收藏，请重试。'],['signed out',failure('请先通过站点登录',401),'登录已失效，请重新登录后再收藏。'],['rate',failure('收藏太频繁，请稍后重试',429),'收藏太频繁，请稍后重试'],
    ['other account',failure('登录账号已变化，请刷新页面后重试。',409,'AUTH_SESSION_CHANGED'),'登录账号已变化，请刷新页面后再收藏。'],['replaced session',failure('登录状态已变化，请重新登录后重试。',401,'AUTH_SESSION_CHANGED'),'登录账号已变化，请刷新页面后再收藏。']]){
    const f=controls(),node=f.show({id:'w1',name:'Garden'});f.click(node);assert.equal(pressed(node)[0],'true');
    f.calls[0].reject(error);await settle();
    assert.deepEqual([f.calls[1].url,f.calls[1].method],['/api/works/w1/favorite','GET'],name+': the stored state is read before reverting');
    f.calls[1].resolve({workId:'w1',favorite:false});await settle();
    assert.deepEqual(pressed(node),['false',false,'收藏 Garden','收藏'],name);assert.deepEqual(f.notices,[message],name);
    f.click(node);assert.equal(f.calls.length,3,name+': the button works again after a failure');assert.deepEqual(f.calls[2].body,{favorite:true});
  }
  // Neither the write nor the read answered: fall back to what was shown before.
  const offline=controls();offline.controller.sync({id:'w1',favoritedByMe:true});const saved=offline.show({id:'w1',name:'Garden'});
  offline.click(saved);assert.equal(pressed(saved)[0],'false');
  offline.calls[0].reject(failure('连接暂时中断，请重试。',0,'NETWORK'));await settle();offline.calls[1].reject(failure('连接暂时中断，请重试。',0,'NETWORK'));await settle();
  assert.deepEqual(pressed(saved),['true',true,'取消收藏 Garden','取消收藏']);assert.deepEqual(offline.notices,['暂时没能保存收藏，请重试。']);
  // The response was lost but the write committed: keep it, without an error.
  const lost=controls(),committed=lost.show({id:'w1',name:'Garden'});lost.click(committed);
  lost.calls[0].reject(failure('连接暂时中断，请重试。',0,'NETWORK'));await settle();lost.calls[1].resolve({workId:'w1',favorite:true});await settle();
  assert.deepEqual(pressed(committed),['true',true,'取消收藏 Garden','取消收藏']);assert.deepEqual(lost.notices,[]);
  // A success without a usable body is not trusted either.
  for(const malformed of [{},{workId:'other',favorite:true},{workId:'w1',favorite:'yes'},null]){
    const odd=controls(),button=odd.show({id:'w1',name:'Garden'});odd.click(button);odd.calls[0].resolve(malformed);await settle();
    assert.equal(odd.calls[1]?.method,'GET');odd.calls[1].resolve({workId:'w1',favorite:false});await settle();
    assert.equal(pressed(button)[0],'false');assert.deepEqual(odd.notices,['暂时没能保存收藏，请重试。']);
  }
});

test('a work DTO older than a click or its confirmation cannot overwrite the newer state',async()=>{
  clearFavorites();const f=controls(),node=f.show({id:'w1',name:'Garden'}),before=performance.now();
  f.click(node);f.controller.sync({id:'w1',favoritedByMe:false});assert.equal(pressed(node)[0],'true','An in-flight click outranks a list response');
  assert.match(f.controller.button({id:'w1',name:'Garden'}),/aria-pressed="true"/);
  f.calls[0].resolve({workId:'w1',favorite:true});await settle();
  f.controller.sync({id:'w1',favoritedByMe:false},before);assert.match(f.controller.button({id:'w1',name:'Garden'}),/aria-pressed="true"/,'A response requested before the confirmation is stale');
  f.controller.sync({id:'w1',favoritedByMe:false},performance.now()+1);assert.match(f.controller.button({id:'w1',name:'Garden'}),/aria-pressed="false"/,'A later read is authoritative again');
});

test('state never crosses accounts and a late response for the previous account is ignored',async()=>{
  clearFavorites();const f=controls();f.controller.sync({id:'w1',favoritedByMe:true});f.controller.sync({id:'w2',favoritedByMe:false});
  const node=f.show({id:'w2',name:'Second'});f.click(node);assert.equal(f.calls.length,1);
  f.setOwner('user-b');
  assert.match(f.controller.button({id:'w1',name:'First'}),/aria-pressed="false"/,'Another account starts without the previous account’s bookmarks');
  f.calls[0].resolve({workId:'w2',favorite:true});await settle();
  assert.deepEqual(f.notices,[]);assert.match(f.controller.button({id:'w2',name:'Second'}),/aria-pressed="false"/);
  const again=f.show({id:'w2',name:'Second'});f.click(again);assert.equal(f.calls.length,2,'The new account is not blocked by the old pending click');
  f.setOwner('user-a');f.calls[1].reject(failure('Server unavailable',500));await settle();
  assert.equal(f.calls.length,2,'No follow-up read is sent with another account’s page');assert.deepEqual(f.notices,[]);
  const guest=controls({account:null}),button=guest.show({id:'w1',name:'Guest'});guest.click(button);
  assert.equal(guest.calls.length,0);assert.equal(pressed(button)[0],'false');
  const other=new Element('button','data-like="w1"');f.click(other);assert.equal(f.calls.length,2,'Only bookmark buttons are handled');
  f.controller.dispose();f.click(again);assert.equal(f.calls.length,2);
});

function listing(t,options={}){
  const root=new Element(),calls=[],synced=[],layouts=[],previews=[],tiles=[];
  const api=(url,request={})=>new Promise((resolve,reject)=>calls.push({url,signal:request.signal,resolve,reject}));
  const workTile=(item,settings)=>{tiles.push([item.id,settings]);return `<article class="work-tile" data-rendered="${item.id}"></article>`;};
  const mount=(extra={})=>{
    const panel=mountFavorites(root,{api,workTile,syncSocial:(item,at)=>synced.push([item.id,typeof at]),userId:'user-a',
      layout:(grid,settings)=>{const handle={grid,settings,refreshed:0,disposed:false,refresh(){this.refreshed++;},dispose(){this.disposed=true;}};layouts.push(handle);return handle;},
      previews:grid=>{const handle={grid,refreshed:0,disposed:false,refresh(){this.refreshed++;},dispose(){this.disposed=true;}};previews.push(handle);return handle;},...options,...extra});
    t.after(()=>panel.dispose());return panel;
  };
  const results=()=>root.querySelector('.favorites-results'),more=()=>root.querySelector('[data-more]'),rendered=()=>(results().querySelector('.favorites-grid')?.nodes||[]).map(node=>node.dataset.rendered);
  return {root,calls,synced,layouts,previews,tiles,mount,results,more,rendered,count:()=>root.querySelector('.favorites-count'),note:()=>root.querySelector('.favorites-note'),status:()=>root.querySelector('.feed-status')};
}

test('我的收藏 loads the first page, renders the shared work tiles in server order and counts them',async t=>{
  clearFavorites();const f=listing(t);f.mount();
  assert.match(f.root.innerHTML,/<h1>我的收藏<\/h1>/);assert.equal(f.calls.length,1);assert.equal(f.calls[0].url.split('?')[0],'/api/favorites');
  assert.equal(query(f.calls[0]).get('limit'),'12');assert.equal(query(f.calls[0]).get('cursor'),null);
  assert.match(f.results().innerHTML,/正在加载收藏…/);assert.equal(f.results().getAttribute('aria-busy'),'true');assert.equal(f.more().hidden,true);assert.equal(f.count().hidden,true);
  assert.deepEqual([f.status().getAttribute('role'),f.status().getAttribute('aria-live'),f.status().classList.contains('skip-label'),f.status().textContent],['status','polite',true,'正在加载收藏…'],'Loading is announced without reading out every tile');
  f.calls[0].resolve(page([work('b'),work('a',{preview:{url:'/api/works/aaaaaaaa/preview/bbbbbbbb'}}),work('c')],null,{total:3}));await settle();
  assert.equal(f.status().textContent,'');
  assert.deepEqual(f.rendered(),['b','a','c']);assert.deepEqual(f.tiles,[['b',{social:true}],['a',{social:true}],['c',{social:true}]]);
  const grid=f.results().querySelector('.favorites-grid');assert(grid.classList.contains('feed-grid'));assert.equal(grid.getAttribute('role'),'list');assert.equal(grid.getAttribute('aria-label'),'我的收藏');
  assert.deepEqual(grid.nodes.map(node=>[node.dataset.workId,node.getAttribute('role')]),[['b','listitem'],['a','listitem'],['c','listitem']]);
  assert.deepEqual(f.synced,[['b','number'],['a','number'],['c','number']],'Like and bookmark state are synchronised before tiles render');
  assert.equal(f.count().hidden,false);assert.equal(f.count().textContent,'3 件作品');assert.equal(f.note().hidden,true);assert.equal(f.more().hidden,true);
  assert.equal(f.results().getAttribute('aria-busy'),'false');assert.equal(f.layouts.length,1);assert.equal(f.layouts[0].grid,grid);assert.equal(f.layouts[0].settings.host,f.root);assert.equal(f.previews.length,0,'Retired video previews are not mounted, even for older bookmarked works');
  assert(f.calls.every(call=>call.url.startsWith('/api/favorites?')),'Opening the list records no impression or other event');
});

test('an empty list explains favourites and leads to the Feed; one favourite counts as singular',async t=>{
  clearFavorites();const empty=listing(t);empty.mount();empty.calls[0].resolve(page());await settle();
  const html=empty.results().innerHTML;
  assert.match(html,/<h2>还没有收藏的作品<\/h2>/);assert.match(html,/在作品页点一下收藏，以后就能在这里找到它。/);assert.match(html,/<a class="button primary" href="#\/feed">去发现作品<\/a>/);
  assert.doesNotMatch(html,/href="#\/publish"|data-retry/);assert.equal(empty.more().hidden,true);assert.equal(empty.count().hidden,true);assert.equal(empty.note().hidden,true);assert.equal(empty.layouts.length,0);
  clearFavorites();const single=listing(t);single.mount();single.calls[0].resolve(page([work('only')]));await settle();
  assert.equal(single.count().textContent,'1 件作品');assert.equal(single.previews.length,0,'No preview controller without a preview');
});

test('works archived by their creators are explained instead of silently missing',async t=>{
  clearFavorites();const some=listing(t);some.mount();some.calls[0].resolve(page([work('a')],null,{total:1,unavailableCount:2}));await settle();
  assert.equal(some.note().hidden,false);assert.equal(some.note().textContent,'另有 2 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。');assert.equal(some.count().textContent,'1 件作品');
  clearFavorites();const none=listing(t);none.mount();none.calls[0].resolve(page([],null,{unavailableCount:1}));await settle();
  assert.match(none.results().innerHTML,/<h2>收藏的作品暂时无法查看<\/h2>/);assert.match(none.results().innerHTML,/<p>另有 1 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。<\/p>/);
  assert.doesNotMatch(none.results().innerHTML,/还没有收藏的作品/);assert.match(none.results().innerHTML,/href="#\/feed"/);assert.equal(none.note().hidden,true,'The explanation is not repeated below the empty state');
});

test('a failed first load offers one retry at a time and escapes the server message',async t=>{
  clearFavorites();const f=listing(t);f.mount();
  f.calls[0].reject(failure('Could not <load>',503));await settle();
  assert.match(f.results().innerHTML,/<h2>暂时没能加载收藏<\/h2>/);assert.match(f.results().innerHTML,/Could not &lt;load&gt;/);assert.doesNotMatch(f.results().innerHTML,/<load>/);assert.equal(f.more().hidden,true);
  const retry=f.results().querySelector('[data-retry]');f.root.fire('click',retry);f.root.fire('click',retry);
  assert.equal(f.calls.length,2);assert.equal(query(f.calls[1]).get('cursor'),null);assert.match(f.results().innerHTML,/正在加载收藏…/);
  f.calls[1].resolve(page([work('a')]));await settle();assert.deepEqual(f.rendered(),['a']);assert.doesNotMatch(f.results().innerHTML,/暂时没能加载收藏/);
});

test('加载更多 appends the next cursor page without duplicates and keeps the list when a page fails',async t=>{
  clearFavorites();const f=listing(t);f.mount();f.calls[0].resolve(page([work('a'),work('b')],'cursor-2',{total:5}));await settle();
  assert.equal(f.more().hidden,false);assert.equal(f.more().textContent,'加载更多');assert.equal(f.count().textContent,'5 件作品');
  f.more().fire('click');f.more().fire('click');
  assert.equal(f.calls.length,2);assert.equal(query(f.calls[1]).get('cursor'),'cursor-2');assert.equal(query(f.calls[1]).get('limit'),'12');assert.equal(f.more().disabled,true);assert.equal(f.more().textContent,'正在加载…');assert.equal(f.status().textContent,'正在加载收藏…');
  f.calls[1].reject(failure('Connection interrupted',0));await settle();
  assert.deepEqual(f.rendered(),['a','b'],'A failed page keeps what was already shown');assert.equal(f.status().textContent,'','The failure is announced by its alert, not left as “loading”');
  const alert=f.results().querySelector('.favorites-error');assert.equal(alert.hidden,false);assert.equal(alert.textContent,'Connection interrupted');assert.equal(alert.getAttribute('role'),'alert');
  assert.equal(f.more().hidden,false);assert.equal(f.more().disabled,false);assert.equal(f.more().textContent,'重试加载');
  f.more().fire('click');assert.equal(query(f.calls[2]).get('cursor'),'cursor-2','Retry continues from the same cursor');
  f.calls[2].resolve(page([work('b'),work('c'),work('d')],'cursor-3',{total:5}));await settle();
  assert.deepEqual(f.rendered(),['a','b','c','d']);assert.equal(alert.hidden,true);assert.equal(f.layouts.length,1);assert.equal(f.layouts[0].refreshed,1,'Existing tiles are kept and the layout is only refreshed');
  f.more().fire('click');f.calls[3].resolve(page([work('e')],null,{total:5}));await settle();
  assert.deepEqual(f.rendered(),['a','b','c','d','e']);assert.equal(f.more().hidden,true);assert.equal(f.tiles.length,5,'Each tile is rendered once');
});

test('leaving the page aborts its request and ignores a late response',async t=>{
  clearFavorites();const f=listing(t),panel=f.mount(),html=f.results().innerHTML;
  panel.dispose();assert.equal(f.calls[0].signal.aborted,true);
  f.calls[0].resolve(page([work('late')]));await settle();assert.equal(f.results().innerHTML,html);assert.deepEqual(f.synced,[],'A response for a page that was left changes no state');
  const next=listing(t);next.mount();assert.equal(next.calls.length,1,'…and is not kept as the cached visit');next.calls[0].resolve(page());await settle();
  f.more().fire('click');f.root.fire('click',new Element('button','data-retry'));assert.equal(f.calls.length,1);
  clearFavorites();const g=listing(t),second=g.mount();g.calls[0].resolve(page([work('a')],'next'));await settle();
  second.dispose();assert.equal(g.layouts[0].disposed,true);g.more().fire('click');assert.equal(g.calls.length,1);
});

test('returning to the page restores the loaded pages until a favourite changes, the account differs or the visit is old',async t=>{
  clearFavorites();let clock=1000;const now=()=>clock;
  const first=listing(t,{now}),panel=first.mount();first.calls[0].resolve(page([work('a'),work('b')],'cursor-2',{total:3,unavailableCount:1}));await settle();
  first.more().fire('click');first.calls[1].resolve(page([work('c')],null,{total:3,unavailableCount:1}));await settle();panel.dispose();
  const back=listing(t,{now});back.mount();
  assert.equal(back.calls.length,0,'Coming back from a work does not refetch or lose the loaded pages');assert.deepEqual(back.rendered(),['a','b','c']);
  assert.equal(back.count().textContent,'3 件作品');assert.equal(back.note().hidden,false);assert.equal(back.more().hidden,true);assert.equal(back.results().getAttribute('aria-busy'),'false');
  const stranger=listing(t,{now,userId:'user-b'});stranger.mount();assert.equal(stranger.calls.length,1,'Another account never sees the cached list');assert.deepEqual(stranger.rendered(),[]);
  stranger.calls[0].resolve(page([work('z')]));await settle();
  const returned=listing(t,{now});returned.mount();assert.equal(returned.calls.length,1,'The other account’s visit replaced the cache');returned.calls[0].resolve(page([work('a')]));await settle();
  clock+=299999;const fresh=listing(t,{now});fresh.mount();assert.equal(fresh.calls.length,0);
  clock+=1;const old=listing(t,{now});old.mount();assert.equal(old.calls.length,1,'An old visit is reloaded');old.calls[0].resolve(page([work('a')]));await settle();
  // A bookmark click anywhere in the document drops the cached list at once:
  // opening the page before the reply arrives must not show the old list.
  const f=controls(),node=f.show({id:'a',name:'A'});f.click(node);
  const during=listing(t,{now});during.mount();assert.equal(during.calls.length,1,'A click in flight already forces a fresh read');
  during.calls[0].resolve(page([work('a')]));await settle();
  const cachedAgain=listing(t,{now});cachedAgain.mount();assert.equal(cachedAgain.calls.length,0);
  // The confirmed state drops it again, including a read-back after a failed write.
  f.calls[0].resolve({workId:'a',favorite:true});await settle();
  const after=listing(t,{now});after.mount();assert.equal(after.calls.length,1,'A confirmed change reloads the list');after.calls[0].resolve(page([work('a')]));await settle();
  f.click(node);f.calls[1].reject(failure('Server unavailable',500));await settle();
  const pendingRead=listing(t,{now});pendingRead.mount();assert.equal(pendingRead.calls.length,1);pendingRead.calls[0].resolve(page([work('a')]));await settle();
  f.calls[2].resolve({workId:'a',favorite:true});await settle();
  const afterRead=listing(t,{now});afterRead.mount();assert.equal(afterRead.calls.length,1,'The read-back result is authoritative for the list too');
});

test('a change confirmed after the open list was read appears without leaving the page',async t=>{
  // The favourite request is still in flight while 我的收藏 is opened and read.
  clearFavorites();const f=controls(),node=f.show({id:'c',name:'C'});f.click(node);
  const list=listing(t),panel=list.mount();assert.equal(list.calls.length,1);
  list.calls[0].resolve(page([work('a'),work('b')]));await settle();assert.deepEqual(list.rendered(),['a','b']);
  f.calls[0].resolve({workId:'c',favorite:true});await settle();
  assert.equal(list.calls.length,2,'The confirmed favourite is missing from the list, so the list is read again');assert.equal(query(list.calls[1]).get('cursor'),null);assert.match(list.results().innerHTML,/正在加载收藏…/);
  list.calls[1].resolve(page([work('c'),work('a'),work('b')]));await settle();assert.deepEqual(list.rendered(),['c','a','b']);assert.equal(list.count().textContent,'3 件作品');
  // A removal confirmed late drops the tile the same way.
  f.click(node);f.calls[1].resolve({workId:'c',favorite:false});await settle();
  assert.equal(list.calls.length,3);list.calls[2].resolve(page([work('a'),work('b')]));await settle();assert.deepEqual(list.rendered(),['a','b']);
  // A list that already reflects the confirmed state is left alone.
  f.controller.sync({id:'a',favoritedByMe:true},performance.now()+1);const listed=f.show({id:'a',name:'A'});f.click(listed);f.calls[2].reject(failure('Server unavailable',500));await settle();
  f.calls[3].resolve({workId:'a',favorite:true});await settle();assert.equal(list.calls.length,3,'A read-back that matches the list needs no reload');
  panel.dispose();
  // A reply that arrives while the list is still loading waits for that read and then compares.
  clearFavorites();const g=controls(),early=g.show({id:'d',name:'D'});g.click(early);
  const loading=listing(t),second=loading.mount();
  g.calls[0].resolve({workId:'d',favorite:true});await settle();assert.equal(loading.calls.length,1,'The read in flight is not interrupted');
  loading.calls[0].resolve(page([work('d'),work('a')]));await settle();assert.equal(loading.calls.length,1,'It already contains the favourite');assert.deepEqual(loading.rendered(),['d','a']);
  const missed=g.show({id:'e',name:'E'});g.click(missed);loading.more().fire('click');assert.equal(loading.calls.length,1,'No cursor, so nothing else is loading');
  second.dispose();
  const overtaken=listing(t),third=overtaken.mount();g.calls[1].resolve({workId:'e',favorite:true});await settle();assert.equal(overtaken.calls.length,1);
  overtaken.calls[0].resolve(page([work('d'),work('a')]));await settle();assert.equal(overtaken.calls.length,2,'The list was read before the write landed, so it is read once more');
  overtaken.calls[1].resolve(page([work('e'),work('d'),work('a')]));await settle();assert.deepEqual(overtaken.rendered(),['e','d','a']);assert.equal(overtaken.calls.length,2);
  // A page that was left is never touched by a later confirmation.
  third.dispose();const html=overtaken.results().innerHTML;
  const gone=g.show({id:'e',name:'E'});g.click(gone);g.calls[2].resolve({workId:'e',favorite:false});await settle();
  assert.equal(overtaken.calls.length,2);assert.equal(overtaken.results().innerHTML,html);
});

test('every Chinese interface string of the module has an English entry',context=>{
  context.after(()=>setLocale('zh-CN'));
  const source=readFileSync(new URL('../public/favorites.js',import.meta.url),'utf8').split('\n').filter(line=>!line.trimStart().startsWith('//')).join('\n');
  const keys=new Set([...source.matchAll(/'((?:[^'\\\n]|\\.)*[一-鿿](?:[^'\\\n]|\\.)*)'/g)].map(match=>match[1]));
  for(const expected of ['收藏','取消收藏','我的收藏','加载更多','还没有收藏的作品','去发现作品','收藏太频繁，请稍后重试'])assert(keys.has(expected),expected);
  // Server messages this page can display are translated too.
  for(const server of ['收藏分页游标无效，请重新加载','收藏太频繁，请稍后重试'])keys.add(server);
  setLocale('en');
  for(const key of keys){const english=t(key,{count:2});assert.notEqual(english,key,key);assert.doesNotMatch(english,/[一-鿿]/,key);}
  assert.equal(t('另有 {count} 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。',{count:2}),'2 more favorites were archived by their creators. They return here if restored.');
  assert.equal(t('另有 1 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。'),'1 more favorite was archived by its creator. It returns here if restored.','One withheld work reads as singular in English');
});

// site.js wiring: run the production functions with every unrelated page
// dependency replaced by an inert stand-in, so only the favourites contract
// has to be supplied (and unrelated future page state needs no edits here).
const site=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=name=>{const node=site.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);assert(node,'Missing production function '+name);return node.getText(site);};
function siteScope(names,explicit){
  const inert=new Proxy(function(){},{get:(_,key)=>key===Symbol.toPrimitive?()=>'':inert,apply:()=>inert,construct:()=>inert});
  // Symbol lookups (Symbol.unscopables) must stay undefined or `with` skips the name.
  const scope=new Proxy(explicit,{has:(_,key)=>typeof key==='string',get:(target,key)=>typeof key==='symbol'||key in target?target[key]:key in globalThis?globalThis[key]:inert,set:(target,key,value)=>{target[key]=value;return true;}});
  return Function('scope',`with(scope){${names.map(declaration).join('\n')};return {${names.join(',')}};}`)(scope);
}
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

test('the work page offers the bookmark between like and share; Feed tiles do not get one',()=>{
  const item={id:'w1',name:'Garden',commentsCount:2},asked=[];
  const {socialControls}=siteScope(['socialControls'],{socialState:new Map(),likePending:new Set(),likeRetry:new Map(),esc:escapeHTML,t,location:{origin:'https://tryme.test'},
    favorites:{button:work=>{asked.push(work);return '<button data-favorite="'+work.id+'"></button>';}}});
  const page=socialControls(item);
  assert.match(page,/^<div class="work-actions"><button class="" data-like="w1"[\s\S]*<\/button><button data-favorite="w1"><\/button><button data-share-url="https:\/\/tryme\.test\/site\.html#\/work\/w1"[\s\S]*<\/button><\/div>$/);
  assert.deepEqual(asked,[item]);
  const tile=socialControls(item,{share:false,comments:true});
  assert.doesNotMatch(tile,/data-favorite|data-share-url/);assert.match(tile,/data-like="w1"/);assert.match(tile,/work-comment-count/);assert.equal(asked.length,1,'A Feed tile never asks for a bookmark button');
  assert.doesNotMatch(socialControls(item,{favorite:false}),/data-favorite/);assert.match(socialControls(item,{favorite:false}),/data-share-url/);
});

test('every signed-in work DTO reaches the bookmark state, even while a like is pending',()=>{
  const synced=[],socialState=new Map(),likePending=new Set(['w1']);
  const {syncSocial}=siteScope(['syncSocial'],{socialState,likePending,likeRetry:new Map(),favorites:{sync:(work,at)=>synced.push([work.id,work.favoritedByMe,at])}});
  syncSocial({id:'w1',favoritedByMe:true,likedByMe:true,likesCount:3},42);
  assert.deepEqual(synced,[['w1',true,42]]);assert.equal(socialState.has('w1'),false,'The pending like keeps its own guard');
  syncSocial({id:'w2',favoritedByMe:false,likedByMe:true,likesCount:3},43);
  assert.deepEqual(synced.at(-1),['w2',false,43]);assert.deepEqual(socialState.get('w2'),{liked:true,likesCount:3});
});

test('the favourites route mounts the page for the signed-in account and only for the current route',async()=>{
  const mounts=[],rendered=[],pageNode={},panel={dispose(){}},api=()=>{},workTile=()=>'',syncSocial=()=>{};
  const explicit={me:{id:'user-a'},api,workTile,syncSocial,discoveryPanel:null,
    applyHTML:(html,number)=>{rendered.push(html);return number===1;},$:selector=>selector==='.favorites-page'?pageNode:null,
    mountFavorites:(root,options)=>{mounts.push({root,options});return panel;}};
  const {renderFavorites}=siteScope(['renderFavorites'],explicit);
  renderFavorites(1);
  assert.deepEqual(rendered,['<div class="page favorites-page"></div>']);assert.equal(mounts.length,1);assert.equal(mounts[0].root,pageNode);
  assert.deepEqual(mounts[0].options,{api,workTile,syncSocial,userId:'user-a'});assert.equal(explicit.discoveryPanel,panel,'The route’s disposable panel owns the page');
  renderFavorites(2);assert.equal(mounts.length,1,'A superseded route never mounts');
  // The real router reaches it for a signed-in visitor…
  const calls=[],route={path:'/favorites',raw:'/favorites',params:new URLSearchParams()};
  const {renderRoute}=siteScope(['renderRoute'],{intro:null,isIntroRoute,me:{id:'user-a'},authChecked:true,routeNumber:0,route:()=>route,onboardingRoute:()=>null,location:{hash:'#/favorites',replace(){throw new Error('Unexpected redirect');}},
    loadRouteTools:async()=>{},renderFavorites:number=>calls.push(number),applyHTML:html=>calls.push(html)});
  await renderRoute();assert.deepEqual(calls,[1]);
  // …and the controller is created for the account this document was loaded for.
  const statement=site.statements.find(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(item=>item.name.getText(site)==='favorites'));assert(statement);
  let options;const scope={api,notify:()=>{},draftOwner:'user-a',createFavoriteControls:value=>{options=value;return {};}};
  Function('scope',`with(scope){${statement.getText(site)}}`)(scope);
  assert.equal(options.api,api);assert.equal(options.notify,scope.notify);assert.equal(options.owner(),'user-a');scope.draftOwner='user-b';assert.equal(options.owner(),'user-b','The owner is read live, never captured');
});

test('a signed-out visitor who presses the bookmark is told it needs an account; nothing is sent or changed',async()=>{
  clearFavorites();
  const root=new Element(),calls=[],asked=[];
  const api=(url,options={})=>new Promise(()=>calls.push({url,method:options.method||'GET'}));
  const controller=createFavoriteControls({api,notify(){},owner:()=>null,root,signedOut:()=>asked.push('favorite')});
  root.innerHTML=controller.button({id:'w1',name:'W'});const node=root.querySelector('[data-favorite]');
  root.fire('click',node);root.fire('click',node);
  assert.deepEqual(asked,['favorite','favorite']);assert.deepEqual(calls,[]);assert.equal(node.getAttribute('aria-pressed'),'false');
  // Without the callback the button stays silent, as it always was for a page with no account.
  const quiet=createFavoriteControls({api,notify(){},owner:()=>null,root:new Element()});await quiet.toggle('w1');assert.deepEqual(calls,[]);
});
