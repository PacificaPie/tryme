import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {retainPublishCapture,retainAgentUpload} from '../lib/funtrack/publish-capture-lifetime.mjs';

test('a disconnected capture retains the admitted response work for same-ID recovery',async()=>{
 let finish,settled=false;const retained=[];
 const response=new Promise(resolve=>finish=resolve),context={waitUntil(p){retained.push(p);}};
 const result=retainPublishCapture(new Request('https://site.test/api/publish-drafts/draft-id/capture',{method:'POST'}),context,response);
 assert.equal(result,response);assert.equal(retained.length,1);
 retained[0].then(()=>settled=true);await Promise.resolve();assert.equal(settled,false);
 const value=Response.json({status:'ready'});finish(value);await retained[0];assert.equal(await result,value);
});

test('retention neither expands to other routes nor suppresses response failures',async()=>{
 const context={waitUntil(){assert.fail('unrelated request retained');}};
 for(const [method,path] of [['GET','/api/publish-drafts/draft-id/capture'],['POST','/api/works'],['POST','/api/publish-drafts'],['POST','/api/publish-drafts/draft-id/capture/extra']]){
  const response=Promise.resolve(new Response());assert.equal(retainPublishCapture(new Request('https://site.test'+path,{method}),context,response),response);
 }
 let retained;const error=Error('failed');const response=Promise.reject(error);
 const result=retainPublishCapture(new Request('https://site.test/api/publish-drafts/draft-id/capture',{method:'POST'}),{waitUntil(p){retained=p;}},response);
 await assert.rejects(result,error);await retained;
});

test('an Agent upload whose connection closes keeps running until it has cleaned up after itself',async()=>{
 // A large upload is stored as it arrives, under a reservation. When the Agent's command runner gives up and
 // closes the connection, the handler still has to abort what it stored and give the reservation back.
 let finish,settled=false;const retained=[];
 const response=new Promise(resolve=>finish=resolve),context={waitUntil(p){retained.push(p);}};
 const result=retainAgentUpload(new Request('https://site.test/api/agent/upload',{method:'POST'}),context,response);
 assert.equal(result,response);assert.equal(retained.length,1);
 retained[0].then(()=>settled=true);await Promise.resolve();assert.equal(settled,false);
 const value=Response.json({ok:true});finish(value);await retained[0];assert.equal(await result,value);
 // Only that route, only POST; and a failure of the response is still the caller's to see.
 const none={waitUntil(){assert.fail('unrelated request retained');}};
 for(const [method,path] of [['GET','/api/agent/upload'],['POST','/api/agent/handoffs'],['POST','/api/agent/upload/x'],['POST','/api/works'],['POST','/api/publish-drafts/draft-id/capture']]){
  const other=Promise.resolve(new Response());assert.equal(retainAgentUpload(new Request('https://site.test'+path,{method}),none,other),other);
 }
 let kept;const error=Error('failed'),failing=Promise.reject(error);
 await assert.rejects(retainAgentUpload(new Request('https://site.test/api/agent/upload',{method:'POST'}),{waitUntil(p){kept=p;}},failing),error);await kept;
 // The Worker's entry applies both, and captures are retained as before.
 const entry=readFileSync(new URL('../worker/standalone.ts',import.meta.url),'utf8');
 assert.match(entry,/fetch: \(request: Request, env: Cloudflare\.Env, ctx: ExecutionContext\) => retainAgentUpload\(request, ctx, retainPublishCapture\(request, ctx, handler\.fetch\(request, env, ctx\)\)\),/);
 assert.match(entry,/import \{ retainPublishCapture, retainAgentUpload \} from '\.\.\/lib\/funtrack\/publish-capture-lifetime\.mjs';/);
});
