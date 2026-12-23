// Start tests/fixtures/landing-browser-server.mjs before running this test.
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=path.resolve(process.env.LANDING_EVIDENCE||'.preview/landing');
await mkdir(out,{recursive:true});
const origin='http://127.0.0.1:'+(process.env.PORT||4947);
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const errors=[];
async function session(width,height,{reducedMotion='no-preference',webgl=true}={}){
  const mobile=width<600;
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile,reducedMotion});
  page.setDefaultTimeout(11500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))errors.push(r.url());});
  if(!webgl)await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(k,...rest){return k.includes('webgl')?null:get.call(this,k,...rest);};
  });
  await page.goto(origin+'/');
  await page.locator('.lp-copy').waitFor();
  if(reducedMotion==='no-preference'){
    await page.locator('.opening-skip').waitFor();
    assert.equal(await page.locator('#site-shell').evaluate(n=>n.inert),true);
    if(mobile)await page.locator('.opening-skip').tap();
    else await page.keyboard.press('Escape');
    await page.locator('#site-opening').waitFor({state:'detached'});
    assert.equal(await page.locator('#site-shell').evaluate(n=>n.inert),false);
  }
  if(webgl)await page.locator('.lp-ready').waitFor();
  await page.waitForFunction(()=>document.fonts.status==='loaded');
  assert.equal(await page.locator('#site-opening').count(),0);
  return page;
}
async function shot(page,name){
  await page.screenshot({path:path.join(out,name+'.png'),scale:'css'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' overflows');
}
try{
  const guest=await browser.newPage({viewport:{width:1280,height:800}});
  guest.on('pageerror',e=>errors.push(e.message));
  const sample=await (await guest.request.get(origin+'/__sample')).json();
  for(const route of ['/c/'+sample.card,'/site.html#/card/'+sample.card]){
    await guest.goto(origin+route);
    await guest.locator('[data-public-card-share]').waitFor();
    assert.equal(new URL(guest.url()).pathname,'/c/'+sample.card);
    assert.equal(await guest.locator('.lp,#site-opening').count(),0);
  }
  const raw='/work/'+sample.work+'?from=%2Fcard%2F'+sample.card+'&card='+sample.card+'&play=1';
  await guest.goto(origin+'/site.html#'+raw);
  // Since 2026-12-23 a visitor opens the work itself (docs/guest-play-2026-12-23.md). The address asks to play,
  // so the first-play suggestion comes up; signing in from it returns to this same work.
  await guest.locator('.work-summary h1').waitFor();
  const signIn=guest.locator('#guest-prompt [data-sign-in]');
  await signIn.waitFor();
  assert.equal(new URL(await signIn.getAttribute('href'),origin).searchParams.get('return_to'),'/site.html#'+raw);
  assert.equal(await guest.locator('.lp,#site-opening').count(),0);
  console.log('OK public card, legacy card, direct work + snapshot return path');
  assert.equal(await guest.evaluate(()=>localStorage.getItem('tryme.opening.seen.v1')),null);
  // Compare actual composited layers during the handoff, not only its final state.
  await guest.addInitScript(()=>{
    if(window!==top)return;
    window.doubleCard=false;
    function sample(){
      const overlay=document.querySelector('#site-opening');
      if(!overlay)return;
      const opacity=node=>Number(getComputedStyle(node).opacity);
      const alpha=opacity(overlay);
      if(alpha<.99 && alpha*opacity(overlay.querySelector('iframe'))>.01)window.doubleCard=true;
      requestAnimationFrame(sample);
    }
    window.addEventListener('message',event=>{
      if(event.data?.channel==='tryme-opening'&&event.data.type==='complete')sample();
    });
  });
  // Enter the homepage in a fresh document, without touching the replay button.
  await guest.goto(origin+'/');
  await guest.locator('.opening-skip').waitFor();
  assert.equal(await guest.evaluate(()=>localStorage.getItem('tryme.opening.seen.v1')),'1');
  await guest.waitForFunction(()=>document.querySelector('#site-opening iframe')?.contentWindow.OpeningSequence?.elapsed>1);
  assert.equal(await guest.locator('.lp-open').count(),0);
  await shot(guest,'film-auto');
  await guest.locator('.lp-ready').waitFor();
  await guest.waitForFunction(()=>getComputedStyle(document.querySelector('.lp-flat')).opacity==='0');
  assert.equal(await guest.locator('#site-opening').count(),1,'portrait is ready before the film fades');
  await guest.locator('#site-opening').waitFor({state:'detached',timeout:45000});
  assert.equal(await guest.locator('.lp-open').count(),0);
  assert.equal(await guest.locator('#site-shell').evaluate(n=>n.inert),false);
  assert.equal(await guest.evaluate(()=>window.doubleCard),false,'film and hero must not overlap');
  await shot(guest,'film-return');
  await guest.locator('.lp-open').waitFor();
  await guest.waitForTimeout(2200);
  await shot(guest,'film-city');
  await guest.reload();
  await guest.locator('.lp-ready').waitFor();
  assert.equal(await guest.locator('#site-opening').count(),0);
  await guest.locator('[data-film]').click();
  await guest.locator('.opening-skip').click();
  assert.equal(await guest.locator('#site-opening').count(),0);
  await guest.close();
  console.log('OK first-visit film to portrait, automatic reveal, no repeat on reload, manual replay and skip');
  for(const [width,height] of [[1440,900],[390,844]]){
    const page=await session(width,height);
    const click=async selector=>width<600?page.locator(selector).tap():page.locator(selector).click();
    await page.waitForTimeout(1300);
    await shot(page,width+'-portrait');
    await click('.lp-object');
    await page.locator('.lp-open').waitFor();
    await page.waitForTimeout(2400);
    await shot(page,width+'-city');
    const r=await page.locator('.lp-world').boundingBox();
    const xy=[r.x+.45*r.width,r.y+.31*r.height];
    if(width<600)await page.touchscreen.tap(...xy);
    else await page.mouse.click(...xy);
    await page.locator('.lp-preview[open]').waitFor();
    await page.locator('[data-close]').click();
    await page.locator('.lp-object').focus();
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.locator('.lp-preview[open]').waitFor();await page.keyboard.press('Escape');
    if(width>600){
      await click('nav [data-jump=studio]');await page.waitForTimeout(1300);
      await page.locator('.lp-assist[data-playing]').waitFor();
      await page.locator('.lp-assist[data-show="1"]').waitFor();
      await click('[data-step="2"]');await page.waitForTimeout(1100);
      assert.equal(await page.locator('.lp-assist[data-playing]').count(),0);
      await shot(page,'cover');
      await click('[data-jump=gallery]');await page.waitForTimeout(1400);
      assert.equal(await page.locator('.lp-bar [aria-current]').getAttribute('data-jump'),'gallery');
      await shot(page,'gallery');
      const initial=await page.locator('.lp-track i').evaluate(n=>n.style.transform);
      await click('[data-next]');
      await page.waitForFunction(start=>document.querySelector('.lp-track i').style.transform!==start,initial);
      await page.locator('[data-prev]:enabled').waitFor();
    }else{
      await page.locator('.lp-gallery').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1400);
      await shot(page,'mobile-gallery');
    }
    const last=page.locator('[data-gallery-slot=sakura]');
    await last.scrollIntoViewIfNeeded();
    await last.click();
    const selected=await last.getAttribute('data-work');
    await page.locator('[data-use]').click();
    await page.waitForTimeout(1300);
    assert.equal(await page.locator('[data-slot=sakura][data-pick="'+selected+'"]').getAttribute('aria-pressed'),'true');
    await shot(page,width+'-selection');
    for(const slot of await page.locator('[data-pick]').all()){
      if(await slot.getAttribute('aria-pressed')==='false')await slot.click();
    }
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.lp-sample img').count(),9);
    assert.ok(await page.locator('.lp-sample').evaluate(card=>{
      const [heading,tray,creator]=card.children;
      return heading.offsetTop+heading.offsetHeight<=tray.offsetTop+1&&
        [...tray.children].every(img=>img.offsetTop>=tray.offsetTop-1&&img.offsetTop+img.offsetHeight<=creator.offsetTop+1);
    }),'sample covers should sit between the card heading and the creator');
    await shot(page,width+'-full-card');
    await click('[data-metric="1"]');await page.waitForTimeout(1200);
    await shot(page,width+'-chart');
    await click('[data-language]');await page.locator('.lp[lang=en]').waitFor();
    await click('.lp-logo');await page.waitForTimeout(1450);
    await shot(page,width+'-en');
    await click('.lp-copy [href="#/feed"]');
    await page.locator('.discovery-page').waitFor();
    assert.equal(await page.locator('.lp').count(),0);
    await page.goBack();await page.locator('.lp').waitFor();
    await page.locator('.lp-account a').click();await page.locator('.discovery-page').waitFor();
    await page.goto(origin+'/');await page.locator('.discovery-page').waitFor();
    assert.equal(await page.locator('.lp').count(),0);
    await page.close();console.log('OK',width,'portrait, 3D, preview, sample selection, insights, language, feed + local sign-in');
  }
  for(const w of [320,375,768,900,1024,1280]){
    const page=await session(w,w<600?690:768,{reducedMotion:'reduce',webgl:false});
    await page.locator('.lp-flat canvas').waitFor();
    assert.equal(await page.locator('.lp-assist[data-playing]').count(),0);
    await page.locator('.lp-gallery').scrollIntoViewIfNeeded();
    await page.locator('.lp-rail [data-work]').first().waitFor();
    await page.locator('.lp-logo').click();
    assert.equal(await page.locator('.lp-frame').first().evaluate(el=>el.getAnimations().length),0);
    assert.ok(!await page.locator('[data-film]').isVisible());
    await page.locator('.lp-object').click();await page.locator('.lp-flat img').first().waitFor();
    await shot(page,w+'-fallback');
    await page.locator('.lp-flat img').first().click();await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');await page.locator('.lp-object').press('Escape');
    await page.locator('.lp-flat canvas').waitFor();
    await page.close();console.log('OK reduced-motion fallback',w);
  }
  assert.deepEqual(errors,[]);
}finally{console.log('Page errors / non-local requests',errors);await browser.close();}
