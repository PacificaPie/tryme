// Local only. Synthetic identity, provider, SQLite and object storage. No deployment or external requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {once} from 'node:events';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const port=18743,origin='http://127.0.0.1:'+port,out='.preview/game-launch';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const server=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{env:{...process.env,
  CREATOR_WORKSPACE_PORT:String(port),GAME_LAUNCH_FIXTURE:'1',GITHUB_README_MOCK_AI:'1'},stdio:['ignore','pipe','inherit']});
const errors=[],reports=[];
const page=await browser.newPage({viewport:{width:1370,height:890},locale:'zh-CN',reducedMotion:'reduce'});
page.setDefaultTimeout(8000);
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
page.on('request',req=>{
  if(req.url().endsWith('/api/public/reach')&&req.method()==='POST'){
    assert(!req.headers().referer);
    reports.push(req.postDataJSON());
  }
});
const get=async path=>(await fetch(origin+path)).json();
const at=path=>page.goto(origin+'/site.html?utm_source=chatgpt.com#/'+path);
const el=selector=>page.locator(selector).first();
try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('fixture failed');})]);
  await at('publish?category=game');
  await el('#game-file').setInputFiles({name:'star.html',mimeType:'text/html',buffer:Buffer.from(
    '<!doctype html><title>Star Link</title><body><button>Drag between stars, matching all pairs to draw a constellation and finish the puzzle.</button></body>')});
  const choice=el('#main-gameplay');
  await choice.waitFor();
  await page.waitForFunction(()=>document.querySelector('#main-gameplay')?.value==='puzzle');
  assert.equal((await get('/__workspace')).describeCalls.length,1);
  assert.equal(await el('#publish-category').getAttribute('type'),'hidden');
  assert.equal(await el('#publish-category').inputValue(),'game');
  assert.equal(await page.locator('select option[value=website]').count(),0);
  assert(!/网站灵感|已有网站|作品类型/.test(await page.locator('body').innerText()));
  await choice.selectOption('action');
  await el('#publish-name').fill('连星测试');
  await el('#publish-upload-status .upload-ready').waitFor({state:'attached'});
  await page.screenshot({path:out+'/publish.png'});
  const posted=page.waitForResponse(r=>r.url()===origin+'/api/works'&&r.request().method()==='POST');
  await el('#publish-form [type=submit]').click();
  const result=await (await posted).json();
  assert.equal(result.work?.gameplay,'action',JSON.stringify(result.error));
  const id=result.work.id;
  await at('studio/works/'+id+'/edit');
  await choice.waitFor();
  assert.equal(await choice.inputValue(),'action');
  await choice.selectOption('party');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/discovery')&&r.request().method()==='PATCH'&&r.ok()),el('#work-edit-submit').click()]);
  assert.equal((await get('/api/works/'+id)).work.gameplay,'party');
  console.log('one mock suggestion → manual override → publish → owner edit passed');
  await at('feed?category=website&view=all');
  const tile=el('.pc-tile .pc-cover');await tile.waitFor();
  assert.equal(await page.locator('[data-filter],.pc-websites').count(),0);
  assert(!page.url().includes('website'));
  await tile.scrollIntoViewIfNeeded();await page.waitForTimeout(1800);
  await page.screenshot({path:out+'/feed.png'});
  await tile.click();
  const game=page.frameLocator('#game-frame').locator('button').first();
  await game.waitFor();
  await el('[data-game-status=ready]').waitFor();
  await game.click();await page.waitForTimeout(600);await game.click();await page.waitForTimeout(4800);await game.click();
  await page.waitForTimeout(700);
  console.log('reach levels',reports.map(r=>[r.stage,r.direct]));
  assert(reports.some(r=>r.channel==='ai'&&r.stage===5));
  assert(!JSON.stringify(reports).includes(id));
  const other=(await get('/__workspace')).works.find(workId=>!page.url().includes(workId));
  const oldButton=await game.innerText();
  await page.evaluate(workId=>{location.hash='#/work/'+workId+'?play=1';},other);
  await page.frameLocator('#game-frame').locator('button').filter({hasNotText:oldButton}).first().waitFor();
  await el('[data-game-status=ready]').waitFor();
  const second=page.waitForResponse(r=>r.url()===origin+'/api/public/reach'&&r.request().method()==='POST'&&
    r.request().postDataJSON().second===1&&r.ok());
  await game.click();await second;
  const report=await get('/api/operations/reach');
  assert.equal(report.totals.second,1);
  assert.equal(report.totals.engaged,1);
  await page.goto(origin+'/operations.html#reach');
  await el('.reach-cards').waitFor();
  await page.screenshot({path:out+'/operations.png',fullPage:true});
  const ga=el('#ga4-import input');
  const gaOutput=el('[data-ga4-output]');
  assert.match(await gaOutput.innerText(),/未导入/);
  await ga.setInputFiles('tests/fixtures/ga4-aggregate.example.json');
  await el('#ga4-import table').waitFor();
  assert.match(await gaOutput.innerText(),/合成样例/);
  assert.deepEqual(await page.locator('#ga4-import strong').allTextContents(),['120','327']);
  await page.screenshot({path:out+'/operations-ga4.png',fullPage:true});
  await el('[data-clear-ga4]').click();
  assert.match(await gaOutput.innerText(),/未导入/);
  await ga.setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.alloc(16385)});
  await page.getByText(/无法读取。请用配套脚本/).waitFor();
  console.log('browser-only GA4 preview, clear, oversized input rejection passed');
  console.log('visible tile → detail → sandbox ready → first and sustained input → admin totals passed',report.totals);
  await page.setViewportSize({width:390,height:844});
  await at('studio/works/'+id+'/edit');
  await choice.waitFor();assert.equal(await choice.inputValue(),'party');
  await choice.selectOption('');
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/discovery')&&r.request().method()==='PATCH'&&r.ok()),el('#work-edit-submit').click()]);
  assert.equal((await get('/api/works/'+id)).work.gameplay,undefined);
  console.log('mobile-width clear passed');
  await page.context().addCookies([{name:'workspace-account',value:'guest',url:origin}]);
  for(const path of ['publish','studio/works']){
    await page.goto(origin+'/site.html?guest=1#/'+path);
    await el('.sign-in-state .sign-in-action a').waitFor();
    assert.equal(await el('#sign-in-title').innerText(),'登录 TryMe');
    assert(!await page.locator('.error-state').count());
  }
  console.log('signed-out publishing and studio routes show the login action');
  const oldReports=reports.length;
  await page.goto(origin+'/site.html?utm_source=xhs#/feed');
  const guestTile=el('[data-work-id] a[href*="/work/"]');
  await guestTile.waitFor();await guestTile.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1900);
  await page.screenshot({path:out+'/feed-mobile.png'});
  assert(reports.slice(oldReports).some(r=>r.device==='mobile'&&r.channel==='social'&&r.stage===1));
  await guestTile.click();
  const start=el('[data-action=start-game]');
  await start.click();
  await page.getByText('不登录，直接玩',{exact:true}).click();
  await el('[data-game-status=ready]').waitFor();
  // The floating menu leaves the original top-left game control completely exposed.
  const gameBox=await game.boundingBox(),menuBox=await el('.play-capsule').boundingBox();
  assert(menuBox.y>=gameBox.y+gameBox.height);
  await page.screenshot({path:out+'/mobile-play.png'});
  await game.click();await page.waitForTimeout(900);
  assert(reports.slice(oldReports).some(r=>r.stage===4));
  assert(!(await get('/__workspace')).writes.some(w=>w.path.includes('impressions')&&w.status===401));
  console.log('signed-out mobile-width discovery → input passed, no unauthenticated creator ledger POST');
  assert.deepEqual(errors,[]);
}catch(error){
  await page.screenshot({path:out+'/error.png'});
  console.error('page errors',errors,'body',(await page.locator('body').innerText()).slice(-420));
  throw error;
}finally{server.kill();await browser.close();}
