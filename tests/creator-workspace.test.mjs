import test from 'node:test';
import assert from 'node:assert/strict';
import {creatorWorkspace, workspaceSection, createWorkspaceNavigation} from '../public/creator-workspace.js';
import {hasUpload,inboxRows} from '../public/work-inbox.js';
import {setLocale} from '../public/i18n.js';

test('workspace contains management subroutes, preserves work context and excludes public/guest views',()=>{
  for(const [path,section] of [['/studio','works'],['/studio/works','works'],['/studio/works/id/edit','works'],['/studio/works/id/versions/v1','works'],['/publish','works'],['/published/id','works'],['/cards','cards'],['/cards/me/preview','cards'],['/cards/templates/city','cards'],['/cards/covers/id','cards'],['/studio/data','data']]){
    const route={path,params:new URLSearchParams('work=retained')};
    assert.equal(workspaceSection(route),section);
    const html=creatorWorkspace('<h1>Current content</h1>',{route,user:{id:'owner/with?chars'},origin:'/author/owner%2Fwith%3Fchars'});
    assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
    if (['/studio','/studio/works','/cards','/studio/data'].includes(path)) assert.match(html,/#\/author\/owner%2Fwith%3Fchars"[^>]*.*返回个人主页<\/a>/);
    else assert.doesNotMatch(html,/studio-return/);
    assert.doesNotMatch(html,/creator-workspace-title|creator-workspace-links/);
    assert.doesNotMatch(html,/浏览 Feed|data-edit-profile/);
    // Three sections: works, cards, data. The 互动反馈 section is gone; interactions live behind the bell.
    const nav=/<nav class="creator-workspace-nav"[^>]*>(.*?)<\/nav>/.exec(html)[1];
    assert.deepEqual([...nav.matchAll(/<a href="#([^"]+)"/g)].map(match=>match[1]),['/studio/works','/cards','/studio/data']);
    assert.doesNotMatch(html,/studio\/feedback|互动反馈/);
    assert.match(html,/<h1>Current content<\/h1>/);
    assert.equal(route.params.get('work'),'retained');
    assert.equal(creatorWorkspace('sign in',{route}), 'sign in');
  }
  for(const path of ['/feed','/following','/card/someone','/author/me','/welcome','/notifications','/studio-unknown','/studio/feedback']){
    assert.equal(creatorWorkspace('content',{route:{path},user:{id:'me'}}),'content');
  }
  assert.equal(workspaceSection({path:'/cards',params:new URLSearchParams('following=1')}),null);
});

test('draft, archive and history subpages only keep the local return and section navigation',()=>{
  for(const [path,query] of [['/studio/works','inbox=1'],['/studio/works','state=archived'],['/cards','history=1&before=1'],['/cards','inbox=1']]){
    const html=creatorWorkspace('<a class="back">Back</a>',{route:{path,params:new URLSearchParams(query)},user:{id:'me'}});
    assert.doesNotMatch(html,/studio-return|creator-workspace-links|data-edit-profile/);
    assert.match(html,/class="back"/);
    assert.match(html,/aria-current="page"/);
  }
});

test('the work inbox detects resumable upload progress without modifying it',()=>{
  const defaults={key:'key',source:'html',step:0,name:' ',desc:'',url:''};
  assert.equal(hasUpload(defaults,null),false);
  for(const draft of [{...defaults,html:'<html></html>'},{...defaults,inbox:{id:'draft',revision:2}},{...defaults,name:'<script>private draft</script>'},{...defaults,githubURL:'https://github.com/owner/repo'},{...defaults,source:'folder',desc:'packed folder'},{...defaults,source:'url',url:'https://example.com'}]){
    const before=structuredClone(draft);
    assert.ok(hasUpload(draft,null));assert.equal(inboxRows(draft,[])[0].draft,draft);
    assert.deepEqual(draft,before);
  }
  assert.ok(hasUpload(defaults,{name:'selected.html'}));
});

test('workspace navigation localizes without a second draft banner',()=>{
  setLocale('en');
  try{
    const html=creatorWorkspace('',{route:{path:'/studio/works'},user:{id:'me'}});
    assert.match(html,/Back to Feed/);assert.doesNotMatch(html,/Browse Feed|data-edit-profile/);assert.doesNotMatch(html,/workspace-resume/);
    assert.doesNotMatch(html,/[\u3400-\u9fff]/);
  }finally{setLocale('zh-CN');}
});

test('workspace return links label the actual source and only point to supported internal routes', () => {
  const workspace = origin => creatorWorkspace('', {route:{path:'/cards'}, user:{id:'a'}, origin});
  for (const [origin,label] of [
    ['/feed?category=website&view=all','返回网站灵感'], ['/feed?category=game','返回游戏'],
    ['/feed?q=sky&category=game','返回搜索结果'], ['/card/abc','返回名片'], ['/work/abc','返回作品'],
    ['/favorites','返回收藏'], ['/following','返回关注列表'], ['/notifications','返回消息'],
  ]) {
    const html = workspace(origin);
    assert.ok(html.includes('href="#'+origin.replaceAll('&','&amp;')+'"'));
    assert.ok(html.includes(label));
  }
  for (const raw of ['https://example.com', '//example.com', '/studio/works', '/cards/me', null]) {
    assert.match(workspace(raw), /class="studio-return" href="#\/feed"/);
  }
  assert.doesNotMatch(workspace('/feed?q=" onmouseover="x'), /" onmouseover="/);
});

test('a studio visit retains its entry across tabs, detail returns and reload, isolated by account', () => {
  const main = {querySelector:()=>null};
  const history = {state:{other:true}, replaceState(value){this.state=value;}};
  const nav = createWorkspaceNavigation();
  const origin = '/author/clerk%3Auser';
  const works = {path:'/studio/works'};
  nav.beforeRoute(origin,works,'one',main);
  assert.equal(nav.origin('one',history),origin);
  assert.equal(history.state.other,true);
  const restored = createWorkspaceNavigation();
  assert.equal(restored.origin('one',history),origin);
  for (const [from, next] of [
    ['/studio/works',{path:'/cards'}], ['/cards',{path:'/card/old'}], ['/card/old',works],
    ['/studio/works',{path:'/work/player',params:new URLSearchParams('from=/studio/works')}],
    ['/work/player',works],
  ]) {
    nav.beforeRoute(from,next,'one',main);
    history.state=null;
    if (workspaceSection(next)) assert.equal(nav.origin('one',history),origin);
  }
  assert.equal(nav.origin('two',history),'/feed');
  nav.beforeRoute('/studio/works',{path:'/feed'},'two',main);
  nav.beforeRoute('/feed?q=rain',works,'two',main);
  history.state=null;
  assert.equal(nav.origin('two',history),'/feed?q=rain');
});

test('horizontal shelf position is restored once for the original Feed and creator', () => {
  const moves = [];
  const main = {querySelector:selector=>({
    scrollLeft:selector.includes('website') ? 540 : 110,
    scrollTo:({left})=>moves.push(left),
  })};
  const nav = createWorkspaceNavigation();
  for (const [path,owner] of [['/feed?q=rain','a'], ['/feed','b'], ['/feed','a']]) {
    nav.beforeRoute('/feed',{path:'/studio/works'},'a',main);
    nav.restoreShelves(main,path,owner);
    nav.restoreShelves(main,path,owner);
  }
  assert.deepEqual(moves,[110,540]);
});
