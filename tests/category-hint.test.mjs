import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCategoryHint,categoryHintMarkup,fileKey} from '../public/category-hint.js';
import {suggestCategory} from '../public/category-check.js';
import {workCategoryLabel} from '../public/work-categories.js';
import {t,setLocale} from '../public/i18n.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const game=`<!doctype html><canvas id="c"></canvas><p>得分 0 · 最高分 0</p><button>再来一次</button><script>const x=c.getContext('2d');addEventListener('keydown',e=>{if(e.code==='ArrowUp')up();});function loop(){if(dead)alert('游戏结束');requestAnimationFrame(loop)}loop();</script>`;
const site=`<!doctype html><nav><a href="#a">作品</a><a href="#b">关于我</a></nav><header><h1>作品集</h1></header>${'<section><h2>手记</h2><p>'+'沿着河走到尽头，有一家只在周三开门的旧书店。'.repeat(40)+'</p></section>'.repeat(4)}<footer>联系方式 · 版权所有</footer>`;
const file=(text,name='work.html',lastModified=1)=>({name,size:text.length,lastModified,text:async()=>text});
function fixture({chosen='website',selected=file(game),kept={}}={}){
  const listeners=new Map(),state={chosen,selected,reads:0,keeps:[]};
  const root={innerHTML:'',hidden:true,addEventListener:(type,handler)=>listeners.set(type,handler),removeEventListener:type=>listeners.delete(type)};
  const hint=mountCategoryHint(root,{getFile:()=>state.selected,getCategory:()=>state.chosen,setCategory:value=>{state.chosen=value;},kept,onKeep:value=>state.keeps.push({...value}),read:async f=>{state.reads++;return f.text();}});
  const press=dataset=>listeners.get('click')({target:{closest:selector=>selector.includes('accept')&&dataset.categoryAccept?{dataset}:selector.includes('keep')&&dataset.keep?{dataset}:null}});
  return {root,hint,state,press,listeners,kept};
}

test('a game filed as a website gets a note that names the likelier category and why, with both ways out',async()=>{
  const f=fixture();await f.hint.refresh();
  assert.equal(f.root.hidden,false);assert.match(f.root.innerHTML,new RegExp('看起来更像「'+workCategoryLabel('game')+'」：'));assert.match(f.root.innerHTML,/有键盘操作/);
  assert.match(f.root.innerHTML,new RegExp('data-category-accept="game">改成「'+workCategoryLabel('game')+'」'));assert.match(f.root.innerHTML,new RegExp('data-category-keep>仍按「'+workCategoryLabel('website')+'」发布'));
  assert.equal(f.state.chosen,'website','Nothing changes until the creator chooses');
});

test('accepting changes the category and clears the note; a matching or unclear file never shows one',async()=>{
  const f=fixture();await f.hint.refresh();f.press({categoryAccept:'game'});await Promise.resolve();await f.hint.refresh();
  assert.equal(f.state.chosen,'game');assert.equal(f.root.innerHTML,'');assert.equal(f.root.hidden,true);
  for(const options of [{chosen:'game'},{chosen:'website',selected:file(site)},{chosen:'other',selected:file('<button>点我</button>')},{chosen:'',selected:file(game)},{chosen:'website',selected:null}]){
    const quiet=fixture(options);await quiet.hint.refresh();assert.equal(quiet.root.innerHTML,'',JSON.stringify(options.chosen));assert.equal(quiet.root.hidden,true);
  }
});

test('keeping the choice silences the note for that file and category only, and is handed back to be stored with the draft',async()=>{
  const f=fixture();await f.hint.refresh();f.press({keep:true});
  assert.equal(f.root.innerHTML,'');assert.deepEqual(f.state.keeps,[{[fileKey(f.state.selected)]:'website'}]);
  await f.hint.refresh();assert.equal(f.root.innerHTML,'','The same pair stays quiet');
  f.state.chosen='other';await f.hint.refresh();assert.match(f.root.innerHTML,/看起来更像/,'A different wrong category is a new question');
  f.state.chosen='website';f.state.selected=file(game,'another.html',2);await f.hint.refresh();assert.match(f.root.innerHTML,/看起来更像/,'So is a different file');
  // A draft restored after a reload brings its confirmations with it.
  const restored=fixture({kept:{[fileKey(file(game))]:'website'}});await restored.hint.refresh();assert.equal(restored.root.innerHTML,'');assert.equal(restored.state.reads,0,'A confirmed pair is not even read');
});

test('a file is read once per selection, a slow read cannot overwrite a newer answer, and nothing happens after dispose',async()=>{
  const f=fixture();await f.hint.refresh();f.state.chosen='other';await f.hint.refresh();f.state.chosen='website';await f.hint.refresh();
  assert.equal(f.state.reads,1);
  let release;const slow=fixture({selected:{name:'slow.html',size:9,lastModified:3,text:()=>new Promise(resolve=>{release=resolve;})}});
  const first=slow.hint.refresh();slow.state.selected=file(site,'site.html',4);await slow.hint.refresh();release(game);await first;
  assert.equal(slow.root.innerHTML,'','The older file’s answer is dropped');
  const failing=fixture({selected:{name:'broken.html',size:1,lastModified:5,text:async()=>{throw new Error('unreadable');}}});await failing.hint.refresh();assert.equal(failing.root.innerHTML,'');
  const gone=fixture();gone.hint.dispose();await gone.hint.refresh();assert.equal(gone.root.innerHTML,'');assert.equal(gone.listeners.size,0);
});

test('the note escapes what it prints and reads naturally in English',()=>{
  const mismatch={suggestion:'game',reasons:suggestCategory(game).reasons};
  setLocale('en');
  try{
    const html=categoryHintMarkup(mismatch,'website');
    assert.match(html,/This looks more like “[^”]+”: keyboard controls; /);assert.match(html,/Change to “/);assert.match(html,/Keep “/);assert.doesNotMatch(html,/[一-鿿]{4,}/,'No untranslated sentence is left');
  }finally{setLocale('zh-CN');}
  assert.equal(categoryHintMarkup(null,'website'),'');
  assert.doesNotMatch(categoryHintMarkup({suggestion:'game',reasons:['<img src=x onerror=1>']},'website'),/<img/);
});

test('the publish page hands the check a file only when the chosen source has one',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),found=/getFile:\(\)=>([^,]+),getCategory/.exec(site);
  assert(found,'category hint wiring');
  const file={name:'game.html'},pick=draft=>vm.runInNewContext(found[1],{publishDraft:draft,publishFile:file});
  assert.equal(pick({source:'html'}),file);assert.equal(pick({source:'folder'}),file);
  assert.equal(pick({source:'github',githubImport:{commitSha:'abc'}}),file);assert.equal(pick({source:'github'}),null);
  // A link has nothing to read; a file left over in another tab must not be judged in its place.
  assert.equal(pick({source:'url',url:'https://example.com/'}),null);
});
