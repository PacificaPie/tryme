import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COVER_MAX_BYTES,PAGE_TEXT_MAX,fitCoverFile,pageTextFromHTML,publishAiCoverMarkup,mountPublishAi,nextCoverMode} from '../public/publish-ai.js';
import {setLocale} from '../public/i18n.js';

// A stand-in for the helper block: just enough of an element to click, hide and read.
function node(extra={}){return {hidden:false,disabled:false,textContent:'',src:'',listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},click(){return this.listeners.click?.();},...extra};}
function block(){
  const parts={'.publish-ai-status':node(),'.publish-ai-result':node({hidden:true}),'[data-ai-run]':node(),'[data-ai-again]':node(),'[data-ai-use]':node(),'[data-ai-drop]':node(),'[data-ai-text]':node(),'[data-ai-questions]':node({hidden:true}),'[data-ai-image]':node()};
  parts['.publish-ai-result'].querySelector=selector=>parts[selector];
  return {hidden:true,parts,querySelector:selector=>parts[selector],querySelectorAll:()=>['[data-ai-run]','[data-ai-again]','[data-ai-use]','[data-ai-drop]'].map(key=>parts[key])};
}
function page({capabilities={cover:{enabled:true,remaining:5}},answers={}}={}){
  const cover=block(),events=[],calls=[],applied=[];
  const desc=node({value:'草稿',dispatchEvent(event){events.push(event.type);},focus(){}});
  const form={isConnected:true,elements:{name:node({value:' 小小宇宙 '}),desc,category:{value:'game'}},querySelector:selector=>({'#publish-ai-cover':cover}[selector])};
  const api=async(path,options={})=>{calls.push({path,options});if(path==='/api/ai/capabilities'){if(capabilities instanceof Error)throw capabilities;return {capabilities};}const answer=answers[path];if(answer instanceof Error)throw answer;return typeof answer==='function'?answer(options):answer;};
  // The title is laid over the picture by cover-title.js; here a stand-in records which name it was given.
  const composed=[],compose=async(background,name)=>{composed.push({background,name});return new File([name],'ai-cover.jpg',{type:'image/jpeg'});};
  return {cover,form,desc,events,calls,applied,api,compose,composed};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

test('page text keeps what a visitor reads and drops code, markup and hidden parts',()=>{
  const html='<!doctype html><html><head><title>标题不算</title><style>body{color:red}</style></head><body><!-- 注释 --><h1>小小宇宙</h1><script>var secret="x<y";</script><p>点 5 下星星 &amp; 过关&nbsp;&lt;3&gt;</p><noscript>需要脚本</noscript><svg><text>图里的字</text></svg><button aria-label="点星星">0</button></body></html>';
  assert.equal(pageTextFromHTML(html),'小小宇宙 点 5 下星星 & 过关 <3> 0');
  assert.equal(pageTextFromHTML('<p>a &amp;lt; b</p>'),'a &lt; b','An escaped entity is not decoded twice');
  assert.equal(pageTextFromHTML('<p>'+'字'.repeat(9000)+'</p>').length,PAGE_TEXT_MAX);
  for(const empty of ['',null,undefined,'<script>only()</script>'])assert.equal(pageTextFromHTML(empty),'');
});

test('the cover helper starts hidden inside its field, has no Chinese in English, and the polish button is gone',()=>{
  const markup=publishAiCoverMarkup();
  assert.match(markup,/^<div id="publish-ai-cover" class="publish-ai" hidden>/);assert.match(markup,/<div class="publish-ai-result" hidden>/);assert.equal(markup.split('data-ai-use').length-1,1);
  setLocale('en');try{assert.doesNotMatch(publishAiCoverMarkup(),/[㐀-鿿]/);}finally{setLocale('zh-CN');}
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.doesNotMatch(site,/publishPolishMarkup|publish-polish|\/api\/ai\/polish/,'The description is written from the work now, not polished on request');
  // The cover helper rides along with the upload hint into the cover slot, where the page draws it.
  assert.match(site,/<div id="publish-cover-extras">[^\n]*<small id="cover-upload-hint"[^>]*>[^<]*<\/small>\$\{publishAiCoverMarkup\(\)\}<\/div>/);
  // An accepted cover goes through the same checks and saving as a picked file.
  assert.match(site,/applyCover:file=>\{if\(!publishPending\)void useCoverFile\(file,null,'ai'\);\}/);
});

test('a cover is redrawn from the work’s own picture and only becomes the cover when accepted',async t=>{
  const made=[],revoked=[],original={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
  URL.createObjectURL=file=>{made.push(file);return 'blob:cover-'+made.length;};URL.revokeObjectURL=url=>revoked.push(url);
  t.after(()=>{URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;});
  const image={mime:'image/jpeg',base64:Buffer.from([255,216,255,1,2,3]).toString('base64')};
  const f=page({answers:{'/api/ai/cover':{image}}});let source=null;
  const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverSource:async()=>source,applyCover:file=>f.applied.push(file)});await settle();
  source=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
  await f.cover.parts['[data-ai-run]'].click();await settle();
  const first=f.calls.find(call=>call.path==='/api/ai/cover').options.body;
  assert.equal(first.get('mode'),'text');assert(!first.has('image'));assert.equal(first.get('name'),'小小宇宙');assert.equal(first.get('desc'),'草稿');
  assert.equal(f.cover.parts['[data-ai-image]'].src,'blob:cover-1');assert.equal(made[0].name,'ai-cover.jpg');assert.equal(made[0].type,'image/jpeg');assert.deepEqual(f.applied,[]);
  assert.equal(f.composed[0].name,'小小宇宙','The picture shown carries the work’s name');
  // Another one replaces the candidate and frees the first.
  await f.cover.parts['[data-ai-again]'].click();await settle();assert.deepEqual(revoked,['blob:cover-1']);assert.equal(f.cover.parts['[data-ai-image]'].src,'blob:cover-2');
  const second=f.calls.filter(call=>call.path==='/api/ai/cover')[1].options.body;
  assert.equal(second.get('image').type,'image/png');assert(!second.has('mode'));assert.equal(second.get('name'),'小小宇宙');assert.equal(second.get('desc'),'草稿');
  f.cover.parts['[data-ai-use]'].click();await settle();assert.equal(f.applied.length,1);assert.equal(f.applied[0].name,'ai-cover.jpg');assert.equal(await f.applied[0].text(),'小小宇宙');
  f.cover.parts['[data-ai-use]'].click();await settle();assert.equal(f.applied.length,1,'Accepted once');
  helper.dispose();assert(revoked.includes('blob:cover-2'));
  // An answer that is not a picture never reaches the form.
  const bad=page({answers:{'/api/ai/cover':{image:{mime:'text/html',base64:'PGI+'}}}});
  mountPublishAi(bad.form,{api:bad.api,compose:bad.compose,getCoverSource:async()=>source,applyCover:file=>bad.applied.push(file)});await settle();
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

test('work editing mounts the AI cover helper on its own',async()=>{
 const f=page({answers:{'/api/ai/cover':{image:{mime:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}}}});
 const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverSource:async()=>new Blob(['source'],{type:'image/png'}),applyCover:file=>f.applied.push(file)});
 await settle();assert.equal(f.cover.hidden,false);await f.cover.parts['[data-ai-run]'].click();await settle();assert.equal(f.applied.length,0);
 assert.equal(f.composed.length,1,'The edit page titles its covers too');f.cover.parts['[data-ai-use]'].click();await settle();assert.equal(f.applied.length,1);helper.dispose();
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
 const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverSource:async()=>new Blob(['shot'],{type:'image/png'}),getCoverContext:()=>context,applyCover:file=>f.applied.push(file),onCover:view=>views.push(view)});
 await settle();helper.refresh();await settle();
 assert.equal(f.cover.hidden,true,'The slot shows the suggestion; the helper block never appears');
 assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,0,'Nothing is drawn by itself');
 assert.deepEqual({...views.at(-1),status:undefined},{offer:true,canDraw:true,busy:false,interactive:true,file:null,basis:'',status:undefined});
 await helper.cover.draw();await settle();
 assert.equal(f.calls.filter(c=>c.path==='/api/ai/cover').length,1);
 assert.equal(views.at(-1).file,'blob:slot-1');assert.equal(views.at(-1).basis,'description');assert.equal(f.cover.hidden,true);assert.deepEqual(f.applied,[]);
 helper.cover.use();await settle();assert.equal(f.applied.length,1);assert.equal(f.applied[0].name,'ai-cover.jpg');
 helper.cover.discard();assert.equal(views.at(-1).file,null);
 // Without the AI service the slot offers no button.
 const off=page({capabilities:{cover:{enabled:false}}}),seen=[];
 mountPublishAi(off.form,{api:off.api,getCoverContext:()=>context,onCover:view=>seen.push(view)});await settle();
 assert.equal(seen.at(-1).offer,false);assert.equal(seen.at(-1).status,'');assert.equal(off.cover.hidden,true);
 helper.dispose();
});

// ---- Which way a cover is drawn, and its title ----
const PNG_ANSWER={'/api/ai/cover':{image:{mime:'image/png',base64:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}}};
const coverCalls=f=>f.calls.filter(call=>call.path==='/api/ai/cover').map(call=>call.options.body);
const manual={key:'upload-1',draftId:'draft-1',active:true,manualOnly:true};
const shot=()=>new Blob(['shot'],{type:'image/png'});
const workFile=()=>new File(['<title>星空连线</title><p>把星星连起来</p>'],'game.html',{type:'text/html'});

test('nextCoverMode alternates and starts with the work’s text',()=>{
  assert.equal(nextCoverMode(''),'description');assert.equal(nextCoverMode(undefined),'description');
  assert.equal(nextCoverMode('description'),'screenshot');assert.equal(nextCoverMode('screenshot'),'description');
});

test('without a game description use material, then a screenshot, then material again',async()=>{
  const f=page({answers:PNG_ANSWER});let shots=0;const views=[];f.desc.value='';
  const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverContext:()=>manual,getFile:workFile,getCoverSource:async()=>{shots++;return shot();},onCover:view=>views.push(view)});await settle();
  await helper.cover.draw();await settle();
  assert.equal(shots,0,'The first draw takes no screenshot');assert.equal(views.at(-1).basis,'description');
  for(let i=0;i<2;i++){await helper.cover.draw();await settle();}
  const [one,two,three]=coverCalls(f);
  assert(!one.has('image'));assert.equal(one.get('mode'),'text');assert.equal(one.get('category'),'game');assert(!one.has('url'));
  const material=JSON.parse(one.get('material'));assert.equal(material.title,'星空连线');assert.match(material.text,/把星星连起来/);
  assert(two.has('image'));assert(!two.has('mode'));assert.equal(two.get('category'),'game');
  assert(!three.has('image'));assert.equal(three.get('mode'),'text');
  assert.equal(shots,1,'The screenshot is asked for only when it is used');
  helper.dispose();
});

test('with no screenshot the draw falls back to text, and with no text to a screenshot',async()=>{
  // No screenshot: the second draw, due to use one, is text too.
  const a=page({answers:PNG_ANSWER});
  const one=mountPublishAi(a.form,{api:a.api,compose:a.compose,getCoverContext:()=>manual,getFile:workFile,getCoverSource:async()=>null,onCover(){}});await settle();
  await one.cover.draw();await settle();await one.cover.draw();await settle();
  assert.deepEqual(coverCalls(a).map(body=>body.get('mode')),['text','text']);one.dispose();
  // No description, no file, no link: the first draw, due to be text, uses the screenshot.
  const b=page({answers:PNG_ANSWER});b.desc.value='';
  const two=mountPublishAi(b.form,{api:b.api,compose:b.compose,getCoverContext:()=>manual,getCoverSource:async()=>shot(),onCover(){}});await settle();
  await two.cover.draw();await settle();await two.cover.draw();await settle();
  assert.deepEqual(coverCalls(b).map(body=>body.has('image')),[true,true]);two.dispose();
  // Neither: nothing is sent, and the slot says what is missing.
  const c=page({answers:PNG_ANSWER});c.desc.value='';const views=[];
  const three=mountPublishAi(c.form,{api:c.api,compose:c.compose,getCoverContext:()=>manual,getCoverSource:async()=>null,onCover:view=>views.push(view)});await settle();
  await three.cover.draw();await settle();
  assert.equal(coverCalls(c).length,0);assert.equal(views.at(-1).status,'先写一句介绍，AI 才知道画什么');assert.equal(views.at(-1).canDraw,true,'Nothing was spent');
  three.dispose();
});

test('a website sends its address for text mode',async()=>{
  const f=page({answers:PNG_ANSWER});f.form.elements.category.value='website';
  const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverContext:()=>manual,getLink:()=>'https://stars.example.test/',getCoverSource:async()=>null,onCover(){}});await settle();
  await helper.cover.draw();await settle();
  const [body]=coverCalls(f);assert.equal(body.get('mode'),'text');assert.equal(body.get('url'),'https://stars.example.test/');assert(!body.has('material'));
  helper.dispose();
});

test('the slot shows the titled picture and follows a later name change',async t=>{
  const made=[],original={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
  URL.createObjectURL=file=>{made.push(file);return 'blob:title-'+made.length;};URL.revokeObjectURL=()=>{};
  t.after(()=>{URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke;});
  const f=page({answers:PNG_ANSWER}),views=[],stored=[];
  const helper=mountPublishAi(f.form,{api:f.api,compose:f.compose,getCoverContext:()=>manual,getCoverSource:async()=>shot(),applyCover:file=>f.applied.push(file),onCover:view=>views.push(view),persistCovers:(value,candidate)=>{if(candidate)stored.push(candidate.file);}});await settle();
  await helper.cover.draw();await settle();
  assert.equal(views.at(-1).file,'blob:title-1');assert.equal(views.at(-1).basis,'description');assert.equal(f.composed.at(-1).name,'小小宇宙');
  const background=f.composed.at(-1).background;
  assert.equal(stored.length,1);assert.equal(stored[0],background,'What is kept is the picture without its title');
  f.form.elements.name.value='新名字';f.form.elements.name.listeners.input();
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(f.composed.at(-1).name,'新名字');assert.equal(f.composed.at(-1).background,background);assert.equal(views.at(-1).file,'blob:title-2');
  helper.cover.use();await settle();
  assert.equal(f.applied.length,1);assert.equal(await f.applied[0].text(),'新名字');
  helper.dispose();
});

test('accepting while the new title is still being laid on uses the new title',async()=>{
  const f=page({answers:PNG_ANSWER});const holds=[];
  // The first composition is instant; later ones wait until released.
  const compose=async(background,name)=>{f.composed.push({background,name});if(f.composed.length>1)await new Promise(resolve=>holds.push(resolve));return new File([name],'ai-cover.jpg',{type:'image/jpeg'});};
  const helper=mountPublishAi(f.form,{api:f.api,compose,getCoverContext:()=>manual,getCoverSource:async()=>shot(),applyCover:file=>f.applied.push(file),onCover(){}});await settle();
  await helper.cover.draw();await settle();
  f.form.elements.name.value='新名';f.form.elements.name.listeners.input();
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(f.composed.at(-1).name,'新名','The new title is being laid on');
  const done=helper.cover.use();await settle();holds.forEach(release=>release());await done;await settle();
  assert.equal(f.applied.length,1);assert.equal(await f.applied[0].text(),'新名');
  helper.dispose();
});


test('games with a description send just their title and pitch first, then an image with the category',async()=>{
  const f=page({answers:PNG_ANSWER}),layouts=[];
  const helper=mountPublishAi(f.form,{api:f.api,compose:(file,name,options)=>{layouts.push(options.layout);return f.compose(file,name);},
    getCoverContext:()=>manual,getFile:()=>{throw Error('unneeded file read');},getLink:()=>'https://example.test/',getCoverSource:async()=>shot(),onCover(){}});
  await settle();await helper.cover.draw();await settle();await helper.cover.draw();await settle();
  const [one,two]=coverCalls(f);
  assert.deepEqual([...one.keys()].sort(),['category','desc','mode','name']);
  assert.equal(one.get('desc'),'草稿');assert.equal(two.get('category'),'game');assert(two.has('image'));
  assert.equal(layouts.length,2);assert(layouts.every(layout=>layout.maxSize===112&&layout.weight===900));
  helper.dispose();
});

test('switching to game retires website artwork and waits for an explicit draw',async()=>{
  const f=page({answers:PNG_ANSWER}),layouts=[];
  const field=f.form.elements.category=node({value:'website'});
  const helper=mountPublishAi(f.form,{api:f.api,compose:(file,name,options)=>{layouts.push(options.layout);return f.compose(file,name);}});
  await settle();await helper.cover.draw();await settle();
  assert.equal(layouts[0],undefined);
  field.value='game';field.listeners.change();await settle();
  assert.equal(f.cover.parts['.publish-ai-result'].hidden,true);
  await helper.cover.use();assert.equal(layouts.length,1);
  assert.equal(coverCalls(f).length,1);
  await helper.cover.draw();await settle();
  assert.equal(coverCalls(f)[1].get('category'),'game');
  assert.equal(layouts[1].weight,900);
  helper.dispose();
});
