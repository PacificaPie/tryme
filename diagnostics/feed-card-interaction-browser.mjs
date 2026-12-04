// Actual button → game readiness → play_start/favorite → card refresh, on the loopback fixture only.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.FEED_CARD_PREVIEW_ORIGIN||'http://127.0.0.1:18866';assert.equal(new URL(origin).hostname,'127.0.0.1');
const browser=await chromium.launch({channel:'chrome',headless:true});const ctx=await browser.newContext(),page=await ctx.newPage();page.setDefaultTimeout(10000);
const responses=[];page.on('response',async r=>{if(r.url().includes('/events'))responses.push({status:r.status(),body:await r.text()});});await ctx.addInitScript(()=>{window.qaGameMessages=[];window.qaInputs=[];for(const type of ['pointerdown','keydown','click'])document.addEventListener(type,e=>qaInputs.push({type:e.type,trusted:e.isTrusted}),true);window.addEventListener('message',e=>{if(e.data?.channel==='funtrack-game')qaGameMessages.push({type:e.data.type,origin:e.origin});});});
const state=await(await ctx.request.get(origin+'/__qa/state')).json(),work=state.works[0];
try{
 await page.goto(origin+'/__qa/other');await page.locator('.feed-grid [data-work-id]').first().waitFor();await page.goto(origin+'/site.html#/work/'+work.id);
 await page.locator('[data-action="start-game"]').first().click();await page.locator('.game-shell[data-game-status="ready"]').waitFor();const started=page.waitForResponse(r=>r.url().includes('/events')&&r.request().postData()?.includes('play_start')&&r.ok());await page.frameLocator('#game-frame').getByRole('button',{name:'Fixture 0'}).click();await page.frameLocator('#game-frame').getByRole('button',{name:'Fixture 0'}).press('Space');await started;
 const afterPlay=await(await ctx.request.get(origin+'/__qa/state')).json();assert.equal(afterPlay.stats.plays,state.stats.plays+1);
 const favorite=page.locator('[data-favorite="'+work.id+'"]');await favorite.waitFor();
 if(await favorite.getAttribute('aria-pressed')==='true'){
   const removed=page.waitForResponse(r=>r.url().endsWith('/favorite')&&r.ok());await favorite.click();await removed;await page.waitForFunction(id=>document.querySelector('[data-favorite="'+id+'"]').getAttribute('aria-pressed')==='false',work.id);
 }
 const saved=page.waitForResponse(r=>r.url().endsWith('/favorite')&&r.ok());await favorite.click();await saved;
 const afterFavorite=await(await ctx.request.get(origin+'/__qa/state')).json();assert.equal(afterFavorite.stats.favorites,1);
 const pub=await ctx.newPage();await pub.goto(origin+'/c/'+state.cardId);await pub.locator('[data-card-stats-summary]').waitFor();
 assert.match(await pub.locator('[data-card-stats-summary]').innerText(),new RegExp(afterFavorite.stats.plays+' 次试玩'));
 await writeFile('docs/evidence/feed-card-stats-2026-12-03/interaction-results.json',JSON.stringify({environment:'Local Chrome + actual app buttons/game readiness/router/SQLite; synthetic visitor',before:state.stats,afterPlay:afterPlay.stats,afterFavorite:afterFavorite.stats,status:'passed',trustedInputs:await page.frames()[1].evaluate(()=>qaInputs),bridgeMessages:await page.evaluate(()=>qaGameMessages)},null,2));console.log('Actual visitor UI play and favorite verified',afterFavorite.stats,await page.frames()[1].evaluate(()=>qaInputs));
}catch(error){console.log('UI failure:',await page.locator('body').innerText());console.log('frames',page.frames().map(f=>f.url()));console.log('events',responses,await page.evaluate(()=>qaGameMessages));console.log('inputs',await page.frames()[1].evaluate(()=>qaInputs));throw error;}finally{await browser.close();}
