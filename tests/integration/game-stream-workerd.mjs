// Real local workerd + R2, no cloud calls or credentials. This proves the
// response helper can stream a 100 MiB stored object without buffering it.
// It does NOT raise the upload limit or certify the production framework path.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {Miniflare} from 'miniflare';
import {gameDocument} from '../../lib/funtrack/rules.mjs';
import {configureToolEnvironment} from '../../scripts/tool-environment.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));configureToolEnvironment(root);
const mf=new Miniflare({modules:true,modulesRoot:root,scriptPath:path.join(root,'stream-runtime-entry.mjs'),
  script:`import {gameDocumentStream} from './lib/funtrack/game-stream.mjs';
    export default {async fetch(request,env){const object=await env.BUCKET.get('large.html');
      return new Response(gameDocumentStream(object.body,new URL(request.url).origin,{level:'2'}),{headers:{'Cache-Control':'no-store'}});}};`,
  modulesRules:[{type:'ESModule',include:['**/*.mjs','**/*.js'],fallthrough:true}],
  compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],r2Buckets:['BUCKET'],
  outboundService:()=>new Response('External network disabled',{status:403})});
try{
  const bucket=await mf.getR2Bucket('BUCKET'),upload=await bucket.createMultipartUpload('large.html');
  const piece=Buffer.alloc(5*1024*1024,120),parts=[],prefix=Buffer.from(gameDocument('','http://localhost',{level:'2'}));
  const expected=createHash('sha256').update(prefix);
  for(let part=1;part<=20;part++){parts.push(await upload.uploadPart(part,piece));expected.update(piece);}
  await upload.complete(parts);
  const started=Date.now(),response=await mf.dispatchFetch('http://localhost/game/large');assert.equal(response.status,200);
  const actual=createHash('sha256');let total=0,chunks=0;
  for await(const chunk of response.body){actual.update(chunk);total+=chunk.length;chunks++;}
  assert.equal(total,100*1024*1024+prefix.length);assert.equal(actual.digest('hex'),expected.digest('hex'));assert(chunks>1);
  const report={scope:'local workerd + local R2; streaming helper only, no production or upload acceptance',storedBytes:100*1024*1024,responseBytes:total,chunks,durationMs:Date.now()-started,result:'passed'};
  await mkdir(path.join(root,'.preview'),{recursive:true});await writeFile(path.join(root,'.preview/game-stream-workerd.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{await mf.dispose();}
