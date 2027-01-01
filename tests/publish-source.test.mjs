import {runtimeUploadMarkup} from '../public/runtime-upload.js';
import {UPLOAD_REQUEST_TIMEOUT_MS} from '../public/request-recovery.js';
import {COVER_UPLOAD_HINT,coverFileError} from '../public/cover-rules.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {t,setLocale} from '../public/i18n.js';
import {normalizePublishDraft} from '../public/publish-wizard.js';
import {NEW_CARD_STYLE} from '../public/card-templates.js';
import {sourceForm,publishSourceKey} from '../public/publish-draft.js';
import {folderFieldMarkup,folderSummary} from '../public/folder-upload.js';
import {publishPromptsMarkup,publishPrompt} from '../public/publish-prompts.js';
import {publishAiCoverMarkup} from '../public/publish-ai.js';
import {SUGGESTED_CLASS} from '../public/publish-desc.js';
import {PICKABLE_CATEGORIES} from '../public/work-categories.js';
import {HTML_UPLOAD_HINT,htmlFileError,uploadSizeHint} from '../public/import-status.js';
// The page registers these while loading its other modules.
import '../public/site.messages.js';
import {needsUploadChoice,gameEntry} from '../public/pc-creator.js';
import {hasUpload} from '../public/work-inbox.js';
import '../public/creator-module.messages.js';
import '../public/discovery-messages.js';
import '../public/work-edit.messages.js';

// Execute the production functions of the publish page. Only the browser page,
// storage and network around them are stand-ins.
const site=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const production=(...names)=>names.map(name=>{const node=site.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);assert(node,name);return node.getText(site);}).join('\n');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');

function publishForm(locale,draft={name:'',desc:'',source:'html',key:'k'}){
  setLocale(locale);
  try{
    let html='';
    const context=vm.createContext({needsUploadChoice,gameEntry,publishFile:null,phoneFile:null,autosaver:null,t,esc,PICKABLE_CATEGORIES,COVER_UPLOAD_HINT,HTML_UPLOAD_HINT,uploadSizeHint,folderFieldMarkup,runtimeUploadMarkup,publishPromptsMarkup,publishAiCoverMarkup,SUGGESTED_CLASS,publishDraft:draft,coverFile:null,coverPreview:'',
      refreshCoverPreview(){},fileStore:async()=>{},savePublish(){},applyHTML:markup=>{html=markup;return false;}});
    vm.runInContext(production('head','renderPublish'),context);context.renderPublish(1);
    return html;
  }finally{setLocale('zh-CN');}
}
test('the publish form offers a single HTML file, a folder, a GitHub project or a live website',()=>{
  const zh=publishForm('zh-CN');
  assert.match(zh,/data-runtime-option hidden/);
  assert.match(zh,/id="runtime-field"/);
  assert.equal(zh.match(/class="source-recommended"/g)?.length,2);
  for (const value of ['html','folder']) assert.match(zh,new RegExp('value="'+value+'" [^>]*>[^<]+<span class="source-recommended">推荐</span>'));
  const sources=[...zh.replaceAll('<span class="source-recommended">推荐</span>','').matchAll(/<label><input type="radio" name="source" value="([^"]+)" ([^>]*)>([^<]+)<\/label>/g)].map(match=>[match[1],match[3],match[2].trim()]);
  assert.deepEqual(sources,[['html','单个 HTML 文件','checked'],['folder','文件夹',''],['github','GitHub 项目',''],['url','游戏链接','']]);
  for(const id of ['html-field','folder-field','github-field','url-field','game-file','folder-input','github-url','publish-url','publish-prompts'])assert.equal(zh.split('id="'+id+'"').length-1,1,id);
  assert.match(zh,/<input id="folder-input" type="file" webkitdirectory multiple>/);assert.match(zh,/<input id="game-file" type="file" accept="\.html,\.htm,text\/html">/);
  assert.match(zh,/<label for="publish-url">游戏链接<\/label><input id="publish-url" name="url" type="url" placeholder="https:\/\/" value=""><small id="embed-status" role="status" aria-live="polite"><\/small>/);
  // The prompt block follows the selected source of the draft.
  assert(zh.includes(esc(publishPrompt('html','zh-CN'))));assert.doesNotMatch(zh,/<section id="publish-prompts"[^>]* hidden>/);
  assert(publishForm('zh-CN',{name:'',desc:'',source:'folder',key:'k'}).includes(esc(publishPrompt('folder','zh-CN'))));
  assert(publishForm('zh-CN',{name:'',desc:'',source:'github',key:'k'}).includes(esc(publishPrompt('github','zh-CN'))));
  assert.match(publishForm('zh-CN',{name:'',desc:'',source:'folder',key:'k'}),/value="folder" checked/);
  // A link needs no packaging, so that source shows its address and no prompt.
  const link=publishForm('zh-CN',{name:'',desc:'',source:'url',url:'https://my-site.vercel.app/?a=1&b="2"',key:'k'});
  assert.match(link,/value="url" checked/);assert.match(link,/<section id="publish-prompts"[^>]* hidden>/);
  assert(link.includes('value="https://my-site.vercel.app/?a=1&amp;b=&quot;2&quot;"'));
  // Every label of the form has an English version.
  const en=publishForm('en');
  assert.deepEqual([...en.matchAll(/name="source" value="([^"]+)" [^>]*>([^<]+)</g)].map(match=>[match[1],match[2]]),[['html','Single HTML file'],['folder','Folder'],['github','GitHub project'],['url','Game link'],['runtime','Connected work']]);
  assert.doesNotMatch(en,chinese);assert(en.includes(esc(publishPrompt('html','en'))));
});

test('a file source sends the hosted HTML file, a GitHub import its build, a link only its address',async()=>{
  const file=new File(['<!doctype html><html></html>'],'site.html',{type:'text/html'}),state={build:null,ready:false};
  const context=vm.createContext({autosaver:null,publishDraft:{},publishUploadDraft:null,publishFile:file,matchingBuild:()=>state.build,githubReady:()=>state.ready});
  vm.runInContext(production('publishSource'),context);
  const keys=[];
  for(const source of ['html','folder','runtime',undefined,'zip']){
    context.publishDraft={source,url:'https://my-site.vercel.app/',name:'x'};
    const input=context.publishSource();
    assert.deepEqual({...input},{source:'html',manualMediaOnly:source==='runtime',buildId:null,file});assert.equal('url' in input,false);
    const form=sourceForm(input);
    assert.equal(form.get('source'),'html');assert.equal(form.has('url'),false);assert.equal(form.get('file').name,'site.html');
    keys.push(await publishSourceKey(input));
  }
  // The same bytes keep one private draft when the creator moves between the file and folder tabs.
  assert.equal(new Set(keys).size,1);assert.match(keys[0],/^html:[0-9a-f]{64}$/);
  // A link sends its address and nothing of a file chosen earlier in another tab.
  context.publishDraft={source:'url',url:' https://my-site.vercel.app/ ',name:'x'};
  const link=context.publishSource();
  assert.deepEqual({...link},{source:'url',url:' https://my-site.vercel.app/ ',buildId:null,file:null});
  const sent=sourceForm(link);
  assert.equal(sent.get('source'),'url');assert.equal(sent.get('url'),'https://my-site.vercel.app/');assert.equal(sent.has('file'),false);assert.equal(sent.has('buildId'),false);
  assert.match(await publishSourceKey(link),/^url:/);assert.notEqual(await publishSourceKey(link),keys[0]);
  context.publishDraft={source:'github',url:'https://my-site.vercel.app/'};state.build={status:'ready',id:'build-1'};state.ready=true;
  assert.deepEqual({...context.publishSource()},{source:'github',manualMediaOnly:false,buildId:'build-1',file:null});
  assert.equal(sourceForm(context.publishSource()).get('buildId'),'build-1');assert.equal(sourceForm(context.publishSource()).has('url'),false);
  state.build=null;assert.deepEqual({...context.publishSource()},{source:'github',manualMediaOnly:false,buildId:null,file});
  state.ready=false;assert.deepEqual({...context.publishSource()},{source:'github',manualMediaOnly:false,buildId:null,file:null});
});

function submission(draft,file){
  const requests=[],context=vm.createContext({autosaver:null,UPLOAD_REQUEST_TIMEOUT_MS,FormData,File,URL,encodeURIComponent,publishDraft:draft,publishFile:file,coverFile:null,publishPending:false,githubPending:false,publishError:'',publishFailure:null,
    draftOwner:'owner',me:{id:'owner'},uid:()=>'next-key',htmlFileError,coverFileError,sourceForm,matchingBuild:()=>null,githubReady:()=>false,
    publishUploadDraft:{canPublish:true,choices:()=>({draftId:'draft-1',coverChoice:'skip',videoChoice:'skip'})},publishedCardPrompt:{published(){}},
    api:async(path,options)=>{requests.push({path,options});return {work:{id:'work-12345678',authorId:'owner'}};},
    stopBuildPolling(){},refreshPublishState(){},refreshCoverPreview(){},savePublish(){},fileStore:async()=>{},clearDiscovery(){},
    route:()=>({path:'/publish'}),go(){},notify(){},t:value=>value,importErrorText:error=>error.message});
  vm.runInContext(production('safeExternal','publishSource','submitPublish'),context);
  return {context,requests};
}
test('submitting publishes the packed file of a folder, or the address of a link',async()=>{
  const packed=new File(['<!doctype html><html><body>packed</body></html>'],'coin-game.html',{type:'text/html'});
  for(const source of ['folder','html']){
    const f=submission({source,name:' 金币小游戏 ',desc:' 介绍 ',category:'game',devices:'desktop',key:'request-key',url:'https://my-site.vercel.app/'},packed);
    await f.context.submitPublish();
    assert.equal(f.requests.length,1,source);
    const {path,options}=f.requests[0],body=options.body;
    assert.equal(path,'/api/works');assert.equal(options.headers['Idempotency-Key'],'request-key');
    assert.equal(body.get('devices'),'desktop');
    assert.equal(body.get('source'),'html',source);assert.equal(body.has('url'),false,source);assert.equal(await body.get('file').text(),await packed.text());
    assert.deepEqual([body.get('name'),body.get('desc'),body.get('category'),body.get('draftId')],['金币小游戏','介绍','game','draft-1']);
    // After publishing the draft starts again as an empty file upload.
    assert.deepEqual({...f.context.publishDraft},{name:'',desc:'',source:'html',url:'',key:'next-key'});
  }
  // A link is published as an address; a file selected earlier in another tab is not sent with it.
  const link=submission({source:'url',name:' 我的网站 ',desc:' 介绍 ',category:'website',key:'request-key',url:'https://my-site.vercel.app/'},packed);
  await link.context.submitPublish();
  assert.equal(link.requests.length,1);
  const sent=link.requests[0].options.body;
  assert.equal(sent.get('source'),'url');assert.equal(sent.get('url'),'https://my-site.vercel.app/');assert.equal(sent.has('file'),false);
  assert.deepEqual([sent.get('name'),sent.get('desc'),sent.get('category'),sent.get('draftId')],['我的网站','介绍','game','draft-1']);
  assert.deepEqual({...link.context.publishDraft},{name:'',desc:'',source:'html',url:'',key:'next-key'});
  const cases=[[{source:'folder',devices:''},'请选择至少一种支持设备。'],[{source:'folder'},'请先选择游戏文件夹。'],[{source:'html'},'请先选择 HTML 文件。'],[{source:'github'},'请先完成当前 GitHub 项目的导入。'],
    [{source:'url',url:''},'请输入完整的 http:// 或 https:// 链接。'],[{source:'url',url:'example.com'},'请输入完整的 http:// 或 https:// 链接。'],[{source:'url',url:'https://user:secret@example.com/'},'请输入完整的 http:// 或 https:// 链接。'],
    [{source:'url',url:'https://github.com/owner/repo'},'这是 GitHub 仓库页面，请选择 GitHub 导入，或填写部署后的 GitHub Pages 地址。']];
  for(const [draft,message] of cases){
    const f=submission({name:'x',desc:'y',category:'game',devices:'desktop',key:'k',...draft},null);
    await f.context.submitPublish();
    assert.deepEqual(f.requests,[],JSON.stringify(draft));assert.equal(f.context.publishError,message,JSON.stringify(draft));
    setLocale('en');try{assert.doesNotMatch(t(message),chinese,message);}finally{setLocale('zh-CN');}
  }
});

function activation(stored,file=null){
  const session=new Map(Object.entries(stored).map(([key,value])=>[key,JSON.stringify(value)])),base={publish:'funtrack.real.publish',card:'funtrack.real.card',preview:'funtrack.real.preview',feedback:'funtrack.real.feedback',views:'funtrack.real.gallery'};
  const context=vm.createContext({autosaver:null,normalizePublishDraft,NEW_CARD_STYLE,JSON,Object,Promise,
    read:(key,fallback)=>{try{return JSON.parse(session.get(key))??fallback;}catch{return fallback;}},write:(key,value)=>session.set(key,JSON.stringify(value)),
    storage:{...base},storageBase:{...base},draftOwner:null,fileScope:'',publishDraft:{},cardDraft:{},preview:null,publishFile:null,coverFile:null,cardPending:false,cardError:'',githubJob:0,githubPending:false,
    feedbackDrafts:{},galleryViews:new Map(),socialState:new Map(),likePending:new Set(),likeRetry:new Map(),uid:()=>'fresh-key',
    syncCardPreview(){},stopBuildPolling(){},clearDiscovery(){},refreshCoverPreview(){},saveCardDraft(){},saveFeedback(){},
    fileStore:async(action,key)=>action==='get'&&key==='game'?file:null});
  vm.runInContext(production('savePublish','activateDrafts'),context);
  return {context,session};
}
test('a stored link draft comes back as it was when the account loads',async()=>{
  const link={name:'我的网站',desc:'部署在 Vercel 的网站',category:'website',source:'url',url:'https://my-site.vercel.app/',key:'old-key',step:2,media:{key:'url:https://my-site.vercel.app/',id:'d1',coverChoice:'candidate'}};
  const f=activation({'funtrack.real.publish:owner-1':link});
  await f.context.activateDrafts({id:'owner-1'});
  assert.deepEqual({...f.context.publishDraft},{...link,category:'game',devices:'desktop',confirmGame:true,splitCovers:true});
  assert.ok(hasUpload(f.context.publishDraft,null));
  // A draft that holds only an address is progress that can be resumed too.
  const only=activation({'funtrack.real.publish:owner-2':{source:'url',url:'https://only-link.example/',key:'k'}});
  await only.context.activateDrafts({id:'owner-2'});
  assert.deepEqual({...only.context.publishDraft},{category:'game',devices:'desktop',splitCovers:true,name:'',desc:'',source:'url',url:'https://only-link.example/',key:'k'});
  assert.ok(hasUpload(only.context.publishDraft,null));
  // A source this page does not know starts again as a file upload, with its text kept.
  const unknown=activation({'funtrack.real.publish:owner-3':{name:'旧草稿',source:'zip',step:2,media:{key:'zip:1'}}});
  await unknown.context.activateDrafts({id:'owner-3'});
  assert.deepEqual({...unknown.context.publishDraft},{category:'game',devices:'desktop',splitCovers:true,name:'旧草稿',desc:'',source:'html',url:'',key:'fresh-key',step:0});
  // No stored draft: a clean default.
  const empty=activation({});await empty.context.activateDrafts({id:'owner-4'});
  assert.deepEqual({...empty.context.publishDraft},{category:'game',devices:'desktop',splitCovers:true,name:'',desc:'',source:'html',url:'',key:'fresh-key'});
});

test('a packed folder comes back after a reload as the same file with its saved summary',async()=>{
  const packed=new File(['<!doctype html><html><body>packed</body></html>'],'coin-game.html',{type:'text/html',lastModified:1764662400000});
  const pack={name:'coin-game.html',size:packed.size,lastModified:packed.lastModified,folder:'coin-game',entry:'index.html',files:9,warnings:[{code:'SRCSET_REDUCED',file:'index.html'}]};
  const f=activation({'funtrack.real.publish:owner-1':{name:'金币小游戏',desc:'',source:'folder',key:'k',step:0,folderPack:pack}},packed);
  await f.context.activateDrafts({id:'owner-1'});
  assert.equal(f.context.publishDraft.source,'folder');assert.equal(f.context.publishFile,packed);
  assert.deepEqual(folderSummary(f.context.publishFile,f.context.publishDraft.folderPack),pack);
  assert.ok(hasUpload(f.context.publishDraft,f.context.publishFile));
  // In a new tab only the stored file exists: it is a plain local HTML file, as it truly is.
  const tab=activation({},packed);await tab.context.activateDrafts({id:'owner-1'});
  assert.equal(tab.context.publishDraft.source,'html');assert.equal(tab.context.publishFile,packed);assert.equal(folderSummary(tab.context.publishFile,tab.context.publishDraft.folderPack),null);
});

test('the single-file field is called a file, not a game file, since websites upload one too',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/<label for="game-file">\$\{t\("文件"\)\}<\/label>/);
  assert.match(site,/aria-label="\$\{t\("移除文件"\)\}"/);
  const form=site.slice(site.indexOf('id="html-field"'),site.indexOf('id="html-field"')+2000);
  assert.doesNotMatch(form,/游戏文件/);
});
