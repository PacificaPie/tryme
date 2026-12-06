import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {startOpeningFixture} from '../fixtures/opening-browser-server.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=path.resolve(process.env.OPENING_EVIDENCE||'.preview/opening-acceptance');await mkdir(out,{recursive:true});
const fixture=await startOpeningFixture(),browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const report={scope:'Actual opening in loopback shell; fixture auth; desktop/mobile Chrome emulation, not real-device acceptance',browser:browser.version(),checks:[]};
async function pageFor({mobile=false,reducedMotion='no-preference'}={}){
 const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},deviceScaleFactor:mobile?3:1,isMobile:mobile,hasTouch:mobile,reducedMotion});
 const page=await context.newPage();page.setDefaultTimeout(15000);return page;
}
const film=page=>page.frames().find(f=>f.url().includes('/opening/index.html'));
const released=async page=>{await page.waitForFunction(()=>!document.querySelector('#site-opening')&&!document.documentElement.classList.contains('opening-pending'));assert.equal(await page.locator('#site-shell').evaluate(el=>el.inert),false);await page.locator('#feed-action').click();};
try{
 for(const mobile of [false,true]){
  const page=await pageFor({mobile}),requests=[],errors=[];page.on('request',r=>requests.push(r.url()));page.on('pageerror',e=>errors.push(e.message));
  await page.goto(fixture.origin+'/?authDelay=700');await page.locator('#opening-guard button').waitFor();
  await page.screenshot({path:path.join(out,`${mobile?'mobile':'desktop'}-loading.png`)});
  await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow.OpeningSequence?.elapsed>0);
  const f=film(page),start=Date.now();
  const initial=await f.evaluate(()=>({settings:OpeningSequence.settings,duration:OpeningSequence.duration,elapsed:OpeningSequence.elapsed,fonts:document.fonts.status,portrait:LC.PROFILE.name}));
  assert.equal(initial.settings.preset,'original');assert.equal(initial.fonts,'loaded');assert.equal(initial.portrait,'阿成');
  await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow.OpeningSequence?.completed,{},{timeout:32000});
  const wall=(Date.now()-start)/1000+initial.elapsed;assert.ok(Math.abs(wall-initial.duration)<.5,JSON.stringify({wall,initial}));
  const actions=page.locator('.opening-actions');await actions.waitFor();assert.equal(await page.locator('.opening-skip').count(),0);await page.waitForTimeout(600);
  await page.screenshot({path:path.join(out,`${mobile?'mobile':'desktop'}-back.png`)});
  await page.getByRole('button',{name:'翻到正面',exact:true}).click();await page.getByRole('button',{name:'翻到背面',exact:true}).waitFor();
  await page.screenshot({path:path.join(out,`${mobile?'mobile':'desktop'}-front.png`)});
  await page.getByRole('button',{name:'探索作品',exact:false}).click();await released(page);
  await page.reload();await page.waitForTimeout(200);assert.equal(await page.locator('iframe').count(),0);
  assert.equal(requests.some(url=>!url.startsWith(fixture.origin)),false);assert.deepEqual(errors,[]);
  report.checks.push({scenario:'full-film',mobile,wall,duration:initial.duration,preset:'original',flipAndExplore:true,externalRequests:0,errors});await page.context().close();
 }
 for(const action of ['button','Escape']){
  const page=await pageFor(),frames=[];page.on('request',r=>{if(r.url().includes('/opening/index.html'))frames.push(r.url());});
  await page.goto(fixture.origin+'/?authDelay=1000');if(action==='button')await page.locator('#opening-guard button').click();else await page.keyboard.press('Escape');
  await released(page);await page.waitForTimeout(1100);assert.equal(frames.length,0);report.checks.push({scenario:'skip-before-auth',action,iframeRequests:0});await page.context().close();
 }
 for(const action of ['button','keyboard','reduce','route']){
  const page=await pageFor();await page.route('**/opening/main.js',async route=>{await new Promise(r=>setTimeout(r,1200));try{await route.continue();}catch{}});
  await page.goto(fixture.origin+'/');await page.locator('.opening-boot p').waitFor();
  if(action==='button')await page.locator('#site-opening [data-opening-skip]').click();
  if(action==='keyboard'){await page.keyboard.press('Tab');assert.equal(await page.locator('.opening-skip').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Enter');}
  if(action==='reduce')await page.emulateMedia({reducedMotion:'reduce'});
  if(action==='route')await page.evaluate(()=>location.hash='/work/test');
  await released(page);await page.waitForTimeout(1400);assert.equal(await page.locator('iframe').count(),0);report.checks.push({scenario:'cancel-during-load',action,noLateRevival:true});await page.context().close();
 }
 for(const scenario of ['reduced','signedin','deep-link','webgl-failure','missing-assets','watchdog']){
  const page=await pageFor({reducedMotion:scenario==='reduced'?'reduce':'no-preference'});
  if(scenario==='webgl-failure')await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type.includes('webgl')?null:original.call(this,type,...args);};});
  if(scenario==='missing-assets')await page.route(/\.(woff2|jpg)$/,route=>route.abort());
  if(scenario==='watchdog')await page.route('**/opening/index.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Never ready fixture</title>'}));
  await page.goto(fixture.origin+(scenario==='signedin'?'/?signedin':scenario==='deep-link'?'/#/work/test':'/'));
  if(scenario==='missing-assets'){
   await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow.OpeningSequence?.elapsed>0);await page.keyboard.press('Escape');
  }
  await released(page);report.checks.push({scenario,siteUsable:true});await page.context().close();
 }
}finally{await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));await browser.close();await fixture.close();}
console.log(JSON.stringify(report,null,2));
