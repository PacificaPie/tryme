import {fileURLToPath} from 'node:url';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const {chromium}=await import(process.env.TRYME_PLAYWRIGHT_MODULE||'playwright');
import {mkdir,writeFile} from 'node:fs/promises';
const label=process.argv[2],port=process.argv[3],out=pathToFileURL(path.resolve(process.env.TRYME_PERF_OUTPUT||'output/frontend-loading',label)+'/');await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const rows=[];
for(const member of [false,true])for(const mobile of [false,true])for(let n=0;n<3;n++){
 const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile,extraHTTPHeaders:{'x-fixture-user':member?'member':'guest'}});
 await context.addInitScript(()=>{localStorage.setItem('tryme.opening.seen.v1','1');window.measure={shifts:0};new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)measure.shifts+=e.value;}).observe({type:'layout-shift',buffered:true});const observer=new MutationObserver(()=>{for(const [k,s]of Object.entries({useful:'.work-tile a,.feed-hero-play',hero:'.feed-hero-play',action:'[data-action="start-game"]',feedback:'.feed-home-loading,.feed-loading-caption',shell:'.feed-toolbar'}))if(!measure[k]&&[...document.querySelectorAll(s)].some(e=>e.getBoundingClientRect().height>0))measure[k]=performance.now();});observer.observe(document,{subtree:true,childList:true,attributes:true});});
 const page=await context.newPage(),cdp=await context.newCDPSession(page),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:mobile?150:40,downloadThroughput:(mobile?1.6:10)*1000000/8,uploadThroughput:1000000/8});
 for(const cache of ['cold','warm']){
  if(cache==='warm')await page.reload({waitUntil:'domcontentloaded'});else await page.goto('http://127.0.0.1:'+port+'/site.html#/feed',{waitUntil:'domcontentloaded'});await page.waitForSelector('.feed-hero-play',{timeout:60000});await page.waitForTimeout(350);
  const data=await page.evaluate(()=>({measure,resources:performance.getEntriesByType('resource').map(r=>({name:new URL(r.name).pathname+new URL(r.name).search,start:r.startTime,end:r.responseEnd,bytes:r.transferSize,decoded:r.decodedBodySize})),nav:performance.getEntriesByType('navigation')[0].toJSON()}));
  const row={member,mobile,network:mobile?'150ms/1.6Mbps':'40ms/10Mbps',cache,n,errors:[...errors],...data};rows.push(row);console.log(JSON.stringify({label,member,mobile,cache,n,...data.measure,requests:data.resources.filter(r=>r.name.includes('/discover?')).length}));
  if(n===0&&cache==='cold')await page.screenshot({path:fileURLToPath(new URL(`${member?'member':'guest'}-${mobile?'mobile':'desktop'}-ready.png`,out))});
 }
 await context.close();
}
await writeFile(new URL('metrics.json',out),JSON.stringify(rows,null,2));await browser.close();
