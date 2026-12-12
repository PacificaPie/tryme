import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadArtifact} from '../cloud-builder/src/artifact-upload.mjs';
import {UPLOAD_PART_BYTES} from '../lib/funtrack/upload-guardrails-policy.mjs';

function fixture(size=100000000,{badPart=false}={}){
  const calls=[],partCount=Math.ceil(size/UPLOAD_PART_BYTES),task={buildId:crypto.randomUUID(),leaseId:crypto.randomUUID()};let destroyed=false;
  const env={FUNTRACK_BUILD_RUNNER_TOKEN:'test-build-token',FUNTRACK_SITE_ORIGIN:'https://site.test',FUNTRACK_SITE:{async fetch(url,options){
    const path=new URL(url).pathname;assert.equal(options.redirect,'manual');assert.equal(options.headers.Authorization,'Bearer test-build-token');
    const binary=options.body instanceof Uint8Array;calls.push({path,bytes:binary?options.body.length:0,destroyed});
    if(path.includes('/upload'))assert.equal(options.headers['X-Funtrack-Build-Lease'],task.leaseId);
    if(path.endsWith('/upload'))return Response.json({parts:[1]}); // Resume the first accepted part.
    if(path.endsWith('/complete'))assert(destroyed,'Container must stop before finalization');
    return Response.json({ok:true});
  }}};
  const container=async path=>{
    assert(!destroyed);
    if(path==='/artifact/manifest')return Response.json({size,parts:Array(partCount).fill('a'.repeat(64))});
    const part=Number(new URL(path,'http://container').searchParams.get('part'));
    assert(part>1&&part<=partCount);return new Response(new Uint8Array(Math.min(UPLOAD_PART_BYTES,size-(part-1)*UPLOAD_PART_BYTES)+(badPart?1:0)));
  };
  return {env,task,calls,container,stop:async()=>{destroyed=true;}};
}

test('100 MB artifact resumes bounded parts and destroys the container before final publication',async()=>{
  const f=fixture();await uploadArtifact(f.env,f.task,f.container,{framework:'vite'},f.stop);
  const parts=f.calls.filter(x=>x.bytes);assert.equal(parts.length,11);assert(parts.every(x=>x.bytes<=UPLOAD_PART_BYTES));
  assert.equal(parts.reduce((n,x)=>n+x.bytes,0)+UPLOAD_PART_BYTES,100000000);
  assert.equal(f.calls.at(-1).path,'/api/build-worker/'+f.task.buildId+'/complete');assert(f.calls.at(-1).destroyed);
});
test('oversized manifests or part streams stop before a completed build',async()=>{
  for(const f of [fixture(100000001),fixture(20000000,{badPart:true})]){
    await assert.rejects(uploadArtifact(f.env,f.task,f.container,{},f.stop),error=>error.code==='OUTPUT_TOO_LARGE');
    assert(!f.calls.some(x=>x.path.endsWith('/complete')));
  }
});
