// Point only at the local standalone build, with FUNTRACK_SITE_REACH=1 and local D1.
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base='http://127.0.0.1:18741',out='.preview/game-launch';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
  for(const [path,location] of [['/?utm_source=ChatGPT.com&private=discard','/site.html?utm_source=chatgpt.com#/'],
    ['/?utm_source=notapproved','/site.html?utm_source=other#/']]){
    const response=await fetch(base+path,{redirect:'manual'});
    assert.equal(response.headers.get('location'),location);
  }
  for(const [path,pattern] of [['/robots.txt',/Sitemap: https:\/\/trymecard.com\/sitemap.xml/],
    ['/sitemap.xml',/<loc>https:\/\/trymecard.com\/publish-games<\/loc>/],['/site',/href="\/publish-games"/],
    ['/about',/href="\/publish-games"/]]){
    const response=await fetch(base+path);
    assert(response.ok);assert.match(await response.text(),pattern);
  }
  console.log('redirect allowlist, sitemap, robots and public links passed');
  for(const width of [1280,390]){
    const page=await browser.newPage({viewport:{width,height:844},locale:'zh-CN'});
    page.setDefaultTimeout(8000);
    const external=[],errors=[];
    await page.route('**/*',route=>{
      if(new URL(route.request().url()).origin===base)return route.continue();
      external.push('blocked');return route.abort();
    });
    page.on('pageerror',e=>errors.push(e.message));
    // Capture copy inside this fixture. Leave the system clipboard untouched.
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}}));
    const post=page.waitForResponse(r=>r.url()===base+'/api/public/reach'&&r.request().method()==='POST');
    const response=await page.goto(base+'/publish-games?utm_source=gemini.google.com');
    assert(response.ok());assert.equal(response.headers()['x-robots-tag'],undefined);
    assert.equal(await page.locator('[rel=canonical]').getAttribute('href'),'https://trymecard.com/publish-games');
    assert.equal(await page.locator('.start').getAttribute('href'),'/site.html?utm_source=guide#/publish?category=game');
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    await page.screenshot({path:out+'/guide-'+width+'.png',fullPage:true});
    await page.getByRole('button',{name:'复制提示词'}).click();
    assert.equal(await page.evaluate(()=>window.copied),await page.locator('#instructions').textContent());
    const result=await post;
    assert.equal(result.status(),200);
    const request=result.request(),data=request.postDataJSON();
    assert.equal(data.channel,'ai');assert.equal(data.entry,'guide');
    assert.equal(data.device,width===390?'mobile':'desktop');
    assert(!request.headers().referer&&!request.headers().cookie);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log(width,'visible guide, copy, local Worker, D1 receipt and privacy controls passed');
    await page.close();
  }
  const denied=await fetch(base+'/api/operations/reach');
  assert([401,403,503].includes(denied.status));
  console.log('anonymous operations access denied, local auth unconfigured',denied.status);
}finally{await browser.close();}
