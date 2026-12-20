import test from 'node:test';
import assert from 'node:assert/strict';
import {creatorWorkspace, workspaceSection, publishResumeMarkup} from '../public/creator-workspace.js';
import {setLocale} from '../public/i18n.js';

test('workspace contains management subroutes, preserves work context and excludes public/guest views',()=>{
  for(const [path,section] of [['/studio','works'],['/studio/works','works'],['/studio/works/id/edit','works'],['/studio/works/id/versions/v1','works'],['/publish','works'],['/published/id','works'],['/cards','cards'],['/cards/me/preview','cards'],['/cards/templates/city','cards'],['/cards/covers/id','cards'],['/studio/data','data']]){
    const route={path,params:new URLSearchParams('work=retained')};
    assert.equal(workspaceSection(route),section);
    const html=creatorWorkspace('<h1>Current content</h1>',{route,user:{id:'owner/with?chars'}});
    assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
    if (['/studio','/studio/works','/cards','/studio/data'].includes(path)) assert.match(html,/#\/author\/owner%2Fwith%3Fchars"[^>]*>前往个人主页 ↗<\/a>/);
    else assert.doesNotMatch(html,/creator-workspace-links/);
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
    assert.doesNotMatch(html,/creator-workspace-links|data-edit-profile/);
    assert.match(html,/class="back"/);
    assert.match(html,/aria-current="page"/);
  }
});

test('resuming publishing ignores default metadata and does not expose or modify draft content',()=>{
  const defaults={key:'key',source:'html',step:0,name:' ',desc:'',url:''};
  assert.equal(publishResumeMarkup(defaults),'');
  for(const draft of [{...defaults,name:'<script>private draft</script>'},{...defaults,githubURL:'https://github.com/owner/repo'},{...defaults,source:'folder',desc:'packed folder'},{...defaults,source:'url',url:'https://example.com'}]){
    const before=structuredClone(draft),html=publishResumeMarkup(draft);
    assert.match(html,/href="#\/publish"/);assert.doesNotMatch(html,/script|private draft|github.com|example.com|packed folder/);
    assert.deepEqual(draft,before);
  }
  assert.match(publishResumeMarkup(defaults,{name:'selected.html'}),/href="#\/publish"/);
});

test('workspace navigation and draft continuation localize together',()=>{
  setLocale('en');
  try{
    const html=creatorWorkspace(publishResumeMarkup({name:'Draft'}),{route:{path:'/studio/works'},user:{id:'me'}});
    assert.match(html,/Go to profile ↗/);assert.match(html,/Browse Feed/);assert.match(html,/Continue draft/);
    assert.doesNotMatch(html,/[\u3400-\u9fff]/);
  }finally{setLocale('zh-CN');}
});
