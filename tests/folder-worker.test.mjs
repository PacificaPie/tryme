import test from 'node:test';
import assert from 'node:assert/strict';
import {packInWorker, packWithWorker, FALLBACK_LIMITS} from '../public/folder-pack.client.js';
import {packFolderFiles} from '../public/folder-pack.files.js';
import {describeIssue} from '../public/folder-pack.messages.js';
import {setLocale} from '../public/i18n.js';

const entries = [{path:'game/index.html', file:new File(['<html><body>works</body></html>'],'index.html')}];
const options = {maxBytes:100000000,timeoutMs:1000,startupTimeoutMs:500};
function fakeWorker(t, {construct, send, start} = {}) {
  const instances = [];
  class Worker {
    constructor() { construct?.(); this.terminated = 0; instances.push(this); queueMicrotask(() => start ? start(this) : this.emit({type:'ready'})); }
    emit(data) { this.onmessage?.({data}); }
    postMessage(data) { send?.(this, data); }
    terminate() { this.terminated++; }
  }
  const old = Object.getOwnPropertyDescriptor(globalThis,'Worker');
  Object.defineProperty(globalThis,'Worker',{configurable:true,writable:true,value:Worker});
  t.after(()=>old ? Object.defineProperty(globalThis,'Worker',old) : delete globalThis.Worker);
  return instances;
}
test('worker constructor and module-load failures recover only bounded folders',async t=>{
  fakeWorker(t,{construct(){throw new DOMException('Worker blocked','SecurityError');}});
  const fixed=await packWithWorker(entries,options);
  assert.equal(await fixed.file.text(),'<html><body>works</body></html>');
  assert.equal(fixed.diagnostic.code,'WORKER_START_FAILED');assert.equal(fixed.diagnostic.errorName,'SecurityError');assert.equal(fixed.diagnostic.fallback,'success');
  let reads=0;
  const large=await packWithWorker([{path:'game/index.html',file:{size:FALLBACK_LIMITS.inputBytes+1,arrayBuffer(){reads++;}}}],options);
  assert.equal(large.result.errors[0].code,'WORKER_START_FAILED');assert.equal(reads,0);
});
test('worker readiness and successful result terminate once',async t=>{
  const packed=await packFolderFiles(entries,options);
  const instances=fakeWorker(t,{send(worker,data){assert.equal(data.type,'pack');worker.emit({type:'stage',stage:'pack'});worker.emit({type:'result',outcome:packed});worker.onerror({message:'late error'});}});
  assert.equal((await packInWorker(entries,options)).file,packed.file);assert.equal(instances[0].terminated,1);
});
test('worker load, runtime, clone, message and protocol errors retain distinct stages',async t=>{
  const cases=[
    ['WORKER_START_FAILED','start',{start:w=>w.onerror({message:'module 404'})}],
    ['WORKER_FAILED','pack',{send:w=>{w.emit({type:'stage',stage:'pack'});w.onerror({message:'RangeError: out of memory'});}}],
    ['WORKER_TRANSFER_FAILED','transfer',{send(){throw new DOMException('Cannot clone','DataCloneError');}}],
    ['WORKER_TRANSFER_FAILED','transfer',{send:w=>w.onmessageerror({})}],
    ['WORKER_PROTOCOL_FAILED','transfer',{send:w=>w.emit({ok:true})}],
  ];
  for(const [code,stage,behavior] of cases)await t.test(code+':'+stage,async t=>{
    const instances=fakeWorker(t,behavior),out=await packInWorker(entries,options);
    assert.equal(out.result.errors[0].code,code);assert.equal(out.diagnostic.stage,stage);assert(out.diagnostic.message);assert.equal(instances[0].terminated,1);
  });
});
test('startup timeout and packing timeout clean up the worker separately',async t=>{
  await t.test('startup',async t=>{const workers=fakeWorker(t,{start(){}});const out=await packInWorker(entries,{...options,startupTimeoutMs:5});assert.equal(out.result.errors[0].code,'WORKER_START_FAILED');assert.equal(workers[0].terminated,1);});
  await t.test('packing',async t=>{const workers=fakeWorker(t,{send:w=>w.emit({type:'stage',stage:'read'})});const out=await packInWorker(entries,{...options,timeoutMs:5});assert.equal(out.result.errors[0].code,'PACK_TIMEOUT');assert.equal(out.diagnostic.stage,'read');assert.equal(workers[0].terminated,1);});
});
test('abort remains cancellation during worker work and file IO',async t=>{
  const workers=fakeWorker(t,{send(){}}),controller=new AbortController(),promise=packInWorker(entries,{...options,signal:controller.signal});controller.abort();
  await assert.rejects(promise,{name:'AbortError'});assert.equal(workers[0].terminated,1);
  const reading=new AbortController();let count=0;
  await assert.rejects(packFolderFiles([{path:'index.html',file:{size:5,async arrayBuffer(){count++;reading.abort();throw Error('Interrupted IO');}}}],{...options,signal:reading.signal}),{name:'AbortError'});assert.equal(count,1);
});
test('real read failure identifies the file; pack exceptions are not read failures',async()=>{
  const read=await packFolderFiles([{path:'site/index.html',file:{size:5,async arrayBuffer(){throw new DOMException('File changed','NotReadableError');}}}],options);
  assert.deepEqual(read.result.errors,[{code:'READ_FAILED',file:'index.html'}]);assert.equal(read.diagnostic.errorName,'NotReadableError');assert.equal(read.diagnostic.stage,'read');
  const old=globalThis.File;
  try {
    globalThis.File=class {constructor(){throw new RangeError('Output allocation failed');}};
    const pack=await packFolderFiles(entries,options);
    assert.equal(pack.result.errors[0].code,'PACK_FAILED');assert.equal(pack.diagnostic.stage,'output');assert.match(pack.diagnostic.stack,/RangeError/);
  } finally {globalThis.File=old;}
});
test('fallback expansion remains bounded, and the actual upload limit remains authoritative',async t=>{
  fakeWorker(t,{construct(){throw Error('Unsupported module worker');}});
  const folder=[{path:'index.html',file:new File(['<html>'+ '<img src="a.png">'.repeat(10)+'</html>'],'index.html')},{path:'a.png',file:new File([new Uint8Array(1024*1024)],'a.png')}];
  const out=await packWithWorker(folder,options);assert.equal(out.result.errors[0].code,'WORKER_FALLBACK_LIMIT');
  const limited=await packWithWorker(folder,{...options,maxBytes:500});assert.equal(limited.result.errors[0].code,'FILE_TOO_LARGE');assert.equal(limited.result.errors[0].limit,500);
});
test('a pending fallback file read times out and cancellation settles immediately',async t=>{
  fakeWorker(t,{construct(){throw Error('Unsupported worker');}});
  const input=[{path:'index.html',file:{size:10,arrayBuffer:()=>new Promise(()=>{})}}];
  const timeout=await packWithWorker(input,{...options,timeoutMs:10});
  assert.equal(timeout.result.errors[0].code,'PACK_TIMEOUT');assert.equal(timeout.diagnostic.fallbackDiagnostic.stage,'fallback');
  const controller=new AbortController(),pending=packFolderFiles(input,{...options,signal:controller.signal});
  controller.abort();await assert.rejects(pending,{name:'AbortError'});
});
test('limits are applied before cloning or reading even ignored large files',async t=>{
  let starts=0;fakeWorker(t,{construct(){starts++;throw Error('not needed');}});
  const out=await packWithWorker(Array.from({length:3001},(_,i)=>({path:'game/'+i+'.png',file:{size:1}})),options);
  assert.equal(out.result.errors[0].code,'TOO_MANY_FILES');assert.equal(starts,0);
  const ignored=await packWithWorker([...entries,{path:'game/node_modules/x.js',file:{size:1000000000}}],options);
  assert(ignored.file);assert.equal(ignored.diagnostic.files,1);
});
test('failed root entry offers non-index build pages without automatically replacing it',async()=>{
  const files={'index.html':'<html><script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/0.159.0/three.min.js"></script></html>','dist/artifact.html':'<html>built</html>','page.html':'<html>other</html>','tests/claude-mock.html':'<html>mock</html>','worker/public/index.html':'<html>worker</html>','build.mjs':'build()','src/00-core.js':'source()'};
  const input=Object.entries(files).map(([path,content])=>({path:'game/'+path,file:new File([content],path)}));
  const result=await packFolderFiles(input,options);assert.equal(result.result.entry,'index.html');assert.equal(result.result.errors[0].code,'EXTERNAL_SCRIPT');
  assert.equal(result.result.entryCandidates[0],'dist/artifact.html');assert.equal(result.result.entryCandidates.length,5);
  const chosen=await packFolderFiles(input,{...options,entry:'dist/artifact.html'});assert.equal(await chosen.file.text(),'<html>built</html>');assert.equal(chosen.summary.entry,'dist/artifact.html');
});
test('all processing errors have actionable Chinese and English messages',()=>{
  const codes=['READ_FAILED','FOLDER_LIST_FAILED','WORKER_START_FAILED','WORKER_UNAVAILABLE','WORKER_FAILED','WORKER_TRANSFER_FAILED','WORKER_PROTOCOL_FAILED','PACK_TIMEOUT','PACK_FAILED','WORKER_FALLBACK','WORKER_FALLBACK_LIMIT'];
  try {for(const locale of ['zh-CN','en']){setLocale(locale);for(const code of codes){const text=describeIssue({code,file:'img/a.png'});assert.notEqual(text,code);if(locale==='en')assert.doesNotMatch(text,/[\u3400-\u9fff]/);}}}finally{setLocale('zh-CN');}
});
