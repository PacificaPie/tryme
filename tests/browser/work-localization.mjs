// Start creator-workspace-browser-server.mjs first. All requests stay local.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base='http://127.0.0.1:'+(process.env.CREATOR_WORKSPACE_PORT||4937);
const copy={name:'末班检票',desc:'核对证件，盯住乘客的破绽，别让冒名者登上末班车。'};
await mkdir('.preview/work-english',{recursive:true});
for(const [engine,width] of [[chromium,1280],[webkit,390]]){
  const browser=await engine.launch(engine===chromium?{channel:'chrome'}:{});
  try{
    const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.addInitScript(()=>{
      if(window!==window.top)return;
      localStorage.setItem('funtrack.locale','en');
      // A stand-in on both engines exercises consent, late results and untrusted output.
      window.downloads=0;
      Object.defineProperty(window,'Translator',{configurable:true,value:{
        availability:async()=> 'downloadable',
        create:async()=>{window.downloads++;return {translate:async value=>value==='小猫回家'?'Kitten <img src=x>':'Help the kitten get home.'};},
      }});
    });
    const {works}=await (await page.request.get(base+'/__workspace')).json();
    const [first,second]=works;
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      const detail=url.pathname==='/api/works/'+first||url.pathname==='/api/works/'+second;
      if(!detail&&!url.pathname.startsWith('/api/discover'))return route.continue();
      const response=await route.fetch(),data=await response.json();
      function patch(node){
        if(!node||typeof node!=='object')return;
        if(node.id===first&&node.name)Object.assign(node,copy);
        if(node.id===second&&node.name)Object.assign(node,{name:'小猫回家',desc:'帮小猫找到回家的路。'});
        Object.values(node).forEach(patch);
      }
      patch(data);
      return route.fulfill({json:data});
    });
    const loc=selector=>page.locator(selector);
    const visit=hash=>page.goto(base+'/site.html#'+hash);
    await visit('/feed?sort=newest');
    const tile=loc('.work-tile[data-work-id="'+first+'"]').first();
    await tile.locator('.tile-title tryme-work-text[lang=en]').waitFor();
    assert.equal(await tile.locator('.tile-title').innerText(),'Last Train Check');
    assert.match(await tile.locator('.work-entry').getAttribute('aria-label'),/Last Train Check/);
    await tile.locator('.tile-title a').click();
    await loc('.work-summary h1 tryme-work-text[lang=en]').waitFor();
    await loc('.work-description tryme-work-text[lang=en]').waitFor();
    assert.match(await loc('.work-description').innerText(),/impostors/);
    assert.equal(await page.evaluate(()=>window.downloads),0);
    await loc('.work-original summary').click();
    assert.match(await loc('.work-original').innerText(),/末班检票/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:'.preview/work-english/'+width+'.png',fullPage:true});
    await loc('#locale-toggle').click();
    await loc('.work-summary h1:has-text("末班检票")').waitFor();
    assert.equal(await loc('.work-original').count(),0);
    await loc('#locale-toggle').click();await loc('.work-summary h1 tryme-work-text[lang=en]').waitFor();
    await visit('/work/'+second);
    await loc('.work-original button').waitFor();
    await loc('.related-work strong tryme-work-text[lang=en]').first().waitFor();
    assert.match(await loc('#related-works').innerText(),/Last Train Check/);
    assert.equal(await loc('.work-summary h1').innerText(),'小猫回家');
    assert.equal(await page.evaluate(()=>window.downloads),0);
    await loc('.work-original button').click();
    await loc('.work-description tryme-work-text[lang=en]').waitFor();
    assert.equal(await page.evaluate(()=>window.downloads),1);
    assert.equal(await loc('.work-summary h1').innerText(),'Kitten <img src=x>');
    assert.equal(await loc('.work-summary h1 img').count(),0);
    await loc('[data-action=start-game]').click();
    await loc('.game-title tryme-work-text[lang=en]').waitFor();
    assert.equal(await loc('#game-frame').getAttribute('title'),'Kitten <img src=x>');
    assert.deepEqual(errors,[]);
    console.log('Passed viewer work titles, description, originals, locale, download opt-in, safe text and player',width);
  }finally{await browser.close();}
}
