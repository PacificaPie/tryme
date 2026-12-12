// Real local workerd/D1/R2; no cloud resources or external requests.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {UPLOAD_PART_BYTES} from '../../lib/funtrack/upload-guardrails-policy.mjs';
import {gameDocument} from '../../lib/funtrack/rules.mjs';
import {configureToolEnvironment} from '../../scripts/tool-environment.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));configureToolEnvironment(root);
const token='local-build-integration-token-never-deployed';
const bundled=await build({stdin:{contents:`import {createBuildService} from './lib/funtrack/build-service.ts';
  export default {async fetch(request,env){const service=createBuildService({runtime:()=>env,resolveRepository:async()=>({url:'https://github.com/test/fixture',repository:'test/fixture',commitSha:'a'.repeat(40),defaultBranch:'main'})});
    try{return await service.handleBuildWorker(request)||await service.handleBuildAPI(request,{id:'integration-owner'})||new Response(null,{status:404});}
    catch(error){return Response.json({error:{code:error.code,message:error.message}},{status:error.status||500});}}};`,resolveDir:root,sourcefile:'github-stream-integration.mjs'},bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers','node:*']});
const mf=new Miniflare({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{FUNTRACK_BUILD_MODE:'local',FUNTRACK_BUILD_RUNNER_TOKEN:token,FUNTRACK_LARGE_UPLOAD_ENABLED:'1'},outboundService:()=>new Response('External network disabled',{status:403})});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function call(route,body,{leaseId,key,method='POST'}={}){
  const binary=body instanceof Uint8Array;const r=await mf.dispatchFetch('http://localhost'+route,{method,headers:{Authorization:'Bearer '+token,...method==='POST'?{'Content-Type':binary?'application/octet-stream':'application/json'}:{},...leaseId?{'X-Funtrack-Build-Lease':leaseId}:{},...key?{'Idempotency-Key':key}:{}},...method==='POST'?{body:binary?body:JSON.stringify(body)}:{}});
  const value=await r.json();assert(r.ok,JSON.stringify({status:r.status,value}));return value;
}
try{
  const local=new DatabaseSync(':memory:');for(const name of readdirSync(path.join(root,'drizzle')).filter(n=>n.endsWith('.sql')).sort())local.exec(readFileSync(path.join(root,'drizzle',name),'utf8'));
  const schema=local.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();local.close();
  const db=await mf.getD1Database('DB');for(const row of schema)await db.prepare(row.sql).run();
  await db.prepare("INSERT INTO ft_upload_guard_inventory(owner_id,bytes,ready) VALUES('*',0,1)").run();
  await call('/api/build-worker/heartbeat',{workerId:randomUUID()});
  const {build:created}=await call('/api/builds',{url:'https://github.com/test/fixture'},{key:randomUUID()});
  const {build:job}=await call('/api/build-worker/claim',{buildId:created.id,workerId:randomUUID()});
  await call('/api/build-worker/'+job.id+'/progress',{leaseId:job.leaseId,status:'packaging'});
  const size=100000000,prefix=Buffer.from('<!doctype html><html><body><h1>100 MB repository artifact</h1><!--'),suffix=Buffer.from('--></body></html>');
  function piece(index){const start=index*UPLOAD_PART_BYTES,bytes=Buffer.alloc(Math.min(UPLOAD_PART_BYTES,size-start),120);if(index===0)prefix.copy(bytes);if(start+bytes.length===size)suffix.copy(bytes,bytes.length-suffix.length);return bytes;}
  const count=Math.ceil(size/UPLOAD_PART_BYTES),parts=Array.from({length:count},(_,i)=>sha(piece(i))),expected=createHash('sha256');
  const route='/api/build-worker/'+job.id+'/upload',options={leaseId:job.leaseId};
  await call(route,{name:'index.html',size,parts},options);
  for(let i=0;i<count;i++){const bytes=piece(i);expected.update(bytes);await call(route+'/parts/'+(i+1),bytes,options);}
  await call(route+'/complete',{},options);
  const artifactHash=expected.digest('hex'),ready=await call('/api/build-worker/'+job.id+'/complete',{leaseId:job.leaseId,uploadId:job.id,metadata:{framework:'prebuilt-html'}});
  assert.equal(ready.build.artifactBytes,size);assert.equal(ready.build.artifactHash,artifactHash);
  const bucket=await mf.getR2Bucket('BUCKET');assert.equal((await bucket.list()).objects.length,1);
  const preview=await mf.dispatchFetch('http://localhost/api/builds/'+job.id+'/preview');assert.equal(preview.status,200);
  const actual=createHash('sha256'),withPrefix=createHash('sha256').update(gameDocument('','http://localhost'));let total=0,chunks=0;
  for(let i=0;i<count;i++)withPrefix.update(piece(i));for await(const bytes of preview.body){total+=bytes.length;chunks++;actual.update(bytes);}
  assert.equal(actual.digest('hex'),withPrefix.digest('hex'));assert(chunks>1);
  const budget=await db.prepare('SELECT bytes,transferred_bytes,state FROM ft_upload_guard_reservations WHERE id=?').bind(job.id).first();assert.equal(budget.bytes,size);assert.equal(budget.transferred_bytes,size);
  const report={scope:'local workerd + D1 + R2; synthetic repository artifact, no production or actual GitHub build',bytes:size,parts:count,previewBytes:total,previewChunks:chunks,artifactHash,budget,result:'passed'};
  await mkdir(path.join(root,'.preview'),{recursive:true});await writeFile(path.join(root,'.preview/github-artifact-workerd.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await mf.dispose();}
