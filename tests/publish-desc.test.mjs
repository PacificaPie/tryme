import {isRuntimeFile} from '../public/runtime-upload.js';
import {makeRuntimePackage} from '../public/runtime-package.js';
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
function setup({capabilities={describe:{enabled:true,remaining:5}},answer={desc:'把星星两两连起来，拼出完整的星座。'},value='',draft={},getShot,shotTimeoutMs}={}){
  const desc=field(value),status={textContent:''},calls=[],d={name:'星空',category:'game',autoDesc:'',...draft};
  const api=async(path,options={})=>{calls.push({path,options});
    if(path==='/api/ai/capabilities'){if(capabilities instanceof Error)throw capabilities;return {capabilities};}
    const reply=typeof answer==='function'?await answer(options):answer;if(reply instanceof Error)throw reply;return reply;};
  desc.listeners.input=[()=>{d.desc=desc.value;}];
  const helper=mountDescSuggestion(desc,status,{api,lang:()=>'en',getDraft:()=>d,remember:value=>{d.autoDesc=value;},getShot,...(shotTimeoutMs?{shotTimeoutMs}:{})});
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

test('the publish page asks for files, live links and the selected GitHub build',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const local=site.slice(site.indexOf('const acceptLocalFile='),site.indexOf('const folder=mountFolderUpload'));
  assert.match(local,/await selectGameFile\(file,pack\);[\s\S]*publishFile!==file[\s\S]*suggestDesc\(file\);/);
  assert.match(site,/onPacked:acceptLocalFile/);
  assert.match(site,/await acceptLocalFile\(file\);/);
  assert.match(site,/await fileStore\('put','game',publishFile\);suggestDesc\(publishFile\);\n    \}else\{\n      const \{build\}/,'Only the single-file GitHub import');
  assert.match(site,/\$\('#publish-url'\)\.addEventListener\('change',suggestDescFromLink\);/);
  assert.match(site,/suggestDescFromBuild\(build.id\)/);
  assert.match(site,/matchingBuild\(\)\?\.id===buildId/);
  assert.match(site,/publishFile===file&&publishDraft.source===source&&publishSource\(\).file===file/);
  assert.match(site,/<textarea id="publish-desc" name="desc" maxlength="500" required\$\{d\.autoDesc&&d\.desc===d\.autoDesc\?` class="\$\{SUGGESTED_CLASS\}"`:''\}>\$\{esc\(d\.desc\)\}<\/textarea><p id="publish-desc-status"/,'A restored draft comes back grey');
});

test('a repository uses its build ID; missing README does not capture a different work',async()=>{
  const f=setup({capabilities:{describe:{enabled:true,remaining:5,shot:true}},getShot:()=>{throw Error('repository must not use a stale file screenshot');}});
  await f.helper.suggest({buildId:'build-one',current:()=>true});
  assert.equal(f.calls.find(c=>c.path==='/api/ai/describe').options.body.buildId,'build-one');
  assert.equal(f.desc.value,'把星星两两连起来，拼出完整的星座。');
  let captureCalls=0;
  const missing=setup({capabilities:{describe:{enabled:true,remaining:5,shot:true}},answer:Object.assign(new Error('empty'),{code:'AI_CONTEXT_REQUIRED'}),getShot:()=>{captureCalls++;}});
  await missing.helper.suggest({buildId:'build-two',current:()=>true});
  assert.equal(captureCalls,0);assert.equal(missing.desc.value,'');assert.equal(missing.status.textContent,'');
});

test('changing the chosen repository drops the previous README suggestion',async()=>{
  let release,current=true;
  const f=setup({answer:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.helper.suggest({buildId:'first-build',current:()=>current});
  while(!release)await new Promise(resolve=>setTimeout(resolve,1));
  current=false;f.helper.invalidate();release({desc:'旧仓库介绍'});await pending;
  assert.equal(f.desc.value,'');assert.equal(f.d.autoDesc,'');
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

// ---- From a screenshot: the work says too little beyond its name, and the site may look at it instead ----
const SHOT_ON={describe:{enabled:true,remaining:5,shot:true}};
const THIN='<title>乱入 GATECRASH</title><div id="fscr">载入中…</div><script type="module" src="./main.js"></script>';
const shotBlob=(type='image/png')=>new Blob([type==='image/png'?'png-bytes':'jpg-bytes'],{type});
const unreadable=()=>Object.assign(new Error('没有读到作品的内容'),{code:'AI_CONTEXT_REQUIRED'});
const describeCalls=f=>f.calls.filter(call=>call.path==='/api/ai/describe');

test('a file with nothing to read is described from a screenshot, sent as a form beside its material',async()=>{
  const seen=[];
  const f=setup({capabilities:SHOT_ON,answer:{desc:'街头乱斗的 3D 格斗小游戏。'},getShot:async()=>{seen.push(f.status.textContent);return shotBlob();}});
  await f.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.deepEqual(seen,['正在看作品截图写一句介绍…'],'One screenshot, and the creator is told what is happening');
  const sent=describeCalls(f);
  assert.equal(sent.length,1,'The file was already known to say too little, so only the request with the picture goes');
  const body=sent[0].options.body;
  assert(body instanceof FormData);assert.equal(sent[0].options.method,'POST');assert(sent[0].options.signal instanceof AbortSignal);
  assert.deepEqual([...body.keys()],['name','category','lang','material','image']);
  assert.deepEqual([body.get('name'),body.get('category'),body.get('lang')],['星空','game','en']);
  assert.equal(JSON.parse(body.get('material')).title,'乱入 GATECRASH');
  const image=body.get('image');assert.equal(image.type,'image/png');assert.equal(image.name,'shot.png');assert.equal(await image.text(),'png-bytes');
  assert.equal(f.desc.value,'街头乱斗的 3D 格斗小游戏。');assert.equal(f.d.autoDesc,f.desc.value);
  assert.equal(f.desc.classList.contains(SUGGESTED_CLASS),true,'Grey, like any suggestion');assert.equal(f.status.textContent,'');
});

test('a link the server cannot read gets a screenshot once the server says so',async()=>{
  let shots=0;
  const f=setup({capabilities:SHOT_ON,getShot:async()=>{shots++;return shotBlob('image/jpeg');},
    answer:options=>options.body instanceof FormData?{desc:'街头乱斗的 3D 格斗小游戏。'}:unreadable()});
  await f.helper.suggest({url:'https://luanru.vercel.app/',current:()=>true});
  const [first,second]=describeCalls(f).map(call=>call.options.body);
  assert.deepEqual(first,{name:'星空',category:'game',lang:'en',url:'https://luanru.vercel.app/'},'The address is read first, for free');
  assert.deepEqual([...second.keys()],['name','category','lang','url','image']);
  assert.equal(second.get('url'),'https://luanru.vercel.app/');assert.equal(second.get('image').name,'shot.jpg');
  assert.equal(shots,1);assert.equal(f.desc.value,'街头乱斗的 3D 格斗小游戏。');
});

test('no screenshot is taken when it could not be used: switched off, used up, no helper, or refused for another reason',async()=>{
  for(const capabilities of [{describe:{enabled:true,remaining:5,shot:false}},{describe:{enabled:true,remaining:5}},{describe:{enabled:true,remaining:0,shot:true}},{describe:{enabled:false,remaining:0,shot:false}}]){
    let shots=0;const f=setup({capabilities,getShot:async()=>{shots++;return shotBlob();}});
    await f.helper.suggest({file:htmlFile(THIN),current:()=>true});
    assert.equal(shots,0,JSON.stringify(capabilities));assert.equal(describeCalls(f).length,0);assert.equal(f.desc.value,'');assert.equal(f.status.textContent,'');
  }
  const none=setup({capabilities:SHOT_ON});await none.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.equal(describeCalls(none).length,0,'Nothing here can take a screenshot');
  // A link refused for any other reason is no reason to spend a capture.
  let shots=0;const other=setup({capabilities:SHOT_ON,getShot:async()=>{shots++;return shotBlob();},answer:Object.assign(new Error('x'),{code:'AI_UPSTREAM'})});
  await other.helper.suggest({url:'https://luanru.vercel.app/',current:()=>true});
  assert.equal(shots,0);assert.equal(describeCalls(other).length,1);
  // A work that can be read is described from its words alone, as before.
  let read=0;const plain=setup({capabilities:SHOT_ON,getShot:async()=>{read++;return shotBlob();}});
  await plain.helper.suggest({file:htmlFile(),current:()=>true});
  assert.equal(read,0);assert.equal(plain.desc.value,'把星星两两连起来，拼出完整的星座。');
});

test('a screenshot that fails, never comes, or shows nothing fills nothing',async()=>{
  const nothing=setup({capabilities:SHOT_ON,getShot:async()=>null,value:'上一个作品的介绍',draft:{autoDesc:'上一个作品的介绍'}});
  await nothing.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.equal(describeCalls(nothing).length,0);assert.equal(nothing.desc.value,'','Our sentence described the previous work');assert.equal(nothing.status.textContent,'');
  const broken=setup({capabilities:SHOT_ON,getShot:async()=>{throw new Error('capture failed');}});
  await broken.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.equal(describeCalls(broken).length,0);assert.equal(broken.desc.value,'');assert.equal(broken.status.textContent,'');
  const late=setup({capabilities:SHOT_ON,getShot:()=>new Promise(()=>{}),shotTimeoutMs:30});
  await late.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.equal(describeCalls(late).length,0);assert.equal(late.desc.value,'');assert.equal(late.status.textContent,'','It gives up instead of waiting for ever');
  const blank=setup({capabilities:SHOT_ON,getShot:async()=>shotBlob(),answer:unreadable()});
  await blank.helper.suggest({file:htmlFile(THIN),current:()=>true});
  assert.equal(describeCalls(blank).length,1);assert.equal(blank.desc.value,'');assert.equal(blank.status.textContent,'');
});

test('the creator writing, or choosing another work, while the screenshot is taken wins',async()=>{
  let release;const f=setup({capabilities:SHOT_ON,getShot:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.helper.suggest({file:htmlFile(THIN),current:()=>true});
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(f.status.textContent,'正在看作品截图写一句介绍…');
  f.desc.value='我自己写';f.desc.dispatchEvent({type:'input'});
  release(shotBlob());await pending;
  assert.equal(describeCalls(f).length,0,'Nothing is spent once the creator writes');assert.equal(f.desc.value,'我自己写');assert.equal(f.status.textContent,'');
  let chosen=true,again;const g=setup({capabilities:SHOT_ON,getShot:()=>new Promise(resolve=>{again=resolve;})});
  const other=g.helper.suggest({file:htmlFile(THIN),current:()=>chosen});
  await new Promise(resolve=>setTimeout(resolve,5));chosen=false;again(shotBlob());await other;
  assert.equal(describeCalls(g).length,0);assert.equal(g.desc.value,'');
  // The model answers after the creator started writing: their text stays.
  let answer;const h=setup({capabilities:SHOT_ON,getShot:async()=>shotBlob(),answer:()=>new Promise(resolve=>{answer=resolve;})});
  const late=h.helper.suggest({file:htmlFile(THIN),current:()=>true});
  await new Promise(resolve=>setTimeout(resolve,5));h.desc.value='抢先写好';answer({desc:'模型写的'});await late;
  assert.equal(h.desc.value,'抢先写好');assert.equal(h.d.autoDesc,'');
});

test('the publish page lends the description the screenshot the AI cover uses, taken once per work',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/publishDesc=mountDescSuggestion\([^\n]*\n[^\n]*getShot:describeShot/);
  assert(site.indexOf('const shootWork=async()=>{')<site.indexOf('publishDesc=mountDescSuggestion('),'The shot helper exists before the description asks for it');
  const describeShot=/const describeShot=async\(\)=>\{[^\n]*\};/.exec(site)?.[0]||'';
  assert.match(describeShot,/await shootWork\(\)/);assert.match(describeShot,/fitCoverFile\(/,'A picture over the size the server takes is made smaller first');
});

// The page's own shot helper, run as written in site.js with stand-ins around it.
function pageShootWork(state){
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const start=site.indexOf('let workShot='),end=site.indexOf('const describeShot=');
  assert(start>0&&end>start,'The shot helper is where the test expects it');
  const shots=[];
  const shootOnServer=()=>{const shot={};shot.promise=new Promise(resolve=>{shot.resolve=resolve;});shots.push(shot);return shot.promise;};
  const shootInFrame=file=>{const shot={file};shot.promise=new Promise(resolve=>{shot.resolve=resolve;});shots.push(shot);return shot.promise;};
  const captureMode=({source,file})=>source==='url'?'server':file?'frame':null;
  const make=new Function('state','captureMode','shootInFrame','shootOnServer','isRuntimeFile',
    `let publishUploadDraft=null;const api=null,fetchImage=null;
     const target={phone:()=>false};const publishSource=()=>state.source;const sourceKey=()=>JSON.stringify([state.source.source,state.source.url,state.source.buildId]);
     let publishFile;Object.defineProperty(state,'file',{get:()=>publishFile,set:value=>{publishFile=value;}});
     ${site.slice(start,end)}
     return shootWork;`);
  return {shootWork:make(state,captureMode,shootInFrame,shootOnServer,isRuntimeFile),shots};
}

test('a link is shot on the server once, shared by the description and the AI cover, even with no file ever chosen',async()=>{
  // A link leaves the page's chosen file unset (undefined, not null): nothing is in flight yet.
  const state={source:{source:'url',url:'https://example.test/',buildId:null,file:null}};
  const {shootWork,shots}=pageShootWork(state);
  const first=shootWork(),second=shootWork();
  await Promise.resolve();
  assert.equal(shots.length,1,'Both askers share the shot being taken');
  const picture=new Blob(['jpeg'],{type:'image/jpeg'});shots[0].resolve(picture);
  assert.equal(await first,picture);assert.equal(await second,picture);
  assert.equal(await shootWork(),picture);assert.equal(shots.length,1,'The shot is kept for this work');
  state.source={...state.source,url:'https://example.test/other'};
  const other=shootWork();await new Promise(resolve=>setImmediate(resolve));assert.equal(shots.length,2,'Another link is shot again');
  shots[1].resolve(null);assert.equal(await other,null);
  assert.equal(await shootWork(),null);assert.equal(shots.length,2,'A server shot that failed is not asked for again for this work');
});

test('a file is shot in the page; a new file is shot again and an old shot never answers for it',async()=>{
  const first=new File(['a'],'a.html'),second=new File(['b'],'b.html');
  const state={source:{source:'html',url:'',buildId:null,file:first}};
  const {shootWork,shots}=pageShootWork(state);state.file=first;
  const asked=shootWork();await new Promise(resolve=>setImmediate(resolve));assert.equal(shots.length,1);assert.equal(shots[0].file,first);
  state.file=second;state.source={...state.source,file:second};
  shots[0].resolve(new Blob(['png'],{type:'image/png'}));
  assert.equal(await asked,null,'The first file\'s picture is not used once another file is chosen');
  const again=shootWork();await new Promise(resolve=>setImmediate(resolve));assert.equal(shots.length,2);assert.equal(shots[1].file,second);
  shots[1].resolve(null);assert.equal(await again,null);
  const retry=shootWork();await new Promise(resolve=>setImmediate(resolve));assert.equal(shots.length,3,'A file shot that came back empty may be taken again');
  shots[2].resolve(null);await retry;
});

test('a connected transport package is never used as an AI screenshot',async()=>{
  const file=await makeRuntimePackage([{path:'index.html',file:new File(['<!doctype html><h1>Connected</h1>'],'index.html')}]);
  const state={source:{source:'html',buildId:null,file}}, {shootWork,shots}=pageShootWork(state);state.file=file;
  assert.equal(await shootWork(),null);assert.equal(shots.length,0);
});
