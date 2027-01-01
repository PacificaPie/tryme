// Run after the runtime Worker dry-run build. Local workerd + R2 + actual RPC.
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {makeRuntimePackage} from '../../public/runtime-package.js';
const out=process.env.GAME_RUNTIME_EVIDENCE||'.preview/game-runtime';
// Wrangler can emit a flat bundle or preserve the worker/ prefix.
const bundle=existsSync(out+'/game-runtime.js')?out+'/game-runtime.js':out+'/worker/game-runtime.js';
const env={APP_ORIGIN:'https://site.test',FUNTRACK_GAME_RUNTIME_ENABLED:'1',GAME_CONTENT_DOMAIN:'tryme-content.test',GAME_CONTENT_DOMAIN_APPROVED:'1',GAME_NETWORK_ORIGINS:'{}',GAME_TICKET_SECRET:'synthetic-runtime-key-not-a-platform-secret-12345'};
const mf=new Miniflare({workers:[
 {name:'runtime',modules:true,scriptPath:bundle,compatibilityDate:'2026-05-15',bindings:env,r2Buckets:['BUCKET'],ratelimits:{GAME_ASSET_RATE_LIMIT:{simple:{limit:600,period:60}}}},
 {name:'launcher',modules:true,compatibilityDate:'2026-05-15',serviceBindings:{RUNTIME:'runtime'},script:`export default {async fetch(request,env){return Response.json(await env.RUNTIME.launch(await request.json()));}};`},
]});
try{
 const bucket=await mf.getR2Bucket('BUCKET','runtime'),binary=Uint8Array.from({length:270001},(_,i)=>i%256);
 const pack=await makeRuntimePackage([{path:'index.html',file:new File(['<!doctype html><h1>Workerd</h1>'],'index.html')},{path:'data/file.bin',file:new File([binary],'file.bin')}]);
 await bucket.put('games/workerd-123.html',await pack.arrayBuffer());
 const launcher=await mf.getWorker('launcher'),mint=async actorId=>{const r=await launcher.fetch('https://internal.test/',{method:'POST',body:JSON.stringify({key:'games/workerd-123.html',workId:'workerd-123',versionId:'version-123',parentOrigin:env.APP_ORIGIN,actorId})});assert.equal(r.status,200);return r.json();};
 const launch=await mint('synthetic-owner'),reader=await mf.getWorker('runtime'),read=(url,extra={})=>reader.fetch(url,{...extra,headers:{'cf-connecting-ip':'192.0.2.1',...extra.headers}});
 const response=await read(launch.gameUrl);assert.equal(response.status,200);const shell=await response.text(),origin=/frame-src (https:\/\/[^;]+)/.exec(response.headers.get('content-security-policy'))[1],ticket=new URL(launch.gameUrl).pathname.split('/').pop(),base=origin+'/p/'+ticket+'/';assert(shell.includes('runtime-init'));
 const bytes=await read(base+'data/file.bin');assert.equal(bytes.status,200);assert.equal(bytes.headers.get('Content-Length'),String(binary.length));assert.deepEqual(new Uint8Array(await bytes.arrayBuffer()),binary);
 const boot=await read(base+'index.html',{headers:{'sec-fetch-dest':'iframe'}});assert.match(await boot.text(),/runtime-init-data/);
 const raw=await read(base+'index.html?__tryme_raw=1');assert.equal(await raw.text(),'<!doctype html><h1>Workerd</h1>');
 assert.equal((await read('https://player.tryme-content.test/launch',{method:'POST',body:'{}'})).status,404);
 assert.equal((await read(base+'data/file.bin',{method:'PUT',body:'overwrite'})).status,404);
 const other=await mint('another-account'),otherShell=await read(other.gameUrl);assert.notEqual(otherShell.headers.get('content-security-policy'),response.headers.get('content-security-policy'));
 const result={passed:true,checks:['actual service-binding RPC mint','native R2 range + streaming base64 decode across chunks','iframe bootstrap','raw original entry','no public mint or writes','account-scoped host'],binaryBytes:binary.length};await mkdir(out,{recursive:true});await writeFile(out+'/workerd.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await mf.dispose();}
