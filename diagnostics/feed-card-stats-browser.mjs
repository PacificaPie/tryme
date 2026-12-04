// Start FEED_CARD_PREVIEW_PORT=18866 node diagnostics/feed-card-stats-preview.mjs.
// Real local UI/router/SQLite and synthetic identities; no production traffic.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.FEED_CARD_PREVIEW_ORIGIN||'http://127.0.0.1:18866';
assert.equal(new URL(origin).hostname,'127.0.0.1');
const out=process.env.FEED_CARD_EVIDENCE||'docs/evidence/feed-card-stats-2026-12-03';await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),results=[],errors=[];
const report=(name,detail)=>{results.push({name,status:'passed',detail});console.log(name);};
async function context(options={}){
  const ctx=await browser.newContext({viewport:{width:1280,height:1000},...options});ctx.setDefaultTimeout(20000);
  // Observe the exact payload sent to the renderer and the actual face paint.
  // No data is replaced, and no instrumentation ships in the application.
  await ctx.addInitScript(()=>{window.qaPayloads=[];window.qaFaces=[];window.addEventListener('message',event=>{if(event.data?.type==='funtrack:gallery:init')qaPayloads.push(event.data.payload);});});
  await ctx.route('**/lit-city/portrait-face.js',async route=>{const response=await route.fetch();const body=(await response.text()).replace("const W=canvas.width,H=canvas.height,g=canvas.getContext('2d'),P=profile,r=rnd(11);","window.qaFaces.push({stats:profile.stats,width:canvas.width,height:canvas.height});const W=canvas.width,H=canvas.height,g=canvas.getContext('2d'),P=profile,r=rnd(11);");await route.fulfill({response,body});});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));return {ctx,page};
}
const city=p=>p.frames().find(f=>f.url().includes('/lit-city/'));
async function ready(p){const frame=p.locator('#gallery-frame,#public-gallery-frame');await frame.scrollIntoViewIfNeeded();await p.waitForFunction(()=>['rendered'].includes(document.querySelector('#gallery-frame,#public-gallery-frame')?.dataset.galleryHandshake));return city(p);}
async function drawn(p,stats){const f=await ready(p);await f.waitForFunction(s=>JSON.stringify(qaPayloads.at(-1)?.author.stats)===JSON.stringify(s),stats);await f.waitForFunction(s=>JSON.stringify(qaFaces.at(-1)?.stats.map(x=>Number(x[0])))===JSON.stringify([s.works,s.plays,s.favorites]),stats);return f;}
const screen=(p,name)=>p.screenshot({path:out+'/'+name+'.png',fullPage:true});
try{
  const {ctx:owner,page}=await context(),state=await(await page.request.get(origin+'/__qa/state')).json();
  const actor=await browser.newContext();await actor.request.get(origin+'/__qa/other');
  const api=async(context,path,body)=>{const response=await context.request.post(origin+path,{headers:{'X-Funtrack-CSRF':'1'},data:body});assert(response.ok(),await response.text());return response.json();};
  const play=async(context,work)=>{const session=await api(context,'/api/sessions',{workId:work.id,versionId:work.versionId});const event={id:crypto.randomUUID(),type:'play_start',seq:1};const send=()=>api(context,'/api/sessions/'+session.id+'/events',{token:session.token,events:[event]});await send();await send();};
  const favorite=(context,work,value)=>api(context,'/api/works/'+work.id+'/favorite',{favorite:value});
  const totals=async()=>(await(await page.request.get(origin+'/__qa/state')).json()).stats;
  await page.clock.install();await page.goto(origin+'/__qa/owner');await page.locator('.card-workspace-current').waitFor();
  await page.goto(origin+'/site.html#/feed?type=cards');await page.locator('.feed-grid [data-work-id]').first().waitFor();
  assert(!page.url().includes('type=cards'));assert.equal(await page.locator('[data-feed-type],.feed-card-tile').count(),0);
  assert.equal(await page.locator('.feed-grid [data-work-id]').count(),2);await screen(page,'after-feed-desktop');
  report('Feed legacy URL falls back to works without card entries');
  await page.goto(origin+'/site.html#/card/'+state.cardId);await drawn(page,state.stats);
  assert.equal(await page.locator('[data-card-feed-settings]').count(),0);
  await play(actor,state.works[0]);for(const work of state.works)await favorite(actor,work,true);
  const updated=await totals();assert.equal(updated.plays,state.stats.plays+1);assert.equal(updated.favorites,1);
  assert.deepEqual(await city(page).evaluate(()=>qaPayloads.at(-1).author.stats),state.stats);
  await page.getByRole('button',{name:'刷新数字',exact:true}).click();await drawn(page,updated);
  await screen(page,'after-owner-counts');report('Owner manual refresh updates the actual canvas; event retry counts once and two bookmarks count one person',updated);
  await play(owner,state.works[0]);await favorite(owner,state.works[0],true);assert.deepEqual(await totals(),updated);
  await favorite(actor,state.works[0],false);assert.deepEqual(await totals(),updated);
  await favorite(actor,state.works[1],false);const unbookmarked=await totals();assert.equal(unbookmarked.favorites,0);
  // Exercise the real 60-second timer without a minute of wall-clock sleep.
  await page.clock.fastForward(60000);await drawn(page,unbookmarked);await page.clock.resume();
  report('Visible-page automatic refresh reflects removal of the last bookmark; self interactions are excluded',unbookmarked);
  const publicPage=await context();await publicPage.page.goto(origin+'/c/'+state.cardId);await drawn(publicPage.page,unbookmarked);
  await play(actor,state.works[1]);await favorite(actor,state.works[0],true);const latest=await totals();
  const f=city(publicPage.page);await f.locator('#flip').click();await f.waitForFunction(()=>document.querySelector('canvas').dataset.face==='front');
  // The default portrait is the physical back; flipping enters the works/front.
  const faceBefore=await f.locator('canvas').getAttribute('data-face');
  await publicPage.page.getByRole('button',{name:'刷新数字',exact:true}).click();await drawn(publicPage.page,latest);
  assert.equal(await city(publicPage.page).locator('canvas').getAttribute('data-face'),faceBefore);
  await city(publicPage.page).locator('#flip').click();await screen(publicPage.page,'after-public-counts');
  report('Public card refresh uses current counts and retains the selected face',latest);
  await publicPage.page.reload();await drawn(publicPage.page,latest);report('Reopening public card reads the same current counts');
  await page.goto(origin+'/site.html#/cards/me?editCard='+state.cardId);
  await page.getByRole('button',{name:'从这张名片继续制作',exact:true}).click();await page.getByRole('button',{name:'下一步 →',exact:true}).click();await page.locator('[data-face-canvas]').waitFor();
  await page.waitForFunction(s=>JSON.stringify(qaFaces.at(-1)?.stats.map(x=>Number(x[0])))===JSON.stringify([s.works,s.plays,s.favorites]),latest);
  await play(actor,state.works[0]);const previewStats=await totals();
  await page.getByRole('button',{name:'刷新数字',exact:true}).click();await page.waitForFunction(s=>JSON.stringify(qaFaces.at(-1)?.stats.map(x=>Number(x[0])))===JSON.stringify([s.works,s.plays,s.favorites]),previewStats);
  await page.getByRole('button',{name:'生成预览 →',exact:true}).click();await drawn(page,previewStats);
  await play(actor,state.works[1]);const previewLater=await totals();await page.getByRole('button',{name:'刷新数字',exact:true}).click();await drawn(page,previewLater);
  await screen(page,'after-preview-counts');report('Maker face and unsaved preview both update actual render input',previewLater);
  await page.getByRole('button',{name:'保存为新名片',exact:true}).click();await page.locator('.saved-label').waitFor();await drawn(page,previewLater);
  report('Refreshed preview still saves successfully with pinned works');
  // Export fetches anew even if the page is showing earlier counts.
  await play(actor,state.works[0]);const exportStats=await totals();
  await publicPage.page.getByRole('button',{name:'分享名片',exact:true}).click();await publicPage.page.getByRole('button',{name:'生成分享图',exact:true}).click();
  await publicPage.page.locator('.share-poster-preview:not([hidden]) img').waitFor();
  const painted=await publicPage.page.evaluate(()=>qaFaces.at(-1));assert.deepEqual(painted.stats.map(x=>Number(x[0])),[exportStats.works,exportStats.plays,exportStats.favorites]);
  const downloadPromise=publicPage.page.waitForEvent('download');await publicPage.page.getByRole('link',{name:'保存图片',exact:true}).click();const download=await downloadPromise;await download.saveAs(out+'/export-current-counts.png');
  report('Export fetches current counts at generation and paints them in the downloadable PNG',{stats:exportStats,faceCanvas:painted});
  const mobile=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await mobile.page.goto(origin+'/site.html#/feed?type=cards');await mobile.page.locator('.feed-grid [data-work-id]').first().waitFor();
  assert.equal(await mobile.page.locator('[data-feed-type],.feed-card-tile').count(),0);assert(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await screen(mobile.page,'after-feed-mobile');
  await mobile.page.goto(origin+'/c/'+state.cardId);await drawn(mobile.page,exportStats);assert(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await screen(mobile.page,'after-public-mobile');
  await mobile.page.getByRole('button',{name:'刷新数字',exact:true}).click();await mobile.page.getByText('数字已更新。',{exact:true}).waitFor();report('390px mobile viewport: Feed and public refresh remain usable without overflow');
  assert.deepEqual(errors,[]);report('No uncaught browser errors');
}finally{await writeFile(out+'/browser-results.json',JSON.stringify({origin,environment:'Local fixture; real UI/router/SQL, synthetic users, Chrome desktop and mobile emulation; no production traffic',results,errors},null,2));await browser.close();}
