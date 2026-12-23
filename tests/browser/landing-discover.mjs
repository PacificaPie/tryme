// Start tests/fixtures/landing-browser-server.mjs first. No live API access.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome'});
const origin='http://127.0.0.1:'+(process.env.PORT||4947);
const id='670d7657-72f4-47f4-816b-32e09f821234',missing='656154cf-16e5-4fd5-a163-d0fbeb22a90a';
const coverUrl=id=>'/api/public/works/'+id+'/cover';
const works=[
  {id,name:'末班检票',authorName:'Bingo',coverUrl:coverUrl(id),desc:'<b>检票</b>'},
  {id:missing,name:'沙发保卫喵',coverUrl:coverUrl(missing),desc:'Missing cover'},
];
const cover=await readFile('public/opening/works/sakura.jpg');
try{
  for(const [width,locale] of [[320,'en'],[1440,'zh-CN']]){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(locale=>localStorage.setItem('funtrack.locale',locale),locale);
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==='/api/public/discover')return route.fulfill({json:{works}});
      if(url.pathname===coverUrl(id))return route.fulfill({contentType:'image/jpeg',body:cover});
      if(url.pathname===coverUrl(missing))return route.fulfill({status:404});
      return route.continue();
    });
    const loc=selector=>page.locator(selector);
    await page.goto(origin+'/');
    await loc('.lp-gallery').scrollIntoViewIfNeeded();
    const featured=loc('[data-work="'+id+'"]');
    await featured.click();
    assert.equal(await loc('#lp-name').innerText(),locale==='en'?'Last Train Check':'末班检票');
    if(locale!=='en')assert.equal(await loc('.lp-preview p').innerText(),works[0].desc);
    assert.equal(await loc('.lp-preview p b').count(),0);
    // A work opens without an account since 2026-12-23, so the intro links straight to it.
    assert.equal(await loc('[data-open-work]').getAttribute('href'),'#/work/'+id+'?from=%2Fintro');
    assert.equal(await loc('[data-pick=slipway]').count(),1);
    await loc('[data-use]').click();
    assert.equal(await loc('.lp-sample [data-id="'+id+'"]').getAttribute('src'),origin+coverUrl(id));
    assert.equal(await loc('[data-pick]').count(),9);
    await loc('[data-gallery-slot=neon]').waitFor({state:'detached'});
    assert.equal(await loc('.lp-rail button').count(),1);
    assert.equal(await loc('.lp-rail img[src^="/opening/"]').count(),0);
    assert(await loc('.lp-paging').isHidden());
    assert.deepEqual(await loc('[data-part]').evaluateAll(nodes=>nodes.map(n=>n.dataset.part)),['card','studio','share','insights','gallery']);
    assert.deepEqual(await loc('.lp-bar nav button').evaluateAll(nodes=>nodes.map(n=>n.dataset.jump)),['studio','share','insights','gallery']);
    await page.route('**/api/public/discover?*',route=>route.fulfill({status:503}));
    await page.reload();
    await loc('.lp-gallery').scrollIntoViewIfNeeded();
    await loc('.lp-rail[hidden]').waitFor({state:'attached'});
    assert.equal(await loc('.lp-rail .lp-work').count(),0);
    assert(await loc('.lp-search').isVisible());
    assert(await loc('.lp-gallery .lp-more').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Passed curated gallery, login return, sample and missing cover',width,locale);
  }
}finally{await browser.close();}
