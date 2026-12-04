// Real Chromium SOP/CSP/CORS, public UI, router + SQLite and runtime handlers.
// HTTPS virtual hosts are routed in-process; this is not a DNS/TLS deployment test.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fixture,OWNER,OTHER,handleAPI} from '../helpers/router-fixture.mjs';
import {createGameRuntime} from '../../lib/funtrack/game-runtime-worker.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const cleanup=[],env={APP_ORIGIN:'https://site.test',FUNTRACK_GAME_RUNTIME_ENABLED:'1',GAME_CONTENT_DOMAIN:'tryme-content.test',GAME_CONTENT_DOMAIN_APPROVED:'1',GAME_ASSET_RATE_LIMIT:{limit:async()=>({success:true})},GAME_TICKET_SECRET:'synthetic-runtime-key-not-a-platform-secret-12345',GAME_NETWORK_ORIGINS:JSON.stringify({connect:['https://jsonplaceholder.typicode.com','https://example.org'],script:['https://cdn.jsdelivr.net']}),FUNTRACK_AI_DISABLED:'all',FUNTRACK_VIDEO_PREVIEW_ENABLED:'0'};
let runtime;env.FUNTRACK_GAME_RUNTIME={launch:input=>runtime.launch(input)};
const f=fixture({after:fn=>cleanup.push(fn)},{prepublish:true,bindings:env});
f.bucket.get=async(key,{range}={})=>{const bytes=f.objects.get(key);if(!bytes)return null;const data=range?bytes.slice(range.offset,range.offset+range.length):bytes;return {size:bytes.length,body:new Response(data).body,arrayBuffer:async()=>data.slice().buffer};};
runtime=createGameRuntime({env:()=>env,bucket:()=>f.bucket});
for(const owner of [OWNER,OTHER])await f.api('/api/me/onboarding',{method:'POST',owner,body:{intent:'create',name:owner}});
const out=process.env.GAME_RUNTIME_EVIDENCE||'.preview/game-runtime';await mkdir(out,{recursive:true});
const folder=await mkdtemp(path.join(os.tmpdir(),'tryme-runtime-'));
const app=`window.results={};
(async()=>{try{results.local=await(await fetch(new Request('data/level-'+(3+4)+'.json'))).json();results.xhr=await new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('GET','data/level-7.json');x.onload=()=>resolve(JSON.parse(x.responseText));x.onerror=reject;x.send();});
results.public=await(await fetch('https://jsonplaceholder.typicode.com/todos/1')).json();
try{await fetch('https://example.org/');results.cors='unexpected';}catch{results.cors='blocked';}
try{await fetch('https://site.test/api/me',{credentials:'include'});results.platform='unexpected';}catch{results.platform='blocked';}
try{results.parent=top.document.cookie;}catch{results.parent='blocked';}
try{document.domain='tryme-content.test';results.domainReduced=document.domain==='tryme-content.test';}catch{results.domainReduced=false;}results.cookie=document.cookie;results.storage=localStorage.getItem('platform-token');results.initial=localStorage.getItem('progress');
results.sdk=typeof funtrack.save;results.cdn=typeof _;document.querySelector('#result').textContent=JSON.stringify(results);window.done=true;
}catch(e){window.failure=e.message;}})();
document.querySelector('#save').onclick=()=>localStorage.setItem('progress','level-7');`;
await mkdir(folder+'/data');await writeFile(folder+'/data/level-7.json','{"level":7}');await writeFile(folder+'/app.js',app);
await writeFile(folder+'/index.html','<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js"></script></head><body><h1>Connected fixture</h1><button id="save">Save progress</button><pre id="result"></pre><script src="app.js"></script></body></html>');
await writeFile(folder+'/page2.html',await readFile(folder+'/index.html'));
const browser=await chromium.launch({channel:'chrome',headless:true}),context=await browser.newContext({viewport:{width:1200,height:950}}),requests=[],errors=[],corsErrors=[];let actor=OWNER,work,blockVersion,releaseVersion;
try{
 await context.addCookies([{name:'platform-cookie',value:'synthetic-private-cookie',url:env.APP_ORIGIN,httpOnly:true,secure:true}]);
 await context.addInitScript(()=>{if(location.origin==='https://site.test'){localStorage.setItem('funtrack.locale','en');localStorage.setItem('platform-token','synthetic-private-token');}});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),headers=await req.allHeaders();headers['cf-connecting-ip']='192.0.2.1';if(req.isNavigationRequest())headers['sec-fetch-dest']=req.frame().parentFrame()?'iframe':'document';requests.push({url:req.url(),method:req.method(),origin:headers.origin||null,cookie:headers.cookie||null});
  try{
   if(url.hostname==='jsonplaceholder.typicode.com'||url.hostname==='cdn.jsdelivr.net')return route.continue();
   if(url.hostname==='example.org')return route.continue();
   let response;
   if(url.hostname.endsWith('.tryme-content.test'))response=await runtime.fetch(new Request(req.url(),{method:req.method(),headers}));
   else if(url.origin===env.APP_ORIGIN){
    if(url.pathname==='/api/auth/config')response=Response.json({provider:'sites',configured:true});
    else if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/')){
     headers['oai-authenticated-user-id']=actor;headers['oai-authenticated-user-email']=actor+'@example.test';headers['oai-authenticated-user-full-name']=actor;
     if(url.pathname.startsWith('/media/'))url.pathname='/api'+url.pathname;
     if(blockVersion&&/\/versions$/.test(url.pathname)&&req.method()==='POST')await blockVersion;
     response=await handleAPI(new Request(url,{method:req.method(),headers,...!['GET','HEAD'].includes(req.method())?{body:req.postDataBuffer()}: {}}));
     if(url.pathname==='/api/works'&&req.method()==='POST'&&response.ok)work=(await response.clone().json()).work;
    }else{const file=path.resolve('public','.'+decodeURIComponent(url.pathname));if(!file.startsWith(path.resolve('public')+'/'))throw Error('Path');const types={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png'};response=new Response(await readFile(file),{headers:{'Content-Type':types[path.extname(file)]||'application/octet-stream'}});}
   }else return route.abort();
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  }catch(e){errors.push('route: '+url.pathname+' '+e.message);await route.fulfill({status:500,body:e.message});}
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.text().includes('Access-Control-Allow-Origin'))corsErrors.push(m.text());});
 await page.goto(env.APP_ORIGIN+'/site.html#/publish');await page.locator('[data-runtime-option]:not([hidden])').waitFor();
 await page.locator('input[name=source][value=runtime]').check();await page.locator('[data-runtime-folder]').setInputFiles(folder);
 for(const box of await page.locator('input[data-kind=connect]').all())await box.check();await page.locator('input[data-kind=script]').check();await page.locator('[data-runtime-pack]').click();
 await page.waitForFunction(()=>document.querySelector('[data-runtime-status]').textContent.includes('Files are ready'));
 await page.locator('[data-runtime-preview]').click();
 const game=async()=>{await page.waitForFunction(()=>document.querySelector('dialog iframe')||document.querySelector('#game-frame'));for(let n=0;n<80;n++){const frame=page.frames().find(frame=>frame.url().includes('/p/')&&frame.url().includes('w-'));try{if(frame&&await frame.evaluate(()=>Boolean(window.done)))return frame;if(frame&&await frame.evaluate(()=>window.failure))throw Error(await frame.evaluate(()=>window.failure));}catch(e){if(!e.message.includes('context was destroyed'))throw e;}await new Promise(r=>setTimeout(r,250));}throw Error('No ready game. '+JSON.stringify(errors));};
 const preview=await game();const previewResult=await preview.evaluate(()=>window.results);assert.equal(previewResult.local.level,7);assert.equal(previewResult.xhr.level,7);assert.equal(previewResult.public.id,1);assert.equal(previewResult.cdn,'function');assert.equal(previewResult.cors,'blocked');assert.equal(previewResult.platform,'blocked');assert.equal(previewResult.parent,'blocked');assert.equal(previewResult.domainReduced,false);assert.equal(previewResult.storage,null);assert(!previewResult.cookie.includes('platform-cookie'));assert.equal(previewResult.sdk,'function');
 await page.locator('dialog button').click();
 await page.getByRole('button',{name:'Next',exact:true}).click();await page.locator('#publish-name').fill('Connected browser fixture');await page.locator('#publish-desc').fill('Real local files and public network requests');
 await page.locator('#publish-category').selectOption('game');await page.getByRole('button',{name:'Next',exact:true}).click();
 await page.locator('#publish-form [type=submit]').click();
 await page.waitForURL(/#\/published\//);assert(work);await page.goto(env.APP_ORIGIN+'/site.html#/work/'+work.id);
 await page.locator('[data-action=start-game]').first().click();let playing=await game();assert.equal(await playing.evaluate(()=>results.initial),null);const firstOrigin=new URL(playing.url()).origin;
 await playing.locator('#save').click();await page.waitForFunction(()=>document.querySelector('[data-save-state=saved]'));
 await Promise.all([playing.waitForNavigation(),playing.evaluate(()=>location.reload())]);playing=await game();assert.equal(await playing.evaluate(()=>results.initial),'level-7');
 await Promise.all([playing.waitForNavigation(),playing.evaluate(()=>location.href='page2.html')]);playing=await game();assert.equal(await playing.evaluate(()=>results.initial),'level-7');await playing.evaluate(()=>history.replaceState(null,'','#/level7'));await Promise.all([playing.waitForNavigation(),playing.evaluate(()=>location.reload())]);playing=await game();assert.equal(await playing.evaluate(()=>results.initial),'level-7');assert.equal(await playing.evaluate(()=>location.hash),'#/level7');
 const saved=await f.api('/api/works/'+work.id+'/save');assert.equal(saved.save.data.progress,'level-7');
 await page.reload();await page.locator('[data-action=start-game]').first().click();playing=await game();assert.equal(await playing.evaluate(()=>results.initial),'level-7');assert.equal(new URL(playing.url()).origin,firstOrigin);
 // Updating a connected work uses the same isolated preview and version pipeline.
 await page.goto(env.APP_ORIGIN+'/site.html#/studio/works/'+work.id+'/update');
 await page.locator('#version-runtime-tools:not([hidden])').waitFor();await page.locator('#version-runtime-tools summary').click();
 await writeFile(folder+'/version.txt','v2');await page.locator('[data-runtime-folder]').setInputFiles(folder);
 for(const box of await page.locator('input[data-kind=connect],input[data-kind=script]').all())await box.check();
 await page.locator('[data-runtime-pack]').click();await page.waitForFunction(()=>document.querySelector('[data-runtime-status]').textContent.includes('Files are ready'));
 await page.locator('.version-secondary summary').click();await page.locator('#version-preview').click();await game();await page.locator('dialog button').click();
 await page.locator('#version-notes').fill('Connected version 2');blockVersion=new Promise(resolve=>releaseVersion=resolve);await page.locator('#version-submit').click();assert(await page.locator('[data-runtime-folder]').isDisabled());assert(await page.locator('[data-runtime-pack]').isDisabled());assert(await page.locator('[data-runtime-preview]').isDisabled());releaseVersion();await page.waitForURL(/\/versions$/);
 assert.equal((await f.get(work.id)).work.revision,2);await page.goto(env.APP_ORIGIN+'/site.html#/work/'+work.id);await page.locator('[data-action=start-game]').first().click();playing=await game();assert.equal(await playing.evaluate(()=>results.initial),'level-7');
 // Native host-only cookies cannot survive an account switch into the new origin.
 await playing.evaluate(()=>{document.cookie='work-only=first';});actor=OTHER;
 await page.reload();await page.locator('[data-action=start-game]').first().click();playing=await game();assert.equal(await playing.evaluate(()=>results.initial),null);assert.notEqual(new URL(playing.url()).origin,firstOrigin);assert(!await playing.evaluate(()=>document.cookie.includes('work-only')));
 await playing.evaluate(()=>{const message={channel:'funtrack-game',version:1,type:'save',bridge:new URLSearchParams(location.hash.slice(1)).get('bridge'),save:{data:{forged:'wrong source'}}};top.postMessage(message,'https://site.test');parent.postMessage({...message,bridge:'wrong-nonce'},'https://player.tryme-content.test');});
 await new Promise(resolve=>setTimeout(resolve,3000)); // Beyond the 2500 ms save debounce, not merely before message delivery.
 assert.equal((await f.api('/api/works/'+work.id+'/save',{owner:OTHER})).save,null);
 await page.screenshot({path:out+'/browser.png',fullPage:true});
 // Navigation to the main site is blocked by the trusted shell's frame-src.
 const before=requests.filter(r=>r.url.includes('/platform-navigation-probe')).length;
 await playing.evaluate(()=>{location.href='https://site.test/platform-navigation-probe';});await new Promise(r=>setTimeout(r,400));assert.equal(requests.filter(r=>r.url.includes('/platform-navigation-probe')).length,before);
 assert(!requests.some(r=>r.url.startsWith('https://site.test/api/')&&r.origin?.includes('tryme-content.test')));
 assert(!requests.some(r=>r.url.includes('tryme-content.test')&&(r.cookie||'').includes('platform-cookie')));
 const result={passed:true,transport:'Playwright virtual HTTPS hosts; real browser security and production handlers; public API/CDN fetched live',browser:browser.version(),checks:['folder packaging through public wizard','isolated preview','dynamic fetch Request and XHR','live public JSON and CDN script','CORS denial','platform CSP and parent DOM/cookie/storage isolation','publish and play','save, iframe/page reload, relative HTML and hash navigation','connected version update and preview','account-scoped origins','navigation escape denied','document.domain downgrade denied','wrong source/nonce save rejected'],preview:previewResult,requests:requests.length,corsErrors,errors};await writeFile(out+'/browser.json',JSON.stringify(result,null,2));assert.deepEqual(errors,[]);assert(corsErrors.length>0);console.log(JSON.stringify(result));
}catch(e){console.error(JSON.stringify({errors,requests:requests.slice(-8).map(r=>({...r,url:r.url.slice(0,120)})),pages:await Promise.all(context.pages().map(async p=>({url:p.url(),text:(await p.locator('body').innerText()).slice(0,6000)})))}));throw e;}finally{await browser.close();cleanup.forEach(fn=>fn());await rm(folder,{recursive:true,force:true});}
