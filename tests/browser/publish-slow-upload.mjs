// Real upload bandwidth throttling against loopback. No production writes.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=process.env.PUBLISH_RECOVERY_EVIDENCE||'.preview/publish-recovery/browser';await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});let fixture;
try{
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));const base=`http://127.0.0.1:${port}`;
 fixture=spawn(process.execPath,['tests/fixtures/publish-recovery-browser-server.mjs'],{env:{...process.env,PUBLISH_RECOVERY_PORT:String(port)},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.once('error',reject);fixture.stderr.on('data',b=>log+=b);fixture.stdout.on('data',b=>{log+=b;if(log.includes('Recovery fixture:')){clearTimeout(timer);resolve();}});});
 const context=await browser.newContext({viewport:{width:390,height:850}});await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/site.html#/publish');await page.locator('#game-file').waitFor();
 const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:20,downloadThroughput:10*1024*1024,uploadThroughput:64*1024});
 const buffer=Buffer.from('<!doctype html><html><body><button>Slow upload</button><!--'+'x'.repeat(3*1024*1024)+'--></body></html>'),start=Date.now();
 await page.locator('#game-file').setInputFiles({name:'slow-3mib.html',mimeType:'text/html',buffer});
 await page.waitForFunction(()=>{const key=Object.keys(sessionStorage).find(k=>k.startsWith('funtrack.real.publish:'));return key&&JSON.parse(sessionStorage.getItem(key)).upload?.status==='ready';},{},{timeout:90000});
 const elapsedMs=Date.now()-start;assert(elapsedMs>40000,'must cross the old deadline');assert.deepEqual(errors,[]);
 const stats=await(await context.request.get(base+'/__recovery')).json(),posts=stats.requests.filter(r=>r.path==='/api/publish-drafts'&&r.method==='POST');assert.equal(posts.length,1);assert.equal(stats.works,0);assert.equal(stats.captures,0);assert.equal(stats.aiCalls,0);
 const result={passed:true,bytes:buffer.length,uploadBytesPerSecond:65536,elapsedMs,draftPosts:posts.length,publications:0,errors};await writeFile(out+'/slow-transfer.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close();if(fixture?.exitCode===null){const done=once(fixture,'exit');fixture.kill('SIGTERM');await done;}}
