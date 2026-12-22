import test from 'node:test';
import assert from 'node:assert/strict';
import {authorHref} from '../public/work-tiles.js';
import {analyticsSource, createReturnNavigation} from '../public/return-navigation.js';
import {destination, paint, selectArt, workID} from '../public/return-link.js';

const route = raw => ({raw,path:raw.split('?')[0],params:new URLSearchParams(raw.split('?')[1])});
const historyEntry = () => ({state:{other:42},replaceState(next){this.state=next;}});
const link = (href='#/feed') => ({
  href, dataset:{}, classList:{add(){}}, querySelectorAll:()=>[],
  matches:selector=>selector==='a.back', closest:selector=>selector==='.card-builder-top',
  getAttribute(key){return this[key];}, setAttribute(key,value){this[key]=value;},
});
const page = node => ({
  querySelector:()=>null,
  querySelectorAll:selector=>selector.startsWith('a.back')?[node]:[],
});

test('the label follows the destination, including both draft boxes, history and search',()=>{
  for(const [path,key] of Object.entries({
    '/studio/works':'works','/studio/works?state=archived':'archive','/studio/works?inbox=1':'inbox',
    '/studio/works/example-1/versions':'history','/studio/data':'stats','/published/example-1':'published',
    '/cards':'cards','/cards?inbox=1':'cardInbox','/cards?history=1&before=cursor':'cardHistory',
    '/cards/me?addWork=example-1&from=works':'choice','/cards/me/preview?append=example-1':'preview',
    '/card/card-1':'card','/cards/card-2':'card','/work/example-1':'detail','/author/creator-1':'user',
    '/feed':'feed','/feed?category=website':'website','/feed?category=game':'game',
    '/feed?category=game&q=ocean':'search','/favorites':'favorites','/following':'following',
    '/notifications':'notifications','/welcome':'welcome','/unknown':'unknown',
  })) assert.equal(destination('#'+path),key,path);
  for(const path of ['/studio/works/w1/edit','/work/w1','/cards/me?addWork=w1','/cards/me/preview?append=w1','/studio/data?work=w1']){
    assert.equal(workID(path),'w1');
  }
});

test('analytics distinguishes list, archive and exact detail; unknown or missing sources drill up',()=>{
  const original='/work/example-1?from=%2Ffeed%3Fq%3Drain';
  const params=via=>new URLSearchParams({via,work:'example-1'});
  assert.equal(analyticsSource(params('works'),original).path,'/studio/works');
  assert.equal(analyticsSource(params('archive'),original).path,'/studio/works?state=archived');
  assert.equal(analyticsSource(params('detail'),original).path,original);
  for(const other of ['/work/example-10','//example.net/','/cards',null]){
    assert.equal(analyticsSource(params('detail'),other).path,'/work/example-1?from=%2Fstudio%2Fworks');
  }
  for(const via of ['','//example.net','/notifications','stats']){
    assert.equal(analyticsSource(params(via),original),null);
  }
  assert.equal(analyticsSource(new URLSearchParams('via=works'),original),null);
});

test('changing metrics, switching works and reloading retain the starting detail until all works is chosen',()=>{
  const history=historyEntry(), exits=[], before='/work/example-1?from=%2Ffeed%3Fcategory%3Dwebsite';
  const nav=createReturnNavigation();
  nav.beforeRoute(before,route('/studio/data?work=example-1&via=detail'),'a',page(),history);
  const changed=new URLSearchParams('days=30&work=example-2&metric=pv');
  nav.analytics([],path=>exits.push(path),history).sync(changed);
  assert.equal(changed.get('via'),'detail');
  assert.equal(history.state.other,42);
  const after=createReturnNavigation();
  after.beforeRoute('',route('/studio/data?'+changed),'a',page(),history);
  const back=after.analytics([],path=>exits.push(path),history);
  assert.equal(back.exit(),true);
  assert.deepEqual(exits,[before]);
  back.sync(new URLSearchParams('days=30'));
  assert.equal(back.exit(),false);
  const next=new URLSearchParams('days=30&work=example-2');
  back.sync(next);
  assert.equal(next.has('via'),false);
  assert.equal(history.state.returnSource.analytics,undefined);
});

test('return to the actual draft or history page without intercepting an explicit card choice',()=>{
  for(const source of ['/cards?inbox=1','/cards?history=1&before=cursor']){
    const nav=createReturnNavigation(), node=link('#/cards'), root=page(node);
    const editor=route('/cards/me'), profile=route('/cards/me/template');
    nav.beforeRoute(source,editor,'a',root,historyEntry());
    nav.beforeRoute(editor.raw,profile,'a',root,historyEntry());
    nav.decorate(root,profile,{id:'a'});
    assert.equal(node.href,'#'+source);
    const choice='#/cards/me?addWork=example-1&from=published';
    node.href=choice;
    nav.decorate(root,profile,{id:'a'});
    assert.equal(node.href,choice);
    node.href='#/cards';
    nav.decorate(root,profile,{id:'b'});
    assert.equal(node.href,'#/cards');
  }
});

test('profile parent survives reload, is scoped to its account and cannot be a foreign site or a loop',()=>{
  const nav=createReturnNavigation(), history=historyEntry(), profile=route('/author/sun');
  const from='/feed?q='+encodeURIComponent('月光');
  nav.beforeRoute(from,profile,'a',page(),history);
  for(const [owner,previous,expected] of [['a','',from],['b','','/feed'],['b','//example.org/','/feed'],['b','/work/w?from=%2Fauthor%2Fsun','/feed']]){
    const next=createReturnNavigation(), node=link();
    next.beforeRoute(previous,profile,owner,page(node),history);
    next.decorate(page(node),profile,{id:owner});
    assert.equal(node.href,'#'+expected);
  }
});

test('miniatures put the actual work first, deduplicate, and fall back without an image or on error',t=>{
  const saved=globalThis.location;
  globalThis.location={origin:'https://local.test'};
  t.after(()=>{if(saved)globalThis.location=saved;else delete globalThis.location;});
  const visible=['a','b','a','c','d'].map(id=>({id,src:'/media/'+id}));
  visible.unshift({id:'other',src:'https://example.org/other'});
  assert.deepEqual(selectArt('works','d',visible),['d','a','b'].map(id=>'https://local.test/media/'+id));
  assert.deepEqual(selectArt('works','other',visible),[]);
  assert.deepEqual(selectArt('works','unknown',visible),[]);
  const node=link(), img={};
  node.querySelectorAll=()=>[img];
  node.contains=()=>true;
  paint(node,{key:'works',id:'d',visible});
  assert.equal(node.dataset.look,'c');
  assert.doesNotMatch(node.innerHTML,/example\.org/);
  img.onerror();
  assert.equal(node.dataset.look,'b');
  assert.doesNotMatch(node.innerHTML,/<img/);
});

test('compact and illustrated links have localized names, text only queries and first-party avatars',()=>{
  for(const en of [false,true]){
    const node=link();
    paint(node,{key:'search',query:'<img onerror="bad">',en});
    assert.doesNotMatch(node.innerHTML,/<img/);
    assert.match(node.innerHTML,/&lt;img/);
    assert.match(node['aria-label'],en?/Results/:/搜索结果/);
    paint(node,{key:'cards',user:{name:'<',avatarUrl:'https://example.org/me'},en});
    assert.doesNotMatch(node.innerHTML,/example\.org/);
    assert.match(node.innerHTML,/&lt;/);
    paint(node,{key:'detail',style:'b',en});
    assert.equal(node.dataset.look,'b');
    assert.match(node['aria-label'],en?/Work details/:/作品详情/);
  }
});

test('author links carry their public search or detail origin without nesting a cycle or an editor route',()=>{
  const search='/feed?category=game&q='+encodeURIComponent('月夜');
  assert.equal(authorHref('my/id',search),'#/author/my%2Fid?from='+encodeURIComponent(search));
  const from='/work/work-one?from=%2Ffeed';
  assert.equal(authorHref('id',from),'#/author/id?from='+encodeURIComponent(from));
  for (const path of ['/work/work-one?from=%2Fauthor%2Fid','/work/work-one?from=%2Fcards%2Fme%2Fpreview','/cards/me/preview','//other.test','/studio/works']) {
    assert.equal(authorHref('id',path),'#/author/id');
  }
});

test('returning to a secondary page does not turn the page just left into its own return target',()=>{
  const nav=createReturnNavigation(), node=link(), root=page(node);
  nav.beforeRoute('/favorites',route('/following'),'a',root,historyEntry());
  nav.decorate(root,route('/following'),{id:'a'});
  assert.equal(node.href,'#/favorites');
  node.href='#/feed';
  nav.beforeRoute('/following',route('/favorites'),'a',root,historyEntry());
  nav.decorate(root,route('/favorites'),{id:'a'});
  assert.equal(node.href,'#/feed');
});
