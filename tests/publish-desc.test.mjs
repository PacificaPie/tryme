import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {descIsOurs,mountDescSuggestion,SUGGESTED_CLASS,DESC_READ_BYTES} from '../public/publish-desc.js';

// Just enough of a textarea and a status line.
function field(value=''){
  const classes=new Set(),listeners={};
  return {value,isConnected:true,events:[],listeners,classList:{toggle(name,on){on?classes.add(name):classes.delete(name);},contains:name=>classes.has(name)},
    addEventListener(type,fn){(listeners[type]||=[]).push(fn);},dispatchEvent(event){this.events.push(event.type);(listeners[event.type]||[]).forEach(fn=>fn(event));},
    fire(type){(listeners[type]||[]).forEach(fn=>fn({type}));}};
}
const GAME='<title>星空连线</title><p>开始</p><script>const tip="把两颗星星连起来"</script>';
const htmlFile=(html=GAME)=>({read:[],slice(from,to){this.read.push([from,to]);return {text:async()=>html};}});
function setup({capabilities={describe:{enabled:true,remaining:5}},answer={desc:'把星星两两连起来，拼出完整的星座。'},value='',draft={}}={}){
  const desc=field(value),status={textContent:''},calls=[],d={name:'星空',category:'game',autoDesc:'',...draft};
  const api=async(path,options={})=>{calls.push({path,options});
    if(path==='/api/ai/capabilities'){if(capabilities instanceof Error)throw capabilities;return {capabilities};}
    const reply=typeof answer==='function'?await answer(options):answer;if(reply instanceof Error)throw reply;return reply;};
  desc.listeners.input=[()=>{d.desc=desc.value;}];
  const helper=mountDescSuggestion(desc,status,{api,lang:()=>'en',getDraft:()=>d,remember:value=>{d.autoDesc=value;}});
  return {desc,status,calls,d,helper};
}

test('the field is ours while empty or still holding our last sentence',()=>{
  assert.equal(descIsOurs('',''),true);assert.equal(descIsOurs('  ','句子'),true);
  assert.equal(descIsOurs('句子','句子'),true);assert.equal(descIsOurs('我写的','句子'),false);assert.equal(descIsOurs('我写的',''),false);
});

test('a chosen file is read in the browser, sent as material, and its sentence fills the field in grey',async()=>{
  const f=setup(),file=htmlFile();
  await f.helper.suggest({file,current:()=>true});
  assert.deepEqual(file.read,[[0,DESC_READ_BYTES]]);
  const sent=f.calls.find(call=>call.path==='/api/ai/describe').options;
  assert.equal(sent.method,'POST');assert(sent.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(sent.body),['name','category','lang','material']);
  assert.deepEqual([sent.body.name,sent.body.category,sent.body.lang],['星空','game','en']);
  assert.equal(sent.body.material.title,'星空连线');assert(sent.body.material.code.includes('把两颗星星连起来'));
  assert.equal(f.desc.value,'把星星两两连起来，拼出完整的星座。');assert.deepEqual(f.desc.events,['input'],'Written the way typing writes it');
  assert.equal(f.d.autoDesc,f.desc.value);assert.equal(f.desc.classList.contains(SUGGESTED_CLASS),true);assert.equal(f.status.textContent,'');
});

test('grey goes while the creator is in the field or once they edit; their text is never replaced',async()=>{
  const f=setup();await f.helper.suggest({file:htmlFile(),current:()=>true});
  f.desc.fire('focus');assert.equal(f.desc.classList.contains(SUGGESTED_CLASS),false);
  f.desc.fire('blur');assert.equal(f.desc.classList.contains(SUGGESTED_CLASS),true,'Untouched, it is still a suggestion');
  f.desc.value='我自己写的介绍';f.desc.dispatchEvent({type:'input'});assert.equal(f.desc.classList.contains(SUGGESTED_CLASS),false);
  const before=f.calls.length;
  await f.helper.suggest({file:htmlFile(),current:()=>true});
  assert.equal(f.calls.length,before,'Nothing is asked, so nothing is spent');assert.equal(f.desc.value,'我自己写的介绍');
  // The creator starts typing while the model is still writing: their text wins.
  let release;const slow=setup({answer:()=>new Promise(resolve=>{release=resolve;})});
  const pending=slow.helper.suggest({file:htmlFile(),current:()=>true});
  await new Promise(resolve=>setTimeout(resolve,5));slow.desc.value='抢先写好';release({desc:'模型写的'});await pending;
  assert.equal(slow.desc.value,'抢先写好');assert.equal(slow.d.autoDesc,'');
});

test('a page that only shows its title and a loading line is not sent, and leaves the field empty',async()=>{
  const f=setup({value:'上一个作品的介绍',draft:{autoDesc:'上一个作品的介绍'}});
  await f.helper.suggest({file:htmlFile('<title>乱入 GATECRASH</title><div id="fscr">载入中…</div><script type="module" src="./main.js"></script>'),current:()=>true});
  assert.equal(f.calls.some(call=>call.path==='/api/ai/describe'),false);
  assert.equal(f.desc.value,'');assert.equal(f.d.autoDesc,'');assert.equal(f.status.textContent,'');
});

test('a live link is sent as an address for the server to read',async()=>{
  const f=setup();
  await f.helper.suggest({url:'https://stars.example.test/',current:()=>true});
  assert.deepEqual(f.calls.find(call=>call.path==='/api/ai/describe').options.body,{name:'星空',category:'game',lang:'en',url:'https://stars.example.test/'});
  assert.equal(f.desc.value,'把星星两两连起来，拼出完整的星座。');
});

test('switched off, used up, failed or empty: nothing is shown, and our sentence for an older choice goes',async()=>{
  for(const capabilities of [{describe:{enabled:false,remaining:0}},{describe:{enabled:true,remaining:0}},{},new Error('offline')]){
    const f=setup({capabilities});await f.helper.suggest({file:htmlFile(),current:()=>true});
    assert.equal(f.calls.some(call=>call.path==='/api/ai/describe'),false,JSON.stringify(capabilities));assert.equal(f.desc.value,'');assert.equal(f.status.textContent,'');
  }
  const empty=setup();await empty.helper.suggest({file:htmlFile('<div></div>'),current:()=>true});
  assert.equal(empty.calls.some(call=>call.path==='/api/ai/describe'),false,'A page with nothing to read is not sent');
  for(const answer of [Object.assign(new Error('今天的次数用完了'),{code:'AI_LIMIT'}),{desc:'   '},{}]){
    const f=setup({answer,value:'上一个作品的介绍',draft:{autoDesc:'上一个作品的介绍'}});
    await f.helper.suggest({file:htmlFile(),current:()=>true});
    assert.equal(f.desc.value,'','Our sentence described the previous work');assert.equal(f.d.autoDesc,'');assert.equal(f.status.textContent,'');
  }
  const mine=setup({answer:new Error('x'),value:'我写的',draft:{autoDesc:'别的'}});await mine.helper.suggest({file:htmlFile(),current:()=>true});
  assert.equal(mine.desc.value,'我写的');
});

test('an answer for a choice that is no longer current is dropped',async()=>{
  let release;const f=setup({answer:()=>new Promise(resolve=>{release=resolve;})});
  const first=f.helper.suggest({file:htmlFile(),current:()=>true});
  await new Promise(resolve=>setTimeout(resolve,5));
  const firstRelease=release;let chosen=true;
  const second=f.helper.suggest({file:htmlFile(),current:()=>chosen});
  await new Promise(resolve=>setTimeout(resolve,5));
  firstRelease({desc:'第一个'});await first;assert.equal(f.desc.value,'','A newer choice replaced it');
  assert.equal(f.status.textContent,'正在根据作品内容写一句介绍…','The newer request is still being written');
  chosen=false;release({desc:'第二个'});await second;assert.equal(f.desc.value,'','The work was removed meanwhile');assert.equal(f.status.textContent,'');
});

test('changing the source clears the old suggestion immediately and invalidates an in-flight answer',async()=>{
  let release;
  const f=setup({value:'旧作品',draft:{autoDesc:'旧作品'},answer:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.helper.suggest({file:htmlFile(),current:()=>true});
  assert.equal(f.desc.value,'','The previous sentence cannot be published while the next request runs');
  await new Promise(resolve=>setTimeout(resolve,5));
  f.helper.invalidate();
  assert.equal(f.status.textContent,'');
  release({desc:'已切走的作品'});await pending;
  assert.equal(f.desc.value,'');assert.equal(f.d.autoDesc,'');
  f.desc.value='我的介绍';f.desc.fire('input');f.helper.invalidate();
  assert.equal(f.desc.value,'我的介绍');
});

test('typing before capabilities return avoids the paid request, even if the creator deletes their text',async()=>{
  const desc=field(),status={textContent:''},draft={autoDesc:''};let release;const calls=[];
  const helper=mountDescSuggestion(desc,status,{getDraft:()=>draft,remember:value=>{draft.autoDesc=value;},api:async(path)=>{
    calls.push(path);if(path.endsWith('capabilities'))return new Promise(resolve=>{release=resolve;});return {desc:'模型的介绍'};
  }});
  const pending=helper.suggest({file:htmlFile(),current:()=>true});
  desc.value='我开始写';desc.fire('input');desc.value='';desc.fire('input');
  release({capabilities:{describe:{enabled:true,remaining:5}}});await pending;
  assert.deepEqual(calls,['/api/ai/capabilities']);assert.equal(desc.value,'');assert.equal(status.textContent,'');
});

test('the publish page asks after a file, a folder, a GitHub file and a live link, and not for a whole GitHub project',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/await selectGameFile\(file\);suggestName\(nameFromFile\(file\.name\)\);suggestDesc\(file\);/);
  assert.match(site,/suggestName\(nameFromFolder\(summary\?\.folder\)\);suggestDesc\(file\);\}/);
  assert.match(site,/await fileStore\('put','game',publishFile\);suggestDesc\(publishFile\);\n    \}else\{\n      const \{build\}/,'Only the single-file GitHub import');
  assert.match(site,/\$\('#publish-url'\)\.addEventListener\('change',suggestDescFromLink\);/);
  assert.match(site,/publishFile===file&&publishDraft.source===source&&publishSource\(\).file===file/);
  assert.match(site,/<textarea id="publish-desc" name="desc" maxlength="500" required\$\{d\.autoDesc&&d\.desc===d\.autoDesc\?` class="\$\{SUGGESTED_CLASS\}"`:''\}>\$\{esc\(d\.desc\)\}<\/textarea><p id="publish-desc-status"/,'A restored draft comes back grey');
});

test('a sentence about a file is dropped when the creator switches source while it is being written',async()=>{
  // The page keeps the file chosen when the source changes, so "still this file" alone is not enough: the source is checked too.
  let release;const f=setup({answer:()=>new Promise(resolve=>{release=resolve;})});
  const page={source:'html'},file=htmlFile(),chosen=file;
  const started=page.source;
  const pending=f.helper.suggest({file,current:()=>chosen===file&&page.source===started});
  await new Promise(resolve=>setTimeout(resolve,5));page.source='github';release({desc:'旧文件的介绍'});await pending;
  assert.equal(f.desc.value,'');assert.equal(f.d.autoDesc,'');
});
