// Requires the loopback backend-loading.mjs --serve --latency fixture.
// Uses an existing Playwright installation, never a live login or cloud service.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({headless:true,...process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}});
const base='http://127.0.0.1:'+(process.env.PORT||8793),results=[];
try{
  for(const [device,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
    for(const [network,config] of Object.entries({normal:{latency:40,mbps:10},weak:{latency:150,mbps:1.6}})){
      const context=await browser.newContext({viewport,isMobile:device==='mobile',hasTouch:device==='mobile'}),page=await context.newPage();
      await page.goto(base);const routes=await page.evaluate(async()=>await (await fetch('/fixture-routes')).json());
      const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:config.latency,downloadThroughput:config.mbps*1e6/8,uploadThroughput:config.mbps*1e6/8});
      for(const [route,path] of Object.entries(routes)){
        await cdp.send('Network.clearBrowserCache');
        for(let sample=1;sample<=5;sample++){
          const measurement=await page.evaluate(async path=>{
            const start=performance.now(),response=await fetch(path),headers=performance.now(),body=await response.text(),end=performance.now();
            return {status:response.status,totalMs:end-start,ttfbMs:headers-start,bodyMs:end-headers,serverTiming:response.headers.get('server-timing'),cache:response.headers.get('cache-control'),bytes:new TextEncoder().encode(body).length};
          },path);
          assert.equal(measurement.status,200,route);
          assert.equal(measurement.cache,'no-store');
          results.push({device,viewport,network,...config,route,sample,cacheState:sample===1?'cleared-browser-cache':'repeated-request-no-store',...measurement});
        }
      }
      await context.close();
    }
  }
  console.log(JSON.stringify({browser:await browser.version(),samplesPerCombination:5,environment:'Real local headless Chrome, CDP network emulation; synthetic Clerk/D1/R2; API transport only, no application UI or physical device',results},null,2));
}finally{await browser.close();}
