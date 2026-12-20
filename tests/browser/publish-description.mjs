// Local Chromium acceptance: real frontend/router/SQLite, synthetic accounts and model/import responses.
// All requests outside the fixture origin are blocked; no paid calls or production writes.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const base=`http://127.0.0.1:${port}`,out=process.env.DESCRIPTION_EVIDENCE||'.preview/publish-description';await mkdir(out,{recursive:true});
const fixture=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(port)},stdio:['ignore','pipe','pipe']});
const html='<!doctype html><html><head><title>星空连线</title></head><body><p>点击星星连成星座</p><script>const tip="把两颗星星连起来";</script></body></html>';
const sentence='点击星星，把两颗星星连成星座。',records=[],errors=[];let browser;
try{
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.stderr.on('data',c=>{log+=c;});fixture.stdout.on('data',c=>{log+=c;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});fixture.once('error',reject);});
  browser=await chromium.launch({headless:true,...process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}});
  for(const scenario of (process.env.DESCRIPTION_SCENARIOS||'html,folder,github-file,url,switch-url,switch-repository,remove,typing,disabled,limit,failure').split(',')){
    const context=await browser.newContext({viewport:{width:['disabled','limit'].includes(scenario)?390:1280,height:900},reducedMotion:'reduce'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await context.addInitScript(()=>localStorage.setItem('funtrack.locale','zh-CN'));
    const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(scenario+': '+e.message));
    const scenarioHTML=html.replace('星空连线',`星空连线 ${scenario}`);
    const calls=[];let release;const held=new Promise(resolve=>{release=resolve;});
    const delayed=['switch-url','switch-repository','typing'].includes(scenario);
    await context.route('**/api/ai/capabilities',route=>route.fulfill({json:{capabilities:{describe:{enabled:scenario!=='disabled',remaining:scenario==='limit'?0:20},cover:{enabled:false,remaining:0}}}}));
    await context.route('**/api/ai/describe',async route=>{
      calls.push(route.request().postDataJSON());if(delayed)await held;
      try{await route.fulfill(scenario==='failure'?{status:502,json:{error:{code:'AI_UPSTREAM',message:'生成失败'}}}:{json:{desc:sentence}});}catch{/* A source change can abort this request. */}
    });
    await context.route('**/api/imports/title',route=>route.fulfill({json:{title:'星空网址'}}));
    await context.route('**/api/imports/github',route=>route.fulfill({json:{html:scenarioHTML,filename:'stars.html',sourceUrl:'https://raw.githubusercontent.com/creator/stars/main/index.html',repository:'creator/stars',commitSha:'a'.repeat(40),path:'index.html'}}));
    const chosen=async source=>page.locator(`input[name="source"][value="${source}"]`).check();
    const file=async()=>page.locator('#game-file').setInputFiles({name:'stars.html',mimeType:'text/html',buffer:Buffer.from(scenarioHTML)});
    const waitCall=async()=>{for(let n=0;n<100&&!calls.length;n++)await page.waitForTimeout(30);assert.equal(calls.length,1);};
    const waitIdle=async()=>page.waitForFunction(()=>document.querySelector('#publish-desc-status').textContent==='');
    await page.goto(base+'/site.html#/publish');await page.locator('#game-file').waitFor();
    if(scenario==='folder'){
      const folder=out+'/garden';await mkdir(folder,{recursive:true});
      await writeFile(folder+'/index.html','<!doctype html><html><head><title>星空花园</title></head><body><p>连星星</p><script src="app.js"></script></body></html>');await writeFile(folder+'/app.js','const tip="把两颗星星连起来";');
      await chosen('folder');await page.locator('#folder-input').setInputFiles(folder);
    }else if(scenario==='github-file'){
      await chosen('github');await page.locator('#github-url').fill('https://github.com/creator/stars/blob/main/index.html');await page.locator('#github-read').click();
    }else if(scenario==='url'){
      await chosen('url');await page.locator('#publish-url').fill('https://stars.example.org/');await page.locator('#publish-url').blur();
    }else await file();
    if(['disabled','limit'].includes(scenario)){await waitIdle();assert.equal(calls.length,0);}
    else{
      await waitCall();
      if(scenario==='typing'){
        await page.getByRole('button',{name:'下一步',exact:true}).click();await page.locator('#publish-desc').fill('我来写介绍');await page.locator('#publish-desc').fill('');
        release();await waitIdle();await page.waitForTimeout(200);assert.equal(await page.locator('#publish-desc').inputValue(),'');
      }else if(scenario.startsWith('switch-')){
        await chosen(scenario==='switch-url'?'url':'github');
        if(scenario==='switch-repository')await page.locator('#github-url').fill('https://github.com/creator/whole-project');
        release();await waitIdle();await page.waitForTimeout(200);assert.equal(await page.locator('#publish-desc').inputValue(),'');assert.equal(calls.length,1);
      }else{
        await waitIdle();assert.equal(await page.locator('#publish-desc').inputValue(),scenario==='failure'?'':sentence);
        if(scenario!=='failure')assert.equal(await page.locator('#publish-desc').evaluate(el=>el.classList.contains('is-suggested')),true);
      }
    }
    if(scenario==='remove'){
      await page.locator('#game-file-remove').click();assert.equal(await page.locator('#publish-desc').inputValue(),'');
    }else if(scenario==='url'){
      assert.equal(calls[0].url,'https://stars.example.org/');
      await page.locator('#publish-url').fill('invalid');assert.equal(await page.locator('#publish-desc').inputValue(),'');
      await page.locator('#publish-url').blur();assert.equal(calls.length,1);
    }else if(!scenario.startsWith('switch-')){
      if(scenario!=='typing')await page.getByRole('button',{name:'下一步',exact:true}).click();
      if(['html','folder','github-file'].includes(scenario)){
        assert(calls[0].material.code.includes('把两颗星星连起来'));assert(!Object.hasOwn(calls[0],'html'));
        assert((await page.locator('#publish-name').inputValue()).length>0,'Name prefill survives integration');
        await page.locator('#publish-desc').focus();assert.equal(await page.locator('#publish-desc').evaluate(el=>el.classList.contains('is-suggested')),false);
        await page.locator('#publish-desc').blur();assert.equal(await page.locator('#publish-desc').evaluate(el=>el.classList.contains('is-suggested')),true);
      }else await page.locator('#publish-desc').fill('手动填写，正常发布。');
      await page.locator('#publish-category').selectOption('website');
      assert.deepEqual(await page.locator('#publish-category option').evaluateAll(els=>els.map(el=>el.value)),['','website','game']);
      assert.equal(await page.locator('#publish-category-hint').count(),0);
      assert((await page.locator('#publish-category').locator('..').innerText()).includes('按作品内容选择，与上传方式无关。之后可在“编辑作品信息”中修改。'));
      if(scenario==='html'){
        await page.screenshot({path:out+'/html-description.png',fullPage:true});await page.reload();
        await page.locator('#publish-desc').waitFor();assert.equal(await page.locator('#publish-desc').inputValue(),sentence);assert.equal(calls.length,1,'A reload restores the sentence without another call');
      }
      await page.getByRole('button',{name:'下一步',exact:true}).click();
      await page.waitForFunction(()=>!document.querySelector('#publish-form [type=submit]').disabled).catch(async error=>{await page.screenshot({path:out+'/'+scenario+'-failure.png',fullPage:true});console.error(await page.locator('#publish-form').innerText());console.error((await (await context.request.get(base+'/__workspace')).json()).writes);throw error;});
      await page.locator('#publish-form [type=submit]').click();await page.waitForURL('**#/published/*').catch(async error=>{console.error(scenario,await page.locator('#publish-error').innerText());throw error;});
      const state=await (await context.request.get(base+'/__workspace')).json();assert(state.writes.some(w=>w.path==='/api/works'&&w.status===201));
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:out+`/${scenario}.png`,fullPage:true});records.push({scenario,result:'passed',modelFixtureCalls:calls.length});console.log('Passed description flow:',scenario);
    release();await context.close();
  }
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();if(fixture.exitCode===null){const exited=once(fixture,'exit');fixture.kill('SIGTERM');await exited;}
  await writeFile(out+'/results.json',JSON.stringify({scope:'Local browser/SQLite fixture; no real devices or providers',records,errors,paidCalls:0},null,2));
}
