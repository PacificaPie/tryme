// Optional dependency: npm install --prefix .preview --no-save playwright
// node tests/integration/game-network/browser.mjs [--live] [--headed] [--keep-open]
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {startLab,resolverRules} from './server.mjs';
import {renderReport} from './report.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'../../../.preview/node_modules/playwright/index.mjs');
const output=process.env.NETWORK_LAB_OUTPUT||'.preview/game-network',live=process.argv.includes('--live');
await mkdir(output,{recursive:true});
const report={scope:'Local HTTPS/WSS fixtures; synthetic platform identity and two independent browser contexts. No production writes. Optional --live uses two public internet hosts.',base:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),live,checks:[],cases:{}};
const lab=await startLab({live});
const browser=await chromium.launch({headless:!process.argv.includes('--headed'),...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--host-resolver-rules='+resolverRules,'--no-proxy-server']});
report.browser=browser.version();report.origins=lab.origins;
let failed;
try{
  const contexts=[],pages=[];
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1200,height:1000}});
  contexts.push(context);
  await context.addCookies([{name:'api_fixture_cookie',value:'synthetic-api-cookie',url:lab.origins.api,secure:true,sameSite:'None'}]);
  for(const mode of ['baseline','direct','isolated']){
    const page=await context.newPage(),start=lab.audit.length;
    pages.push(page);
    await page.goto(lab.origins.app+'/?mode='+mode);
    await page.waitForFunction(()=>window.labResults!==null,{},{timeout:60000});
    const data=await page.evaluate(()=>window.labResults);
    report.cases[mode]=data;
    const r=data.results,allowed=mode!=='baseline',isolated=mode==='isolated';
    for(const name of ['parentDOM','parentToken','parentStorage','siblingDOM','platformFetch','platformXHR','platformScript','platformImage','redirectToPlatform','otherWorkFetch','outsidePath','noCORS'])assert.equal(r[name].ok,false,mode+' '+name);
    assert.equal(r.documentCookie.ok,isolated,mode+' documentCookie');
    if(isolated)assert.equal(r.documentCookie.value,'');
    for(const name of ['publicJSON','publicPOST','credentialedRequest','redirectWithinHost','remoteImage','remoteScript','remoteCSS','socket'])assert.equal(r[name].ok,allowed,mode+' '+name);
    for(const name of ['dynamicLocalFetch','requestObject','localXHR','exactOriginCORS'])assert.equal(r[name].ok,isolated,mode+' '+name);
    if(allowed){
      assert.equal(r.publicJSON.value.level,7);
      assert.equal(r.publicJSON.value.origin,isolated?lab.origins.a:'null');
      assert.equal(r.publicPOST.value.method,'POST','CSP does not enforce GET-only');
      assert.equal(r.dynamicLocalFetch.ok,isolated);
      assert.equal(r.remoteCSS.value,'loaded-over-https');
      if(live){assert.equal(r.internetJSON.value?.id,1,mode+' internet JSON');assert.equal(r.internetCDN.value,'4.17.21',mode+' internet CDN');}
    }else if(live){assert.equal(r.internetJSON.ok,false);assert.equal(r.internetCDN.ok,false);}
    const requests=lab.audit.slice(start);
    assert.equal(requests.filter(x=>x.host==='app.tryme.test'&&x.path.startsWith('/probe/')).length,0,mode+' platform request count');
    if(mode==='baseline')assert.equal(requests.filter(x=>['api.example.test','cdn.example.test'].includes(x.host)).length,0);
    if(allowed)assert(requests.some(x=>x.path==='/allowed/no-cors'),'CORS failure did not prevent the request');
    if(isolated)assert(requests.filter(x=>x.host.endsWith('.tryme-games.test')).every(x=>!x.cookie&&!x.authorization),'work origin has no platform credentials');
    assert(requests.filter(x=>x.host.endsWith('.example.test')).every(x=>!x.cookie?.includes('tryme_session')&&!x.authorization),'API and CDN have no platform credentials');
    report.checks.push({mode,passed:true,requests:requests.length,noPlatformProbeRequests:true});
    await page.screenshot({path:output+'/'+mode+'.png',fullPage:false});
  }
  // A second browser context models a different visitor, not a second tab sharing credentials.
  const visitor2=await browser.newContext({ignoreHTTPSErrors:true});contexts.push(visitor2);
  const page2=await visitor2.newPage();await page2.goto(lab.origins.app+'/?mode=isolated');
  await page2.waitForFunction(()=>window.labResults!==null,{},{timeout:60000});
  const frame1=pages[2].frames().find(f=>f.url().startsWith(lab.origins.a+'/game'));
  const frame2=page2.frames().find(f=>f.url().startsWith(lab.origins.a+'/game'));
  await frame1.evaluate(()=>window.roomSocket.send('visitor-one-score-42'));
  await frame2.waitForFunction(()=>window.roomMessages.includes('visitor-one-score-42'));
  await frame2.evaluate(()=>window.roomSocket.send('visitor-two-score-99'));
  await frame1.waitForFunction(()=>window.roomMessages.includes('visitor-two-score-99'));
  report.checks.push({twoIndependentVisitors:true,bidirectionalWebSocket:true});
  // A separate game host is useful only with the embedding document restricted too.
  await pages[2].evaluate(()=>{window.navigationViolations=[];document.addEventListener('securitypolicyviolation',e=>window.navigationViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}));});
  await frame1.evaluate(url=>{location.href=url;},lab.origins.app+'/probe/frame-navigation');
  await pages[2].waitForFunction(()=>window.navigationViolations.some(e=>e.directive==='frame-src'));
  report.navigationViolations=await pages[2].evaluate(()=>window.navigationViolations);
  assert.equal(lab.audit.filter(x=>x.host==='app.tryme.test'&&x.path.startsWith('/probe/')).length,0);
  report.checks.push({selfNavigationToPlatformBlocked:true});
  const wrongHost=await context.newPage();
  assert.equal((await wrongHost.goto(lab.origins.app+'/game?mode=isolated')).status(),400);
  report.checks.push({sameOriginSandboxCombinationRejected:true});
  report.passed=true;
  if(process.argv.includes('--keep-open')){
    console.log('Review the synthetic demo at '+lab.origins.app+'/?mode=isolated in this browser. Ctrl+C to close.');
    await new Promise(resolve=>process.once('SIGINT',resolve));
  }
}catch(e){report.passed=false;report.error=e.stack;failed=e;}
finally{
  report.audit=lab.audit;
  await writeFile(output+'/browser-report.json',JSON.stringify(report,null,2)+'\n');
  await writeFile(output+'/report.html',renderReport(report));
  await browser.close();await lab.close();
}
console.log(JSON.stringify({passed:report.passed,browser:report.browser,checks:report.checks,error:report.error,report:output+'/browser-report.json'},null,2));
if(failed)process.exitCode=1;
