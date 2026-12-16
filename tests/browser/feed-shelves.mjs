// Local acceptance with the real frontend/router and synthetic Feed data.
// No production writes, cloud capture, model calls or real authentication.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=resolve(process.env.FEED_SHELVES_EVIDENCE||'.preview/feed-shelves');
await mkdir(out,{recursive:true});
const fixture=spawn(process.execPath,['diagnostics/mixed-feed-preview.mjs'],{env:{...process.env,MIXED_FEED_PREVIEW_PORT:'0'},stdio:['ignore','pipe','pipe']});
let browser;
const records=[];
try{
  const base=await new Promise((resolve,reject)=>{
    let log='';const timeout=setTimeout(()=>reject(Error(log)),15000);
    fixture.on('error',reject);fixture.on('exit',code=>{clearTimeout(timeout);reject(Error(`Fixture exited ${code}: ${log}`));});
    fixture.stderr.on('data',chunk=>{log+=chunk;});
    fixture.stdout.on('data',chunk=>{log+=chunk;const match=/Guest: (http:\/\/127\.0\.0\.1:\d+)/.exec(log);if(match){clearTimeout(timeout);resolve(match[1]);}});
  });
  browser=await chromium.launch({channel:'chrome',headless:true});
  const waitFor=async(predicate,message)=>{
    for(let attempt=0;attempt<150;attempt++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,100));}
    assert.fail(message);
  };
  for(const [width,locale,guest] of [[1440,'zh-CN',false],[390,'zh-CN',false],[320,'en',false],[1440,'en',true],[390,'en',true],[320,'zh-CN',true]]){
    const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
    await context.addInitScript(locale=>localStorage.setItem('funtrack.locale',locale),locale);
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    const page=await context.newPage(),errors=[],observations=[],responses=[];
    page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/feed/impressions')observations.push(...request.postDataJSON().impressions);});
    page.on('response',response=>{if(new URL(response.url()).pathname==='/api/feed/impressions')responses.push(response.status());});
    await page.goto(base+'/__qa/'+(guest?'guest':'owner'));
    await page.goto(base+'/site.html#/feed');
    await page.locator('.feed-shelves .work-tile').first().waitFor();
    await page.waitForFunction(()=>document.querySelector('#discovery-results')?.getAttribute('aria-busy')==='false');
    const cards=await page.locator('.feed-shelves .work-tile,.feed-shelves .feed-hero-slide').evaluateAll(tiles=>tiles.map(tile=>({id:tile.dataset.workId,href:tile.querySelector('.work-entry,.feed-hero-play').getAttribute('href')})));
    assert.equal(cards.length,13,"Five slides, then four 网站灵感 and four 游戏");assert(cards.every(card=>card.id&&card.href.includes(card.id)));
    assert.equal(await page.locator('video[data-preview-src],.preview-toggle,[data-auto-preview]').count(),0);
    const first=page.locator('.feed-shelf-row .work-entry').first(),action=first.locator('.cover-action');
    if(width<500){assert.equal(await action.evaluate(node=>getComputedStyle(node).display),'none');}
    else{
      await page.mouse.move(0,0);assert.equal(await action.evaluate(node=>getComputedStyle(node).opacity),'0');
      await first.hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('.feed-shelf-row .cover-action')).opacity==='1');
      await page.mouse.move(0,0);await page.keyboard.press('Tab');await first.focus();
      assert.equal(await action.evaluate(node=>getComputedStyle(node).opacity),'1','Keyboard focus exposes the play affordance');
      await first.evaluate(node=>node.blur());
    }
    if(!guest){
      await waitFor(()=>observations.some(item=>item.sort==='likes'),'Popular cards did not submit an impression');
      const popular=await page.locator('.feed-hero-slide').evaluateAll(slides=>slides.map(slide=>slide.dataset.workId));
      assert(observations.filter(item=>item.sort==='likes').every(item=>popular.includes(item.workId)));
      const rowIds=await page.locator('.feed-shelf-row .work-tile').evaluateAll(tiles=>tiles.map(tile=>tile.dataset.workId));
      const target=rowIds.find(id=>!observations.some(item=>item.workId===id));assert(target);
      await page.locator(`.feed-shelf-row [data-work-id="${target}"]`).first().scrollIntoViewIfNeeded();
      await waitFor(()=>observations.some(item=>item.workId===target&&item.sort==='recommended'),'Category cards did not submit an impression');
    }else{
      await page.waitForTimeout(1200);assert.equal(observations.length,0,'Guests do not submit impressions');
    }
    // The front page has no category tabs: 看全部 opens them, and ← 发现 comes back.
    assert.equal(await page.locator('[data-filter]:visible').count(),0);
    await page.locator('.feed-shelf-title[data-shelf-category=game]').click();
    await page.waitForFunction(()=>document.querySelector('.feed-shelves')?.hidden===true&&location.hash.includes('view=all'));
    await page.locator('[data-feed-home]').click();
    await page.waitForFunction(()=>document.querySelector('.feed-shelves')?.hidden===false);
    await page.locator('.feed-hero-slide').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    for(const id of new Set(observations.map(item=>item.workId)))assert.equal(new Set(observations.filter(item=>item.workId===id).map(item=>item.eventId)).size,1,'Repeated cards keep one observation ID');
    assert(responses.every(status=>status===200));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:`${out}/${width}-${locale}-${guest?'guest':'member'}.png`,fullPage:true});
    if(!guest){await page.locator('.feed-hero-play').first().click();await page.locator('.work-page').waitFor();}
    assert.deepEqual(errors,[]);
    records.push({width,locale,guest,cards:cards.length,impressions:observations.length,touchOverlayHidden:width<500,videoEntries:0,result:'passed'});
    console.log('Passed Feed shelves:',width,locale,guest?'guest':'member');await context.close();
  }
}finally{
  await browser?.close();
  if(fixture.exitCode===null){const closed=once(fixture,'exit');fixture.kill('SIGTERM');await closed;}
  await writeFile(out+'/results.json',JSON.stringify(records,null,2));
}
