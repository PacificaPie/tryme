import test from 'node:test';
import assert from 'node:assert/strict';
import {mountDiscovery,clearDiscovery} from '../public/discovery.js';

// Minimal nodes for request races and page composition. Layout has zero width,
// so these tests use the real loading/rendering code without simulating pixels.
class Element {
  attributes=new Map();dataset={};listeners=new Map();nodes=[];textContent='';value='';hidden=false;disabled=false;isConnected=true;_html='';style={setProperty(){}};
  constructor(tag='div',attributes=''){
    this.tag=tag;this.classes=new Set();
    this.classList={toggle:(name,enabled)=>enabled?this.classes.add(name):this.classes.delete(name),add:name=>this.classes.add(name)};
    for(const match of attributes.matchAll(/([^\s=/>]+)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g))this.setAttribute(match[1],match[2]??match[3]??'');
    this.hidden=this.attributes.has('hidden');this.disabled=this.attributes.has('disabled');this.value=this.attributes.get('value')||'';
  }
  setAttribute(name,value){this.attributes.set(name,String(value));if(name==='class')this.classes=new Set(String(value).split(/\s+/));if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=String(value);}
  focus(){this.focused=true;}
  getAttribute(name){return this.attributes.get(name)??null;}
  set innerHTML(value){this._html=value;this.nodes=this.parse(value);}
  get innerHTML(){return this._html;}
  get children(){return this.nodes;}
  get content(){return {firstElementChild:this.nodes[0]||null};}
  insertBefore(node,before){node.remove();const index=this.nodes.indexOf(before);this.nodes.splice(index<0?this.nodes.length:index,0,node);node.parentNode=this;}
  remove(){if(this.parentNode){const nodes=this.parentNode.nodes;nodes.splice(nodes.indexOf(this),1);this.parentNode=null;}}
  replaceWith(node){if(this.parentNode){const parent=this.parentNode,index=parent.nodes.indexOf(this);parent.nodes[index]=node;node.parentNode=parent;this.parentNode=null;}}
  parse(html){return [...html.matchAll(/<([a-z][\w:-]*)(\s[^>]*|)>/gi)].map(match=>new Element(match[1],match[2]));}
  insertAdjacentHTML(_position,html){this._html+=html;this.nodes.push(...this.parse(html));}
  matches(selector){return selector[0]==='#'?this.attributes.get('id')===selector.slice(1):selector[0]==='.'?this.classes.has(selector.slice(1)):selector[0]==='['?this.attributes.has(selector.slice(1,-1)):this.tag===selector;}
  closest(selector){return this.matches(selector)?this:null;}
  querySelectorAll(selector){return this.nodes.flatMap(node=>[...(node.matches(selector)?[node]:[]),...node.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(type,handler){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(handler);}
  removeEventListener(type,handler){const list=this.listeners.get(type)||[];if(list.includes(handler))list.splice(list.indexOf(handler),1);}
  fire(type,target=this){for(const handler of this.listeners.get(type)||[])handler({target});}
}
const settle=async()=>{for(let i=0;i<4;i++)await Promise.resolve();};
const empty=()=>({works:[],nextCursor:null,total:0});
function fixture(t){
  clearDiscovery();
  const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;
  const originalDOM=Object.fromEntries(['document','window','requestAnimationFrame','cancelAnimationFrame'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let now=0,sequence=0;const timers=new Map(),frames=new Map(),calls=[],queries=[],social=[],panels=[],root=new Element(),search=new Element('input');
  globalThis.document={createElement:tag=>new Element(tag)};
  globalThis.window={addEventListener(){},removeEventListener(){}};
  globalThis.requestAnimationFrame=callback=>{const id=++sequence;frames.set(id,callback);return id;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  globalThis.setTimeout=(callback,delay)=>{const id=++sequence;timers.set(id,{callback,at:now+delay});return id;};
  globalThis.clearTimeout=id=>timers.delete(id);
  t.after(()=>{panels.forEach(panel=>panel.dispose());globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear;for(const [key,descriptor]of Object.entries(originalDOM)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}clearDiscovery();});
  function tick(ms){now+=ms;for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.callback();}}
  const api=(url,options)=>new Promise((resolve,reject)=>calls.push({url,signal:options.signal,resolve,reject}));
  const mount=async(options={},target=root)=>{const panel=await mountDiscovery(target,{api,esc:String,workTile:work=>`<article data-rendered-work="${work.id}"></article>`,syncSocial:work=>social.push(work),userId:'loading-test',onQuery:query=>queries.push({...query}),restoreScroll(){},...options.authorId?{}:{search},...options});panels.push(panel);return panel;};
  const results=()=>root.querySelector('#discovery-results'),status=()=>root.querySelector('.feed-status'),retry=()=>results().querySelector('[data-retry]');
  return{root,search,calls,queries,social,timers,frames,tick,mount,results,status,retry};
}

test('Feed automatically fills a completed cover and retains pagination, likes, title and restored cache',async t=>{
  const f=fixture(t),rendered=[];
  const options={userId:null,workTile:work=>{rendered.push({...work});return `<article data-rendered-work="${work.id}"></article>`;}};
  const panel=await f.mount(options);
  const work={id:'pending-cover',source:'html',category:'game',coverUrl:'',name:'Current name',likesCount:4};
  f.calls[0].resolve({works:[work],total:20,nextCursor:'page-two'});await settle();
  f.tick(15000);assert.equal(f.calls.length,2);assert(f.calls[1].url.startsWith('/api/public/discover?'));
  f.calls[1].resolve({works:[{...work,coverUrl:'/api/public/works/pending-cover/cover',name:'Stale name',likesCount:0}],total:1,nextCursor:null});await settle();
  assert.equal(rendered.at(-1).coverUrl,'/api/public/works/pending-cover/cover');assert.equal(rendered.at(-1).name,'Current name');assert.equal(rendered.at(-1).likesCount,4);
  assert.equal(f.root.querySelector('#load-works').hidden,false);assert.equal(f.status().textContent,'');
  panel.dispose();await f.mount(options,new Element());assert.equal(f.calls.length,2);assert.equal(rendered.at(-1).coverUrl,'/api/public/works/pending-cover/cover');
});

test('guest Feed uses public reads, keeps search/sort/pagination and gates following without private or impression calls',async t=>{
  const f=fixture(t),tiles=[];let prompts=0;
  await f.mount({userId:null,onSignIn:()=>prompts++,workTile:(work,options)=>{tiles.push(options);return `<article data-rendered-work="${work.id}"></article>`;}});
  assert(f.calls[0].url.startsWith('/api/public/discover?'));assert(!f.calls[0].url.includes('following='));
  f.calls[0].resolve({works:[{id:'public-work-1',name:'Public game'}],nextCursor:'page-two',total:2});await settle();
  assert.deepEqual(tiles,[{social:false,feed:true}]);assert.deepEqual(f.social,[]);assert.equal(f.timers.size,0,'Guest views do not start impression timers');
  f.root.querySelectorAll('[data-feed-scope]').find(b=>b.dataset.feedScope==='1').fire('click');
  assert.equal(prompts,1);assert.equal(f.calls.length,1);assert.deepEqual(f.queries,[]);
  f.root.querySelector('#load-works').fire('click');assert(f.calls[1].url.includes('cursor=page-two'));
  f.calls[1].resolve({works:[{id:'public-work-2'}],nextCursor:null,total:2});await settle();
  const search=f.search;search.value='rain';
  f.root.querySelectorAll('[data-sort]').find(b=>b.dataset.sort==='newest').fire('click');
  const query=new URL(f.calls[2].url,'https://site.test');assert.equal(query.pathname,'/api/public/discover');assert.equal(query.searchParams.get('q'),'rain');assert.equal(query.searchParams.get('sort'),'newest');
  f.calls[2].resolve(empty());await settle();assert(f.calls.every(call=>call.url.startsWith('/api/public/discover?')));
});

test('first request does not delay disposal; disposing aborts it and ignores its late rejection and timeout',async t=>{
  const f=fixture(t);let panel;
  const mounted=f.mount().then(value=>{panel=value;});
  await settle();
  assert.equal(f.calls.length,1);assert.equal(typeof panel?.dispose,'function','Disposal must be available before the API response');
  await mounted;
  const request=f.calls[0],lateTimeout=[...f.timers.values()][0].callback,html=f.results().innerHTML,status=f.status().textContent;
  assert.equal(request.signal.aborted,false);panel.dispose();
  assert.equal(request.signal.aborted,true);assert.equal(f.timers.size,0);
  request.reject(new Error('The old request failed after leaving Feed'));lateTimeout();await settle();
  assert.equal(f.results().innerHTML,html);assert.equal(f.status().textContent,status);
});

test('a pending request becomes retryable at 6.5 seconds, and successful completion clears the slow timer',async t=>{
  const f=fixture(t),panel=await f.mount();t.after(()=>panel.dispose());
  assert.equal(f.retry().hidden,true);assert.equal(f.results().getAttribute('aria-busy'),'true');
  f.tick(6499);assert.equal(f.retry().hidden,true);
  f.tick(1);assert.equal(f.retry().hidden,false);assert.match(f.status().textContent,/重试/);
  f.calls[0].resolve(empty());await settle();
  assert.equal(f.results().getAttribute('aria-busy'),'false');assert.equal(f.retry(),null);assert.equal(f.status().textContent,'');assert.equal(f.timers.size,0);
  assert.match(f.results().innerHTML,/还没有作品/);
});

test('retry aborts the old request; its late error cannot replace the new successful empty result',async t=>{
  const f=fixture(t),panel=await f.mount();t.after(()=>panel.dispose());
  const old=f.calls[0],oldTimeout=[...f.timers.values()][0].callback;
  f.tick(6500);f.results().fire('click',f.retry());
  assert.equal(old.signal.aborted,true);assert.equal(f.calls.length,2);assert.equal(f.calls[1].signal.aborted,false);
  assert.equal(f.retry().hidden,true);
  f.calls[1].resolve(empty());await settle();const html=f.results().innerHTML;
  old.reject(new Error('Obsolete retry error'));oldTimeout();await settle();f.tick(6500);
  assert.equal(f.results().innerHTML,html);assert.equal(f.status().textContent,'');assert.equal(f.results().getAttribute('aria-busy'),'false');assert.equal(f.timers.size,0);
});

test('changing a filter aborts the prior query; its late success cannot overwrite the new query error',async t=>{
  const f=fixture(t),panel=await f.mount();t.after(()=>panel.dispose());
  const old=f.calls[0],filter=f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='website');
  filter.fire('click');
  assert.equal(old.signal.aborted,true);assert.equal(f.calls.length,2);
  assert.equal(new URL(f.calls[1].url,'https://funtrack.test').searchParams.get('category'),'website');assert.equal(f.queries.at(-1).category,'website');assert.equal(filter.getAttribute('aria-pressed'),'true');
  f.calls[1].reject(new Error('Only the new filter failed'));await settle();
  const html=f.results().innerHTML,status=f.status().textContent;
  assert.equal(status,'Only the new filter failed');assert.match(html,/暂时没能加载作品/);assert(f.retry());
  old.resolve(empty());await settle();
  assert.equal(f.results().innerHTML,html);assert.equal(f.status().textContent,status);assert.equal(f.results().getAttribute('aria-busy'),'false');assert.equal(f.timers.size,0);
});

test('categories start on 全部作品, switch exclusively, and picking the active one again returns to 全部作品 without losing other Feed filters',async t=>{
  const f=fixture(t);await f.mount({mixed:true,initial:{type:'works',q:'rain',sort:'likes',following:'1'}});
  const filters=f.root.querySelectorAll('[data-filter]'),selected=()=>filters.filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.dataset.filter);
  const category=id=>filters.find(button=>button.dataset.filter===id);
  const active=()=>filters.filter(button=>button.classes.has('active')).map(button=>button.dataset.filter);
  assert.deepEqual(filters.map(button=>button.dataset.filter),['all','game','website']);
  assert.deepEqual(selected(),['all']);assert.deepEqual(active(),['all']);
  assert.equal(new URL(f.calls[0].url,'https://site.test').searchParams.get('category'),'all');
  category('all').fire('click');assert.equal(f.calls.length,1,'全部作品 is already selected: no new request');assert.deepEqual(f.queries,[]);
  category('website').fire('click');assert.deepEqual(selected(),['website']);assert.deepEqual(active(),['website']);
  category('game').fire('click');assert.deepEqual(selected(),['game']);assert(!category('website').classes.has('active'));
  const old=f.calls.at(-1),search=f.search;search.value=' rain garden ';search.fire('input');
  category('game').fire('click');
  assert.equal(old.signal.aborted,true);assert.deepEqual(selected(),['all']);assert.deepEqual(active(),['all']);
  const expected={q:'rain garden',source:'all',category:'all',sort:'likes',following:'1',type:'works'};
  assert.deepEqual(f.queries.at(-1),expected);
  assert.deepEqual(Object.fromEntries(new URL(f.calls.at(-1).url,'https://site.test').searchParams),{...expected,limit:'12'});
  const count=f.calls.length;f.tick(250);assert.equal(f.calls.length,count,'Toggling consumes the pending search');
  f.calls.at(-1).resolve(empty());await settle();const html=f.results().innerHTML;
  old.resolve({works:[{id:'stale-game'}],total:1,nextCursor:null});await settle();assert.equal(f.results().innerHTML,html);
  assert.equal(new URL(f.calls.at(-1).url,'https://site.test').searchParams.get('category'),'all');
  assert.deepEqual(selected(),['all']);
  category('website').fire('click');assert.deepEqual(selected(),['website']);
  category('all').fire('click');assert.deepEqual(selected(),['all']);assert.equal(f.queries.at(-1).category,'all');
});

test('category links and restored visits keep the same selection, including 全部作品 after toggling a category off',async t=>{
  const f=fixture(t),initial={type:'works',category:'website',sort:'newest'};
  const panel=await f.mount({mixed:true,initial});
  const selected=root=>root.querySelectorAll('[data-filter]').filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.dataset.filter);
  assert.deepEqual(selected(f.root),['website']);
  assert.equal(new URL(f.calls[0].url,'https://site.test').searchParams.get('category'),'website');
  f.calls[0].resolve({works:[{id:'website-work'}],total:1,nextCursor:null});await settle();panel.dispose();
  const returnedRoot=new Element(),returned=await f.mount({mixed:true,initial},returnedRoot);
  assert.equal(f.calls.length,1,'Returning restores the matching category cache');assert.deepEqual(selected(returnedRoot),['website']);
  returnedRoot.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='website').fire('click');
  const cleared={...f.queries.at(-1)};assert.equal(cleared.category,'all');assert.deepEqual(selected(returnedRoot),['all']);
  f.calls.at(-1).resolve({works:[{id:'website-work'},{id:'game-work'}],total:2,nextCursor:null});await settle();returned.dispose();
  const restoredRoot=new Element();await f.mount({mixed:true,initial:cleared},restoredRoot);
  assert.equal(f.calls.length,2);assert.deepEqual(selected(restoredRoot),['all']);
  assert.equal(restoredRoot.querySelector('.feed-grid').children.length,2,'The unfiltered visit must not restore the old category results');
});


test('sort selection updates its label and URL once, retains filters, and ignores a late previous response',async t=>{
  const f=fixture(t),panel=await f.mount();t.after(()=>panel.dispose());
  const search=f.search;search.value=' rain ';
  f.root.querySelectorAll('[data-filter]').find(b=>b.dataset.filter==='game').fire('click');
  const previous=f.calls.at(-1),sort=f.root.querySelectorAll('[data-sort]').find(b=>b.dataset.sort==='likes');
  sort.fire('click');
  const current=f.calls.at(-1),params=new URL(current.url,'https://funtrack.test').searchParams;
  assert.equal(previous.signal.aborted,true);assert.equal(params.get('sort'),'likes');assert.equal(params.get('q'),'rain');assert.equal(params.get('category'),'game');
  assert.equal(f.queries.at(-1).sort,'likes');assert.equal(f.root.querySelector('#work-sort-label').textContent,'最多点赞');
  assert.equal(sort.getAttribute('aria-pressed'),'true');assert.equal(f.root.querySelectorAll('[data-sort]').filter(b=>b.getAttribute('aria-pressed')==='true').length,1);
  assert.equal(f.root.querySelector('.feed-sort-menu').open,false);assert.equal(f.root.querySelector('#work-sort').focused,true);
  const count=f.calls.length;sort.fire('click');assert.equal(f.calls.length,count);
  current.resolve(empty());await settle();const html=f.results().innerHTML;
  previous.reject(new Error('Late obsolete sorting error'));await settle();assert.equal(f.results().innerHTML,html);assert.equal(f.status().textContent,'');
});

test('switching Feed scope retains search/type/sort, cancels debounced search, and ignores the old scope response',async t=>{
  const f=fixture(t);await f.mount({initial:{q:'old',source:'all',category:'game',sort:'comments'}});
  const old=f.calls[0],search=f.search;search.value=' rain ';search.fire('input');
  const scopes=f.root.querySelectorAll('[data-feed-scope]'),followed=scopes.find(button=>button.dataset.feedScope==='1');
  followed.fire('click');
  const params=new URL(f.calls[1].url,'https://funtrack.test').searchParams;
  assert.deepEqual(Object.fromEntries(params),{q:'rain',source:'all',category:'game',sort:'comments',following:'1',limit:'12'});
  assert.equal(old.signal.aborted,true);assert.deepEqual(f.queries.at(-1),{q:'rain',source:'all',category:'game',sort:'comments',following:'1'});
  assert.equal(followed.getAttribute('aria-pressed'),'true');assert.equal(scopes.filter(button=>button.getAttribute('aria-pressed')==='true').length,1);
  assert.equal(f.root.querySelector('.feed-sort-menu').open,false);assert.equal(f.root.querySelector('#work-sort').focused,true);
  assert.equal(f.root.querySelector('#work-sort-label').textContent,'最多讨论 · 关注');
  f.tick(250);assert.equal(f.calls.length,2,'The pending search must not issue another request');
  f.calls[1].resolve(empty());await settle();const html=f.results().innerHTML;
  old.resolve({works:[{id:'unfollowed-author-work'}],total:1,nextCursor:null});await settle();
  assert.equal(f.results().innerHTML,html);assert.equal(f.social.length,0,'Stale discovery results must not enter following state');
  followed.fire('click');assert.equal(followed.getAttribute('aria-pressed'),'false');assert.equal(new URL(f.calls.at(-1).url,'https://site.test').searchParams.get('following'),'0');
  assert.equal(f.root.querySelector('#work-sort-label').textContent,'最多讨论');
});

test('following empty state leads to creators; clearing filters retains following and the chosen order',async t=>{
  const f=fixture(t);await f.mount({initial:{following:'1',q:'rain',source:'all',category:'website',sort:'likes'}});
  f.calls[0].resolve(empty());await settle();
  assert.match(f.results().innerHTML,/没有找到作品/);assert.doesNotMatch(f.results().innerHTML,/href="#\/publish"/);
  f.results().fire('click',f.results().querySelector('[data-clear]'));
  const params=new URL(f.calls[1].url,'https://funtrack.test').searchParams;
  assert.equal(params.get('following'),'1');assert.equal(params.get('q'),'');assert.equal(params.get('source'),'all');assert.equal(params.get('sort'),'likes');assert.equal(params.get('category'),'all');
  assert.deepEqual(f.root.querySelectorAll('[data-filter]').filter(button=>button.getAttribute('aria-pressed')==='true'&&button.classes.has('active')).map(button=>button.dataset.filter),['all'],'Clearing filters returns to 全部作品');
  assert.equal(f.search.value,'');
  f.calls[1].resolve(empty());await settle();
  assert.match(f.results().innerHTML,/关注的人还没有公开作品/);assert.match(f.results().innerHTML,/href="#\/feed"/);assert.match(f.results().innerHTML,/发现作品/);
  assert.doesNotMatch(f.results().innerHTML,/href="#\/publish"/);
  f.root.querySelectorAll('[data-sort]').find(button=>button.dataset.sort==='newest').fire('click');
  f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='game').fire('click');
  const changed=new URL(f.calls.at(-1).url,'https://funtrack.test').searchParams;
  assert.equal(changed.get('following'),'1');assert.equal(changed.get('sort'),'newest');assert.equal(changed.get('category'),'game');
});

test('Feed visit cache separates public/following scope and user identity, then restores the matching view',async t=>{
  const f=fixture(t);const publicPanel=await f.mount();
  f.calls[0].resolve(empty());await settle();publicPanel.dispose();
  const followingRoot=new Element(),followingPanel=await f.mount({initial:{following:'1'}},followingRoot);
  assert.equal(f.calls.length,2,'The public visit cannot populate a followed Feed');
  f.calls[1].resolve(empty());await settle();followingPanel.dispose();
  const otherRoot=new Element(),otherPanel=await f.mount({initial:{following:'1'},userId:'another-user'},otherRoot);
  assert.equal(f.calls.length,3,'Followed Feed cache is private to its user');otherPanel.dispose();
  let restores=0;const restoredRoot=new Element();await f.mount({initial:{following:'1'},restoreScroll:()=>restores++},restoredRoot);
  assert.equal(f.calls.length,3);assert.match(restoredRoot.querySelector('#discovery-results').innerHTML,/关注的人还没有公开作品/);
  for(const callback of f.frames.values())callback();assert.equal(restores,1);
});

test('worksOnly renders complete author results and cached results without Feed controls or duplicate creator heading',async t=>{
  const f=fixture(t),options={authorId:'creator one',worksOnly:true,initial:{following:'1'}};
  const panel=await f.mount(options);
  const params=new URL(f.calls[0].url,'https://funtrack.test').searchParams;
  assert.equal(params.get('author'),'creator one');assert.equal(params.get('following'),'0');assert.equal(params.get('sort'),'newest');
  for(const selector of ['#author-name','.author-heading','.feed-heading','.feed-scope','#work-search','[data-sort]','[data-filter]'])assert.equal(f.root.querySelector(selector),null,selector);
  const works=[{id:'first',authorName:'Saved creator'},{id:'not-featured-on-card',authorName:'Saved creator'}];
  f.calls[0].resolve({works,total:2,nextCursor:null});await settle();
  assert.equal(f.status().textContent,'');assert.deepEqual(f.social,works);
  assert.match(f.results().innerHTML,/全部作品/);assert.deepEqual(f.root.querySelector('.feed-grid').children.map(tile=>tile.dataset.workId),works.map(work=>work.id));
  assert.equal(f.root.querySelector('.feed-grid').children[1].getAttribute('aria-setsize'),'2');
  panel.dispose();const restoredRoot=new Element();await f.mount(options,restoredRoot);
  assert.equal(f.calls.length,1,'Returning to the creator restores the complete author query');
  assert.equal(restoredRoot.querySelector('.feed-status').textContent,'');assert.equal(restoredRoot.querySelector('#author-name'),null);
  assert.deepEqual(restoredRoot.querySelector('.feed-grid').children.map(tile=>tile.dataset.workId),['first','not-featured-on-card']);
});

test('empty worksOnly author view remains a clean public portfolio empty state',async t=>{
  const f=fixture(t);await f.mount({authorId:'empty-creator',worksOnly:true,initial:{following:'1'}});
  f.calls[0].resolve(empty());await settle();
  assert.match(f.results().innerHTML,/还没有公开作品/);assert.doesNotMatch(f.results().innerHTML,/发布作品|发现创作者|关注的人/);
  assert.equal(f.root.querySelector('#load-works').hidden,true);assert.equal(f.results().getAttribute('aria-busy'),'false');
});

test('phase one has no card switch and ignores card items from an older server response',async t=>{
  const f=fixture(t);await f.mount({mixed:true,userId:null});
  assert.equal(f.root.querySelectorAll('[data-feed-type]').length,0);
  assert.equal(f.root.querySelector('.filters').hidden,false);
  const work={type:'work',id:'work-id'},card={type:'card',id:'card-id',name:'Creator',works:[]};
  f.calls[0].resolve({items:[card,work],works:[work],total:1,nextCursor:null});await settle();
  assert.equal(f.root.querySelector('.feed-grid').children.length,1);
  assert.equal(f.root.querySelector('.feed-grid').children[0].dataset.workId,'work-id');
  assert.deepEqual(f.social,[]);
});
test('retired card URLs normalize to works, keep filters and restore only the works cache',async t=>{
  const f=fixture(t),initial={type:'cards',q:'rain',sort:'newest',following:'1'};
  const panel=await f.mount({mixed:true,initial});
  assert.equal(f.queries.at(-1).type,'works');assert.equal(f.queries.at(-1).q,'rain');assert.equal(f.queries.at(-1).following,'1');
  assert.equal(new URL(f.calls[0].url,'https://site.test').searchParams.get('type'),'works');
  const work={id:'work-id'};f.calls[0].resolve({works:[work],total:1,nextCursor:null});await settle();panel.dispose();
  const returned=new Element();await f.mount({mixed:true,initial:{...initial,type:'works'}},returned);
  assert.equal(f.calls.length,1);assert.equal(returned.querySelector('.feed-grid').children[0].dataset.workId,'work-id');
  const root=new Element();await f.mount({mixed:true,initial:{type:'all',category:'game',sort:'likes'}},root);
  assert.equal(f.queries.at(-1).type,'works');assert.equal(root.querySelector('.filters').hidden,false);
  assert.equal(new URL(f.calls.at(-1).url,'https://site.test').searchParams.get('category'),'game');
});

test('Feed toolbar is one row of category chips (games, websites) and one menu for order and 只看关注; search lives in the header',async t=>{
  const f=fixture(t);await f.mount({mixed:true,initial:{following:'1'}});
  assert.deepEqual(f.root.querySelectorAll('[data-filter]').map(button=>button.dataset.filter),['all','game','website']);
  assert(/>全部<\/button>.*>游戏<\/button>.*>网站灵感<\/button>/.test(f.root.innerHTML));assert.doesNotMatch(f.root.innerHTML,/趣味互动/);
  assert.equal(f.root.querySelector('#work-search'),null,'Search is the header box passed in, not part of the toolbar');
  assert(f.root.querySelector('.feed-toolbar'));
  const html=f.root.innerHTML,order=['class="feed-controls feed-toolbar"','class="filters"','class="feed-sort-menu"','data-feed-scope="1"'].map(part=>html.indexOf(part));
  assert(order.every((at,index)=>at>=0&&(index===0||at>order[index-1])),'Chips and the menu share one toolbar: '+order);
  for(const selector of ['.feed-refresh','.feed-count','.feed-heading','.feed-type-row'])assert.equal(f.root.querySelector(selector),null,selector);
  assert.equal(f.root.querySelectorAll('[data-feed-scope]').length,1);
  assert.equal(f.root.querySelector('#work-sort-label').textContent,'推荐 · 关注');
  f.calls[0].resolve({works:[{id:'one'}],total:1,nextCursor:null});await settle();
  assert.equal(f.root.querySelector('.feed-count'),null,'The Feed does not show a result count');
});

test('看全部 on the Feed is one category at a time: no 全部 tab, no order menu, and a bare 看全部 link opens 游戏',async t=>{
  const f=fixture(t);await f.mount({mixed:true,shelves:true,initial:{view:'all',sort:'likes',following:'1'}});
  assert.deepEqual(f.root.querySelectorAll('[data-filter]').map(button=>button.dataset.filter),['game','website']);
  assert.equal(f.root.querySelector('.feed-sort-menu'),null);assert(f.root.querySelector('[data-feed-home]'),'← 发现 leads back to the front page');
  const params=new URL(f.calls.find(call=>/category=game/.test(call.url)).url,'https://site.test').searchParams;
  assert.equal(params.get('sort'),'recommended');assert.equal(params.get('following'),'0','An old 只看关注 link is not kept');assert.equal(params.get('view'),null,'view stays in the page address, not the API');
  const game=f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='game'),before=f.calls.length;
  game.fire('click');assert.equal(f.calls.length,before,'The picked category stays picked');
  f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='website').fire('click');
  assert.equal(f.queries.at(-1).category,'website');assert.equal(f.queries.at(-1).view,'all','Switching tabs stays on 看全部');
});

test('every page of the Feed wears the dot matrix, an author\'s page does not, and no page depends on it',async t=>{
  const f=fixture(t),log=[];
  const dots=root=>{log.push(['on',root===f.root,root.classes.has('feed-dots'),root.querySelectorAll('.feed-city').length]);return ()=>log.push(['off']);};
  // A page behind 看全部: the page is marked, the city's strip is its last thing, and feed-dots.js is handed the page.
  const panel=await f.mount({mixed:true,shelves:true,dots,initial:{view:'all',category:'game'}});
  assert.deepEqual(log,[['on',true,true,1]]);
  assert.match(f.root.innerHTML,/<div class="feed-pagination">.*<\/div><div class="feed-city" aria-hidden="true"><canvas><\/canvas><\/div>$/);
  // Changing tabs keeps the same page, so nothing is laid a second time; leaving takes it off once.
  f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='website').fire('click');
  assert.equal(log.length,1);
  panel.dispose();panel.dispose();assert.deepEqual(log.slice(1),[['off']]);
  // The front page is a page of the Feed too.
  const front=new Element(),home=await f.mount({mixed:true,shelves:true,workHero:()=>'',dots:root=>{log.push(['front',root===front,root.classes.has('feed-dots')]);return ()=>{};}},front);
  assert.deepEqual(log.at(-1),['front',true,true]);home.dispose();
  // An author's page uses the same list without the Feed's dress, even on an element that wore it a moment ago.
  const author=await f.mount({authorId:'someone',dots:()=>{throw new Error('not for an author\'s page');}},front);
  assert.equal(front.classes.has('feed-dots'),false);assert.equal(front.querySelectorAll('.feed-city').length,0);author.dispose();
  // If the dots cannot be drawn, the page is the same page.
  const plain=new Element();
  const broken=await f.mount({mixed:true,shelves:true,dots:()=>{throw new Error('no canvas');},initial:{view:'all'}},plain);
  assert.ok(plain.querySelector('#discovery-results'));assert.doesNotThrow(()=>broken.dispose());
});


test('看全部 pages by number alone: 12 a page, the page is in the query, a new tab starts at 1, and a page past the end shows the last',async t=>{
  const f=fixture(t),scrolls=[];globalThis.window.scrollTo=options=>scrolls.push(options);
  const tiles=count=>Array.from({length:count},(_,i)=>({id:'w'+i}));
  const pager=()=>f.root.querySelector('.feed-pages'),pages=()=>pager().querySelectorAll('[data-page]').map(button=>[button.dataset.page,button.getAttribute('aria-current')]);
  const param=(call,key)=>new URL(call.url,'https://site.test').searchParams.get(key);
  await f.mount({mixed:true,shelves:true,initial:{view:'all',category:'game',page:'2'}});
  assert.equal(param(f.calls[0],'page'),'2');assert.equal(param(f.calls[0],'limit'),'12');assert.equal(f.queries.length,0,'Opening a page does not rewrite the address');
  f.calls[0].resolve({works:tiles(12),total:30,nextCursor:'next',page:2});await settle();
  assert.equal(f.root.querySelector('#load-works').hidden,true,'看全部 has page numbers instead of 加载更多');
  assert.equal(pager().hidden,false);assert.equal(pager().getAttribute('aria-label'),'页码');
  assert.deepEqual(pages(),[['1',null],['2','page'],['3',null]],'1 2 3: the pages beside the current one are the steps back and forward');
  assert.doesNotMatch(pager().innerHTML,/上一页|下一页|<svg/);
  assert.equal(f.results().querySelector('[data-rendered-work]').getAttribute('aria-posinset'),'13','The first work of page 2 is the 13th');
  // A number moves to that page and back to the top of the page.
  pager().fire('click',pager().querySelectorAll('[data-page]').find(button=>button.dataset.page==='3'));
  assert.equal(f.queries.at(-1).page,'3');assert.equal(param(f.calls.at(-1),'page'),'3');assert.deepEqual(scrolls.at(-1),{top:0});
  f.calls.at(-1).resolve({works:tiles(6),total:30,nextCursor:null,page:3});await settle();
  assert.deepEqual(pages(),[['1',null],['2',null],['3','page']]);
  // Page 1 is the plain address.
  pager().fire('click',pager().querySelectorAll('[data-page]').find(button=>button.dataset.page==='1'));
  assert.equal(f.queries.at(-1).page,undefined);assert.equal(param(f.calls.at(-1),'page'),null);
  f.calls.at(-1).resolve({works:tiles(12),total:30,nextCursor:'next'});await settle();
  assert.deepEqual(pages()[0],['1','page']);
  // A page the reader is on never asks again; another tab starts at its first page.
  const before=f.calls.length;pager().fire('click',pager().querySelectorAll('[data-page]').find(button=>button.getAttribute('aria-current')==='page'));assert.equal(f.calls.length,before);
  pager().fire('click',pager().querySelectorAll('[data-page]').find(button=>button.dataset.page==='2'));f.calls.at(-1).resolve({works:tiles(12),total:30,nextCursor:'next',page:2});await settle();
  f.root.querySelectorAll('[data-filter]').find(button=>button.dataset.filter==='website').fire('click');
  assert.equal(f.queries.at(-1).category,'website');assert.equal(f.queries.at(-1).page,undefined);assert.equal(param(f.calls.at(-1),'page'),null);
  // One page needs no numbers.
  f.calls.at(-1).resolve({works:tiles(5),total:5,nextCursor:null});await settle();assert.equal(pager().hidden,true);
  // Works were taken down since the link was made: a page past the end opens the last one.
  await f.mount({mixed:true,shelves:true,initial:{view:'all',category:'game',page:'9'}},new Element());
  f.calls.at(-1).resolve({works:[],total:30,nextCursor:null,page:9});await settle();
  assert.equal(param(f.calls.at(-1),'page'),'3');
});

test('many pages keep the first, the last and the ones next to the current, with a gap between',async t=>{
  const f=fixture(t);await f.mount({mixed:true,shelves:true,initial:{view:'all',category:'game',page:'10'}});
  f.calls[0].resolve({works:[{id:'a'}],total:240,nextCursor:null,page:10});await settle();
  const pager=f.root.querySelector('.feed-pages'),numbers=html=>[...html.matchAll(/data-page="(\d+)"[^>]*>(\d+|…)</g)].map(match=>match[2]);
  assert.deepEqual(numbers(pager.innerHTML),['1','9','10','11','20']);assert.equal((pager.innerHTML.match(/feed-page-gap/g)||[]).length,2);
  const at=async(page,total)=>{const root=new Element();await f.mount({mixed:true,shelves:true,initial:{view:'all',category:'game',page}},root);f.calls.at(-1).resolve({works:[{id:'a'}],total,nextCursor:null});await settle();return numbers(root.querySelector('.feed-pages').innerHTML);};
  for(const [page,expected] of [['1',['1','2','3','4','5','20']],['3',['1','2','3','4','5','20']],['18',['1','16','17','18','19','20']],['20',['1','16','17','18','19','20']]])assert.deepEqual(await at(page,240),expected,page);
  assert.deepEqual(await at('4',84),['1','2','3','4','5','6','7'],'Seven pages or fewer are all shown');
});

test('only 看全部 is paged: the front page, a creator\'s works and a plain list keep 加载更多, and a page number elsewhere is ignored',async t=>{
  const f=fixture(t);await f.mount({mixed:true,initial:{page:'3'}});
  assert.equal(new URL(f.calls[0].url,'https://site.test').searchParams.get('page'),null);
  f.calls[0].resolve({works:[{id:'a'}],total:30,nextCursor:'next'});await settle();
  assert.equal(f.root.querySelector('#load-works').hidden,false);assert.equal(f.root.querySelector('.feed-pages').hidden,true);
});

test('a page number is a round button as wide as every button is tall',async()=>{
  const {readFile}=await import('node:fs/promises'),css=await readFile(new URL('../public/theme.css',import.meta.url),'utf8'),site=await readFile(new URL('../public/site.css',import.meta.url),'utf8');
  const tall=Number(/\.button,button\{min-height:(\d+)px/.exec(site)[1]),rule=/\.discovery-page \.feed-pages button\{([^}]*)\}/.exec(css)[1];
  assert.equal(Number(/min-width:(\d+)px/.exec(rule)[1]),tall,'The current page is a circle, not an oval');assert.equal(Number(/(?:^|;)height:(\d+)px/.exec(rule)[1]),tall);
  assert.match(rule,/border-radius:999px/);assert.doesNotMatch(css,/feed-page-step/,'No 上一页 / 下一页 left');
});

test('phone recommendations request mobile games on every page, without restricting global search',async t=>{
  const f=fixture(t);
  // A wide touch phone only matches the landscape branch.
  globalThis.matchMedia=query=>({matches:query.includes("(orientation:landscape)") && query.includes("(pointer:coarse)")});
  t.after(()=>{delete globalThis.matchMedia;});
  await f.mount({mixed:true,shelves:true});
  const params=()=>new URL(f.calls.at(-1).url,'https://site.test').searchParams;
  const check=()=>{
    assert.equal(params().get('category'),'game');
    assert.equal(params().get('device'),'mobile');
    assert.equal(params().get('type'),'works');
  };
  check();
  f.calls.at(-1).resolve({works:[{id:'one'}],total:2,nextCursor:'next'});await settle();
  f.root.querySelector('#load-works').fire('click');
  assert.equal(params().get('cursor'),'next');check();
  f.search.value='studio';f.search.fire('input');f.tick(250);
  assert.equal(params().get('category'),'all');
  assert.equal(params().has('device'),false);
  f.search.value='';f.search.fire('input');f.tick(250);check();
});
