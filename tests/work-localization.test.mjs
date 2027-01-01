import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkTranslator,originalWorkMarkup,workText,reviewedText} from '../public/work-localization.js';
import {setLocale} from '../public/i18n.js';
import {galleryFeatures} from '../public/landing/discover.js';
import {createWorkTiles} from '../public/work-tiles.js';

test('English work copy is field-specific and an edit cannot reuse the previous title',async()=>{
  assert.equal(await reviewedText('name','末班检票'),'Last Train Check');
  assert.equal(await reviewedText('desc','末班检票'),null);
  assert.equal(await reviewedText('name','末班检票 2'),null);
  assert.equal(await reviewedText('name','隔窗有雨'),'Rain at the Window');
  const id='670d7657-72f4-47f4-816b-32e09f821234';
  const [pick]=galleryFeatures([{id,category:'game',name:'末班检票',coverUrl:'/api/public/works/'+id+'/cover',desc:'Test'}]);
  assert.equal(await reviewedText('name',pick.zh),pick.en);
});

test('a ready on-device translator handles new copy, coalesces duplicate requests and never sees known fields',async()=>{
  const inputs=[];
  const translator=createWorkTranslator(()=>({
    availability:async()=> 'available',
    create:async()=>({translate:async text=>{inputs.push(text);return 'New game';}}),
  }));
  assert.deepEqual(await translator.read('name','末班检票'),{text:'Last Train Check',source:'reviewed'});
  const output=await Promise.all([translator.read('name','我的新游戏'),translator.read('name','我的新游戏')]);
  assert.deepEqual(output[0],{text:'New game',source:'device'});
  assert.deepEqual(output[0],output[1]);
  for(const [key,text] of [['authorName','张三'],['desc','Test'],['desc','日本語です'],['name','猫'.repeat(1001)]])
    assert.deepEqual(await translator.read(key,text),{text});
  assert.deepEqual(inputs,['我的新游戏']);
});

test('the detail page must opt into a missing model, and offline and failed results keep the source',async()=>{
  let downloads=0;
  const device=createWorkTranslator(()=>({
    availability:async()=> 'downloadable',
    create:async()=>{downloads++;return {translate:async()=> 'New game'};},
  }));
  const text='另一个游戏';
  assert.deepEqual(await device.read('name',text),{text,download:true});assert.equal(downloads,0);
  await device.enable();assert.equal(downloads,1);
  assert.deepEqual(await device.read('name',text),{text:'New game',source:'device'});
  for(const api of [null,{availability:async()=> 'unavailable'},{availability:async()=> 'available',create:async()=>{throw Error('offline');}},{availability:async()=> 'available',create:async()=>({translate:async()=>''})}]){
    assert.deepEqual(await createWorkTranslator(()=>api).read('name',text),{text});
  }
});

test('only viewer fields opt into translation and every source remains escaped and unchanged',t=>{
  t.after(()=>setLocale('zh-CN'));
  const esc=s=>s.replaceAll('<','&lt;');
  const work=Object.freeze({id:'game-1',name:'猫<img>',desc:'新游戏',authorName:'作者',category:'game'});
  const {workTile,workHero}=createWorkTiles();
  setLocale('zh-CN');assert.equal(workText('name',work.name,esc),'猫&lt;img>');
  assert.equal(originalWorkMarkup(work,esc),'');assert.doesNotMatch(workTile(work),/tryme-work-text/);
  setLocale('en');
  for(const html of [workTile(work),workHero(work)]){
    assert.match(html,/data-field="name" lang="zh-CN">猫&lt;img&gt;/);
    assert.match(html,/data-field="desc" lang="zh-CN">新游戏/);
    assert.doesNotMatch(html,/tryme-work-text[^>]*>作者|猫<img>/);
  }
  assert.match(originalWorkMarkup(work,esc),/猫&lt;img>/);
  // The publication receipt stays in the author's language, with or without a card prompt.
  for(const publishedActions of ['', '<button>Add to card</button>']){
    const receipt=workTile(work,{published:true,publishedActions});
    assert.match(receipt,/class="result-open"/);
    assert.match(receipt,/猫&lt;img&gt;/);
    assert.match(receipt,/class="tile-desc">新游戏<\/p>/);
    assert.doesNotMatch(receipt,/tryme-work-text/);
  }
});
