// Local acceptance: real frontend/router/SQLite, existing synthetic video, no
// cloud browser or model calls. Exercises generation OFF, not a live deployment.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=resolve(process.env.VIDEO_PAUSE_EVIDENCE||'.preview/video-generation-pause');await mkdir(out,{recursive:true});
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
  fixture=spawn(process.execPath,['tests/fixtures/video-pause-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(port),VIDEO_PAUSE_SAMPLE_PATH:sample},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error(log)),15000);fixture.once('error',reject);fixture.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exited '+code+': '+log));});fixture.stderr.on('data',chunk=>{log+=chunk;});fixture.stdout.on('data',chunk=>{log+=chunk;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});});
  for(const [width,locale,source] of [[1440,'zh-CN','html'],[390,'en','folder'],[320,'zh-CN','github']]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await context.addInitScript(locale=>{if(location.origin!=='null')localStorage.setItem('funtrack.locale',locale);},locale);
    const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{if(request.method()==='POST')requests.push({path:new URL(request.url()).pathname,kind:request.postDataJSON?.bind(request)});});
    const api=async path=>(await context.request.get(base+path)).json(),before=await api('/__workspace');
    // Existing private/public media and the real browser player remain usable.
    const previous=(await api('/api/works/'+before.works[0])).work;assert(previous.preview?.url);
    const partial=await context.request.get(base+previous.preview.url,{headers:{Range:'bytes=0-31'}});assert.equal(partial.status(),206);
    await page.goto(base+'/site.html#/studio/works/'+before.works[0]+'/edit');
    const video=page.locator('#work-edit-auto-preview video');await video.waitFor();await video.evaluate(el=>el.play());
    await page.waitForFunction(()=>document.querySelector('#work-edit-auto-preview video')?.currentTime>0.2);
    await video.evaluate(el=>el.pause());
    await page.goto(base+'/site.html#/studio/works/'+before.works[1]+'/edit');
    await page.locator('#work-edit-auto-preview[data-state=paused]').waitFor();assert.equal(await page.locator('[data-auto-preview]').count(),0);
    await page.screenshot({path:out+`/${width}-${locale}-paused.png`,fullPage:true});
    await page.goto(base+'/site.html#/publish');await page.locator('#publish-form').waitFor();
    const html=`<!doctype html><html><body><button>Pause fixture ${source}</button></body></html>`;
    if(source==='html')await page.locator('#game-file').setInputFiles({name:'pause.html',mimeType:'text/html',buffer:Buffer.from(html)});
    if(source==='folder'){
      await page.locator('[name=source][value=folder]').check();
      await page.evaluate(html=>{const file=new File([html],'index.html',{type:'text/html'});Object.defineProperty(file,'webkitRelativePath',{value:'sample/index.html'});const input=document.querySelector('#folder-input');Object.defineProperty(input,'files',{value:[file],configurable:true});input.dispatchEvent(new Event('change',{bubbles:true}));delete input.files;},html);
      await page.locator('[data-folder-remove]').waitFor();
    }
    if(source==='github'){
      await page.route('**/api/imports/github',route=>route.fulfill({json:{filename:'index.html',html,sourceUrl:'https://github.com/local/fixture/blob/main/index.html',repository:'local/fixture',commitSha:'a'.repeat(40),path:'index.html'}}));
      await page.locator('[name=source][value=github]').check();await page.locator('#github-url').fill('https://github.com/local/fixture/blob/main/index.html');await page.locator('#github-read').click();
      await page.waitForFunction(()=>!document.querySelector('#github-read').disabled);
    }
    await page.getByRole('button',{name:/^(下一步|Next)$/}).click();await page.locator('#publish-name').fill('No new recording '+source);await page.locator('#publish-desc').fill('Local verification of video pause.');await page.locator('#publish-category').selectOption('game');
    await page.getByRole('button',{name:/^(下一步|Next)$/}).click();await page.locator('[data-video-paused]').waitFor();
    assert.equal(await page.locator('[data-media-action="video:retry"]').count(),0);assert.equal(await page.locator('[data-media-action="video:skip"]').count(),0);
    await page.locator('#cover-file').setInputFiles('public/examples/orbit.png');
    const submit=page.getByRole('button',{name:/^(确认并发布|Confirm and publish)$/});await page.waitForFunction(()=>!document.querySelector('#publish-form [type=submit]').disabled);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:out+`/${width}-${locale}-publish.png`,fullPage:true});
    await submit.click();await page.locator('.published-result').waitFor();
    const after=await api('/__workspace');assert.equal(after.browserCalls,0);assert.equal(after.videoAttempts,before.videoAttempts);assert.equal(after.videoCaptures,0);assert.deepEqual(after.videoJobs,before.videoJobs);
    records.push({width,locale,source,existingVideoPlayed:true,rangeStatus:206,newVideoAttempts:0,result:'passed'});console.log('Passed video pause:',width,locale,source);await context.close();
  }
  // Inspect actual request bodies rather than treating all captures as videos.
  const videoRequests=requests.filter(request=>{try{return request.path.endsWith('/capture')&&request.kind()?.kind==='video';}catch{return false;}});
  assert.equal(videoRequests.length,0);assert.deepEqual(errors,[]);
}finally{
  await browser.close();if(fixture?.exitCode===null){const closed=once(fixture,'exit');fixture.kill('SIGTERM');await closed;}
  await writeFile(out+'/results.json',JSON.stringify({records,errors,postPaths:requests.map(({path})=>path)},null,2));
}
