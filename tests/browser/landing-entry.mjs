// Start tests/fixtures/landing-browser-server.mjs first. Set LANDING_BUILT=1
// on that server to exercise the standalone build with local bindings.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const origin='http://127.0.0.1:'+(process.env.PORT||4947);
const home=origin+'/site.html#/';
const errors=[];
async function session(reducedMotion='reduce'){
  const context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/.test(req.url())&&new URL(req.url()).origin!==origin)errors.push(req.url());});
  return page;
}
function trackIntro(page){
  const paths=[];
  page.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(path.startsWith('/opening/')||path==='/gallery/vendor/three.min.js'||(path.startsWith('/landing/')&&path!=='/landing/route.js'))paths.push(path);
  });
  return paths;
}
async function links(page,base){
  for(const [selector,route] of [['.lp-account a','feed'],['.lp-copy .lp-primary','publish'],['.lp-studio a','publish'],['.lp-share a','cards/me'],['.lp-insights a','studio/data']]){
    const link=new URL(await page.locator(selector).getAttribute('href'),origin);
    assert.equal(link.origin,origin);assert.equal(link.pathname,base);
    assert.equal(link.searchParams.get('return_to'),'/site.html#/'+route);
  }
}
try{
  const page=await session('no-preference');
  const paths=trackIntro(page);
  await page.goto(home+'feed?q=neon');
  await page.locator('.discovery-page').waitFor();
  assert.deepEqual(paths,[]);
  await page.goto(home);
  await page.locator('.lp').waitFor();
  assert.equal(await page.locator('#site-opening').count(),0);
  await links(page,'/signin-with-chatgpt');
  await page.locator('.lp-account a').click();
  await page.locator('.discovery-page').waitFor();
  assert.equal(page.url(),home+'feed');
  const signed=await page.context().newPage();
  signed.on('pageerror',error=>errors.push(error.message));
  const assets=trackIntro(signed);
  await signed.goto(home);
  await signed.locator('.discovery-page').waitFor({timeout:10000});
  assert.deepEqual(assets,[]);
  assert.equal(await signed.locator('.lp,#site-opening').count(),0);
  await signed.locator('[data-footer-label="产品介绍"]').click();
  await signed.locator('.lp').waitFor();
  assert.equal(await signed.locator('#site-opening').count(),0);
  assert.equal(await signed.locator('.lp-copy .lp-primary').getAttribute('href'),'#/publish');
  assert.equal(await signed.locator('.lp-studio a').getAttribute('href'),'#/publish');
  assert.equal(await signed.locator('.lp-share a').getAttribute('href'),'#/cards/me');
  assert.equal(await signed.locator('.lp-insights a').getAttribute('href'),'#/studio/data');
  await signed.locator('.lp-account a').click();
  await signed.locator('.discovery-page').waitFor();
  assert.equal(await signed.locator('html.intro-route,.lp,#site-opening').count(),0);
  await page.context().close();
  console.log('OK public search, guest actions, local sign-in, cold signed-in root (no tour assets), footer replay and exit');

  const gallery=await session();
  await gallery.goto(home);
  await gallery.locator('.lp-end').scrollIntoViewIfNeeded();
  await gallery.locator('.lp-end .feed-city.is-ready').waitFor();
  await gallery.locator('.lp-search input').fill('  霓虹 & #1  ');
  await gallery.locator('.lp-search input').press('Enter');
  await gallery.locator('.discovery-page').waitFor();
  assert.equal(await gallery.locator('#work-search').inputValue(),'霓虹 & #1');
  assert.equal(new URLSearchParams(new URL(gallery.url()).hash.split('?')[1]).get('q'),'霓虹 & #1');
  await gallery.goBack();
  await gallery.locator('.lp-search input').fill('霓虹广场');
  await gallery.locator('.lp-search button').click();
  await gallery.locator('.discovery-page').waitFor();
  assert.equal(await gallery.locator('#work-search').inputValue(),'霓虹广场');
  await gallery.close();
  console.log('OK Feed city, gallery search with special characters, back and submit button');

  // Exercise the standalone sign-in URL without loading a remote SDK or a real account.
  const standalone=await session('no-preference');
  await standalone.route('**/api/auth/config',route=>route.fulfill({json:{provider:'clerk',configured:false}}));
  await standalone.goto(home);
  await standalone.locator('.lp').waitFor();
  await standalone.waitForFunction(()=>document.querySelector('#site-opening iframe')?.contentWindow.OpeningSequence?.elapsed>0);
  await standalone.locator('.opening-skip').click();
  assert.equal(await standalone.evaluate(()=>localStorage.getItem('tryme.opening.seen.v1')),'1');
  await links(standalone,'/auth/sign-in.html');
  await standalone.locator('.lp-copy a[href="#/feed"]').click();
  await standalone.locator('.discovery-page').waitFor();
  await standalone.close();
  console.log('OK first opening, standalone return targets and public browsing during an auth outage');

  const returning=await session('no-preference');
  await returning.addInitScript(()=>localStorage.setItem('tryme.opening.seen.v1','1'));
  let releaseWorld;
  const pendingWorld=new Promise(resolve=>{releaseWorld=resolve;});
  await returning.route('**/gallery/vendor/three.min.js',async route=>{await pendingWorld;await route.continue();});
  await returning.goto(home,{waitUntil:'domcontentloaded'});
  await returning.locator('.lp-object').waitFor();
  assert.equal(await returning.locator('.lp-flat').evaluate(el=>getComputedStyle(el).opacity),'0');
  assert.equal(await returning.locator('.lp-flat img').count(),0);
  releaseWorld();
  await returning.locator('.lp-ready').waitFor();
  assert.equal(await returning.locator('.lp-flat').evaluate(el=>getComputedStyle(el).opacity),'0');
  await returning.close();
  console.log('OK returning guest sees no interim card while WebGL loads');

  const retry=await session('no-preference');
  await retry.route('**/opening/index.html',route=>route.fulfill({contentType:'text/html',
    body:'<script>parent.postMessage({channel:"tryme-opening",type:"failed"},location.origin)</script>'}),{times:1});
  await retry.goto(home);
  await retry.locator('.lp-status:not(:empty)').waitFor();
  assert.equal(await retry.evaluate(()=>localStorage.getItem('tryme.opening.seen.v1')),null);
  await retry.reload({waitUntil:'domcontentloaded'});
  await retry.waitForFunction(()=>document.querySelector('#site-opening iframe')?.contentWindow.OpeningSequence?.elapsed>0);
  await retry.locator('.opening-skip').click();
  await retry.close();
  console.log('OK retry after failed film startup');

  const first=await session('no-preference');
  const filmRequests=trackIntro(first);
  await first.goto(home+'intro',{waitUntil:'domcontentloaded'});
  await first.locator('.opening-skip').waitFor();
  await first.reload({waitUntil:'domcontentloaded'});
  await first.locator('.lp').waitFor();
  assert.equal(await first.locator('#site-opening').count(),0);
  assert.equal(filmRequests.filter(path=>path==='/opening/index.html').length,1);
  const again=await first.context().newPage();
  await again.goto(home);
  await again.locator('.lp').waitFor();
  assert.equal(await again.locator('#site-opening').count(),0);
  await first.context().close();
  console.log('OK first guest intro, refresh during playback and returning guest in a new tab');

  for(const file of ['index.js','style.css']){
    const failed=await session();
    await failed.route('**/landing/'+file,route=>route.abort());
    await failed.goto(home);
    await failed.locator('.discovery-page').waitFor();
    assert.equal(failed.url(),home+'feed');
    assert.equal(await failed.locator('html.home-pending,html.intro-route,.lp').count(),0);
    await failed.goto(home+'intro');
    await failed.locator('[data-action=reload-document]').waitFor();
    await failed.close();
  }
  console.log('OK unavailable tour script or styles leave the public Feed usable and explicit tour retryable');

  const race=await session();
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  await race.route('**/landing/style.css',async route=>{await blocked;await route.continue();});
  await Promise.all([race.waitForRequest('**/landing/style.css'),race.goto(home,{waitUntil:'domcontentloaded'})]);
  await race.goto(home+'feed',{waitUntil:'commit'});
  await race.locator('.discovery-page').waitFor();
  release();
  await race.goto(home+'intro');
  await race.locator('.lp').waitFor();
  assert.equal(await race.locator('#intro-css').count(),1);
  assert.equal(await race.locator('.lp').count(),1);
  await race.close();
  console.log('OK navigation during a delayed stylesheet, no duplicate mounts');
  assert.deepEqual(errors,[]);
}finally{console.log('Unexpected errors / non-local requests',errors);await browser.close();}
