import {createAutoCoverService} from '../lib/funtrack/auto-cover-service.mjs';
import {createCoverReviewService} from '../lib/funtrack/cover-review-service.mjs';
import {createVideoPreviewService} from '../lib/funtrack/video-preview-service.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRuntimePackage,parseRuntimeHeader,networkPolicy,RUNTIME_HEADER_BYTES,runtimePath} from '../public/runtime-package.js';
import {createGameRuntime} from '../lib/funtrack/game-runtime-worker.mjs';
import {runtimeConfig} from '../lib/funtrack/game-runtime-policy.mjs';
import {fixture,OWNER,OTHER} from './helpers/router-fixture.mjs';

export function rangedBucket(objects){return {async get(key,{range}={}){const bytes=objects.get(key);if(!bytes)return null;const part=range?bytes.slice(range.offset,range.offset+range.length):bytes;return {size:bytes.length,arrayBuffer:async()=>part.slice().buffer,body:new Response(part).body};}};}
export const runtimeEnv=()=>({APP_ORIGIN:'https://site.test',FUNTRACK_GAME_RUNTIME_ENABLED:'1',GAME_CONTENT_DOMAIN:'tryme-content.test',GAME_CONTENT_DOMAIN_APPROVED:'1',GAME_NETWORK_ORIGINS:'{}',GAME_ASSET_RATE_LIMIT:{limit:async()=>({success:true})},GAME_TICKET_SECRET:'synthetic-runtime-key-not-a-platform-secret-12345'});
export async function samplePackage(network={}){return makeRuntimePackage([
  {path:'index.html',file:new File(['<!doctype html><script src="app.js"></script>'],'index.html')},
  {path:'app.js',file:new File(['window.loaded=true;'],'app.js')},
  {path:'data/level-7.json',file:new File(['{"level":7,"name":"雨"}'],'data.json')},
  {path:'bytes.bin',file:new File([Uint8Array.from([0,255,128,1])],'bytes.bin')},
],{network});}
const request=(url,headers={})=>new Request(url,{headers:{'cf-connecting-ip':'192.0.2.1',...headers}});

test('runtime package preserves paths and binary bytes; refuses traversal, private project files and oversized indexes',async()=>{
  const file=await samplePackage(),bytes=new Uint8Array(await file.arrayBuffer()),m=parseRuntimeHeader(bytes,file.size);
  assert.equal(m.entry,'index.html');assert.equal(m.files.length,4);
  assert.equal(parseRuntimeHeader(new TextEncoder().encode('<!doctype html>normal'),28),null);
  for(const path of ['../file','/file','a//b','a/./b','.env','a/.git/x','a\\b','a%2fb','a?b','node_modules/a','package.json'])assert.throws(()=>runtimePath(path),path);
  for(const value of ['http://example.org','https://localhost','https://127.0.0.1','https://api.example.org/path','https://api.example.org/','https://*.example.org','https://api.example.org:444'])assert.throws(()=>networkPolicy({connect:[value]}),value);
  await assert.rejects(makeRuntimePackage([{path:'a.html',file:new File(['x'],'a')}],{entry:'missing.html'}));
  await assert.rejects(makeRuntimePackage([{path:'index.html',file:new File(['x'.repeat(100)],'a')}],{maxBytes:50}));
  assert.throws(()=>parseRuntimeHeader(bytes,file.size+1));
  assert.throws(()=>parseRuntimeHeader(bytes.slice(0,40),file.size));
  assert.throws(()=>runtimeConfig({...runtimeEnv(),GAME_CONTENT_DOMAIN:'sub.site.test'}));
  assert.throws(()=>runtimeConfig({...runtimeEnv(),GAME_CONTENT_DOMAIN_APPROVED:'0'}));
});

test('signed runtime serves real indexed files with CSP; no write, unsigned mint, cross-work, expired or tampered access',async()=>{
  const env=runtimeEnv(),file=await samplePackage(),objects=new Map([['games/version-123.html',new Uint8Array(await file.arrayBuffer())]]);let clock=Date.now();
  const runtime=createGameRuntime({env:()=>env,bucket:()=>rangedBucket(objects),now:()=>clock});
  const launched=await runtime.launch({key:'games/version-123.html',workId:'work-12345',versionId:'version-123',actorId:OWNER,parentOrigin:env.APP_ORIGIN});
  const ticket=new URL(launched.gameUrl).pathname.split('/').pop(),claim=JSON.parse(Buffer.from(ticket.split('.')[0],'base64url')),base='https://w-work-12345-'+claim.scope+'.tryme-content.test/p/'+ticket+'/';
  const shell=await runtime.fetch(request(launched.gameUrl));assert.equal(shell.status,200);assert.match(shell.headers.get('content-security-policy'),/frame-src https:\/\/w-work-12345-/);
  const page=await shell.text();
  assert.match(page,/measure\?'&reach=1':''/);
  assert.match(page,/measure&&m.type==='engaged'/);
  const json=await runtime.fetch(request(base+'data/level-7.json'));assert.deepEqual(await json.json(),{level:7,name:'雨'});
  assert.match(json.headers.get('content-security-policy'),/connect-src 'self'/);assert.equal(json.headers.get('access-control-allow-origin'),null);
  const binary=await runtime.fetch(request(base+'bytes.bin'));assert.deepEqual(new Uint8Array(await binary.arrayBuffer()),Uint8Array.from([0,255,128,1]));
  const boot=await runtime.fetch(request(base+'index.html',{'sec-fetch-dest':'document'}));assert.match(await boot.text(),/runtime-init-data/);
  const raw=await runtime.fetch(request(base+'index.html?__tryme_raw=1'));assert.match(await raw.text(),/src="app.js"/);
  for(const url of [launched.gameUrl+'x',base+'missing.json',base+'%252e%252e/private',base.replace('w-work-12345','w-work-99999')+'index.html',launched.gameUrl.replace('player.','w-work-12345.'),'https://player.tryme-content.test/launch'])assert.equal((await runtime.fetch(request(url))).status,404,url);
  assert.equal((await runtime.fetch(new Request(base+'app.js',{method:'POST'}))).status,404);
  await assert.rejects(runtime.launch({key:'portraits/private',workId:'work-12345',actorId:OWNER,parentOrigin:env.APP_ORIGIN}));
  env.FUNTRACK_GAME_RUNTIME_ENABLED='0';assert.equal((await runtime.fetch(request(base+'app.js'))).status,404);env.FUNTRACK_GAME_RUNTIME_ENABLED='1';
  clock+=3600001;assert.equal((await runtime.fetch(request(base+'app.js'))).status,404);
});

test('network approval is checked on every asset request and cannot be expanded by a package',async()=>{
  const env=runtimeEnv();env.GAME_NETWORK_ORIGINS=JSON.stringify({connect:['https://jsonplaceholder.typicode.com']});
  const file=await samplePackage({connect:['https://jsonplaceholder.typicode.com']}),objects=new Map([['games/network.html',new Uint8Array(await file.arrayBuffer())]]);
  const runtime=createGameRuntime({env:()=>env,bucket:()=>rangedBucket(objects)}),args={key:'games/network.html',workId:'work-12345',versionId:'version-123',actorId:OWNER,parentOrigin:env.APP_ORIGIN};
  const launch=await runtime.launch(args);assert.equal((await runtime.fetch(request(launch.gameUrl))).status,200);
  env.GAME_NETWORK_ORIGINS='{}';assert.equal((await runtime.fetch(request(launch.gameUrl))).status,404);await assert.rejects(runtime.launch(args));
});

test('real publication, preview ownership, playback launch, version update and rollback preserve the runtime package',async t=>{
  const bindings=runtimeEnv();let runtime;bindings.FUNTRACK_GAME_RUNTIME={launch:input=>runtime.launch(input)};
  const f=fixture(t,{bindings}),bucket=rangedBucket(f.objects);runtime=createGameRuntime({env:()=>bindings,bucket:()=>bucket});
  const file=await samplePackage(),bytes=new Uint8Array(await file.arrayBuffer());
  const form=new FormData(),draftId=crypto.randomUUID();form.set('id',draftId);form.set('source','html');form.set('file',file);
  assert.equal((await f.api('/api/publish-drafts',{method:'POST',body:form})).status,200);
  const preview=await f.api('/api/game-runtime/preview',{method:'POST',body:{draftId}});assert.equal(preview.status,200);assert.equal(preview.runtime.mode,'isolated');
  assert.equal((await f.api('/api/game-runtime/preview',{method:'POST',body:{draftId},owner:OTHER})).status,404);
  const published=await f.publish({bytes}),work=published.work;assert.equal(published.status,201,JSON.stringify(published));
  const launch=await f.api('/api/sessions',{method:'POST',body:{workId:work.id,versionId:work.versionId}});assert.equal(launch.status,201);assert.equal(launch.runtime.mode,'isolated');assert(!launch.gameUrl.includes(launch.token));assert(!launch.gameUrl.includes(OWNER));
  const newer=await makeRuntimePackage([{path:'index.html',file:new File(['<!doctype html><h1>v2</h1>'],'index.html')}]);
  const v2=await f.version(work.id,{bytes:new Uint8Array(await newer.arrayBuffer())});assert.equal(v2.status,201);
  const revert=await f.api('/api/works/'+work.id+'/activate',{method:'POST',body:{expectedRevision:2,versionId:work.versionId}});assert.equal(revert.status,200);
  const original=await f.api('/api/sessions',{method:'POST',body:{workId:work.id,versionId:work.versionId}});assert.equal(original.runtime.mode,'isolated');
});

test('runtime upload fails closed when disabled, including a forged package submitted through ordinary HTML upload',async t=>{
  const f=fixture(t),file=await samplePackage(),result=await f.publish({bytes:new Uint8Array(await file.arrayBuffer())});
  assert.equal(result.status,503);assert.equal(result.error.code,'GAME_RUNTIME_DISABLED');assert.equal(f.count('ft_works'),0);
});

test('runtime tickets isolate account origins and expose no account id; asset rate limit fails closed',async()=>{
  const env=runtimeEnv(),file=await samplePackage(),objects=new Map([['games/version-123.html',new Uint8Array(await file.arrayBuffer())]]),runtime=createGameRuntime({env:()=>env,bucket:()=>rangedBucket(objects)});
  const input={key:'games/version-123.html',workId:'work-12345',versionId:'version-123',parentOrigin:env.APP_ORIGIN};
  const first=await runtime.launch({...input,actorId:OWNER}),second=await runtime.launch({...input,actorId:OTHER});
  const claim=launch=>JSON.parse(Buffer.from(new URL(launch.gameUrl).pathname.split('/').pop().split('.')[0],'base64url'));
  assert.notEqual(claim(first).scope,claim(second).scope);assert(!JSON.stringify(claim(first)).includes(OWNER));assert(!JSON.stringify(claim(first)).includes('actorId'));
  await assert.rejects(runtime.launch(input));
  env.GAME_ASSET_RATE_LIMIT={limit:async()=>({success:false})};assert.equal((await runtime.fetch(request(first.gameUrl))).status,429);
  delete env.GAME_ASSET_RATE_LIMIT;assert.equal((await runtime.fetch(request(first.gameUrl))).status,404);
  for(const host of ['https://site.test','https://clerk.com','https://foo.clerk.accounts.dev'])assert.throws(()=>runtimeConfig({...runtimeEnv(),GAME_NETWORK_ORIGINS:JSON.stringify({connect:[host]})}));
});

test('connected draft capture does not spend browser quota on the transport package',async t=>{
  const bindings=runtimeEnv();bindings.FUNTRACK_GAME_RUNTIME={launch:async()=>{throw Error('unused');}};
  const f=fixture(t,{bindings,externalCover:true,autoPreview:true}),form=new FormData(),id=crypto.randomUUID();form.set('id',id);form.set('source','html');form.set('file',await samplePackage());
  const result=await f.api('/api/publish-drafts',{method:'POST',body:form});assert.equal(result.status,200);assert.equal(result.manualMediaOnly,true);assert.equal(result.videoGenerationEnabled,false);
  const capture=await f.api('/api/publish-drafts/'+id+'/capture',{method:'POST',body:{id:crypto.randomUUID(),kind:'cover',waitMs:5000}});
  assert.equal(capture.status,422);assert.equal(capture.error.code,'RUNTIME_MANUAL_MEDIA');assert.equal(f.count('ft_publish_captures'),0);
});

test('connected published works never queue or reserve offline capture jobs',async t=>{
  const bindings=runtimeEnv();bindings.FUNTRACK_GAME_RUNTIME={launch:async()=>{throw Error('unused');}};
  const f=fixture(t,{bindings,externalCover:true,autoPreview:true}),file=await samplePackage();
  const {work}=await f.publish({bytes:new Uint8Array(await file.arrayBuffer())});
  let captured=0;const options={db:()=>f.db,bucket:()=>f.bucket,configured:()=>true,capture:async()=>{captured++;throw Error('Connected transport must never be captured');}};
  for(const [make,table,endpoint] of [[createAutoCoverService,'ft_auto_cover_jobs','auto-cover'],[createCoverReviewService,'ft_cover_review_jobs','cover-review'],[createVideoPreviewService,'ft_video_preview_jobs','auto-preview']]){
    const service=make(options);await service.enqueue(work.id,work.versionId,OWNER);assert.equal(f.count(table),0);
    const status=await service.status(f.database.prepare('SELECT w.*,v.game_key,v.content_hash FROM ft_works w JOIN ft_work_versions v ON v.id=w.current_version_id WHERE w.id=?').get(work.id));
    assert.equal(status.status,'skipped');assert.equal(status.reason,'RUNTIME_MANUAL_MEDIA');
    const extra=table==='ft_cover_review_jobs'?',base_revision':table==='ft_video_preview_jobs'?',content_hash':'';
    const value=table==='ft_cover_review_jobs'?',1':table==='ft_video_preview_jobs'?",'test-hash'":'';
    f.database.prepare(`INSERT INTO ${table}(id,work_id,version_id,owner_id,status,created_at,updated_at${extra}) VALUES(?,?,?,?,'queued','2026-12-11','2026-12-11'${value})`).run(crypto.randomUUID(),work.id,work.versionId,OWNER);
    if(table==='ft_video_preview_jobs')f.database.prepare('UPDATE ft_video_preview_jobs SET content_hash=(SELECT content_hash FROM ft_work_versions WHERE id=?)').run(work.versionId);
    await service.processPending();assert.equal(f.database.prepare(`SELECT status FROM ${table}`).get().status,'skipped');
  }
  assert.equal(captured,0);for(const table of ['ft_auto_cover_attempts','ft_cover_review_attempts','ft_video_preview_attempts'])assert.equal(f.count(table),0);
});
