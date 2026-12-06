// Local diagnostic, never served in production. Uses real opening assets and
// controller, a fixture shell/guest decision, Chrome's cache and CDP throttling.
// PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node diagnostics/opening-startup.mjs [public-root] [output-dir]
import {startOpeningFixture} from '../tests/fixtures/opening-browser-server.mjs';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(process.argv[2]||'public'),out=path.resolve(process.argv[3]||'.preview/opening-startup');
await mkdir(out,{recursive:true});
function instrument(source){
 const insert=(from,to)=>{if(!source.includes(from))throw Error('Instrumentation anchor missing: '+from);source=source.replace(from,to);};
 insert("'use strict';","'use strict';\nfunction stamp(n){performance.mark('opening:'+n);}\nstamp('main');");
 insert('function boot(imgs,portrait){',"function boot(imgs,portrait){stamp('boot');");
 insert('var T=THREE,cam=core.camera;',"stamp('core');var T=THREE,cam=core.camera;");
 insert('var hall=SP.createHall',"stamp('lives');var hall=SP.createHall");
 insert('var TT=world.TT;',"stamp('world');var TT=world.TT;");
 insert('(function warm(){',"stamp('compile-start');(function warm(){");
 insert('function warmAll(){',"function warmAll(){stamp('warmAll-start');");
 insert('function calibrate(apply){',"function calibrate(apply){stamp('calibrate-start');");
 insert('warmAll();calibrate();prep();',"stamp('compile-end');warmAll();stamp('warmAll-end');calibrate();stamp('calibrate-end');stamp('prep-start');prep();stamp('prep-end');");
 insert("if(settled&&!seq.ready){seq.ready=true;", "if(settled&&!seq.ready){stamp('ready');seq.ready=true;");
 insert('function go(){if(!started){started=true;',"stamp('resources-start');function go(){if(!started){started=true;stamp('resources-end');");
 insert('function one(){',"function one(){stamp('resource-group');");
 return source;
}
const fixture=await startOpeningFixture({root,gzip:process.env.OPENING_GZIP==='1',transform:(name,body)=>name==='/opening/main.js'?Buffer.from(instrument(body.toString())):body});
const origin=fixture.origin;
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const results=[];
try{
 for(const mobile of [false,true])for(const network of (process.env.NETWORKS||'normal,weak').split(','))for(let run=1;run<=Number(process.env.RUNS||3);run++){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},deviceScaleFactor:mobile?3:1,isMobile:mobile,hasTouch:mobile});
  await context.addInitScript(()=>{
   window.startupProbe={events:[]};const absolute=()=>performance.timeOrigin+performance.now();
   new MutationObserver(()=>{if(document.querySelector('#site-opening')&&!startupProbe.overlay)startupProbe.overlay=absolute();}).observe(document,{childList:true,subtree:true});
   addEventListener('message',e=>{if(e.data?.channel==='tryme-opening'&&e.data.type!=='progress')startupProbe.events.push({type:e.data.type,at:absolute()});});
   if(window===top&&location.origin!=='null'){localStorage.removeItem('tryme.opening.seen.v1');sessionStorage.removeItem('tryme.opening.seen.v1');}
  });
  const page=await context.newPage(),cdp=await context.newCDPSession(page);
  await cdp.send('Network.enable');await cdp.send('Network.clearBrowserCache');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:network==='weak'?150:40,downloadThroughput:(network==='weak'?1.6:10)*1e6/8,uploadThroughput:750000});
  for(const cache of ['cold','warm']){
   const requests=[];const response=r=>requests.push({url:r.url(),status:r.status(),type:r.request().resourceType()});page.on('response',response);
   const errors=[];const error=e=>errors.push(e.message);page.on('pageerror',error);
   await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:30000});
   let outcome='started';try{await page.waitForFunction(()=>{const s=document.querySelector('iframe')?.contentWindow?.OpeningSequence;return s&&!s.paused&&s.elapsed>0;},{},{timeout:20000});}catch{outcome='timeout';}
   const topData=await page.evaluate(()=>({origin:performance.timeOrigin,paint:performance.getEntriesByType('paint').map(x=>x.toJSON()),resources:performance.getEntriesByType('resource').map(x=>x.toJSON()),probe:startupProbe}));
   const frame=page.frames().find(f=>f.url().includes('/opening/index.html'));
   const film=frame?await frame.evaluate(()=>({origin:performance.timeOrigin,marks:performance.getEntriesByType('mark').map(x=>x.toJSON()),resources:performance.getEntriesByType('resource').map(x=>x.toJSON()),elapsed:OpeningSequence.elapsed,settings:OpeningSequence.settings,bench:FV.Q.bench})):null;
   const record={mobile,network,run,cache,outcome,errors,requests,top:topData,film};
   if(film){const marks=Object.fromEntries(film.marks.map(x=>[x.name.replace('opening:',''),x.startTime]));const fcp=topData.paint.find(x=>x.name==='first-contentful-paint')?.startTime;
    const absoluteReady=film.origin+marks.ready;record.ms={logoToReady:absoluteReady-topData.origin-fcp,logoToStart:0};
    // Start is the first moving frame's clock offset, read in the film itself.
    record.ms.logoToStart=await frame.evaluate(({origin,fcp})=>performance.timeOrigin+performance.now()-OpeningSequence.elapsed*1000-origin-fcp,{origin:topData.origin,fcp});
    record.ms.shellToOverlay=topData.probe.overlay-topData.origin;record.ms.frameToMain=marks.main;record.ms.resources=marks['resources-end']-marks['resources-start'];record.ms.construct=marks['compile-start']-marks.boot;record.ms.compile=marks['compile-end']-marks['compile-start'];record.ms.warmAll=marks['warmAll-end']-marks['warmAll-start'];record.ms.calibrate=marks['calibrate-end']-marks['calibrate-start'];record.ms.prep=marks['prep-end']-marks['prep-start'];record.ms.settle=marks.ready-marks['prep-end'];
   }
   results.push(record);console.log(JSON.stringify({mobile,network,run,cache,outcome,ms:record.ms}));
   if(run===1)await page.screenshot({path:path.join(out,`${mobile?'mobile':'desktop'}-${network}-${cache}.png`)});
   await writeFile(path.join(out,'results.json'),JSON.stringify({browser:browser.version(),gzip:process.env.OPENING_GZIP==='1',scope:'Loopback fixture shell + production opening; CDP network; mobile emulation, not a physical phone',results},null,2));
   // Fully warm cache, including assets that arrive after the 3-second fallback.
   await page.waitForLoadState('networkidle',{timeout:30000}).catch(()=>{});
   page.off('pageerror',error);page.off('response',response);await page.goto('about:blank');
  }
  await context.close();
 }
}finally{await browser.close();await fixture.close();}
