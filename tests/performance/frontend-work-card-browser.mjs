import {pathToFileURL} from 'node:url';
import path from 'node:path';
const {chromium}=await import(process.env.TRYME_PLAYWRIGHT_MODULE||'playwright');
const out=pathToFileURL(path.resolve(process.env.TRYME_PERF_OUTPUT||'output/frontend-loading')+'/');
import {mkdir,writeFile} from 'node:fs/promises';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),rows=[];
for(const label of ['before','after'])for(const mobile of [false,true])for(const kind of ['work','card'])for(let n=0;n<2;n++){
 const base='http://127.0.0.1:'+(label==='before'?8311:8312),context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile,extraHTTPHeaders:{'x-fixture-user':kind==='work'?'member':'guest'}}),page=await context.newPage(),cdp=await context.newCDPSession(page);
 await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:mobile?150:40,downloadThroughput:(mobile?1.6:10)*1000000/8,uploadThroughput:125000});
 const url=base+(kind==='work'?'/site.html#/work/fixture-work-0':'/c/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 for(const cache of ['cold','warm']){
  if(cache==='cold')await page.goto(url,{waitUntil:'domcontentloaded'});else await page.reload({waitUntil:'domcontentloaded'});
  let visible,usable,playMs=null;
  if(kind==='work'){
   await page.waitForSelector('.work-summary h1');visible=await page.evaluate(()=>performance.now());
   await page.locator('[data-action="start-game"]').waitFor();usable=await page.evaluate(()=>performance.now());
   await page.locator('[data-action="start-game"]').click();const clicked=await page.evaluate(()=>performance.now());await page.waitForSelector('.game-shell[data-game-status="ready"]');playMs=await page.evaluate(()=>performance.now())-clicked;
  }else{
   await page.waitForSelector('.public-card-title');visible=await page.evaluate(()=>performance.now());
   await page.frameLocator('#public-gallery-frame').locator('#flip:not([disabled])').waitFor({timeout:45000});usable=await page.evaluate(()=>performance.now());
  }
  const row={label,mobile,kind,cache,n,...(kind==='card'?{metadataReady:visible}:{visible}),usable,playMs};rows.push(row);console.log(JSON.stringify(row));
 }
 await context.close();
}
await writeFile(new URL('work-card-metrics.json',out),JSON.stringify(rows,null,2));await browser.close();
