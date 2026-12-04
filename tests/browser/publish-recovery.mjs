// Real Chromium + real router/SQLite. Faults are confined to a loopback fixture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=resolve(process.env.PUBLISH_RECOVERY_EVIDENCE||'.preview/publish-recovery/browser');await mkdir(out,{recursive:true});
const records=[],errors=[],browser=await chromium.launch({channel:'chrome',headless:true});let fixture;
try{
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const base=`http://127.0.0.1:${port}`;
 fixture=spawn(process.execPath,['tests/fixtures/publish-recovery-browser-server.mjs'],{env:{...process.env,PUBLISH_RECOVERY_PORT:String(port),LEGACY_PUBLIC_DIR:resolve('.preview/publish-recovery/legacy/public')},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.once('error',reject);fixture.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exited '+code+': '+log));});fixture.stderr.on('data',b=>log+=b);fixture.stdout.on('data',b=>{log+=b;if(log.includes('Recovery fixture:')){clearTimeout(timer);resolve();}});});
 const setup=async({legacy=false,scaleDeadline=false,width=1100}={})=>{
  const context=await browser.newContext({viewport:{width,height:950},reducedMotion:'reduce'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  if(legacy)await context.addCookies([{name:'recovery-legacy',value:'1',url:base}]);
  await context.addInitScript(({scaleDeadline})=>{if(location.origin!=='null')localStorage.setItem('funtrack.locale','zh-CN');if(scaleDeadline&&document.cookie.includes('recovery-legacy=1')){const timer=window.setTimeout;window.setTimeout=(fn,ms,...args)=>timer(fn,ms===40000?40:ms,...args);}},{scaleDeadline});
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/site.html#/publish');await page.locator('#publish-form').waitFor();
  return {context,page};
 };
 const admin=await browser.newContext(),fault=async data=>{await admin.request.post(base+'/__recovery',{data});},stats=async()=> (await admin.request.get(base+'/__recovery')).json();
 const source=(label,bytes=0)=>({name:label+'.html',mimeType:'text/html',buffer:Buffer.from('<!doctype html><html><body><button>'+label+'</button><!--'+'x'.repeat(bytes)+'--></body></html>')});
 const draft=page=>page.evaluate(()=>{const key=Object.keys(sessionStorage).find(k=>k.startsWith('funtrack.real.publish:'));return JSON.parse(sessionStorage.getItem(key));});
 const cover=await readFile('public/examples/orbit.png');
 const fill=async(page,file)=>{await page.locator('#game-file').setInputFiles(file);await page.getByRole('button',{name:'下一步',exact:true}).click();await page.locator('#publish-name').fill(file.name);await page.locator('#publish-desc').fill('Local upload recovery test.');await page.locator('#publish-category').selectOption('game');await page.getByRole('button',{name:'下一步',exact:true}).click();await page.locator('#cover-file').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:cover});};
 const ready=async(page,timeout=15000)=>{try{await page.waitForFunction(()=>document.querySelector('#publish-form [type=submit]')?.disabled===false,{},{timeout});}catch(error){console.log('Readiness diagnostic',JSON.stringify({draft:await draft(page),status:await page.locator('#publish-upload-status').allTextContents(),stats:await stats()}));await page.screenshot({path:out+'/failed-readiness.png',fullPage:true});throw error;}};
 const submit=page=>page.locator('#publish-form [type=submit]');

 // Recreate the old preview-block failure. Only its 40-second deadline is
 // accelerated to 40 ms; the delayed response remains real HTTP.
 await fault({draftDelayMs:200});
 const old=await setup({legacy:true,scaleDeadline:true});await fill(old.page,source('legacy-failure'));
 await old.page.locator('[data-media-action="cover:retry"]').waitFor();assert.match(await old.page.locator('#publish-cover-draft').innerText(),/连接暂时中断/);assert(await submit(old.page).isDisabled());
 const legacyDraft=await draft(old.page);await old.page.screenshot({path:out+'/legacy-timeout.png',fullPage:true});
 // Upgrade in the same tab, retaining source, cover, metadata and the request ID.
 await fault({draftDelayMs:0});await old.context.clearCookies();await old.page.reload();await ready(old.page);
 assert.equal((await draft(old.page)).upload.id,legacyDraft.media.id);await old.page.waitForFunction(()=>document.querySelector('#cover-preview').naturalWidth>0);
 assert.equal(await old.page.locator('#publish-name').inputValue(),'legacy-failure.html');assert.equal(await old.page.locator('#game-file-name').innerText(),'legacy-failure.html');
 await old.page.screenshot({path:out+'/upgraded-recovered.png',fullPage:true});
 const beforePublish=await stats();await fault({dropPublishResponse:true});await submit(old.page).click();await old.page.waitForFunction(()=>document.querySelector('#publish-error')?.textContent.includes('连接暂时中断'));
 const publishKey=(await draft(old.page)).key;await fault({rejectDraftPosts:true});await old.page.reload();await ready(old.page);assert.equal((await draft(old.page)).key,publishKey);
 await submit(old.page).click();await old.page.locator('.published-result').waitFor();assert.equal((await stats()).works,beforePublish.works+1);
 records.push({case:'legacy deadline failure → same-tab upgrade → lost publication response → refresh and idempotent retry',passed:true,deadlineScale:'40 seconds → 40 ms',sourceAndCoverRestored:true});console.log('Passed legacy upgrade and idempotent publication');await old.context.close();

 await fault({rejectDraftPosts:false,dropDraftResponse:true});const lost=await setup({width:390}),beforeLost=await stats();await fill(lost.page,source('lost-draft'));await ready(lost.page);
 const created=(await stats()).requests.slice(beforeLost.requests.length).filter(r=>r.method==='POST'&&r.path==='/api/publish-drafts');assert.equal(created.length,1);assert.equal(created[0].responseLost,true);
 const id=(await draft(lost.page)).upload.id;await fault({rejectDraftPosts:true});await lost.page.reload();await ready(lost.page);assert.equal((await draft(lost.page)).upload.id,id);
 assert(await lost.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await lost.page.screenshot({path:out+'/mobile-restored.png',fullPage:true});
 records.push({case:'lost draft response reconciled with GET; refresh sends no file',passed:true,draftPosts:1});console.log('Passed lost response and refresh');await lost.context.close();

 await fault({rejectDraftPosts:false,auth:true});const auth=await setup();await fill(auth.page,source('expired-login'));await auth.page.locator('#publish-upload-status a').waitFor();assert.match(await auth.page.locator('#publish-upload-status').innerText(),/登录已过期/);assert(await submit(auth.page).isDisabled());
 await fault({auth:false});await auth.page.locator('[data-upload-retry]').click();await ready(auth.page);records.push({case:'401 offers sign-in, keeps file and cover, retries after session recovers',passed:true});console.log('Passed expired authentication recovery');await auth.context.close();

 await fault({dropPart:2});const large=await setup({width:390}),beforeLarge=await stats();await fill(large.page,source('large-resume',20*1024*1024));await large.page.locator('[data-upload-retry]').waitFor({timeout:30000});
 const largeId=(await draft(large.page)).upload.id;await large.page.reload();await ready(large.page);assert.equal((await draft(large.page)).upload.id,largeId);
 const uploads=(await stats()).requests.slice(beforeLarge.requests.length);assert.equal(uploads.filter(r=>r.path.endsWith('/parts/2')&&r.method==='POST').length,1,'completed part must not be resent');assert.equal(uploads.filter(r=>r.path.endsWith('/parts/1')&&r.method==='POST').length,3);
 await submit(large.page).click();await large.page.locator('.published-result').waitFor();records.push({case:'20 MiB interrupted multipart upload resumes after refresh and publishes',passed:true,completedPartRetransmissions:0});console.log('Passed large upload interruption and refresh');await large.context.close();

 // A real 45-second response, not a scaled clock: the old controller would
 // abort at 40 seconds; the repaired controller must wait and become ready.
 await fault({draftDelayMs:45000});const slow=await setup();const start=Date.now();await fill(slow.page,source('slow-small',1024*1024));await ready(slow.page,65000);
 const elapsed=Date.now()-start;assert(elapsed>=45000);records.push({case:'real 45-second ordinary upload response',passed:true,elapsedMs:elapsed});console.log('Passed actual 45-second slow upload');await slow.context.close();
 const final=await stats();assert.equal(final.captures,0);assert.equal(final.aiCalls,0);assert.deepEqual(errors,[]);await admin.close();
 await writeFile(out+'/requests.json',JSON.stringify(final.requests,null,2));
}finally{
 await browser.close();if(fixture?.exitCode===null){const done=once(fixture,'exit');fixture.kill('SIGTERM');await done;}
 await writeFile(out+'/results.json',JSON.stringify({records,errors},null,2));
}
