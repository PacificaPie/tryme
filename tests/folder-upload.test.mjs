import test from 'node:test';
import assert from 'node:assert/strict';
import {folderFieldMarkup,folderSummary,pickedEntries,droppedEntries,packEntries as packInBrowser,mountFolderUpload,FOLDER_LIMITS} from '../public/folder-upload.js';
import {HTML_MAX_BYTES,htmlFileError} from '../public/import-status.js';
import {setLocale} from '../public/i18n.js';
import '../public/site.messages.js';
import {validateSelfContainedHTML} from '../scripts/build-toolkit/self-contained.mjs';
import {htmlSource} from '../lib/funtrack/rules.mjs';

const packEntries=(entries,options={})=>packInBrowser(entries,{...options,background:false});
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,1]);
// What a folder input reports: File objects whose webkitRelativePath starts with the folder name.
function picked(folder,files){
  return Object.entries(files).map(([path,content])=>{const file=new File([content],path.split('/').pop());Object.defineProperty(file,'webkitRelativePath',{value:folder?folder+'/'+path:''});return file;});
}
const site={'index.html':'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="css/a.css"></head><body><img src="img/a.png"><script src="js/a.js"></script></body></html>','css/a.css':'body{background:url(../img/a.png)}','js/a.js':'window.ready=true;','img/a.png':png};
const junk={'.DS_Store':'x','.git/HEAD':'ref','node_modules/pkg/index.js':'x','Thumbs.db':'x'};
const tick=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('the folder field asks for a directory and states the limit from the shared constant',()=>{
  const zh=folderFieldMarkup();
  assert.match(zh,/<div class="field" id="folder-field"><label for="folder-input">作品文件夹<\/label><input id="folder-input" type="file" webkitdirectory multiple>/);
  assert.match(zh,/选择 HTML 入口/);assert(zh.includes('打包后最大 '+HTML_MAX_BYTES/1048576+' MiB'));assert.match(zh,/<div id="folder-result" class="folder-result" aria-live="polite"><\/div>/);
  setLocale('en');try{const en=folderFieldMarkup();assert.doesNotMatch(en,chinese);assert(en.includes('up to 16 MiB'));}finally{setLocale('zh-CN');}
  assert(FOLDER_LIMITS.bytes>=HTML_MAX_BYTES&&FOLDER_LIMITS.files>=1000);
});

test('picked files keep their relative paths; a flat selection falls back to file names',()=>{
  assert.deepEqual(pickedEntries(picked('my site',site)).map(item=>item.path),['my site/index.html','my site/css/a.css','my site/js/a.js','my site/img/a.png']);
  assert.deepEqual(pickedEntries(picked('',{'index.html':'x','a.css':'y'})).map(item=>item.path),['index.html','a.css']);
  assert.deepEqual(pickedEntries(null),[]);
});

test('a picked folder is packed into one HTML file that the single-HTML pipeline accepts',async()=>{
  const {file,summary,result,name}=await packEntries(pickedEntries(picked('my-game',{...site,...junk})));
  assert.equal(name,'my-game');assert(file instanceof File);assert.equal(file.name,'my-game.html');assert.equal(file.type,'text/html');
  assert.equal(htmlFileError(file),'');assert.equal(file.size,result.bytes);
  const html=await file.text();assert.equal(html,result.html);validateSelfContainedHTML(html);
  assert.equal(htmlSource(new Uint8Array(await file.arrayBuffer()),file.type,file.name),html);
  assert.deepEqual(summary,{name:'my-game.html',size:file.size,lastModified:file.lastModified,folder:'my-game',entry:'index.html',files:3,warnings:[]});
  // The summary describes exactly this file and nothing chosen later.
  assert.equal(folderSummary(file,summary),summary);
  for(const other of [null,new File([html],'other.html'),new File([html+' '],'my-game.html'),{name:file.name,size:file.size,lastModified:file.lastModified+1}])assert.equal(folderSummary(other,summary),null);
  assert.equal(folderSummary(file,null),null);
  // The summary survives being saved with the draft.
  assert.deepEqual(folderSummary(file,JSON.parse(JSON.stringify(summary))),summary);
  // A flat selection has no folder name, so the entry page names the file.
  const flat=await packEntries(pickedEntries(picked('',{'index.html':'<!doctype html><html><body>flat</body></html>'})));
  assert.equal(flat.file.name,'index.html');
  // Characters a file name cannot hold are replaced.
  const odd=await packEntries(pickedEntries(picked('a:b*c?',{'index.html':'<!doctype html><html></html>'})));assert.equal(odd.file.name,'a-b-c-.html');
});

test('findings and limits come back instead of a file, and oversize files are never read',async()=>{
  const broken=await packEntries(pickedEntries(picked('site',{'index.html':'<!doctype html><html><body><script src="https://cdn.example.test/x.js"></script></body></html>'})));
  assert.equal(broken.file,undefined);assert.deepEqual(broken.result.errors.map(item=>item.code),['EXTERNAL_SCRIPT']);
  const choice=await packEntries(pickedEntries(picked('site',{'a.html':'<html></html>','b.html':'<html></html>'})));
  assert.deepEqual(choice.result.choices,['a.html','b.html']);
  const chosen=await packEntries(pickedEntries(picked('site',{'a.html':'<html></html>','b.html':'<html><body>b</body></html>'})),{entry:'b.html'});
  assert.equal(chosen.summary.entry,'b.html');assert.equal(await chosen.file.text(),'<html><body>b</body></html>');
  const unread=size=>({size,arrayBuffer(){throw new Error('must not be read');}});
  const many=await packEntries(Array.from({length:FOLDER_LIMITS.files+1},(_,index)=>({path:'site/f'+index+'.png',file:unread(1)})));
  assert.deepEqual(many.result.errors,[{code:'TOO_MANY_FILES',count:FOLDER_LIMITS.files}]);
  const heavy=await packEntries(Array.from({length:5},(_,index)=>({path:'site/v'+index+'.mp4',file:unread(HTML_MAX_BYTES)})));
  assert.deepEqual(heavy.result.errors,[{code:'FOLDER_TOO_LARGE',size:5*HTML_MAX_BYTES,limit:HTML_MAX_BYTES}]);
  // Ignored directories do not count towards either limit.
  const ignored=await packEntries([...pickedEntries(picked('site',site)),...Array.from({length:FOLDER_LIMITS.files},(_,index)=>({path:'site/node_modules/p/f'+index+'.js',file:unread(HTML_MAX_BYTES)}))]);
  assert.equal(ignored.file.name,'site.html');
  const film=await packEntries([{path:'site/index.html',file:new File(['<!doctype html><html><body><video src="film.mp4"></video></body></html>'],'index.html')},{path:'site/film.mp4',file:unread(HTML_MAX_BYTES+1)}]);
  assert.deepEqual(film.result.errors,[{code:'FILE_TOO_LARGE',file:'film.mp4',size:HTML_MAX_BYTES+1,limit:HTML_MAX_BYTES}]);
  const unreadable=await packEntries([{path:'site/index.html',file:{size:10,arrayBuffer:async()=>{throw new Error('gone');}}}]);
  assert.deepEqual(unreadable.result.errors,[{code:'READ_FAILED',file:'index.html'}]);assert.equal(unreadable.diagnostic.message,'gone');
});

test('a dropped folder is walked without listing ignored directories',async()=>{
  const listed=[];
  const fileEntry=(name,content='x')=>({name,isFile:true,isDirectory:false,file:resolve=>resolve(new File([content],name))});
  // Browsers hand out directory entries in batches; an empty batch ends the listing.
  const directory=(name,children)=>({name,isFile:false,isDirectory:true,createReader(){listed.push(name);const batches=[children.slice(0,2),children.slice(2),[]];return {readEntries:resolve=>resolve(batches.shift())};}});
  const tree=directory('game',[fileEntry('index.html','<html></html>'),directory('img',[fileEntry('a.png'),fileEntry('b.png'),fileEntry('c.png')]),fileEntry('.DS_Store'),directory('node_modules',[fileEntry('x.js')]),directory('.git',[fileEntry('HEAD')])]);
  const entries=await droppedEntries({items:[{kind:'file',webkitGetAsEntry:()=>tree},{kind:'string',webkitGetAsEntry:()=>null}]});
  assert.deepEqual(entries.map(item=>item.path),['game/index.html','game/img/a.png','game/img/b.png','game/img/c.png']);assert.deepEqual(listed,['game','img']);
  assert(entries.every(item=>item.file instanceof File));
  // Without entry support the dropped files themselves are used.
  assert.deepEqual((await droppedEntries({items:[],files:picked('',{'index.html':'x'})})).map(item=>item.path),['index.html']);
  assert.deepEqual(await droppedEntries(null),[]);
});

// The smallest stand-in for the nodes the controller touches.
function fakeField({webkitdirectory=true}={}){
  const listeners=new Map(),node=()=>{const handlers=new Map();return {handlers,addEventListener:(type,handler)=>handlers.set(type,handler),removeEventListener:type=>handlers.delete(type)};};
  const input={...node(),files:[],value:'',disabled:false,focused:0,focus(){this.focused++;}},output={...node(),innerHTML:''},unsupported={hidden:true},entry={value:''};
  if(webkitdirectory)input.webkitdirectory=true;
  const classes=new Set(),root={...node(),classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},contains:()=>false,querySelector:selector=>({'#folder-input':input,'#folder-result':output,'.folder-unsupported':unsupported,'#folder-entry':entry})[selector]||null};
  const click=selector=>output.handlers.get('click')({target:{closest:wanted=>wanted===selector?{}:null}});
  return {root,input,output,unsupported,entry,classes,listeners,click,choose:files=>{input.files=files;return input.handlers.get('change')();}};
}
test('the field packs a chosen folder, shows the result and hands over the file',async()=>{
  const state={file:null,pack:null,busy:false},packed=[],removed=[],field=fakeField();
  const mounted=mountFolderUpload(field.root,{getState:()=>state,onPacked:async(file,pack)=>{packed.push(file);state.file=file;state.pack=pack;mounted.refresh();},onRemove:()=>{removed.push(state.file);state.file=null;state.pack=null;mounted.refresh();}});
  assert.equal(field.output.innerHTML,'');assert.equal(field.unsupported.hidden,true);
  field.choose(picked('coin-game',{...site,...junk,'img/extra.png':png}));
  // The input is cleared so choosing the same folder again packs it again.
  assert.equal(field.input.value,'');assert.match(field.output.innerHTML,/正在读取并打包…/);assert.equal(field.input.disabled,true);
  await tick(120);
  assert.equal(packed.length,1);assert.equal(packed[0].name,'coin-game.html');assert.equal(field.input.disabled,false);
  assert.match(field.output.innerHTML,/已打包为 coin-game\.html/);assert.match(field.output.innerHTML,/入口 index\.html · 内嵌 3 个文件 · 打包后 0\.01 MiB（上限 16 MiB）/);
  assert.match(field.output.innerHTML,/需要留意 2 项/);assert.match(field.output.innerHTML,/没有打包进去：img\/extra\.png/);
  // Packed in this page, so it is not described as a restored result.
  assert.doesNotMatch(field.output.innerHTML,/之前打包好的结果/);
  // Publishing disables the picker; the summary stays.
  state.busy=true;mounted.refresh();assert.equal(field.input.disabled,true);state.busy=false;mounted.refresh();assert.equal(field.input.disabled,false);
  // The same result after a reload: the draft file and its saved summary, but no folder.
  const restoredFile=new File([await packed[0].text()],packed[0].name,{type:'text/html',lastModified:packed[0].lastModified}),restored=fakeField();
  const again=mountFolderUpload(restored.root,{getState:()=>({file:restoredFile,pack:JSON.parse(JSON.stringify(state.pack)),busy:false}),onPacked(){},onRemove(){}});
  assert.match(restored.output.innerHTML,/已打包为 coin-game\.html/);assert.match(restored.output.innerHTML,/这是之前打包好的结果，浏览器不会保留原文件夹/);again.dispose();
  // A file chosen in another tab is named, never passed off as a packed folder.
  const other=fakeField(),local=new File(['<html></html>'],'local.html');
  mountFolderUpload(other.root,{getState:()=>({file:local,pack:state.pack,busy:false}),onPacked(){},onRemove(){}});
  assert.match(other.output.innerHTML,/当前文件：local\.html/);assert.doesNotMatch(other.output.innerHTML,/已打包为/);
  field.click('[data-folder-remove]');
  assert.deepEqual(removed,[packed[0]]);assert.equal(field.output.innerHTML,'');assert.equal(field.input.focused,1);
  mounted.dispose();assert.equal(field.input.handlers.size+field.output.handlers.size+field.root.handlers.size,0);
});

test('a folder that cannot be packed lists every finding and keeps the earlier file selected',async()=>{
  const earlier=new File(['<html></html>'],'earlier.html'),state={file:earlier,pack:null,busy:false},packed=[],field=fakeField();
  const mounted=mountFolderUpload(field.root,{getState:()=>state,onPacked:async file=>{packed.push(file);},onRemove(){}});
  field.choose(picked('site',{'index.html':'<!doctype html><html><body><script src="app.js"></script><iframe src="https://example.test/"></iframe></body></html>','app.js':'fetch("levels.json",{method:"POST"});indexedDB.open("best");','levels.json':'[]'}));
  await tick(120);
  assert.deepEqual(packed,[]);assert.equal(state.file,earlier);
  assert.match(field.output.innerHTML,/<div class="folder-panel is-error" role="alert"><p class="folder-panel-title">这个文件夹还不能上传<\/p>/);
  assert.match(field.output.innerHTML,/app\.js 请求 levels\.json/);assert.match(field.output.innerHTML,/另外还需要留意：/);assert.match(field.output.innerHTML,/app\.js 用了 indexedDB/);
  assert.match(field.output.innerHTML,/GitHub 导入使用相同的沙箱限制/);assert.match(field.output.innerHTML,/当前文件：earlier\.html/);
  // The explanation survives a re-render of the same page (a language switch remounts the field).
  mounted.dispose();const remounted=fakeField();setLocale('en');
  try{
    const next=mountFolderUpload(remounted.root,{getState:()=>state,onPacked(){},onRemove(){}});
    assert.match(remounted.output.innerHTML,/This folder cannot be uploaded yet/);assert.match(remounted.output.innerHTML,/request for levels\.json in app\.js/);assert.doesNotMatch(remounted.output.innerHTML,chinese);
    // It is dropped as soon as a different file is selected.
    state.file=new File(['<html></html>'],'new.html');next.refresh();assert.doesNotMatch(remounted.output.innerHTML,/cannot be uploaded/);next.dispose();
  }finally{setLocale('zh-CN');}
  // File names from the folder are text, never markup.
  const hostile=fakeField();state.file=null;
  const safe=mountFolderUpload(hostile.root,{getState:()=>state,onPacked(){},onRemove(){}});
  hostile.choose(picked('site',{'index.html':'<!doctype html><html><body><script src="<img src=x onerror=alert(1)>.js"></script></body></html>'}));await tick(120);
  assert.match(hostile.output.innerHTML,/&lt;img src=x onerror=alert\(1\)&gt;\.js/);assert.doesNotMatch(hostile.output.innerHTML,/<img/);safe.dispose();
});

test('several pages ask for the entry, then pack the chosen one',async()=>{
  const state={file:null,pack:null,busy:false},field=fakeField();
  const mounted=mountFolderUpload(field.root,{getState:()=>state,onPacked:async(file,pack)=>{state.file=file;state.pack=pack;},onRemove(){}});
  field.choose(picked('pages',{'menu.html':'<!doctype html><html><body>menu</body></html>','game.html':'<!doctype html><html><body>game</body></html>'}));await tick(120);
  assert.match(field.output.innerHTML,/找到了多个页面，请选择作品从哪一个页面开始。/);assert.match(field.output.innerHTML,/<option value="game\.html">game\.html<\/option><option value="menu\.html">menu\.html<\/option>/);
  assert.equal(state.file,null);
  field.entry.value='game.html';field.click('[data-folder-pack]');await tick(120);
  assert.equal(await state.file.text(),'<!doctype html><html><body>game</body></html>');assert.equal(state.pack.entry,'game.html');
  assert.match(field.output.innerHTML,/已打包为 pages\.html/);assert.match(field.output.innerHTML,/还有 1 个页面没有打包：menu\.html/);
  mounted.dispose();
  // A browser without folder selection says so and still accepts the files it can give.
  const plain=fakeField({webkitdirectory:false});mountFolderUpload(plain.root,{getState:()=>({file:null,pack:null,busy:false}),onPacked(){},onRemove(){}}).dispose();
  assert.equal(plain.unsupported.hidden,false);
});

test('folder limits follow capabilities and keep bounded input even when 100 MB uploads are enabled',async()=>{
  const {setUploadCapabilities}=await import('../public/import-status.js');
  try {
    setUploadCapabilities({enabled:true,maxBytes:100000000});
    assert.match(folderFieldMarkup(),/95\.37 MiB/);
    const content={'index.html':'<!doctype html><html><body><img src="large.png"></body></html>','large.png':new Uint8Array(20*1024*1024)};
    const large=await packEntries(pickedEntries(picked('large',content)));
    assert(large.file.size>16*1024*1024&&large.file.size<100000000);assert.equal(htmlFileError(large.file),'');
    // Input is capped at 100 MB, not four times the expanded upload limit.
    const unread={size:51000000,arrayBuffer(){throw Error('must not read');}};
    assert.equal((await packEntries([{path:'a.png',file:unread},{path:'b.png',file:unread}])).result.errors[0].code,'FOLDER_TOO_LARGE');
    setUploadCapabilities({enabled:true,maxBytes:20000000});
    const reduced=await packEntries(pickedEntries(picked('large',{'index.html':content['index.html'],'large.png':new Uint8Array(16000000)})));
    assert.equal(reduced.result.errors[0].code,'TOO_LARGE');assert.equal(reduced.result.errors[0].limit,20000000);
    setUploadCapabilities({enabled:false});
    assert.equal((await packEntries(pickedEntries(picked('large',content)))).result.errors[0].code,'FILE_TOO_LARGE');
  } finally { setUploadCapabilities(null); }
});

test('aborted folder packing does not read input files',()=>{
  const controller=new AbortController();controller.abort();
  return assert.rejects(packEntries([], {signal:controller.signal}),{name:'AbortError'});
});

// A folder from a real project carries notes, scripts and keys the page never loads (PM 4: a folder with
// README.md and a doubao.env could not be uploaded because the browser could not read those two files).
const unreadableFile=(name,errorName='NotReadableError')=>({name,size:12,arrayBuffer:async()=>{throw new DOMException('The file could not be read',errorName);}});
test('a file the work does not use is skipped when it cannot be read; one it uses stops packing',async()=>{
  const entries=[...pickedEntries(picked('game',site)),{path:'game/README.md',file:unreadableFile('README.md')},{path:'game/keys/doubao.env',file:unreadableFile('doubao.env')}];
  const packed=await packEntries(entries);
  assert(packed.file,'packed despite the unreadable notes and keys');assert.equal(packed.diagnostic,undefined);
  assert.deepEqual(packed.result.warnings.filter(item=>item.code==='UNREADABLE_SKIPPED'),[{code:'UNREADABLE_SKIPPED',count:2,detail:'README.md, keys/doubao.env'}]);
  assert.deepEqual(packed.summary.warnings.find(item=>item.code==='UNREADABLE_SKIPPED'),{code:'UNREADABLE_SKIPPED',count:2,detail:'README.md, keys/doubao.env'});
  // The same failure on the script or the picture the page loads is reported against that file.
  for(const [path,file] of [['js/a.js','a.js'],['img/a.png','a.png']]){
    const broken=pickedEntries(picked('game',site)).map(item=>item.path==='game/'+path?{path:item.path,file:unreadableFile(file)}:item);
    const outcome=await packEntries(broken);
    assert.equal(outcome.file,undefined,path);
    assert.deepEqual(outcome.result.errors.filter(item=>item.code==='READ_FAILED'),[{code:'READ_FAILED',file:path}],path);
    assert.equal(outcome.diagnostic.code,'READ_FAILED');assert.equal(outcome.diagnostic.file,path);assert.equal(outcome.diagnostic.errorName,'NotReadableError');assert.equal(outcome.diagnostic.stage,'read');
  }
});

test('the outcome carries a few lines around risky code and the start of the README, for the AI check',async()=>{
  const page='<!doctype html><html><body><script>const decoder={ready:WebAssembly.instantiate(bytes,{})};new Worker(url);</script></body></html>';
  const outcome=await packEntries(pickedEntries(picked('game',{'index.html':page,'README.md':'# 热狗大战\n\n双击 index.html 即玩。'+'说明'.repeat(2000)})));
  assert(outcome.file);
  const codes=outcome.result.excerpts.map(item=>item.code);assert.deepEqual(codes,['WASM','WORKER']);
  for(const item of outcome.result.excerpts){assert.equal(item.file,'index.html <script 1>');assert(item.text.length<=320);}
  assert.match(outcome.result.excerpts[0].text,/WebAssembly\.instantiate\(bytes/);assert.match(outcome.result.excerpts[1].text,/new Worker\(url\)/);
  assert(outcome.context.readme.startsWith('# 热狗大战\n\n双击 index.html 即玩。'));assert.equal(outcome.context.readme.length,1500);
  // No README, or one that cannot be read: no context, and nothing fails because of it.
  const none=await packEntries(pickedEntries(picked('game',site)));assert.equal(none.context,undefined);
  const hidden=await packEntries([...pickedEntries(picked('game',site)),{path:'game/README.md',file:unreadableFile('README.md')}]);assert(hidden.file);assert.equal(hidden.context,undefined);
});

test('when a folder fails or will not run, the AI check explains it under the findings',async()=>{
  const state={file:null,pack:null,busy:false},asked=[],field=fakeField();
  const settle=[];
  const check=(facts,signal)=>{asked.push({facts,signal});return new Promise(resolve=>settle.push(resolve));};
  const mounted=mountFolderUpload(field.root,{getState:()=>state,onPacked:async(file,pack)=>{state.file=file;state.pack=pack;},onRemove:()=>{state.file=null;state.pack=null;mounted.refresh();},check});
  // A clean folder: nothing to ask.
  field.choose(picked('site',site));await tick(120);assert.equal(asked.length,0);assert.doesNotMatch(field.output.innerHTML,/AI 分析/);
  // The page loads a script the browser cannot read.
  const broken=picked('site',site).map(file=>file.webkitRelativePath==='site/js/a.js'?{name:'a.js',webkitRelativePath:'site/js/a.js',size:5,arrayBuffer:async()=>{throw new DOMException('gone','NotReadableError');}}:file);
  field.choose(broken);await tick(120);
  assert.equal(asked.length,1);assert.equal(asked[0].facts.outcome,'failed');assert.equal(asked[0].facts.issues[0].code,'READ_FAILED');
  assert.deepEqual(asked[0].facts.read,{errorName:'NotReadableError',message:'gone'},'Also when the in-page retry did the reading');
  assert.match(field.output.innerHTML,/本次文件夹处理未完成/);assert.match(field.output.innerHTML,/<div class="folder-panel folder-ai" role="status">.*AI 正在看是什么问题…/s);
  settle[0]({summary:'浏览器读不到 js/a.js <script>',steps:['确认文件已下载到本机','重新选择文件夹'],liveSite:false});await tick(5);
  const html=field.output.innerHTML;
  assert.match(html,/<p class="folder-ai-title">AI 分析<span class="folder-ai-note">仅供参考<\/span><\/p><p>浏览器读不到 js\/a\.js &lt;script&gt;<\/p><ol><li>确认文件已下载到本机<\/li><li>重新选择文件夹<\/li><\/ol>/);
  assert.doesNotMatch(html,/「已有网站」/);assert(html.indexOf('本次文件夹处理未完成')<html.indexOf('AI 分析'),'Under the findings');
  // A folder that packs but needs WebAssembly: the summary shows, the check follows it.
  field.choose(picked('wasm',{'index.html':'<!doctype html><html><body><script>WebAssembly.instantiate(b)</script></body></html>'}));await tick(120);
  assert(state.file?.name==='wasm.html');mounted.refresh();
  assert.equal(asked.length,2);assert.equal(asked[1].facts.outcome,'warned');assert.match(field.output.innerHTML,/已打包为 wasm\.html.*AI 正在看是什么问题…/s);
  // Choosing again while the AI is still thinking: the old question is dropped and its late answer ignored.
  field.choose(picked('site',site));await tick(120);mounted.refresh();
  assert.equal(asked[1].signal.aborted,true);settle[1]({summary:'过期的回答',steps:[],liveSite:true});await tick(5);
  assert.doesNotMatch(field.output.innerHTML,/过期的回答|AI 分析/);
  // No answer (switched off, out of turns, an error): the loading line goes and nothing else appears.
  field.choose(picked('wasm',{'index.html':'<!doctype html><html><body><script>new Worker(u)</script></body></html>'}));await tick(120);mounted.refresh();
  settle[2](null);await tick(5);assert.doesNotMatch(field.output.innerHTML,/AI 分析|AI 正在看/);
  // A work that needs the network gets the live-site route spelled out.
  field.choose(picked('net',{'index.html':'<!doctype html><html><body><script>fetch(api)</script></body></html>'}));await tick(120);mounted.refresh();
  settle[3]({summary:'作品要连服务器',steps:[],liveSite:true});await tick(5);
  assert.match(field.output.innerHTML,/这类作品要联网才能玩：请部署到自己的网站，再选「已有网站」发布。/);
  // A language switch remounts the field: the answer stays and is not asked for again.
  mounted.dispose();const again=fakeField(),remounted=mountFolderUpload(again.root,{getState:()=>state,onPacked:async()=>{},onRemove:()=>{state.file=null;state.pack=null;remounted.refresh();},check});
  assert.match(again.output.innerHTML,/已打包为 net\.html.*AI 分析.*作品要连服务器/s);assert.equal(asked.length,4);
  // Removing the file removes the explanation with it.
  again.click('[data-folder-remove]');assert.doesNotMatch(again.output.innerHTML,/AI 分析/);
  remounted.dispose();
});
