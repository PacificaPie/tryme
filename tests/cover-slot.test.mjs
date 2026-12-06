import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMode,coverSlotHTML} from '../public/cover-slot.js';
import {setLocale,getLocale} from '../public/i18n.js';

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
