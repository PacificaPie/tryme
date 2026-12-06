import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {openingFontText} from '../scripts/opening-fonts.mjs';
const root=new URL('../public/opening/',import.meta.url);
test('fixed opening copy is covered by the local font subsets and all font files match their provenance',async()=>{
 const manifest=JSON.parse(await readFile(new URL('fonts/manifest.json',root),'utf8'));
 for(const char of await openingFontText())assert.ok(manifest.text.includes(char),'regenerate opening fonts for '+char);
 const css=await readFile(new URL('fonts/fonts.css',root),'utf8');assert.doesNotMatch(css,/https?:/);
 for(const font of manifest.fonts){
  const bytes=await readFile(new URL('fonts/'+font.file,root));assert.equal(bytes.toString('ascii',0,4),'wOF2');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),font.sha256);assert.ok(css.includes(font.file));
 }
});
test('the film preloads the exact fixed images and unique local fonts, with no external stylesheet gate',async()=>{
 const html=await readFile(new URL('index.html',root),'utf8');assert.doesNotMatch(html,/fonts\.googleapis\.com|fonts\.gstatic\.com/);
 const preloads=[...html.matchAll(/<link rel="preload" href="([^"]+)" as="([^"]+)"/g)];
 const context={window:{}};vm.runInNewContext(await readFile(new URL('card/config.js',root),'utf8'),context);
 const images=['plum','loop','salt-run','quill','tofu','portrait'].map(n=>'img/'+n+'.jpg').concat(Array.from(context.window.LC.CFG.WORKS,w=>'works/'+w.id+'.jpg')).sort();
 assert.deepEqual(preloads.filter(m=>m[2]==='image').map(m=>m[1]).sort(),images);
 const manifest=JSON.parse(await readFile(new URL('fonts/manifest.json',root),'utf8'));
 assert.deepEqual(preloads.filter(m=>m[2]==='font').map(m=>m[1]).sort(),[...new Set(manifest.fonts.map(f=>'fonts/'+f.file))].sort());
});

test('resource fallback spends the remaining preload budget, including after slow script downloads',async()=>{
 const main=await readFile(new URL('main.js',root),'utf8');
 const loader=main.slice(main.indexOf('var resourcesStartedAt='));
 for(const [start,now,expected]of [[100,600,2500],[100,4000,0],[undefined,4000,3000]]){
  const timers=[],calls=[];
  const LC={CFG:{OWNER:{name:'阿成',line:'示例'},WORKS:[]},backGlyphs:()=>''};
  const context={window:{LC,OpeningResourcesStartedAt:start},performance:{now:()=>now},
   Image:class{},document:{fonts:{load:()=>new Promise(()=>{})}},Promise,
   boot:(...args)=>calls.push(args),setTimeout:(fn,ms)=>timers.push({fn,ms})};
  vm.runInNewContext('(function(){var LC=window.LC;'+loader,context);
  assert.equal(timers[0].ms,expected);assert.equal(calls.length,0);
  timers[0].fn();timers[0].fn();assert.equal(calls.length,1,'fallback starts only once');
 }
});
