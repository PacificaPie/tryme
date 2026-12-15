// Real frontend/router/SQLite on loopback, with synthetic users and memory
// object storage. No model calls, production writes, or physical-device claims.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const mockAI=process.env.CARD_PORTRAIT_MOCK_AI==='1';
const base=`http://127.0.0.1:${port}`,out=process.env.CARD_PORTRAIT_EVIDENCE||'.preview/card-portrait-flow';
await mkdir(out,{recursive:true});
const fixture=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(port)},stdio:['ignore','pipe','pipe']});
let browser;const records=[],errors=[],modelCalls=[];
try{
  await new Promise((resolve,reject)=>{
    let log='';const timer=setTimeout(()=>reject(Error('Fixture timeout: '+log)),15000);
    fixture.once('error',error=>{clearTimeout(timer);reject(error);});
    fixture.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exited '+code+': '+log));});
    fixture.stderr.on('data',chunk=>{log+=chunk;});
    fixture.stdout.on('data',chunk=>{log+=chunk;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});
  });
  browser=await chromium.launch({headless:true,...process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{}});
  for(const width of (mockAI?[1440,390]:[1440,390,320]))for(const locale of ['zh-CN','en']){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    const state=await (await context.request.get(base+'/__workspace')).json();
    await context.addInitScript(({ids,locale})=>{
      if(location.origin==='null')return;
      localStorage.setItem('funtrack.locale',locale);
      sessionStorage.setItem('funtrack.real.card:publication-owner',JSON.stringify({ids,template:'city',backStyle:'ink'}));
    },{ids:state.works.slice(0,2),locale});
    const page=await context.newPage();page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname.startsWith('/api/ai/'))modelCalls.push(request.url());});
    const portrait=async()=> (await (await context.request.get(base+'/api/me')).json()).user.portraitUrl;
    const visit=async()=>{await page.goto(base+'/site.html#/cards/me/template');await page.locator('#card-profile').waitFor();};
    const choose=async()=>{
      await page.locator('[data-portrait-file]').setInputFiles('public/examples/orbit.png');
      await page.locator('[data-candidate-use]').waitFor();
      await page.waitForFunction(()=>!document.querySelector('[data-candidate-use]').disabled);
    };
    await visit();const original=await portrait();
    assert.equal(await page.locator('[data-portrait-ai]').isVisible(),true);
    assert.equal(await page.locator('[data-portrait-ai]').isDisabled(),true);
    await choose();assert.equal(await portrait(),original,'choosing alone never saves a portrait');
    const callsBefore=modelCalls.length;
    const face=()=>page.locator('[data-face-canvas]').evaluate(el=>el.toDataURL());
    const setTone=async(selector,value)=>{await page.locator(selector).evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));},value);};
    if(mockAI){
      await page.locator('.card-face-consent:visible').first().waitFor();
      await page.locator('[data-portrait-ai]').click();
      assert.equal(modelCalls.length,callsBefore,'consent is mandatory before sending any photo');
      await page.locator('[data-portrait-consent]').check();
      await page.locator('[data-portrait-ai]').click();
      await page.waitForFunction(()=>!document.querySelector('[data-portrait-ai]').disabled);
      assert.match(await page.locator('[data-portrait-kind]').innerText(),locale==='en'?/AI cartoon/:/AI 卡通/);
      assert.equal(modelCalls.length,callsBefore+1);assert.equal(await portrait(),original,'AI result is only a candidate');
      const generated=await face();
      await context.request.get(base+'/__portrait-failure?on=1');
      await page.locator('[data-portrait-ai]').click();
      await page.waitForFunction(()=>!document.querySelector('[data-portrait-ai]').disabled);
      assert.match(await page.locator('.card-face-status').innerText(),locale==='en'?/Please try again/:/请重试/);
      assert.equal(await face(),generated,'provider failure preserves the previous candidate');
      await context.request.get(base+'/__portrait-failure?on=0');
      await page.locator('[data-portrait-local]').click();
      await page.waitForFunction(()=>!document.querySelector('[data-portrait-local]').disabled);
      assert.match(await page.locator('[data-portrait-kind]').innerText(),locale==='en'?/Black-and-white photo/:/黑白照片/);
      assert.notEqual(await face(),generated,'local processing returns to the selected original photo');
      await page.locator('[data-portrait-ai]').click();
      await page.waitForFunction(()=>!document.querySelector('[data-portrait-ai]').disabled);
    }else{
      assert.equal(await page.locator('[data-portrait-ai]').isDisabled(),true);
      assert.match(await page.locator('[data-portrait-availability]').innerText(),locale==='en'?/unavailable/:/暂不可用/);
    }
    const neutral=await face();
    await setTone('[data-portrait-brightness]',25);await setTone('[data-portrait-contrast]',125);
    await page.waitForFunction(previous=>document.querySelector('[data-face-canvas]').toDataURL()!==previous,neutral);
    const adjusted=await face();
    await page.locator('[data-portrait-reset]').click();
    await page.waitForFunction(previous=>document.querySelector('[data-face-canvas]').toDataURL()===previous,neutral);
    await setTone('[data-portrait-brightness]',25);await setTone('[data-portrait-contrast]',125);
    await page.waitForFunction(previous=>document.querySelector('[data-face-canvas]').toDataURL()===previous,adjusted);
    await page.locator('[data-portrait-background]').uncheck();
    await page.waitForFunction(()=>!document.querySelector('[data-candidate-use]').disabled);
    assert.equal(await page.locator('[data-portrait-brightness]').inputValue(),'25','background changes retain tone settings');
    await page.locator('[data-portrait-background]').check();
    await page.waitForFunction(previous=>document.querySelector('[data-face-canvas]').toDataURL()===previous,adjusted);

    await page.locator('#card-profile button[type=submit]').click();
    assert.equal(new URL(page.url()).hash,'#/cards/me/template');
    assert.equal(await page.locator('[data-candidate-use]').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('[data-candidate-use]').evaluate(el=>{
      const rect=el.getBoundingClientRect();return el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
    }),true,'the focused acceptance button must not be covered by the next-step bar');
    assert.equal(await page.locator('.card-face-status').innerText(),locale==='en'?'Save or cancel your portrait changes to continue.':'请先保存或取消这次形象调整。');
    await page.locator('#card-signature').fill('Keep my chosen portrait');await page.locator('#card-signature').press('Enter');
    assert.equal(new URL(page.url()).hash,'#/cards/me/template','Enter must not bypass the choice');
    if(width<640){
      const heights=await page.locator('.card-builder-top .back,.card-face-tools .button:visible,.steps>a').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().height));
      assert(heights.every(height=>height>=44),JSON.stringify(heights));
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`${out}/${width}-${locale}-pending.png`,fullPage:true});
    if(width===1440&&locale==='zh-CN'){
      await page.route('**/api/me/portrait',route=>route.fulfill({status:503,json:{error:{code:'UNAVAILABLE',message:'Local save failure'}}}),{times:1});
      await page.locator('[data-candidate-use]').click();await page.getByText('Local save failure',{exact:true}).waitFor();
      assert.equal(await portrait(),original);assert.equal(await page.locator('[data-candidate-use]').isVisible(),true);
      await page.locator('#card-profile button[type=submit]').click();assert.equal(new URL(page.url()).hash,'#/cards/me/template');
    }
    const acceptedFace=await face();
    let release;const held=new Promise(resolve=>{release=resolve;});let started;
    const startedRequest=new Promise(resolve=>{started=resolve;});
    await page.route('**/api/me/portrait',async route=>{started();await held;await route.continue();},{times:1});
    await page.locator('[data-candidate-use]').click();await startedRequest;
    try{
      assert.equal(await page.locator('#card-profile button[type=submit]').isDisabled(),true);
      await page.locator('#card-profile').evaluate(form=>form.requestSubmit());
      assert.equal(new URL(page.url()).hash,'#/cards/me/template','a programmatic submit cannot bypass a save in flight');
    }finally{release();}
    await page.locator('.card-face-candidate').waitFor({state:'hidden'});
    await page.waitForFunction(expected=>document.querySelector('[data-face-canvas]').toDataURL()===expected,acceptedFace);
    const saved=await portrait();assert(saved&&saved!==original,'explicit acceptance persists the new portrait');
    await page.locator('#card-profile button[type=submit]').click();await page.locator('#save-card').waitFor();
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('funtrack.real.preview:publication-owner')).portraitUrl),saved);
    await visit();
    await page.waitForFunction(expected=>document.querySelector('[data-face-canvas]').toDataURL()===expected,acceptedFace);
    await choose();
    assert.equal(await page.locator('[data-portrait-consent]').isChecked(),false,'a new photo needs fresh consent');await page.locator('[data-candidate-drop]').click();
    await page.locator('#card-profile button[type=submit]').click();await page.locator('#save-card').waitFor();
    assert.equal(await portrait(),saved,'discard retains the saved portrait');
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('funtrack.real.preview:publication-owner')).portraitUrl),saved);
    if(mockAI&&width===1440&&locale==='zh-CN'){
      const before=modelCalls.length;
      for(const exhausted of [true,false]){
        await page.route('**/api/ai/capabilities',route=>exhausted
          ?route.fulfill({json:{capabilities:{portrait:{enabled:true,remaining:0}}}})
          :route.abort(),{times:1});
        await page.goto('about:blank');await visit();await choose();
        assert.equal(await page.locator('[data-portrait-ai]').isDisabled(),true);
        assert.equal(await page.locator('[data-portrait-availability]').innerText(),exhausted?'今天的 AI 次数已用完。':'AI 卡通暂不可用。');
        assert.equal(await page.locator('[data-candidate-use]').isEnabled(),true,'local processing survives quota or capabilities failure');
      }
      assert.equal(modelCalls.length,before);
      records.push({case:'exhausted quota and failed capability read keep local processing available',result:'passed'});
    }
    records.push({width,locale,result:'passed'});console.log('Passed portrait flow:',width,locale);
    await context.close();
  }
  assert.deepEqual(errors,[]);
  const audit=await (await fetch(base+'/__workspace')).json();
  if(mockAI){
    assert.equal(audit.portraitCalls.length,12);
    assert.equal(audit.portraitAttempts.filter(row=>row.status==='done').length,8);
    assert.equal(audit.portraitAttempts.filter(row=>row.status==='failed').length,4);
    assert(audit.portraitCalls.every(call=>call.pathname==='/v1/images/edits'&&call.size==='1024x1024'&&call.inputType==='image/jpeg'));
  }else{assert.deepEqual(modelCalls,[]);assert.deepEqual(audit.portraitCalls,[]);assert.deepEqual(audit.portraitAttempts,[]);}
  records.push({mode:mockAI?'mock AI (canned existing image, no live model)':'AI disabled',providerCalls:audit.portraitCalls.length});
}finally{
  await browser?.close();
  if(fixture.exitCode===null){const exited=once(fixture,'exit');fixture.kill('SIGTERM');await exited;}
  await writeFile(out+'/results.json',JSON.stringify({records,errors,modelCalls},null,2));
}
