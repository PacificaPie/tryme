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
  assert.match(html,/没有封面也可以，下一步我们会画一张/);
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
    for(const s of [{cover:null,origin:null,mode:'frame'},{cover:'blob:a',origin:'capture'},{cover:'blob:a',origin:'upload'},{cover:'blob:a',origin:'server'}])
      assert.doesNotMatch(coverSlotHTML({...s,pending:false}),/[㐀-鿿]/);
  }finally{setLocale(was);}
});

test('the publish page wires the slot to the cover file, the capture window and a stale guard',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/mountCoverSlot\(/);
  assert.match(site,/openCaptureWindow\(/);
  assert.match(site,/const useCoverFile=async\(file,input=null,origin='upload'\)=>/);
  assert.match(site,/publishDraft\.coverOrigin=origin/);
  assert.match(site,/useCoverFile\(file,null,origin\)/);
  // A saved cover without an origin is an upload.
  assert.match(site,/origin:coverFile\?publishDraft\.coverOrigin\|\|'upload':null/);
  // The source is recorded when the window opens; a late choice for another source, or while publishing, is dropped.
  assert.match(site,/const opened=sourceKey\(\),work=publishFile;/);
  assert.match(site,/onUse:\(file,origin\)=>\{if\(publishPending\|\|sourceKey\(\)!==opened\|\|publishFile!==work/);
  // The remove button and the slot's reset share one path.
  assert.match(site,/\$\('#cover-file-remove'\)\.addEventListener\('click',async\(\)=>\{if\(publishPending\)return;await removeCover\(\);/);
  assert.match(site,/onReset:\(\)=>\{void removeCover\(\);/);
});

test('a cover shot from the work belongs to that work; an uploaded one is the creator\'s own',()=>{
  assert.equal(coverShowsWork('capture'),true);
  assert.equal(coverShowsWork('server'),true);
  assert.equal(coverShowsWork('upload'),false);
  // A saved cover without an origin is an upload.
  assert.equal(coverShowsWork(undefined),false);
});

test('the publish page drops a shot of the old work wherever the work itself changes',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  // One helper decides, and it keeps uploaded covers.
  assert.match(site,/function dropWorkCover\(\)\{if\(!coverFile\|\|!coverShowsWork\(publishDraft\.coverOrigin\)\)return;/);
  // Replacing the HTML file or packing a different folder: both go through selectGameFile.
  assert.match(site,/const selectGameFile=async\(file,pack=null\)=>\{[^\n]*?dropWorkCover\(\);[^\n]*?savePublish\(\)/);
  assert.match(site,/\$\('#game-file'\)\.addEventListener\('change',[\s\S]{0,300}?await selectGameFile\(file\);/);
  assert.match(site,/onPacked:async\(file,summary\)=>\{await selectGameFile\(file,summary\);/);
  // Removing the work.
  assert.match(site,/\$\('#game-file-remove'\)\.addEventListener\('click',async\(\)=>\{\s*[^\n]*?dropWorkCover\(\);[^\n]*?savePublish\(\)/);
  // Reading a file from GitHub.
  assert.match(site,/publishFile=new File\(\[data\.html\],data\.filename,\{type:'text\/html'\}\);dropWorkCover\(\);/);
  // Changing the source, the link or the GitHub address.
  assert.match(site,/if\(\['source','url','githubURL'\]\.includes\(event\.target\.name\)\)dropWorkCover\(\);/);
  // Not by comparing state on render: the restored file is a new object after every reload.
  assert.doesNotMatch(site.slice(site.indexOf('function renderPublish('),site.indexOf('if(!applyHTML(',site.indexOf('function renderPublish('))),/dropWorkCover/);
});

test('the slot title and its hint promise the drawn cover in the same words',()=>{
  const was=getLocale();setLocale('en');
  try{
    assert.match(t('· 可以先选，没有就由我们画一张'),/we'll draw one/);
    assert.match(t('没有封面也可以，下一步我们会画一张'),/we'll draw one/);
  }finally{setLocale(was);}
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
