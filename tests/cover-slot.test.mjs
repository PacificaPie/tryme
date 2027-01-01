import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMode,coverSlotHTML,coverShowsWork} from '../public/cover-slot.js';
import {t,setLocale,getLocale} from '../public/i18n.js';
import '../public/publish-wizard.js';

test('capture mode offers a frame shot for small works and a server shot for urls and builds',()=>{
  assert.equal(captureMode({source:'html',file:{size:10}}),'frame');
  assert.equal(captureMode({source:'html',file:{size:17*1024*1024}}),null);
  assert.equal(captureMode({source:'url'}),'server');
  assert.equal(captureMode({source:'github',buildId:'b1'}),'server');
  assert.equal(captureMode({source:'github',file:{size:10}}),'frame');
  assert.equal(captureMode({source:'html',file:{size:10},buildId:'b1'}),'server');
  assert.equal(captureMode({source:'html'}),null);
});

test('the empty slot has corners, upload, the line, and capture only when a mode exists',()=>{
  const html=coverSlotHTML({cover:null,origin:null,mode:'frame',pending:false});
  assert.match(html,/data-cover-upload/);assert.match(html,/data-cover-capture/);
  assert.match(html,/没有封面也可以，发布后会自动截一张作品画面/);
  assert.doesNotMatch(html,/data-cover-ai/,'No AI button until the helper offers one');
  assert.equal((html.match(/<i><\/i>/g)||[]).length,4);
  assert.doesNotMatch(html,/<img/);
  assert.doesNotMatch(coverSlotHTML({cover:null,origin:null,mode:null,pending:false}),/data-cover-capture/);
});

test('the filled slot shows the picture, its origin and the reset button',()=>{
  const html=coverSlotHTML({cover:'blob:x"y',origin:'capture',mode:'frame',pending:false});
  assert.match(html,/<img[^>]+src="blob:x&quot;y"/);
  assert.match(html,/从作品里截的/);assert.match(html,/data-cover-reset/);
  assert.match(coverSlotHTML({cover:'blob:a',origin:'upload',pending:false}),/上传的图片/);
  assert.match(coverSlotHTML({cover:'blob:a',origin:'server',pending:false}),/开屏截图/);
  // An accepted AI drawing keeps saying where it came from.
  assert.match(coverSlotHTML({cover:'blob:a',origin:'ai',pending:false}),/AI 画的/);
});

test('every button is disabled while pending',()=>{
  for(const s of [{cover:null,origin:null,mode:'frame'},{cover:'blob:a',origin:'upload',mode:'frame'}]){
    const buttons=coverSlotHTML({...s,pending:true}).match(/<button\b[^>]*>/g);
    assert.ok(buttons.length>0);
    for(const b of buttons)assert.match(b,/\sdisabled/);
    for(const b of coverSlotHTML({...s,pending:false}).match(/<button\b[^>]*>/g))assert.doesNotMatch(b,/disabled/);
  }
});

test('the English slot has no Chinese',()=>{
  const was=getLocale();setLocale('en');
  try{
    for(const s of [{cover:null,origin:null,mode:'frame'},{cover:'blob:a',origin:'capture'},{cover:'blob:a',origin:'upload'},{cover:'blob:a',origin:'server'},{cover:'blob:a',origin:'ai'}])
      assert.doesNotMatch(coverSlotHTML({...s,pending:false}),/[㐀-鿿]/);
  }finally{setLocale(was);}
});

test('the publish page wires the slot to the cover file, the capture window and a stale guard',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/mountCoverSlot\(/);
  assert.match(site,/openCaptureWindow\(/);
  // A work at an address opens the window where the creator shares its tab; the background shot stays the server's.
  assert.match(site,/openCapture\(\{mode:source\.source==='url'\?'site':mode,file:source\.file,link:source\.url\}\)/);
  assert.match(site,/openCaptureWindow\(\{mode,file,link,title,server:\{[^}]+\},phone:target\.phone\(\)/);
  assert.match(site,/const useCoverFile=async\(file,input=null,origin='upload'\)=>/);
  assert.match(site,/publishDraft\.coverOrigin=origin/);
  assert.match(site,/useCoverFile\(file,null,origin\)/);
  // A saved cover without an origin is an upload.
  assert.match(site,/origin:target\.phone\(\)\?d\.phoneOrigin\|\|'upload':coverFile\?publishDraft\.coverOrigin\|\|'upload':null/);
  // The source is recorded when the window opens; a late choice for another source, or while publishing, is dropped.
  assert.match(site,/const opened=sourceKey\(\),work=publishFile;/);
  assert.match(site,/onUse:\(file,origin\)=>\{if\(publishPending\|\|sourceKey\(\)!==opened\|\|publishFile!==work/);
  // The slot is the only place to choose or clear a cover: the old preview and its remove button are gone.
  assert.match(site,/onReset:\(\)=>\{void removeCover\(\);/);
  for(const id of ['cover-preview','cover-file-name','cover-file-remove'])assert.doesNotMatch(site,new RegExp('#'+id));
});

test('a cover shot or drawn from the work belongs to that work; an uploaded one is the creator\'s own',()=>{
  assert.equal(coverShowsWork('capture'),true);
  assert.equal(coverShowsWork('server'),true);
  assert.equal(coverShowsWork('upload'),false);
  // An AI cover is drawn from the work and carries its name, so it belongs to that work too.
  assert.equal(coverShowsWork('ai'),true);
  // A saved cover without an origin is an upload.
  assert.equal(coverShowsWork(undefined),false);
});

test('the publish page drops a shot of the old work wherever the work itself changes',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  // One helper decides, and it keeps uploaded covers.
  assert.match(site,/function dropWorkCover\(\)\{\s*if\(phoneFile&&coverShowsWork\(publishDraft\.phoneOrigin\)\)\{[^}]+\}\s*if\(!coverFile\|\|!coverShowsWork\(publishDraft\.coverOrigin\)\)return;/);
  // Replacing the HTML file or packing a different folder: both go through selectGameFile.
  assert.match(site,/const selectGameFile=async\(file,pack=null\)=>\{[^\n]*?dropWorkCover\(\);[^\n]*?savePublish\(\)/);
  assert.match(site,/\$\('#game-file'\)\.addEventListener\('change',[\s\S]{0,300}?await acceptLocalFile\(file\);/);
  assert.match(site,/mountFolderUpload\([^\n]*onPacked:acceptLocalFile/);
  assert.match(site,/const acceptLocalFile=async\(file,pack=null\)=>\{[\s\S]{0,240}?await selectGameFile\(file,pack\);/);
  // Removing the work.
  assert.match(site,/\$\('#game-file-remove'\)\.addEventListener\('click',async\(\)=>\{\s*[^\n]*?dropWorkCover\(\);[^\n]*?savePublish\(\)/);
  // Reading a file from GitHub.
  assert.match(site,/publishFile=new File\(\[data\.html\],data\.filename,\{type:'text\/html'\}\);dropWorkCover\(\);/);
  // Changing the source, the link or the GitHub address.
  assert.match(site,/if\(\['source','url','githubURL'\]\.includes\(event\.target\.name\)\)dropWorkCover\(\);/);
  // Not by comparing state on render: the restored file is a new object after every reload.
  assert.doesNotMatch(site.slice(site.indexOf('function renderPublish('),site.indexOf('if(!applyHTML(',site.indexOf('function renderPublish('))),/dropWorkCover/);
});

test('the empty slot promises the automatic shot, not a drawing, in both languages',()=>{
  const was=getLocale();setLocale('en');
  try{
    assert.match(t('没有封面也可以，发布后会自动截一张作品画面'),/capture one from your work after publishing/);
    for(const gone of ['没有封面也可以，下一步我们会画一张','· 可以先选，没有就由我们画一张'])assert.equal(t(gone),gone,'The retired promise has no translation left');
  }finally{setLocale(was);}
});

test('the AI button sits in the pair only when offered, and waits while drawing',()=>{
  const base={cover:null,origin:null,mode:'frame',pending:false};
  const ready=coverSlotHTML({...base,ai:{offer:true,canDraw:true,busy:false,file:null,status:'还可以画 5 次'}});
  assert.match(ready,/<div class="cover-slot-pair">[\s\S]*data-cover-upload[\s\S]*data-cover-capture[\s\S]*<button type="button" data-cover-ai>/);
  assert.match(ready,/AI 帮做/);assert.match(ready,/<p class="cover-slot-status" role="status">还可以画 5 次<\/p>/);
  const busy=coverSlotHTML({...base,ai:{offer:true,canDraw:false,busy:true,file:null,status:'正在画…'}});
  assert.match(busy,/class="cover-slot drawing"/);assert.match(busy,/<button[^>]*data-cover-ai[^>]*\sdisabled[^>]*aria-busy="true"|<button[^>]*data-cover-ai[^>]*aria-busy="true"[^>]*\sdisabled/);
  assert.match(coverSlotHTML({...base,ai:{offer:true,canDraw:false,busy:false,file:null,status:''}}),/<button[^>]*data-cover-ai[^>]*\sdisabled/);
  assert.doesNotMatch(coverSlotHTML({...base,ai:{offer:false,canDraw:false,busy:false,file:null,status:''}}),/data-cover-ai|cover-slot-status/);
});

test('a drawn suggestion fills the slot with use, again and discard; a chosen cover wins over it',()=>{
  const ai={offer:true,canDraw:true,busy:false,interactive:true,file:'blob:ai"1',status:'画好了'};
  const html=coverSlotHTML({cover:null,origin:null,mode:'frame',pending:false,ai});
  assert.match(html,/class="cover-slot filled suggestion"/);assert.match(html,/<img[^>]+src="blob:ai&quot;1"/);
  assert.match(html,/AI 画的/);for(const key of ['data-ai-use','data-ai-again','data-ai-drop'])assert.match(html,new RegExp(key));
  assert.doesNotMatch(html,/data-cover-upload/);
  for(const b of html.match(/<button\b[^>]*>/g))assert.doesNotMatch(b,/disabled/);
  for(const b of coverSlotHTML({cover:null,origin:null,mode:'frame',pending:true,ai}).match(/<button\b[^>]*>/g))assert.match(b,/\sdisabled/);
  // While another is being drawn, the one shown cannot be used or dropped.
  for(const key of ['data-ai-use','data-ai-drop'])assert.match(coverSlotHTML({cover:null,origin:null,mode:'frame',pending:false,ai:{...ai,busy:true}}),new RegExp('<button[^>]*'+key+'[^>]*\\sdisabled'));
  assert.match(coverSlotHTML({cover:null,origin:null,mode:'frame',pending:false,ai:{...ai,canDraw:false}}),/<button[^>]*data-ai-again[^>]*\sdisabled/);
  const chosen=coverSlotHTML({cover:'blob:mine',origin:'upload',mode:'frame',pending:false,ai});
  assert.match(chosen,/上传的图片/);assert.doesNotMatch(chosen,/data-ai-use|AI 画的/);
  const was=getLocale();setLocale('en');
  // The status line is the helper's own, already translated text; everything else comes from the slot.
  try{for(const file of [ai.file,null])assert.doesNotMatch(coverSlotHTML({cover:null,origin:null,mode:'frame',pending:false,ai:{...ai,file,status:'Ready'}}),/[㐀-鿿]/);}
  finally{setLocale(was);}
});

test('the slot routes the AI buttons to their callbacks',async()=>{
  const {mountCoverSlot}=await import('../public/cover-slot.js');
  const calls=[],listeners={};let pending=false;
  const root={innerHTML:'',addEventListener(type,fn){listeners[type]=fn;},removeEventListener(){},contains:()=>true,querySelector:()=>null};
  mountCoverSlot(root,{getState:()=>({cover:null,origin:null,mode:'frame',pending,ai:{offer:true,canDraw:true,busy:false,file:null,status:''}}),onUpload:()=>calls.push('upload'),onCapture:()=>calls.push('capture'),onReset:()=>calls.push('reset'),onAiDraw:()=>calls.push('draw'),onAiUse:()=>calls.push('use'),onAiDiscard:()=>calls.push('drop'),onDropFile:()=>{}});
  const press=(attr,disabled=false)=>listeners.click({target:{closest:()=>({disabled,hasAttribute:a=>a===attr})}});
  for(const attr of ['data-cover-ai','data-ai-again','data-ai-use','data-ai-drop'])press(attr);
  press('data-cover-ai',true);pending=true;press('data-ai-use');
  assert.deepEqual(calls,['draw','draw','use','drop']);
});

test('the slot keeps keyboard focus visible and the capture shutter on screen',async()=>{
  const {readFileSync}=await import('node:fs');
  const css=readFileSync(new URL('../public/publish-wizard.css',import.meta.url),'utf8');
  // The pill clips anything outside its buttons, so their focus ring is drawn inside.
  assert.match(css,/\.cover-slot-pair\{[^}]*overflow:hidden/);
  // `.creator-workspace button:focus-visible` sets a 4px offset at two classes, so this rule needs three.
  assert.match(css,/\.cover-slot \.cover-slot-pair button:focus-visible\{outline-offset:-3px\}/);
  // The stage is bounded by the window's height too, so the shutter fits on a 1366 by 768 laptop.
  // About 215px of header, status and footer sit around a 16:10 stage inside a 96vh panel.
  assert.match(css,/\.capture-stage\{[^}]*max-width:min\(880px,max\(320px,calc\(\(96vh - 220px\) \* 1\.6\)\)\)/);
});

test('the suggestion says how it was drawn',()=>{
  const ai={offer:true,canDraw:true,busy:false,interactive:true,file:'blob:ai',status:''};
  const label=basis=>/<div class="cover-slot-bar"><span>([^<]*)<\/span>/.exec(coverSlotHTML({ai:{...ai,basis}}))[1];
  assert.equal(label('screenshot'),'AI 画的 · 参考作品截图');assert.equal(label('description'),'AI 画的 · 根据作品文字');assert.equal(label(''),'AI 画的');
  const was=getLocale();setLocale('en');
  try{assert.equal(label('screenshot'),'Drawn by AI · from a screenshot');assert.equal(label('description'),"Drawn by AI · from your work&#39;s text");}
  finally{setLocale(was);}
});

test('the publish page shoots the current work once and forgets it when the work changes',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const shoot=/const shootWork=async\(\)=>\{[^\n]*\n(?:[^\n]*\n){0,12}?\s*\};/.exec(site)?.[0]||'';
  assert(shoot,'The publish page has one place that takes the work shot');
  assert.match(shoot,/captureMode\(source\)/);assert.match(shoot,/shootInFrame\(source\.file,\{phone:target\?\.phone\(\)\}\)/);assert.match(shoot,/shootOnServer\(\{api,draft:\(\)=>publishUploadDraft\?\.state,fetchImage\}\)/);
  assert.match(shoot,/workShot\.file===publishFile&&workShot\.key===key/,'A kept shot is reused only for the same file and source');
  assert.match(shoot,/if\(publishFile!==file\|\|sourceKey\(\)!==key\)return null;/,'A shot of a work that changed meanwhile is never used');
  // A server shot counts against the work's daily captures: one that failed is not asked for again for the same work.
  assert.match(shoot,/\(workShot\.blob\|\|mode==='server'\)\)return workShot\.blob;/);assert.match(shoot,/if\(blob\|\|mode==='server'\)workShot=\{file,key,blob\};/);
  assert.match(site,/getCoverSource:shootWork/);assert.doesNotMatch(site,/getCoverSource:async\(\)=>coverFile/);
  assert.match(site,/getLink:\(\)=>publishDraft\.source==='url'\?String\(publishDraft\.url\|\|''\)\.trim\(\):''/);
});

test('connected works offer cover upload without promising an offline screenshot',()=>{
  assert.equal(captureMode({source:'html',file:{size:100},manualMediaOnly:true}),null);
  const html=coverSlotHTML({manualMediaOnly:true});
  assert.match(html,/上传封面，或用 AI 制作一张/);assert.doesNotMatch(html,/发布后会自动截|data-cover-capture/);
});
