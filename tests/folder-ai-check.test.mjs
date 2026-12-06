import test from 'node:test';
import assert from 'node:assert/strict';
import {needsCheck,checkFacts,createFolderCheck,CHECK_WARNINGS,CHECK_MAX_BYTES} from '../public/folder-ai-check.js';
import {packEntries as packInBrowser,pickedEntries} from '../public/folder-upload.js';
import {setLocale} from '../public/i18n.js';
import '../public/site.messages.js';

const packEntries=(entries,options={})=>packInBrowser(entries,{...options,background:false});
const chinese=new RegExp('['+String.fromCharCode(0x3400)+'-'+String.fromCharCode(0x9fff)+']');
function picked(folder,files){
  return Object.entries(files).map(([path,content])=>{const file=new File([content],path.split('/').pop());Object.defineProperty(file,'webkitRelativePath',{value:folder+'/'+path});return file;});
}
const unreadable=name=>({name,size:40,arrayBuffer:async()=>{throw new DOMException('The file could not be read','NotReadableError');}});
// A small stand-in for the DogMan folder: one built page whose model decoder needs WebAssembly, notes, a key file.
const page='<!doctype html><html><body><script>function decode(b){return WebAssembly.instantiate(b,{})}window.game=1;</script></body></html>';
const game=()=>[...pickedEntries(picked('DogMan',{'index.html':page,'README.md':'# DogMan 热狗大战\n双击即玩。','.DS_Store':'x','源码/main.js':'x'})),{path:'DogMan/keys/doubao.env',file:{...unreadable('doubao.env'),size:40}}];

test('only a failed folder, or one whose code the sandbox blocks, is worth asking about',async()=>{
  assert.equal(needsCheck(null),false);assert.equal(needsCheck({}),false);
  assert.equal(needsCheck({result:{ok:false,errors:[{code:'ENTRY_CHOICE'}],choices:['a.html','b.html']}}),false,'Choosing the entry is a question, not a failure');
  assert.equal(needsCheck({result:{ok:false,errors:[{code:'READ_FAILED',file:'index.html'}],warnings:[]}}),true);
  const blocked=await packEntries(game());
  assert(blocked.file);assert.equal(needsCheck(blocked),true);
  const plain=await packEntries(pickedEntries(picked('site',{'index.html':'<!doctype html><html><body>hi</body></html>','extra.png':'x'})));
  assert(plain.file);assert(plain.result.warnings.length>0,'Only harmless notes');assert.equal(needsCheck(plain),false);
  for(const code of ['WASM','WORKER','NETWORK_CODE','STORAGE','EVAL'])assert(CHECK_WARNINGS.includes(code),code);
});

test('the facts name files and findings, quote only code already flagged, and never read a key file',async()=>{
  const entries=game(),outcome=await packEntries(entries),facts=checkFacts(outcome,entries);
  assert.equal(facts.lang,'zh');assert.equal(facts.outcome,'warned');assert.equal(facts.entry,'index.html');
  assert.deepEqual(facts.issues.map(issue=>issue.code),['WASM','UNREADABLE_SKIPPED','UNUSED_FILES'],'What the sandbox blocks comes first');
  assert.match(facts.issues[0].message,/用到了 WebAssembly/);assert.equal(facts.issues[0].file,'index.html <script 1>');
  assert.deepEqual(facts.files,[{path:'index.html',size:page.length},{path:'README.md',size:new TextEncoder().encode('# DogMan 热狗大战\n双击即玩。').length},{path:'源码/main.js',size:1},{path:'keys/doubao.env',size:40}]);
  assert.equal(facts.excerpts.length,1);assert.match(facts.excerpts[0].text,/WebAssembly\.instantiate/);
  assert.equal(facts.readme,'# DogMan 热狗大战\n双击即玩。');assert.deepEqual(facts.read,{});
  // English page, English findings.
  setLocale('en');try{const english=checkFacts(outcome,entries);assert.equal(english.lang,'en');assert.doesNotMatch(english.issues[0].message,chinese);}finally{setLocale('zh-CN');}
  // A failed read carries the browser's own words.
  const broken=pickedEntries(picked('site',{'index.html':'<!doctype html><html><body><script src="app.js"></script></body></html>'}));
  broken.push({path:'site/app.js',file:unreadable('app.js')});
  const failed=await packEntries(broken),failure=checkFacts(failed,broken);
  assert.equal(failure.outcome,'failed');assert.deepEqual(failure.issues.map(issue=>[issue.code,issue.file]),[['READ_FAILED','app.js']]);
  assert.deepEqual(failure.read,{errorName:'NotReadableError',message:'The file could not be read'});
  // Long lists are cut before they leave the page.
  const many=Array.from({length:400},(_,i)=>({path:'big/f'+i+'.png',file:{size:i}}));
  const cut=checkFacts({result:{ok:false,errors:Array.from({length:30},()=>({code:'FILE_MISSING',file:'a',detail:'b'})),warnings:[]}},many);
  assert.equal(cut.files.length,150);assert.equal(cut.issues.length,12);
  // Long Chinese paths would pass the server's 64 KB body limit: the file list gives way first.
  const deep=Array.from({length:150},(_,i)=>({path:'项目/'+'很长的目录名'.repeat(60)+i+'.png',file:{size:i}}));
  const fitted=checkFacts({result:{ok:false,errors:[{code:'READ_FAILED',file:'文'.repeat(900),detail:'细'.repeat(900)}],warnings:[]},context:{readme:'说'.repeat(5000)}},deep);
  assert(new TextEncoder().encode(JSON.stringify(fitted)).length<=CHECK_MAX_BYTES);assert(fitted.files.length>0&&fitted.files.length<150);
  assert(fitted.files.every(file=>Array.from(file.path).length<=200));assert.equal(Array.from(fitted.readme).length,1500);assert.equal(Array.from(fitted.issues[0].file).length,200);
});

test('the check asks only when it is switched on and has turns left, and returns a cleaned answer',async()=>{
  const calls=[];let caps={check:{enabled:true,remaining:3}},answer={summary:'模型要用 WebAssembly，站内会被拦下。',steps:['用提示词让 AI 换成不压缩的模型','x'.repeat(500),'第三步','第四步'],liveSite:'yes'};
  const api=async(path,options={})=>{calls.push([path,options.method||'GET',options.body]);if(path==='/api/ai/capabilities')return {capabilities:caps};if(answer instanceof Error)throw answer;return answer;};
  const check=createFolderCheck({api}),facts={lang:'zh',outcome:'warned',issues:[{code:'WASM'}]},signal=new AbortController().signal;
  assert.deepEqual(await check(facts,signal),{summary:'模型要用 WebAssembly，站内会被拦下。',steps:['用提示词让 AI 换成不压缩的模型','x'.repeat(160),'第三步'],liveSite:false});
  assert.deepEqual(calls.map(call=>call.slice(0,2)),[['/api/ai/capabilities','GET'],['/api/ai/check','POST']]);assert.equal(calls[1][2],facts);
  for(const off of [{check:{enabled:false,remaining:3}},{check:{enabled:true,remaining:0}},{},null]){
    calls.length=0;caps=off;assert.equal(await check(facts,signal),null);assert.deepEqual(calls.map(call=>call[0]),['/api/ai/capabilities']);
  }
  caps={check:{enabled:true,remaining:1}};
  for(const bad of [new Error('AI_LIMIT'),{steps:['x']},{summary:'   '},null]){answer=bad;assert.equal(await check(facts,signal),null);}
  answer={summary:'需要联网',steps:[],liveSite:true};assert.deepEqual(await check(facts,signal),{summary:'需要联网',steps:[],liveSite:true});
});
