// Synthetic local fixture only. Optional read-only overlay for coordinated mobile testing.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out='.preview/ops-insights',port=18972,base='http://127.0.0.1:'+port;
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const server=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{env:{...process.env,
  CREATOR_WORKSPACE_PORT:String(port),GAME_LAUNCH_FIXTURE:'1'},stdio:['ignore','pipe','inherit']});
const errors=[],reports=[],calls=[];
const phone=process.env.OPS_PHONE_DIR;
const mobileHall=phone||existsSync('public/phone-hall.js');
const overlay=['site.html','site.js','phone-ui.js','phone-hall.js','phone-hall.css','discussion.js','favorites.js','work-edit.js','studio-work-list.js','creator-directory.js'];
const get=async url=>(await fetch(base+url)).json();
const setup=async mobile=>{
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1370,height:910},locale:'zh-CN',
    isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname.startsWith('/api/operations'))calls.push(url.pathname);
    if(url.pathname==='/api/public/reach'&&req.method()==='POST'){
      assert(!req.headers().referer&&!req.headers().cookie);
      assert(!/sensitive|secret|bridge|token|workId/i.test(req.postData()));
      reports.push(req.postDataJSON());
    }
  });
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base)return route.abort();
    const name=url.pathname.slice(1);
    if(phone&&overlay.includes(name))return route.fulfill({path:path.join(phone,name)});
    return route.continue();
  });
  return page;
};
let page;
try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('fixture failed');})]);
  const {works}=await get('/__workspace');
  page=await setup(false);
  const direct=async (tag,id)=>page.goto(base+'/site.html?utm_source='+tag+'&private=sensitive#/work/'+id+'?play=1');
  await direct('creator',works[0]);
  const game=()=>page.frameLocator('#game-frame').locator('button').first();
  await game().waitFor();await page.locator('[data-game-status=ready]').waitFor();
  await game().click();await page.waitForTimeout(640);await game().click();await page.waitForTimeout(4800);await game().click();
  await page.waitForTimeout(800);
  const first=reports.at(-1);
  assert.equal(first.landing,4);assert.equal(first.audience,'member');assert(first.latency);
  assert.equal(first.stage,0);assert.equal(first.channel,'creator');assert.equal(first.direct,3);
  assert(!JSON.stringify(reports).includes(works[0]));
  await page.screenshot({path:out+'/creator.png'});
  await page.evaluate(id=>{location.hash='/work/'+id+'?play=1';},works[1]);
  await page.frameLocator('#game-frame').getByText(/Prism/).waitFor();
  await page.locator('[data-game-status=ready]').waitFor();
  const second=page.waitForResponse(r=>r.url()===base+'/api/public/reach'&&r.request().method()==='POST'&&r.request().postDataJSON().second===1);
  await game().click();assert((await second).ok());
  assert.equal(reports.at(-1).second,1);
  await page.goto(base+'/site.html?utm_source=qa#/feed');
  await page.waitForTimeout(2200);
  await page.close();
  page=await setup(true);
  await page.context().addCookies([{name:'workspace-account',value:'guest',url:base}]);
  await page.goto(base+'/site.html?utm_source=wechat#/feed');
  const link=page.locator(mobileHall?'.mh-slide .mh-play':'[data-work-id] a[href*="/work/"]').first();
  await link.waitFor();await link.scrollIntoViewIfNeeded();await page.waitForTimeout(2200);
  await page.screenshot({path:out+'/mobile-recommendation.png'});
  await link.tap();
  if(!mobileHall)await page.locator('[data-action=start-game]').first().tap();
  await page.getByText('不登录，直接玩',{exact:true}).tap();
  await page.locator('[data-game-status=ready]').waitFor();
  const receipt=match=>page.waitForResponse(r=>r.url()===base+'/api/public/reach'&&
    r.request().method()==='POST'&&match(r.request().postDataJSON())&&r.ok());
  const start=receipt(data=>data.stage===4);
  await game().tap();await start;
  const last=reports.at(-1);
  assert.equal(last.stage,4);assert.equal(last.audience,'guest');assert.equal(last.source,'wechat');
  if(mobileHall){
    assert.equal(last.surface,'featured');
    const firstGame=await game().innerText();
    const frame=await page.locator('#game-frame').elementHandle();
    await page.setViewportSize({width:844,height:390});
    assert(await frame.evaluate(node=>node.isConnected));
    await game().tap();await page.waitForTimeout(5100);
    const engaged=receipt(data=>data.stage===5&&data.visit===last.visit&&data.device==='mobile');
    await game().tap();await engaged;
    await page.setViewportSize({width:390,height:844});
    await page.locator('#exit-game').tap();
    await page.locator('.phone-start').waitFor();
    await page.goBack();
    await page.locator('.mh-game .work-entry').first().tap();
    await page.locator('.phone-start').tap();
    await page.locator('[data-game-status=ready]').waitFor();
    assert.notEqual(await game().innerText(),firstGame);
    const another=receipt(data=>data.second===1&&data.visit===last.visit&&data.stage===5);
    await game().tap();await another;
    console.log('PASS guest featured → rotate → sustained touch → return to grid → second game on same visit');
  }
  console.log('PASS hosted creator direct, second game, QA exclusion and mobile guest recommendation',last.surface);
  await page.close();
  const r=await get('/api/operations/reach');
  assert.equal(r.qa,1);assert.equal(r.totals.visits,2);assert.equal(r.totals.workEngaged,1);
  assert.equal(r.totals.allStarts,2);assert.equal(r.totals.second,mobileHall?2:1);
  if(mobileHall)assert.equal(r.totals.engaged,1);
  assert.equal(r.audiences.length,2);
  page=await setup(false);
  await page.goto(base+'/operations.html#reach');
  await page.locator('.insight-trend').waitFor();
  assert(!calls.includes('/api/operations/works'));assert(!calls.includes('/api/operations/insights'));
  const view=async key=>page.locator('[data-view="'+key+'"]').click();
  for(const width of [1370,390,320]){
    await page.setViewportSize({width,height:width>500?910:844});
    for(const [key,text] of [['traffic','渠道表现'],['play','发现页试玩路径'],['supply','当前可发现库存'],['health','业务事件对照']]){
      await view(key);
      await page.getByRole('heading',{name:text,exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,key+' overflow at '+width);
      if(width!==320)await page.screenshot({path:out+'/'+key+'-'+width+'.png',fullPage:true});
    }
  }
  assert.equal(calls.filter(x=>x==='/api/operations/insights').length,1);
  assert.equal(calls.filter(x=>x==='/api/operations/reach').length,1);
  await view('traffic');
  await page.locator('[data-days]').selectOption('7,1');
  await page.getByText(/此窗口未收到/).waitFor();
  await page.locator('[data-days]').selectOption('1');
  await page.locator('.insight-trend').waitFor();
  const input=page.locator('#gsc-import input'),output=page.locator('[data-gsc-output]');
  await input.setInputFiles('tests/fixtures/gsc-aggregate.example.json');
  await output.getByText('6.8%').waitFor();
  await page.locator('[data-clear-gsc]').click();assert.match(await output.innerText(),/未导入/);
  await input.setInputFiles('tests/fixtures/ga4-aggregate.example.json');
  await output.getByText(/无法读取/).waitFor();
  await page.close();
  for(const mode of ['disabled','unavailable','gpc','dnt']){
    page=await setup(false);
    const before=reports.length;
    let checks=0;
    if(mode==='gpc'||mode==='dnt')await page.addInitScript(kind=>{
      Object.defineProperty(navigator,kind==='gpc'?'globalPrivacyControl':'doNotTrack',{value:kind==='gpc'?true:'1'});
    },mode);
    await page.route('**/api/public/reach',route=>{
      checks++;
      return route.fulfill({status:mode==='unavailable'?503:200,json:{enabled:false}});
    });
    await direct('creator',works[0]);
    await page.locator('[data-game-status=ready]').waitFor();
    const started=page.waitForResponse(r=>r.url().endsWith('/events')&&r.request().method()==='POST'&&
      r.request().postDataJSON()?.events?.some(e=>e.type==='play_start'));
    await game().click();assert((await started).ok());
    assert.equal(checks,mode==='gpc'||mode==='dnt'?0:1);
    assert.equal(reports.length,before);
    await page.close();
  }
  console.log('PASS disabled, 503, GPC and DNT do not block actual play or send reach events');
  assert.deepEqual(errors,[]);
  console.log('PASS admin desktop, 390 and 320 px, four views, cached tab switch, UTC windows, GSC local-only import and rejection');
}catch(error){
  if(page&&!page.isClosed()){
    await page.screenshot({path:out+'/failure.png'});
    console.error(errors,(await page.locator('body').innerText()).slice(-220),reports.map(x=>[x.source,x.stage,x.direct,x.landing,x.audience]));
  }
  throw error;
}finally{server.kill();await browser.close();}
