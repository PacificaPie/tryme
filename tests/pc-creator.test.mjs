import test from 'node:test';
import assert from 'node:assert/strict';
import {workPublicationDate, publishLink, needsUploadChoice, canSkipSourceReview, creatorBackTarget, previousSiteEntry, creatorRoute, gameEntry, mountHtmlDrop, mountHeaderFade} from '../public/pc-creator.js';
import {workspaceSection} from '../public/creator-workspace.js';

test('creator chrome applies only to management, following and interaction routes', () => {
  const surface = path => creatorRoute(path, workspaceSection({path}));
  for (const path of ['/studio/works','/studio/works/abc/edit','/studio/data','/published/123','/cards']) {
    assert.equal(surface(path), 'studio');
  }
  for (const path of ['/feed','/author/a','/work/b','/card/1','/welcome']) assert.equal(surface(path),'');
  for (const path of ['/following','/notifications','/publish']) assert.equal(surface(path),path.slice(1));
});

test('back uses the prior TryMe page, never an unrelated page or a self-loop', () => {
  const current=new URL('https://example.test/site.html#/studio/works');
  const previous=url=>previousSiteEntry({currentEntry:{index:1},entries:()=>[{url}]},current);
  for(const path of ['/site.html','/site.html?rev=test','/site.html#/feed?view=recent','/site.html#/author/Bingo','/c/abc','/u/abc']){
    const url=new URL(path,current).href;
    assert.equal(previous(url)?.url,url);
  }
  for(const url of [current.href,'https://example.test/site.html#main','https://example.test/login','https://other.test/site.html#/feed',undefined]){
    assert.equal(previous(url),null);
  }
  assert.equal(previousSiteEntry(null,current),null);
});

test('only the explicit game shortcut may preselect a type, and never over a saved draft', () => {
  const route = {params:new URLSearchParams('category=game')};
  assert.equal(gameEntry(route,{source:'html',name:'',desc:''}),true);
  assert.equal(gameEntry({params:new URLSearchParams()},{}),false);
  for (const key of ['name','desc','category','html','htmlName','media','fromAgent','url','githubURL','inbox','upload']) {
    assert.equal(gameEntry(route,{[key]:'saved'}),false,key);
  }
});

test('HTML drop delegates to the native change handler once, rejecting multiple files, disabled and hidden targets', t => {
  const events={}, errors=[], changes=[];
  const input={dispatchEvent:e=>changes.push([e.type,input.files])};
  let visible=true;
  const prompt={getClientRects:()=>visible?[{}]:[]};
  const field={
    querySelector:s=>s==='#game-file'?input:{append(){}},
    addEventListener:(kind,fn)=>{events[kind]=fn;},
    classList:{remove(){}},
  };
  const original=globalThis.document;
  globalThis.document={createElement:()=>prompt};
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  mountHtmlDrop(field,message=>errors.push(message));
  const files=[new File(['hi'],'sample.html')];
  const drop=items=>events.drop({preventDefault(){},dataTransfer:{files:items}});
  drop([...files,...files]);
  input.disabled=true;drop(files);
  input.disabled=false;visible=false;drop(files);
  visible=true;drop(files);
  assert.equal(errors.length,1);
  assert.deepEqual(changes,[['change',files]]);
});

test('header fades in both directions, with clamping and no work on public routes', t => {
  let scroll;
  const seen=[],frames=[];
  const root={dataset:{creatorRoute:'studio'}};
  globalThis.document={documentElement:root};
  globalThis.window={scrollY:0,addEventListener:(_,fn)=>{scroll=fn;}};
  globalThis.requestAnimationFrame=fn=>frames.push(fn);
  t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.requestAnimationFrame;});
  const sync=mountHeaderFade({style:{setProperty:(key,value)=>seen.push(Number(value))}});
  sync();
  for(const y of [45,200,45,-10]){
    window.scrollY=y;scroll();scroll();assert.equal(frames.length,1);frames.pop()();
  }
  delete root.dataset.creatorRoute;scroll();
  assert.deepEqual(seen,[0,.5,1,.5,0]);
  assert.equal(frames.length,0);
});

test('the PC header follows the current route and prioritizes the open analytics detail', () => {
  const studio = {href:'#/following'}, analytics = {}, editor = {href:'#/studio/works?state=archived'};
  let link = studio, drillDown = null;
  const main = {querySelector(selector) {
    if (selector === '[data-an-back]:not([hidden])') return drillDown;
    if (selector.includes('a.back') && selector.includes('a.studio-return')) return link;
    throw new Error('Unexpected back target: '+selector);
  }};
  assert.equal(creatorBackTarget(main),studio);
  drillDown = analytics;
  assert.equal(creatorBackTarget(main),analytics);
  drillDown = null;
  link = editor;
  assert.equal(creatorBackTarget(main),editor);
  link = null;
  assert.equal(creatorBackTarget(main),null);
});

test('quick upload only starts from a new work, never a draft or an Agent handoff', () => {
  const fresh={source:'html',step:0,category:'game'};
  assert.ok(needsUploadChoice(fresh,null,new URLSearchParams('category=game')));
  for(const saved of [{name:'Test'},{step:1},{upload:{id:'saved'}},{source:'folder'},{githubURL:'saved'},
    {media:{}},{url:'https://example.org'},{fromAgent:{id:'saved'}},{htmlName:'restored.html'}]){
    assert.equal(needsUploadChoice({...fresh,...saved},null),false);
  }
  assert.equal(needsUploadChoice(fresh,{name:'local.html'}),false);
  for(const query of ['agent=handoff','from=inbox'])assert.equal(needsUploadChoice(fresh,null,new URLSearchParams(query)),false);
});

test('local uploads may advance to details only for the current file or a clean pack with an entry',()=>{
  assert.ok(canSkipSourceReview({source:'html'},'html'));
  assert.ok(canSkipSourceReview({source:'folder',folderPack:{entry:'index.html',warnings:[]}},'folder'));
  for(const folderPack of [undefined,{}, {entry:'game.html',warnings:[{code:'WARN'}]}]){
    assert.equal(canSkipSourceReview({source:'folder',folderPack},'folder'),false);
  }
  assert.equal(canSkipSourceReview({source:'url'},'html'),false);
  assert.equal(canSkipSourceReview({source:'html',step:1},'html'),false);
  for(const source of ['runtime','github','url'])assert.equal(canSkipSourceReview({source},source),false);
});

test('the link field keeps live websites and GitHub Pages separate from repository imports',()=>{
  for(const url of ['https://game.example/play?a=1#start','https://user.github.io/play/','https://github.com.example.org/play','http://example.org/game']){
    assert.deepEqual(publishLink(url),{source:'url',href:url});
  }
  assert.deepEqual(publishLink('  user.github.io/game  '),{source:'url',href:'https://user.github.io/game'});
  assert.deepEqual(publishLink('github.com/owner/game#readme'),{source:'github',href:'https://github.com/owner/game'});
  for(const url of ['https://github.com/owner/game/blob/main/game.html','https://raw.githubusercontent.com/owner/game/main/index.htm']){
    assert.deepEqual(publishLink(url),{source:'github',href:url});
  }
});

test('the link field blocks invalid input and unsupported GitHub paths before opening a source',()=>{
  for(const text of ['', 'not a URL','https://','file:///tmp/x.html','javascript:alert(1)','ftp://example.org','https://name:pass@example.org']){
    assert.equal(publishLink(text),null);
  }
  for(const text of ['github.com/author','https://github.com/author/game/issues','https://raw.githubusercontent.com/author/game/main/readme.md']){
    assert.deepEqual(publishLink(text),{error:'github'});
  }
});

test('desktop account actions are shared, ordered and limited to supplied destinations', async () => {
  const {accountActions} = await import('../public/pc-header.js');
  const base = {following:'#/following',saved:'#/favorites',studio:'#/studio/works'};
  const destinations = links => accountActions(links).map(action => action.link);
  assert.deepEqual(destinations({...base,canOperate:true,card:'#/cards'}),Object.values(base));
  assert.deepEqual(destinations({...base,welcome:'#/welcome',phone:'/auth/bind'}),
    [...Object.values(base),'#/welcome','/auth/bind']);
  assert.deepEqual(destinations({...base,operations:'/operations.html'}),
    [...Object.values(base),'/operations.html']);
});

test('studio publication date preserves local time, includes past years and rejects invalid values', () => {
  const date = new Date(2025, 5, 1, 13, 26);
  const stamp = workPublicationDate(date.toISOString(), date);
  assert.equal(stamp.iso, date.toISOString());
  assert.doesNotMatch(stamp.short, /2025/);
  assert.match(stamp.label, /2025.*13:26/);
  assert.equal(stamp.time, '13:26');
  assert.doesNotMatch(stamp.label, /GMT|UTC/);
  assert.equal(workPublicationDate(new Date(2025, 5, 1, 0, 8), date).time, '00:08');
  assert.deepEqual(workPublicationDate(date.getTime() / 1000, date), stamp);
  assert.match(workPublicationDate(date.getTime(), new Date(2026, 0, 1)).short, /2025/);
  for (const value of [null, undefined, '', 'not-a-time']) assert.equal(workPublicationDate(value), null);
});
