// Local acceptance: real frontend/router/SQLite, existing synthetic video, no
// cloud browser or model calls. Exercises generation OFF, not a live deployment.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=resolve(process.env.PUBLISH_FLOW_EVIDENCE||'.preview/publish-flow');await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),records=[],errors=[],requests=[];
let fixture;
try{
  // Build a valid tiny MP4 on a canvas, without recording any user screen.
  const samplePage=await browser.newPage();
  const bytes=await samplePage.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const g=canvas.getContext('2d');
    const stream=canvas.captureStream(12),chunks=[],recorder=new MediaRecorder(stream,{mimeType:'video/mp4'});
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const done=new Promise(resolve=>recorder.onstop=resolve);recorder.start(100);let n=0;
    const draw=()=>{g.fillStyle='#12202d';g.fillRect(0,0,320,180);g.fillStyle='#eee';g.font='20px sans-serif';g.fillText('Existing video fixture',28,70);g.fillRect(28+(n++%200),100,30,12);};draw();const timer=setInterval(draw,80);
    await new Promise(resolve=>setTimeout(resolve,6500));recorder.stop();await done;clearInterval(timer);stream.getTracks().forEach(track=>track.stop());
    return [...new Uint8Array(await new Blob(chunks,{type:'video/mp4'}).arrayBuffer())];
  });await samplePage.close();const sample=out+'/existing-video.mp4';await writeFile(sample,Buffer.from(bytes));
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base=`http://127.0.0.1:${port}`;
  fixture=spawn(process.execPath,['tests/fixtures/publish-flow-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(port),VIDEO_PAUSE_SAMPLE_PATH:sample},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.once('error',reject);fixture.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exited '+code+': '+log));});fixture.stderr.on('data',chunk=>{log+=chunk;});fixture.stdout.on('data',chunk=>{log+=chunk;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});});
  for(const [width,locale,source] of [[1440,'zh-CN','html'],[390,'en','folder'],[320,'zh-CN','github'],[390,'en','url'],[1440,'en','build']]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await context.addInitScript(locale=>{if(location.origin!=='null')localStorage.setItem('funtrack.locale',locale);},locale);
    const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{if(request.method()==='POST')requests.push({path:new URL(request.url()).pathname,kind:request.postDataJSON?.bind(request)});});
    const api=async path=>(await context.request.get(base+path)).json(),before=await api('/__workspace');
    // Existing private/public media and the real browser player remain usable.
    const previous=(await api('/api/works/'+before.works[0])).work;assert(previous.preview?.url);
    const partial=await context.request.get(base+previous.preview.url,{headers:{Range:'bytes=0-31'}});assert.equal(partial.status(),206);
    await page.goto(base+'/site.html#/feed');
    const video=page.locator(`video[data-preview-src="${previous.preview.url}"]`);
    await video.waitFor({state:'attached'});await video.evaluate(el=>{el.src=el.dataset.previewSrc;return el.play();});
    await page.waitForFunction(()=>[...document.querySelectorAll('video')].some(v=>v.currentTime>0.2));await video.evaluate(el=>el.pause());
    await page.goto(base+'/site.html#/publish');await page.locator('#publish-form').waitFor();
    await page.route('**/api/uploads/capabilities',route=>route.fulfill({json:{uploads:{enabled:true,maxBytes:100000000}}}));
    await page.reload();await page.locator('#publish-form').waitFor();
    assert.equal(await page.locator('a[href="/examples/more.html"]').count(),0);
    const html=`<!doctype html><html><body><button>Pause fixture ${source}</button></body></html>`;
    if(source==='html')await page.locator('#game-file').setInputFiles({name:'pause.html',mimeType:'text/html',buffer:Buffer.from(html)});
    if(source==='folder'){
      await page.locator('[name=source][value=folder]').check();
      await page.evaluate(html=>{const file=new File([html],'artifact.html',{type:'text/html'});Object.defineProperty(file,'webkitRelativePath',{value:'sample/dist/artifact.html'});const input=document.querySelector('#folder-input');Object.defineProperty(input,'files',{value:[file],configurable:true});input.dispatchEvent(new Event('change',{bubbles:true}));delete input.files;},html);
      await page.locator('[data-folder-remove]').waitFor();
    }
    if(source==='github'){
      await page.route('**/api/imports/github',route=>route.fulfill({json:{filename:'index.html',html,sourceUrl:'https://github.com/local/fixture/blob/main/index.html',repository:'local/fixture',commitSha:'a'.repeat(40),path:'index.html'}}));
      await page.locator('[name=source][value=github]').check();await page.locator('#github-url').fill('https://github.com/local/fixture/blob/main/index.html');await page.locator('#github-read').click();
      await page.waitForFunction(()=>!document.querySelector('#github-read').disabled);
    }
    if(source==='url'){await page.locator('[name=source][value=url]').check();await page.locator('#publish-url').fill('https://example.com/publish-fixture');}
    if(source==='build'){
      await page.route('**/api/builds/capabilities',route=>route.fulfill({json:{online:true}}));
      await page.route('**/api/builds',route=>route.fulfill({json:{build:{id:before.buildId,status:'ready',repository:'local/build',commitSha:'b'.repeat(40),artifactBytes:100}}}));
      await page.locator('[name=source][value=github]').check();await page.locator('#github-url').fill('https://github.com/local/build');await page.locator('#github-read').click();await page.waitForFunction(()=>!document.querySelector('#github-read').disabled);
    }
    if(source!=='url'){
      const prompt=await page.locator('#publish-prompts textarea').inputValue();assert.match(prompt,source==='github'||source==='build'?/16 MiB/:/100 MB/);assert.doesNotMatch(prompt,/自动截|screenshot about|undefined/);
    }
    await page.getByRole('button',{name:/^(下一步|Next)$/}).click();await page.locator('#publish-name').fill('Publication fixture '+source);await page.locator('#publish-desc').fill('Local verification of publishing.');await page.locator('#publish-category').selectOption('game');
    await page.getByRole('button',{name:/^(下一步|Next)$/}).click();
    assert.equal(await page.locator('[data-media-action],#publish-cover-draft,video').count(),0);
    const image=Buffer.alloc(4*1024*1024);(await readFile('public/examples/orbit.png')).copy(image);
    if(source!=='url'&&source!=='build'){
      await page.locator('#cover-file').setInputFiles({name:'four-mib.png',mimeType:'image/png',buffer:image});
      await page.waitForFunction(()=>document.querySelector('#cover-preview').naturalWidth>0);
      await page.locator('#cover-file').setInputFiles({name:'too-large.png',mimeType:'image/png',buffer:Buffer.concat([image,Buffer.from([0])])});assert.match(await page.locator('#publish-error').innerText(),/4 MiB/);
      await page.locator('#cover-file-remove').click();await page.waitForFunction(()=>document.querySelector('#cover-preview').hidden);
      await page.locator('#cover-file').setInputFiles({name:'four-mib.png',mimeType:'image/png',buffer:image});
    }
    // Restore an actual IndexedDB cover/file alongside legacy failed media choices.
    if(source==='html'||source==='folder'){
      await page.waitForFunction(()=>!document.querySelector('#publish-form [type=submit]').disabled);
      const draftId=await page.evaluate(()=>{const key=Object.keys(sessionStorage).find(k=>k.startsWith('funtrack.real.publish:'));const d=JSON.parse(sessionStorage.getItem(key));const id=d.upload.id;d.media={...d.upload,coverChoice:'candidate',videoChoice:'candidate',coverCaptureId:'missing',videoCaptureId:'missing',cover:{status:'failed'},video:{status:'running'}};delete d.upload;sessionStorage.setItem(key,JSON.stringify(d));return id;});
      await page.reload();await page.waitForFunction(()=>document.querySelector('#publish-form [type=submit]')?.disabled===false);
      assert.equal(await page.evaluate(()=>{const key=Object.keys(sessionStorage).find(k=>k.startsWith('funtrack.real.publish:'));return JSON.parse(sessionStorage.getItem(key)).upload.id;}),draftId);
      await page.waitForFunction(()=>document.querySelector('#cover-preview').naturalWidth>0);
    }
    if(source==='html'){
      await page.route('**/api/ai/capabilities',route=>route.fulfill({json:{capabilities:{cover:{enabled:true,remaining:1},polish:{enabled:false,remaining:0}}}}));
      await page.route('**/api/ai/cover',route=>route.fulfill({json:{image:{mime:'image/png',base64:image.toString('base64')}}}));
      await page.reload();await page.locator('#publish-ai-cover [data-ai-run]').click();await page.locator('#publish-ai-cover [data-ai-use]').click();
    }
    const submit=page.getByRole('button',{name:/^(确认并发布|Confirm and publish)$/});await page.waitForFunction(()=>!document.querySelector('#publish-form [type=submit]').disabled);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:out+`/${width}-${locale}-${source}-publish.png`,fullPage:true});
    await submit.click();await page.locator('.published-result').waitFor();assert.equal(await page.locator('[data-media-action],#publish-cover-draft').count(),0);
    const workId=new URL(page.url()).hash.split('/').at(-1),published=(await api('/api/works/'+workId)).work;
    assert.equal(Boolean(published.coverUrl),!['url','build'].includes(source));assert(!published.preview);
    if(source==='html'){
      const coverResponse=await context.request.get(base+published.coverUrl);assert.equal((await coverResponse.body()).length,image.length);
      await page.goto(base+'/site.html#/studio/works/'+workId+'/edit');await page.locator('#work-edit-cover').waitFor();
      assert.equal(await page.locator('#work-edit-external-cover,#work-edit-auto-preview,[data-media-action]').count(),0);
      await page.locator('#work-edit-cover').setInputFiles({name:'edit.png',mimeType:'image/png',buffer:image});await page.locator('#work-edit-name').fill('Edited publication fixture');
      await page.screenshot({path:out+'/edit-four-mib.png',fullPage:true});await page.locator('#work-edit-submit').click();await page.waitForURL(url=>url.hash==='#/studio/works');
      const edited=(await api('/api/works/'+workId)).work;assert.equal(edited.name,'Edited publication fixture');assert.equal((await context.request.get(base+edited.coverUrl)).status(),200);
      await page.goto(base+'/site.html#/studio/works/'+workId+'/update');await page.locator('#version-file').setInputFiles({name:'v2.html',mimeType:'text/html',buffer:Buffer.from(html.replace('Pause fixture','Version two fixture'))});await page.locator('#version-notes').fill('Second version');await page.locator('.version-options summary').click();await page.locator('#version-cover').setInputFiles({name:'version.png',mimeType:'image/png',buffer:image});await page.locator('#version-submit').click();await page.waitForURL(/\/versions/);
      const versioned=(await api('/api/works/'+workId)).work;assert.equal(versioned.version,'v2');assert.equal((await context.request.get(base+versioned.coverUrl)).status(),200);
    }
    const after=await api('/__workspace');assert.equal(after.browserCalls,0);assert.equal(after.videoAttempts,before.videoAttempts);assert.equal(after.videoCaptures,0);assert.equal(after.coverCaptures,0);assert.deepEqual(after.videoJobs,before.videoJobs);
    records.push({width,locale,source,existingVideoPlayed:true,rangeStatus:206,newVideoAttempts:0,coverBytes:!['url','build'].includes(source)?4194304:0,restoredDraft:['html','folder'].includes(source),result:'passed'});console.log('Passed publish flow:',width,locale,source);await context.close();
  }
  // Inspect actual request bodies rather than treating all captures as videos.
  const videoRequests=requests.filter(request=>request.path.endsWith('/capture'));
  assert.equal(videoRequests.length,0);assert.deepEqual(errors,[]);
}finally{
  await browser.close();if(fixture?.exitCode===null){const closed=once(fixture,'exit');fixture.kill('SIGTERM');await closed;}
  await writeFile(out+'/results.json',JSON.stringify({records,errors,postPaths:requests.map(({path})=>path)},null,2));
}
