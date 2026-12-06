import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COVER_MAX_BYTES,PAGE_TEXT_MAX,fitCoverFile,pageTextFromHTML,publishPolishMarkup,publishAiCoverMarkup,mountPublishAi} from '../public/publish-ai.js';
import {setLocale} from '../public/i18n.js';

// A stand-in for the two helper blocks: just enough of an element to click, hide and read.
function node(extra={}){return {hidden:false,disabled:false,textContent:'',src:'',listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},click(){return this.listeners.click?.();},...extra};}
function block(){
  const parts={'.publish-ai-status':node(),'.publish-ai-result':node({hidden:true}),'[data-ai-run]':node(),'[data-ai-again]':node(),'[data-ai-use]':node(),'[data-ai-drop]':node(),'[data-ai-text]':node(),'[data-ai-questions]':node({hidden:true}),'[data-ai-image]':node()};
  parts['.publish-ai-result'].querySelector=selector=>parts[selector];
  return {hidden:true,parts,querySelector:selector=>parts[selector],querySelectorAll:()=>['[data-ai-run]','[data-ai-again]','[data-ai-use]','[data-ai-drop]'].map(key=>parts[key])};
}
function page({capabilities={polish:{enabled:true,remaining:5},cover:{enabled:true,remaining:5}},answers={}}={}){
  const polish=block(),cover=block(),events=[],calls=[],applied=[];
  const desc=node({value:'草稿',dispatchEvent(event){events.push(event.type);},focus(){}});
  const form={isConnected:true,elements:{name:{value:' 小小宇宙 '},desc,category:{value:'game'}},querySelector:selector=>({'#publish-polish':polish,'#publish-ai-cover':cover}[selector])};
  const api=async(path,options={})=>{calls.push({path,options});if(path==='/api/ai/capabilities'){if(capabilities instanceof Error)throw capabilities;return {capabilities};}const answer=answers[path];if(answer instanceof Error)throw answer;return typeof answer==='function'?answer(options):answer;};
  return {polish,cover,form,desc,events,calls,applied,api};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

test('page text keeps what a visitor reads and drops code, markup and hidden parts',()=>{
  const html='<!doctype html><html><head><title>标题不算</title><style>body{color:red}</style></head><body><!-- 注释 --><h1>小小宇宙</h1><script>var secret="x<y";</script><p>点 5 下星星 &amp; 过关&nbsp;&lt;3&gt;</p><noscript>需要脚本</noscript><svg><text>图里的字</text></svg><button aria-label="点星星">0</button></body></html>';
  assert.equal(pageTextFromHTML(html),'小小宇宙 点 5 下星星 & 过关 <3> 0');
  assert.equal(pageTextFromHTML('<p>a &amp;lt; b</p>'),'a &lt; b','An escaped entity is not decoded twice');
  assert.equal(pageTextFromHTML('<p>'+'字'.repeat(9000)+'</p>').length,PAGE_TEXT_MAX);
  for(const empty of ['',null,undefined,'<script>only()</script>'])assert.equal(pageTextFromHTML(empty),'');
});

test('both helpers start hidden, sit inside the field they serve and have no Chinese in English',()=>{
  for(const markup of [publishPolishMarkup(),publishAiCoverMarkup()]){assert.match(markup,/^<div id="publish-(polish|ai-cover)" class="publish-ai" hidden>/);assert.match(markup,/<div class="publish-ai-result" hidden>/);assert.equal(markup.split('data-ai-use').length-1,1);}
  setLocale('en');try{for(const markup of [publishPolishMarkup(),publishAiCoverMarkup()])assert.doesNotMatch(markup,/[㐀-鿿]/);}finally{setLocale('zh-CN');}
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/<textarea id="publish-desc"[^>]*>\$\{esc\(d\.desc\)\}<\/textarea>\$\{publishPolishMarkup\(\)\}<\/div>/,'The wizard moves a whole field between steps');
  // The cover helper rides along with the upload hint into the cover slot, where the page draws it.
  assert.match(site,/<div id="publish-cover-extras">[^\n]*<small id="cover-upload-hint"[^>]*>[^<]*<\/small>\$\{publishAiCoverMarkup\(\)\}<\/div>/);
  // An accepted cover goes through the same checks and saving as a picked file.
  assert.match(site,/applyCover:file=>\{if\(!publishPending\)void useCoverFile\(file,null,'ai'\);\}/);
});

test('polish hides when unavailable; cover retains actionable fallback guidance',async()=>{
  for(const [capabilities,expected] of [
    [{polish:{enabled:true,remaining:5},cover:{enabled:true,remaining:1}},[false,false]],
    [{polish:{enabled:true,remaining:0},cover:{enabled:false,remaining:3}},[true,false]],
    [{polish:{enabled:'yes',remaining:5}},[true,false]],
    [Object.assign(new Error('NOT_FOUND'),{status:404}),[true,false]],
  ]){
    const f=page({capabilities});mountPublishAi(f.form,{api:f.api});await settle();
    assert.deepEqual([f.polish.hidden,f.cover.hidden],expected,JSON.stringify(capabilities));
  }
  const gone=page();gone.form.isConnected=false;mountPublishAi(gone.form,{api:gone.api});await settle();assert.equal(gone.polish.hidden,true,'A form that left the page is not touched');
});

test('polish sends the name, type, draft and page words, and writes nothing until the suggestion is accepted',async()=>{
  const f=page({answers:{'/api/ai/polish':{desc:'一个点星星过关的小游戏。\n点五下过一关，一共三关。',questions:['用什么键操作？','',42,'第三个不显示']}}});
  const file={slice:(from,to)=>({text:async()=>{assert.deepEqual([from,to],[0,600000]);return '<h1>小小宇宙</h1><script>x()</script><p>点 5 下星星过关</p>';}})};
  mountPublishAi(f.form,{api:f.api,getFile:()=>file});await settle();
  await f.polish.parts['[data-ai-run]'].click();
  const sent=f.calls.find(call=>call.path==='/api/ai/polish');
  assert.equal(sent.options.method,'POST');assert.deepEqual(sent.options.body,{name:'小小宇宙',category:'game',draft:'草稿',pageText:'小小宇宙 点 5 下星星过关'});
  assert.equal(f.polish.parts['.publish-ai-result'].hidden,false);assert.equal(f.polish.parts['[data-ai-text]'].textContent,'一个点星星过关的小游戏。\n点五下过一关，一共三关。');
  assert.equal(f.polish.parts['[data-ai-questions]'].textContent,'还缺这些信息：用什么键操作？ 42');
  assert.equal(f.desc.value,'草稿');assert.deepEqual(f.events,[]);
  f.polish.parts['[data-ai-use]'].click();
  assert.equal(f.desc.value,'一个点星星过关的小游戏。\n点五下过一关，一共三关。');assert.deepEqual(f.events,['input'],'Written the way typing would, so the form saves and checks it');
  assert.equal(f.polish.parts['.publish-ai-result'].hidden,true);
  // Discarding leaves the draft alone.
  await f.polish.parts['[data-ai-run]'].click();f.polish.parts['[data-ai-drop]'].click();assert.equal(f.desc.value,'一个点星星过关的小游戏。\n点五下过一关，一共三关。');assert.deepEqual(f.events,['input']);
});

test('a failed or used-up request says so in the helper and leaves the form alone',async()=>{
  for(const [error,message] of [[Object.assign(new Error('今天的润色次数用完了'),{code:'AI_LIMIT',status:429}),'今天的次数用完了，明天再来。'],[Object.assign(new Error('生成服务暂时不可用'),{code:'AI_UPSTREAM',status:502}),'生成服务暂时不可用'],[new TypeError('fetch failed'),'这次没有成功，可以再试一次。']]){
    const f=page({answers:{'/api/ai/polish':error}});mountPublishAi(f.form,{api:f.api});await settle();
    await f.polish.parts['[data-ai-run]'].click();
    assert.equal(f.polish.parts['.publish-ai-status'].textContent,message);assert.equal(f.polish.parts['.publish-ai-result'].hidden,true);assert.equal(f.desc.value,'草稿');
    assert.equal(f.polish.parts['[data-ai-run]'].disabled,false,'The button is released for another try');
  }
});

test('a cover is redrawn from the work’s own picture and only becomes the cover when accepted',async t=>{
  const made=[],revoked=[],original={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
  URL.createObjectURL=file=>{made.push(file);return 'blob:cover-'+made.length;};URL.revokeObjectURL=url=>revoked.push(url);
  t.after(()=>{URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;});
  const image={mime:'image/jpeg',base64:Buffer.from([255,216,255,1,2,3]).toString('base64')};
  const f=page({answers:{'/api/ai/cover':{image}}});let source=null;
  const helper=mountPublishAi(f.form,{api:f.api,getCoverSource:async()=>source,applyCover:file=>f.applied.push(file)});await settle();
  source=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
  await f.cover.parts['[data-ai-run]'].click();
  const sent=f.calls.find(call=>call.path==='/api/ai/cover').options.body;
  assert.equal(sent.get('image').type,'image/png');assert.equal(sent.get('name'),'小小宇宙');assert.equal(sent.get('desc'),'草稿');
  assert.equal(f.cover.parts['[data-ai-image]'].src,'blob:cover-1');assert.equal(made[0].name,'ai-cover.jpg');assert.equal(made[0].type,'image/jpeg');assert.deepEqual(f.applied,[]);
  // Another one replaces the candidate and frees the first.
  await f.cover.parts['[data-ai-again]'].click();assert.deepEqual(revoked,['blob:cover-1']);assert.equal(f.cover.parts['[data-ai-image]'].src,'blob:cover-2');
  f.cover.parts['[data-ai-use]'].click();assert.equal(f.applied.length,1);assert.equal(f.applied[0],made[1]);
  f.cover.parts['[data-ai-use]'].click();assert.equal(f.applied.length,1,'Accepted once');
  helper.dispose();assert(revoked.includes('blob:cover-2'));
  // An answer that is not a picture never reaches the form.
  const bad=page({answers:{'/api/ai/cover':{image:{mime:'text/html',base64:'PGI+'}}}});
  mountPublishAi(bad.form,{api:bad.api,getCoverSource:async()=>source,applyCover:file=>bad.applied.push(file)});await settle();
  await bad.cover.parts['[data-ai-run]'].click();assert.equal(bad.cover.parts['.publish-ai-result'].hidden,true);assert.deepEqual(bad.applied,[]);
});

test('a drawn cover larger than a cover may be is re-encoded, then shrunk, until it fits',async()=>{
  const small=new File([new Uint8Array(1000)],'ai-cover.png',{type:'image/png'});
  assert.equal(await fitCoverFile(small,{decode(){throw new Error('A cover that fits is not touched');}}),small);
  const big=new File([new Uint8Array(COVER_MAX_BYTES+1)],'ai-cover.png',{type:'image/png'}),tries=[];let closed=0;
  // Each attempt "encodes" to a size that depends on the canvas area and the quality asked for.
  const createCanvas=()=>({width:0,height:0,getContext:()=>({drawImage(){}}),toBlob(done,type,quality){tries.push([this.width,this.height,type,quality]);done(new Blob([new Uint8Array(Math.round(this.width*this.height*quality*5.2))],{type}));}});
  const fitted=await fitCoverFile(big,{decode:async()=>({width:1280,height:800,close(){closed++;}}),createCanvas});
  assert.deepEqual(tries,[[1280,800,'image/jpeg',.9],[1280,800,'image/jpeg',.8],[1024,640,'image/jpeg',.8]]);
  assert.equal(fitted.type,'image/jpeg');assert.equal(fitted.name,'ai-cover.jpg');assert(fitted.size<=COVER_MAX_BYTES);assert.equal(closed,1);
  // Something that never fits is refused rather than handed to the form.
  await assert.rejects(fitCoverFile(big,{decode:async()=>({width:9000,height:9000}),createCanvas}),/AI_BAD_OUTPUT/);
});

test('work editing can mount only the AI cover helper without description polish',async()=>{
 const f=page({answers:{'/api/ai/cover':{image:{mime:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}}}});
 const find=f.form.querySelector;f.form.querySelector=selector=>selector==='#publish-polish'?null:find(selector);
 const helper=mountPublishAi(f.form,{api:f.api,getCoverSource:async()=>new Blob(['source'],{type:'image/png'}),applyCover:file=>f.applied.push(file)});
 await settle();assert.equal(f.cover.hidden,false);await f.cover.parts['[data-ai-run]'].click();assert.equal(f.applied.length,0);f.cover.parts['[data-ai-use]'].click();assert.equal(f.applied.length,1);helper.dispose();
});

test('restoring a chosen cover keeps redraw disabled until its upload draft is ready',async()=>{
 const f=page({answers:{'/api/ai/cover':{image:{mime:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}}}});
 const context={key:'restored-upload',draftId:'restored-draft',active:false,choice:'manual'};
 const helper=mountPublishAi(f.form,{api:f.api,getCoverContext:()=>context});await settle();
 const button=f.cover.parts['[data-ai-run]'];assert.equal(button.disabled,true);
 await button.click();assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,0);
 context.active=true;helper.refresh();assert.equal(button.disabled,false);
 await button.click();assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,1);
 context.pending=true;helper.refresh();assert.equal(f.cover.parts['[data-ai-use]'].disabled,true);
 context.pending=false;helper.refresh();assert.equal(f.cover.parts['[data-ai-use]'].disabled,false);helper.dispose();
});

test('on the publish page the cover helper stays hidden, draws only when asked and reports to the slot',async t=>{
 const made=[],original={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 URL.createObjectURL=file=>{made.push(file);return 'blob:slot-'+made.length;};URL.revokeObjectURL=()=>{};
 t.after(()=>{URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;});
 const f=page({answers:{'/api/ai/cover':{image:{mime:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}}}});
 const views=[],context={key:'upload-1',draftId:'draft-1',active:true,manualOnly:true};
 const helper=mountPublishAi(f.form,{api:f.api,getCoverContext:()=>context,applyCover:file=>f.applied.push(file),onCover:view=>views.push(view)});
 await settle();helper.refresh();await settle();
 assert.equal(f.cover.hidden,true,'The slot shows the suggestion; the helper block never appears');
 assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,0,'Nothing is drawn by itself');
 assert.deepEqual({...views.at(-1),status:undefined},{offer:true,canDraw:true,busy:false,interactive:true,file:null,status:undefined});
 await helper.cover.draw();
 assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,1);
 assert.equal(views.at(-1).file,'blob:slot-1');assert.equal(f.cover.hidden,true);assert.deepEqual(f.applied,[]);
 helper.cover.use();assert.equal(f.applied.length,1);assert.equal(f.applied[0],made[0]);
 helper.cover.discard();assert.equal(views.at(-1).file,null);
 // Without the AI service the slot offers no button.
 const off=page({capabilities:{cover:{enabled:false}}}),seen=[];
 mountPublishAi(off.form,{api:off.api,getCoverContext:()=>context,onCover:view=>seen.push(view)});await settle();
 assert.equal(seen.at(-1).offer,false);assert.equal(seen.at(-1).status,'');assert.equal(off.cover.hidden,true);
 helper.dispose();
});
