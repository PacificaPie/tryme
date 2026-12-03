// Manual integration check: real local workerd + D1, no R2 or outbound network.
// This fixture dispatches synthetic requests; it is never deployed.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare} from 'miniflare';
import {configureToolEnvironment} from '../../scripts/tool-environment.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));configureToolEnvironment(root);
const script=`import {createUploadGuardrails} from './lib/funtrack/upload-guardrails.mjs';
export default {async fetch(request,env){
  const {op,...args}=await request.json();
  const guard=createUploadGuardrails({db:()=>env.DB,env:()=>env});
  try{
    if(op==='schema'){
      for(const statement of args.sql.split(';').map(s=>s.trim()).filter(Boolean))await env.DB.prepare(statement).run();
      return Response.json({ready:true});
    }
    if(op==='inventory'){await env.DB.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();return Response.json({ready:true});}
    if(op==='publish'){
      const mark=await guard.publicationStatement(args);
      if(args.race)await guard.requestCleanup(args);
      await env.DB.batch([env.DB.prepare('INSERT INTO publications VALUES(?)').bind(args.uploadId),mark]);
      return Response.json({published:true});
    }
    if(op==='counts')return Response.json(await env.DB.prepare("SELECT (SELECT COUNT(*) FROM publications) published,(SELECT COUNT(*) FROM ft_upload_guard_reservations WHERE state='retained') retained,(SELECT COUNT(*) FROM ft_upload_guard_reservations WHERE state='cleanup') cleanup").first());
    if(!['reserve','acquirePart','releasePart','requestCleanup','confirmDeleted'].includes(op))return new Response(null,{status:404});
    return Response.json((await guard[op](args))??{});
  }catch(error){return Response.json({code:error.code||'DB_ERROR'},{status:error.status||500});}
}};`;
const mf=new Miniflare({modules:true,script,scriptPath:path.join(root,'upload-guardrails-workerd-entry.mjs'),modulesRoot:root,
  modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-05-15',d1Databases:['DB'],
  bindings:{FUNTRACK_UPLOAD_SITE_SESSIONS:'2'},outboundService:()=>{throw Error('No outbound requests allowed');}});
async function call(op,args={}){
  const response=await mf.dispatchFetch('http://upload.test/',{method:'POST',body:JSON.stringify({op,...args}),headers:{'Content-Type':'application/json'}});
  return {status:response.status,data:await response.json()};
}
try{
  const schema=readFileSync(path.join(root,'lib/funtrack/upload-guardrails-schema.sql'),'utf8').split('\n').filter(line=>!line.trim().startsWith('--')).join('\n');
  assert.equal((await call('schema',{sql:schema+'\nCREATE TABLE publications(id TEXT PRIMARY KEY);'})).status,200);
  assert.equal((await call('reserve',{uploadId:'blocked',owner:'alice',bytes:100})).data.code,'UPLOAD_INVENTORY_UNVERIFIED');
  assert.equal((await call('inventory')).status,200);
  const burst=await Promise.all(Array.from({length:20},(_,i)=>call('reserve',{uploadId:'upload-'+i,owner:'owner-'+i,bytes:100})));
  const admitted=burst.map((result,i)=>({result,uploadId:'upload-'+i,owner:'owner-'+i})).filter(x=>x.result.status===200);
  assert.equal(admitted.length,2);assert(burst.every(r=>r.status===200||r.data.code==='UPLOAD_BUDGET_LIMIT'));
  const [a,b]=admitted;
  const token=(await call('acquirePart',{uploadId:a.uploadId,owner:a.owner,partNumber:1,bytes:100}));assert.equal(token.status,200);
  assert.equal((await call('publish',{uploadId:a.uploadId,owner:a.owner})).status,500,'Live I/O must roll back publication');
  assert.equal((await call('releasePart',{uploadId:a.uploadId,owner:a.owner,lease:token.data.lease})).status,200);
  assert.equal((await call('publish',{uploadId:a.uploadId,owner:a.owner})).status,200);
  assert.equal((await call('publish',{uploadId:b.uploadId,owner:b.owner,race:true})).status,500,'Cleanup race must roll back the earlier publication insert');
  assert.deepEqual((await call('counts')).data,{published:1,retained:1,cleanup:1});
  assert.equal((await call('confirmDeleted',{uploadId:b.uploadId,owner:b.owner})).status,200);
  assert.equal((await call('reserve',{uploadId:'after-delete',owner:'new-owner',bytes:100})).status,200);
  console.log('workerd + local D1: inventory gate, 20 simultaneous requests / 2 admissions, part lease, atomic publication rollback and cleanup passed. No R2 or production traffic.');
}finally{await mf.dispose();}
