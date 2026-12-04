// Real Chromium + the app frontend/router/SQLite. Only capture and model responses
// are controlled fixtures, so the race/refresh matrix never calls a paid provider.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const base=`http://127.0.0.1:${port}`,out=process.env.COVER_EVIDENCE||'.preview/automatic-work-cover';await mkdir(out,{recursive:true});
const fixture=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(port)},stdio:['ignore','pipe','pipe']});
let browser;const records=[],errors=[],picture=await readFile('public/examples/orbit.png');
try{
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.stderr.on('data',c=>{log+=c;});fixture.stdout.on('data',c=>{log+=c;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});fixture.once('error',reject);});
  browser=await chromium.launch({headless:true,...process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}});
  for(const scenario of (process.env.COVER_SCENARIOS||'existing,screenshot,text,failure,limit,disabled,lost,switch,selection-race').split(',')){
    const context=await browser.newContext({viewport:{width:['limit','disabled'].includes(scenario)?390:1280,height:900},reducedMotion:'reduce'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await context.addInitScript(()=>localStorage.setItem('funtrack.locale','zh-CN'));
    const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>{errors.push(scenario+': '+e.message);console.error('PAGE ERROR',e.message);});
    let calls=[],release;const held=new Promise(resolve=>{release=resolve;});
    const deferred=['lost','switch','selection-race'].includes(scenario);
    await context.route('**/api/ai/capabilities',route=>route.fulfill({json:{capabilities:{polish:{enabled:false,remaining:0},cover:{enabled:scenario!=='disabled',remaining:scenario==='limit'?0:3}}}}));
    await context.route('**/api/publish-drafts/*/capture',route=>{
      const {kind,id}=route.request().postDataJSON(),draftId=new URL(route.request().url()).pathname.split('/')[3];
      return route.fulfill({json:{id,kind,status:scenario==='screenshot'&&kind==='cover'?'ready':'failed',...(scenario==='screenshot'?{url:`/api/publish-drafts/${draftId}/media/${id}`}:{})}});
    });
    await context.route('**/api/publish-drafts/*/media/*',route=>route.fulfill({body:picture,contentType:'image/png'}));
    await context.route('**/api/ai/cover',async route=>{
      calls.push({key:route.request().headers()['idempotency-key'],text:route.request().postData().includes('name="mode"'),bodyBytes:route.request().postDataBuffer().length});
      if(deferred)await held;
      try{await route.fulfill(scenario==='failure'?{status:502,json:{error:{code:'AI_UPSTREAM',message:'这次没有成功'}}}:{json:{image:{mime:'image/png',base64:picture.toString('base64')}}});}catch{/* Reload may have closed the original request. */}
    });
    const details=async()=>{await page.getByRole('button',{name:'下一步',exact:true}).click();await page.locator('#publish-name').fill('Rain garden');await page.locator('#publish-desc').fill('A quiet garden with rain sounds. Choose a sound and pause.');await page.locator('#publish-category').selectOption('website');};
    const visit=async()=>{await page.goto(base+'/site.html#/publish');await page.locator('#game-file').setInputFiles({name:'garden.html',mimeType:'text/html',buffer:Buffer.from('<!doctype html><title>Rain garden</title><p>A garden of rain sounds</p><button>Pause</button>')});await details();};
    const advance=async()=>{await page.getByRole('button',{name:'下一步',exact:true}).click();await page.locator('[data-step="2"]').waitFor({state:'visible'});};
    const waitCall=async count=>{for(let i=0;i<100&&calls.length<count;i++)await page.waitForTimeout(50);assert.equal(calls.length,count);};
    const use=page.locator('#publish-ai-cover [data-ai-use]');
    await visit();
    if(scenario==='existing'){
      const chooser=page.waitForEvent('filechooser');await page.locator('[data-existing-cover]').click();await (await chooser).setFiles('public/examples/orbit.png');
    }
    await advance();
    if(['existing','limit','disabled'].includes(scenario)){
      await page.waitForTimeout(1200);assert.equal(calls.length,0);
      if(scenario==='existing')assert.equal(await page.locator('#cover-preview').isVisible(),true);
      else assert.match(await page.locator('#publish-ai-cover .publish-ai-status').innerText(),scenario==='limit'?/名额用完/:/暂时无法/);
    }else{
      await waitCall(1);
      if(scenario==='lost'){
        await page.reload();await page.locator('[data-step="2"]').waitFor({state:'visible'});release();
        await page.waitForFunction(()=>document.querySelector('#publish-ai-cover .publish-ai-status').textContent.includes('上次生成'));
        await page.waitForTimeout(300);assert.equal(calls.length,1);
      }else if(scenario==='switch'){
        await page.getByRole('button',{name:'上一步',exact:true}).click();await page.getByRole('button',{name:'上一步',exact:true}).click();
        await page.locator('#game-file').setInputFiles({name:'new.html',mimeType:'text/html',buffer:Buffer.from('<!doctype html><title>Different work</title><p>A new page</p>')});
        release();await page.waitForTimeout(400);assert.equal(await use.isVisible(),false);assert.equal(calls.length,1);
      }else if(scenario==='selection-race'){
        await page.locator('#cover-file').setInputFiles('public/examples/prism-breaker.png');const chosen=await page.locator('#cover-preview').getAttribute('src');release();await use.waitFor({state:'visible'});
        assert.equal(await page.locator('#cover-preview').getAttribute('src'),chosen);await page.locator('#publish-ai-cover [data-ai-drop]').click();assert.equal(await page.locator('#cover-preview').getAttribute('src'),chosen);
      }else if(scenario==='failure'){
        await page.waitForFunction(()=>document.querySelector('#publish-ai-cover .publish-ai-status').textContent.includes('没有生成成功'));
        assert.equal(await page.locator('#publish-ai-cover [data-ai-run]').isEnabled(),true);
        await page.getByRole('button',{name:'上一步',exact:true}).click();await advance();assert.equal(calls.length,1);
      }else{
        await use.waitFor({state:'visible'});assert.equal(calls[0].text,scenario==='text');assert.equal(await page.locator('#cover-preview').isVisible(),false);
        await page.getByRole('button',{name:'上一步',exact:true}).click();await advance();assert.equal(calls.length,1);
        await page.reload();await use.waitFor({state:'visible'});assert.equal(calls.length,1,'refresh restores bytes without generation');
        await page.screenshot({path:`${out}/${scenario}-candidate.png`,fullPage:true});
        if(scenario==='screenshot'){
          await page.locator('[data-media-action="cover:retry"]').click();await use.waitFor({state:'hidden'});assert.equal(calls.length,1);
          await page.locator('#publish-ai-cover [data-ai-run]').click();await waitCall(2);await use.waitFor({state:'visible'});assert.notEqual(calls[0].key,calls[1].key);
        }
        await use.click();await page.locator('#cover-preview').waitFor({state:'visible'});assert.equal(await use.isVisible(),false);
      }
    }
    if(!['switch','selection-race'].includes(scenario)){
      // All outcomes retain the explicit skip path and a working publish action.
      if(!['text','screenshot','existing'].includes(scenario))await page.locator('[data-media-action="cover:skip"]').click();
      await page.locator('[data-media-action="video:skip"]').click();
      await page.waitForFunction(()=>!document.querySelector('#publish-form [type=submit]').disabled);
      if(scenario==='text'){
        await page.locator('#publish-form [type=submit]').click();await page.waitForURL('**#/published/*');
        const state=await (await context.request.get(base+'/__workspace')).json();assert(state.writes.some(w=>w.path==='/api/works'&&w.status===201));
      }
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:`${out}/${scenario}.png`,fullPage:true});
    records.push({scenario,result:'passed',modelFixtureCalls:calls});console.log('Passed cover flow:',scenario);
    if(scenario==='text'){
      await page.goto(base+'/site.html#/publish');await page.locator('#game-file').waitFor();
      await page.locator('#locale-toggle').click();await page.getByRole('button',{name:'Next',exact:true}).waitFor();
      await page.setViewportSize({width:320,height:900});await page.locator('#game-file').setInputFiles({name:'english.html',mimeType:'text/html',buffer:Buffer.from('<!doctype html><p>English cover check</p>')});
      await page.getByRole('button',{name:'Next',exact:true}).click();await page.locator('#publish-name').fill('English garden');await page.locator('#publish-desc').fill('A garden of rain sounds');await page.locator('#publish-category').selectOption('website');
      await page.getByRole('button',{name:'Next',exact:true}).click();await use.waitFor({state:'visible'});
      assert.doesNotMatch(await page.locator('#publish-ai-cover').innerText(),/[㐀-鿿]/);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:`${out}/text-en-320.png`,fullPage:true});records.push({scenario:'text-en-320',result:'passed'});
    }
    release();await context.close();
  }
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();if(fixture.exitCode===null){const exited=once(fixture,'exit');fixture.kill('SIGTERM');await exited;}
  await writeFile(out+'/results.json',JSON.stringify({records,errors,paidCalls:0},null,2));
}
