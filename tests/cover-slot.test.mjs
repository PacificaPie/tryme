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
