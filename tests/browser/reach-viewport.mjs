// Real browser media queries with the production reach module and a loopback-only response fixture.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const base='http://127.0.0.1:18974';
const modules=['site-reach.js','reach-contract.js','phone-viewport.js'];
try{
  for(const [width,height,touch,device] of [
    [720,900,false,'mobile'],[721,900,false,'desktop'],[760,900,false,'desktop'],
    [844,390,true,'mobile'],[844,390,false,'desktop'],[1024,540,true,'mobile'],
    [1025,540,true,'desktop'],[1024,541,true,'desktop'],[390,844,true,'mobile']
  ]){
    const page=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch});
    const events=[];
    let checks=0;
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/site.html')return route.fulfill({contentType:'text/html',body:`
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <script type="module">
          import {startReach,reach} from './site-reach.js';
          import {phoneViewport} from './phone-viewport.js';
          await startReach();
          window.uiPhone=phoneViewport();
          window.qualify=()=>reach('see',{id:'memory-only',featured:true,member:false});
        </script>`});
      if(modules.includes(url.pathname.slice(1)))return route.fulfill({
        contentType:'text/javascript',body:await readFile('public'+url.pathname,'utf8')});
      if(url.pathname==='/api/public/reach'){
        if(req.method()==='POST')events.push(req.postDataJSON());else checks++;
        return route.fulfill({json:{enabled:true,advanced:true}});
      }
      return route.abort();
    });
    try{
      await page.goto(base+'/site.html#/feed');
      await page.waitForFunction(()=>typeof window.qualify==='function');
      assert.equal(await page.evaluate(()=>window.uiPhone.matches),device==='mobile');
      const flush=async()=>{
        const receipt=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===base+'/api/public/reach',{timeout:3000});
        await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
        await receipt;
      };
      await flush();
      assert.equal(events[0].device,device);
      await page.setViewportSize({width:height,height:width});
      await page.evaluate(()=>window.qualify());
      await flush();
      // A later milestone may post after rotation but may not re-classify or re-open the visit.
      assert.equal(events.length,2);assert.equal(checks,1);
      assert.equal(events[0].stage,0);assert.equal(events[1].stage,1);
      assert.equal(events[1].device,device);assert.equal(events[0].visit,events[1].visit);
      assert(!JSON.stringify(events).includes('memory-only'));
      console.log('PASS',width+'x'+height,touch?'touch':'mouse',device,'→ rotate, same visit and initial cohort');
    }finally{await page.close();}
  }
}finally{await browser.close();}
