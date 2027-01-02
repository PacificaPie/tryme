// Synthetic accounts, local SQLite and in-memory objects. No live auth, telemetry or publication.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'node:net';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=process.env.PHONE_EVIDENCE||'.preview/phone-hall';
await mkdir(out,{recursive:true});
const probe=createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const {port}=probe.address();
probe.close();await once(probe,'close');
const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['tests/fixtures/creator-workspace-browser-server.mjs'],{
  env:{...process.env,CREATOR_WORKSPACE_PORT:String(port),GAME_LAUNCH_FIXTURE:'1',GITHUB_README_MOCK_AI:'1'},
  stdio:['ignore','pipe','inherit']
});
try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('fixture exited');})]);
  for(const engine of [webkit,chromium]){
    const name=engine.name(),browser=await engine.launch();
    const query=engine===webkit?'轨道':'潮汐';
    const page=await browser.newPage({locale:'zh-CN',isMobile:true,hasTouch:true,deviceScaleFactor:2,viewport:{width:390,height:844},reducedMotion:'reduce'});
    const errors=[],reports=[],sessions=[];
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    page.on('request',req=>{
      if(req.method()!=='POST')return;
      if(req.url()===base+'/api/public/reach'){
        assert(!req.headers().referer);
        reports.push(req.postDataJSON());
      }
      if(req.url().endsWith('/sessions'))sessions.push(req.url());
    });
    const at=path=>page.goto(base+'/site.html#/'+path);
    const el=selector=>page.locator(selector).first();
    const tap=async selector=>el(selector).tap();
    const wait=selector=>el(selector).waitFor();
    const shot=async label=>{
      const width=await page.evaluate(()=>document.documentElement.scrollWidth);
      assert(width<=page.viewportSize().width+1,label+' overflow '+width);
      await page.screenshot({path:out+'/'+name+'-'+label+'.png',animations:'disabled'});
    };
    try{
      await at('feed');
      await wait('.mh-slide');
      await tap('#dock a[href*="category=game"]');
      await wait('.mh[data-mode=games] .mh-game');
      await tap('[data-genre="6"]');
      await wait('.mh-empty');
      await tap('.mh-empty a');
      await wait('.mh-game');
      await el('.mh-heading select').selectOption('likes');
      await page.waitForURL('**/*sort=likes');
      await tap('#phone-find');
      await el('#work-search').dispatchEvent('compositionstart');
      await el('#work-search').fill('z');
      await page.waitForTimeout(350);
      assert(!page.url().includes('q='));
      await el('#work-search').fill(query);
      await el('#work-search').dispatchEvent('compositionend');
      await page.waitForURL(/q=/);
      await wait('.mh[data-mode=search] .mh-game');
      assert.equal(await page.locator('.mh-game').count(),1);
      assert.equal(await el('#work-search').inputValue(),query);
      await el('#work-search').press('Enter');
      await shot('search');
      await tap('.mh-game [data-favorite]');
      await wait('.mh-game [data-favorite][aria-pressed=true]');
      await tap('#phone-cancel');
      await wait('.mh-moods');
      await tap('#phone-shortcuts a[href="#/favorites"]');
      await wait('.favorites-grid .work-entry');
      await shot('saved');
      await tap('.favorites-grid .work-entry');
      await wait('.phone-start');
      await tap('.detail-social [data-share-url]');
      await wait('#share-link-dialog');
      await shot('share');
      await tap('.share-close');
      await tap('.quick-comment');
      await wait('.chat-drawer[open]');
      await tap('.close-chat');
      await tap('.phone-start');
      await wait('[data-game-status=ready]');
      const frame=page.frameLocator('#game-frame');
      await frame.locator('button').tap();
      const handle=await el('#game-frame').elementHandle();
      await page.setViewportSize({width:844,height:390});
      await wait('.play-capsule');
      assert(await handle.evaluate(el=>el.isConnected));
      await tap('.play-capsule button');
      await shot('menu');
      await page.getByRole('button',{name:'继续游戏'}).tap();
      if(await page.evaluate(()=>!!document.fullscreenEnabled&&!!Element.prototype.requestFullscreen)){
        await tap('.play-capsule button');
        await tap('#expand-game');
        await wait('.game-display-active');
        assert(await handle.evaluate(el=>el.isConnected));
        await tap('.play-capsule button');
        await tap('#expand-game');
        await page.locator('.game-display-active').waitFor({state:'detached'});
        console.log(name,'fullscreen → inline, iframe retained');
      }else console.log(name,'no native fullscreen, immersive viewport');
      await page.setViewportSize({width:390,height:844});
      assert(await handle.evaluate(el=>el.isConnected));
      assert.equal(sessions.length,1);
      await tap('.play-capsule button');
      await page.getByRole('button',{name:'继续游戏'}).tap();
      await tap('#exit-game');
      await wait('.phone-start');
      await page.reload();
      await wait('.phone-start');
      assert.equal(await page.locator('#game-frame').count(),0);
      await at('feed?view=recent');
      await wait('.mh-game');
      assert.equal(await page.locator('.mh-game').count(),1);
      assert.match(await el('.mh-name').innerText(),new RegExp(query));
      await shot('recent');
      console.log(name,'library → empty genre → sort → search → saved → share → comments → play → rotation → exit → recent');

      await tap('.phone-me');
      await wait('.mine-tabs');
      await tap('.mine-tabs button:nth-child(2)');
      await wait('.mine-saved .work-entry');
      await tap('.studio-entry');
      await wait('.works-list');
      const workRow=el('.work-row');
      assert(!await workRow.locator('.pc-work-shortcuts').isVisible());
      await workRow.locator('.work-row-more summary').tap();
      assert.deepEqual(await workRow.locator('.action-menu-panel :is(a,button):visible').allInnerTexts(),
        ['编辑游戏信息','上传新版本','版本历史','数据','互动','加入名片','归档作品']);
      await workRow.locator('.work-row-more summary').tap();
      await tap('.creator-workspace-nav a[href="#/cards"]');
      await tap('.card-workspace-stage');
      await wait('.card-view-top .back[href="#/cards"]');
      assert.equal(await page.locator('.card-view-top a[href="#/cards"]:visible').count(),1);
      await tap('.card-view-top .back');
      await wait('.card-workspace-stage');
      await tap('.creator-workspace-nav a[href="#/studio/works"]');
      await wait('.works-list');
      await tap('.phone-plus');
      await tap('#phone-sheet a[href="#/publish"]');
      await wait('#game-file');
      await shot('publish');
      await el('#game-file').setInputFiles({name:name+'-stars.html',mimeType:'text/html',buffer:Buffer.from('<!doctype html><title>Stars '+name+'</title><body><button>Drag between matching stars to draw a constellation.</button></body>')});
      await page.getByRole('button',{name:'下一步'}).tap();
      await wait('#main-gameplay');
      await el('#publish-name').fill('移动星图 '+name);
      await el('#publish-desc').fill('点亮星星，拼出不同的星座。');
      await tap('[data-device="mobile"]');
      await el('#main-gameplay').selectOption('puzzle');
      await wait('.upload-ready');
      await shot('upload');
      await tap('[data-save-upload]');
      await wait('.work-inbox [data-open]');
      await shot('draft');
      await tap('.work-inbox [data-open]');
      await wait('#publish-name');
      assert.equal(await el('#publish-name').inputValue(),'移动星图 '+name);
      assert.equal(await el('#main-gameplay').inputValue(),'puzzle');
      assert.equal(await el('[data-device=mobile]').getAttribute('aria-pressed'),'true');
      await wait('.upload-ready');
      const response=page.waitForResponse(r=>r.url()===base+'/api/works'&&r.request().method()==='POST');
      await tap('#publish-form [type=submit]');
      const result=await (await response).json();
      assert.equal(result.work?.devices,'both',JSON.stringify(result.error));
      await wait('.published-result');
      await shot('published');
      const id=result.work.id;
      await at('studio/works/'+id+'/edit');
      await wait('#main-gameplay');
      await el('#main-gameplay').selectOption('party');
      const edited=page.waitForResponse(r=>r.url().endsWith('/discovery')&&r.request().method()==='PATCH');
      await tap('#work-edit-submit');
      assert((await edited).ok());
      assert.equal((await (await fetch(base+'/api/works/'+id)).json()).work.gameplay,'party');
      console.log(name,'profile → saved tab → studio → upload HTML → account draft → resume → local publish → edit');

      await page.context().addCookies([{name:'workspace-account',value:'guest',url:base}]);
      await page.goto(base+'/site.html?guest=1#/publish');
      await wait('.sign-in-action a');
      await shot('guest-publish');
      const publishBack=decodeURIComponent(await el('.sign-in-action a').getAttribute('href'));
      assert.match(publishBack,/publish/);
      await at('feed');
      await wait('.mh-poster');
      await page.waitForTimeout(1800);
      await tap('.mh-play');
      await wait('#guest-prompt');
      const back=decodeURIComponent(await el('#guest-prompt a').getAttribute('href'));
      assert(back.includes('/work/')&&back.includes('play=1'),back);
      await tap('#guest-prompt [data-stay]');
      await wait('[data-game-status=ready]');
      await frame.locator('button').tap();
      await page.waitForTimeout(850);
      assert(reports.some(r=>r.stage>=4&&r.device==='mobile'&&r.surface==='featured'));
      assert(!JSON.stringify(reports).includes(id));
      assert(!JSON.stringify(reports).includes(query));
      assert(!page.url().includes('play=1'));
      await tap('#exit-game');
      await wait('.phone-start');
      await page.reload();await wait('.phone-start');
      assert.equal(await page.locator('#game-frame').count(),0);
      // Complete both returns with the fixture session, without contacting an identity provider.
      await page.context().addCookies([{name:'workspace-account',value:'existing',url:base}]);
      for(const [href,selector] of [[publishBack,'#game-file'],[back,'[data-game-status=ready]']]){
        const target=href.slice(href.indexOf('/site.html#'));
        assert(target.startsWith('/site.html#/'),href);
        await page.goto('about:blank');
        await page.goto(base+target);
        await wait(selector);
      }
      await tap('#exit-game');
      await wait('.phone-start');

      // Global sorts can return off-device pages. Only the last page has a match.
      const requests=[];
      const work={id,category:'game',source:'html',devices:'mobile',name:'塔防',coverUrl:'/examples/tiles.png'};
      const excluded=[{...work,devices:'desktop'},{...work,devices:null},{...work,category:'website'}];
      await page.route('**/api/discover?*',route=>{
        const params=new URL(route.request().url()).searchParams;
        if(params.has('author'))return route.fallback();
        assert.equal(params.get('device'),'mobile');
        const index=Number(params.get('cursor')||0);
        requests.push(index);
        const works=index<5?[...excluded,{...work,id:'neutral-'+index,name:'未分类'}]:[work,work];
        return route.fulfill({json:{works,nextCursor:index<5?String(index+1):null}});
      });
      await at('feed?category=game&view=all&mood=3&sort=likes');
      await wait('.mh-game');
      assert.deepEqual(requests,[0,1,2,3,4,5]);
      assert.equal(await page.locator('.mh-game').count(),1);
      assert.match(await el('.mh-name').innerText(),/塔防/);
      await page.unroute('**/api/discover?*');
      await page.route('**/api/works/'+id,route=>route.fulfill({json:{work:excluded[0]}}));
      await at('work/'+id+'?play=1');
      await wait('.desktop-hint');
      assert.equal(await page.locator('#game-frame,#guest-prompt').count(),0);
      await shot('desktop-only');
      console.log(name,'simulated signed-in returns, IME, sparse pagination, eligibility and blocked autoplay');
      assert.deepEqual(errors,[]);
      console.log(name,'guest return links, featured exposure → real input, one-shot play links, no runtime errors');
    }catch(error){
      await page.screenshot({path:out+'/'+name+'-error.png'});
      console.error(name,page.url(),errors,(await page.locator('body').innerText()).slice(0,550),reports.map(r=>[r.stage,r.surface]));
      throw error;
    }finally{await browser.close();}
  }
}finally{server.kill();}
