// Synthetic local folders, real File input and module Worker. Historical refs
// isolate the #66 worker regression; these are not the collaborator's files.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync, spawn} from 'node:child_process';
import {readFile, mkdir, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {once} from 'node:events';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out=process.env.FOLDER_EVIDENCE || '.preview/folder-upload-diagnostics';
await mkdir(out,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),'folder-upload-diagnostics-'));
async function folder(name,files){const dir=join(temp,name);for(const [path,content] of Object.entries(files)){const dest=join(dir,path);await mkdir(resolve(dest,'..'),{recursive:true});await writeFile(dest,content);}return dir;}
const small=await folder('small',{'index.html':'<html><body><h1>small works</h1><img src="a.svg"></body></html>','a.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>'});
const large=await folder('large',{'index.html':'<html><body><img src="large.png"></body></html>','large.png':Buffer.alloc(20*1024*1024)});
const screenshotCase=await folder('project',{
  'index.html':'<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Ma+Shan+Zheng"></head><body><script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/0.159.0/three.min.js"></script><script>fetch(window.levelPath)</script></body></html>',
  'dist/artifact.html':'<html><body><h1>built artifact</h1></body></html>', 'page.html':'<html>page</html>', 'tests/claude-mock.html':'<html>test</html>', 'worker/public/index.html':'<html>worker</html>',
  'build.mjs':'build()', 'server/server.mjs':'server()', 'src/00-core.js':'core()', 'src/05-data.js':'data()', 'src/06-story.js':'story()',
});
const cache=new Map();
const server=createServer(async(req,res)=>{
  try{
    const [,mode,version,...parts]=new URL(req.url,'http://local').pathname.split('/'),file=parts.join('/');
    if(!['before','pr66','current'].includes(version)) {res.writeHead(404).end();return;}
    if(!file){
      if(mode==='blocked')res.setHeader('Content-Security-Policy',"worker-src 'none'");
      res.setHeader('content-type','text/html; charset=utf-8');
      res.end(`<!doctype html><html><head><meta charset="utf-8"><style>body{font:16px system-ui;padding:24px;max-width:900px}small{display:block}.folder-panel{padding:20px;margin:16px 0;background:#fdf0ec}pre{max-width:100%}select{max-width:100%}</style></head><body><main id="root"></main><script type="module">
        import * as api from './folder-upload.js'; import {setUploadCapabilities} from './import-status.js';
        setUploadCapabilities({enabled:true,maxBytes:100000000});window.api=api;window.state={file:null,pack:null,busy:false};
        const root=document.querySelector('#root');root.innerHTML=api.folderFieldMarkup();
        window.mount=api.mountFolderUpload(root,{getState:()=>state,onPacked(file,pack){state.file=file;state.pack=pack;},onRemove(){state.file=null;state.pack=null;mount.refresh();}});
        window.beats=0;setInterval(()=>beats++,5);window.ready=true;
      </script></body></html>`);return;
    }
    if(file.includes('..')){res.writeHead(404).end();return;}
    if(mode==='missing'&&file==='folder-pack.worker.js'){res.writeHead(404).end('worker absent');return;}
    const key=version+'/'+file;
    let source;
    if(version==='current')source=await readFile(join('public',file));
    else {
      if(!cache.has(key))cache.set(key,execFileSync('git',['show',`${version==='before'?'75934e2':'39fb79d'}:public/${file}`],{maxBuffer:2000000,stdio:['ignore','pipe','pipe']}));
      source=cache.get(key);
    }
    if(mode==='readfail'&&file==='folder-pack.worker.js')source=Buffer.from('File.prototype.arrayBuffer=async function(){throw new DOMException("Synthetic unreadable file","NotReadableError")};\n'+source);
    res.setHeader('content-type','text/javascript');res.end(source);
  }catch{res.writeHead(404).end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const base=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true}),records=[];
try{
  async function check(mode,version,dir,expected){
    const page=await browser.newPage({viewport:{width:1100,height:900}});page.setDefaultTimeout(15000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}/${mode}/${version}/`);await page.waitForFunction(()=>window.ready);
    await page.locator('#folder-input').setInputFiles(dir);
    await page.waitForFunction(()=>!document.querySelector('#folder-input').disabled && document.querySelector('#folder-result').textContent.trim());
    const result=await page.evaluate(()=>({text:document.querySelector('#folder-result').textContent,bytes:state.file?.size||0,entry:state.pack?.entry||null,beats,errors:document.querySelector('pre')?.textContent||null}));
    if(expected==='ok')assert(result.bytes>0,result.text);else{assert.equal(result.bytes,0);assert.match(result.text,expected);}
    records.push({mode,version,folder:dir.split('/').pop(),...result,pageErrors:errors});
    return page;
  }
  for(const version of ['before','pr66','current'])await (await check('normal',version,small,'ok')).close();
  await (await check('blocked','before',small,'ok')).close();
  await (await check('blocked','pr66',small,/没能读取文件夹里的文件/)).close();
  await (await check('blocked','current',small,'ok')).close();
  await (await check('missing','pr66',small,/没能读取文件夹里的文件/)).close();
  await (await check('missing','current',small,'ok')).close();
  const blocked=await check('blocked','current',large,/WORKER_START_FAILED/);
  assert.doesNotMatch(await blocked.locator('#folder-result').innerText(),/没能读取文件夹/);
  await blocked.setViewportSize({width:390,height:844});await blocked.locator('summary').click();
  await blocked.screenshot({path:join(out,'worker-failure-mobile.png'),fullPage:true});await blocked.close();
  await (await check('readfail','current',small,/READ_FAILED/)).close();
  const big=await check('normal','current',large,'ok');
  assert((await big.evaluate(()=>state.file.size))>26*1024*1024);assert((await big.evaluate(()=>beats))>5);await big.close();
  for(const version of ['before','pr66','current']){
    const page=await check('normal',version,screenshotCase,/cdnjs.cloudflare.com/);
    if(version==='current'){
      assert.equal(await page.locator('#folder-entry option').count(),5);
      await page.screenshot({path:join(out,'entry-recovery.png'),fullPage:true});
      await page.locator('#folder-entry').selectOption('dist/artifact.html');await page.locator('[data-folder-pack]').click();
      await page.waitForFunction(()=>state.pack?.entry==='dist/artifact.html');
      assert.match(await page.evaluate(()=>state.file.text()),/built artifact/);
      records.push({mode:'entry-recovery',entry:await page.evaluate(()=>state.pack.entry),ok:true});
    }else assert.equal(await page.locator('#folder-entry').count(),0);
    await page.close();
  }
  // Exercise handoff through the real publish form/router/SQLite as well as
  // the isolated field above. Accounts and object storage are local fixtures.
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const appPort=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const appBase=`http://127.0.0.1:${appPort}`;
  const fixture=spawn(process.execPath,['tests/fixtures/game-save-browser-server.mjs'],{env:{...process.env,CREATOR_WORKSPACE_PORT:String(appPort)},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((resolve,reject)=>{
      let log='';const timer=setTimeout(()=>reject(Error('Fixture timeout: '+log)),15000);
      fixture.once('error',error=>{clearTimeout(timer);reject(error);});
      fixture.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exit: '+code+' '+log));});
      fixture.stderr.on('data',chunk=>log+=chunk);
      fixture.stdout.on('data',chunk=>{log+=chunk;if(log.includes('Workspace fixture:')){clearTimeout(timer);resolve();}});
    });
    const page=await browser.newPage({viewport:{width:390,height:844}}),pageErrors=[];
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.route('**/folder-pack.worker.js',route=>route.fulfill({status:404,body:'Synthetic missing worker'}));
    await page.goto(appBase+'/site.html#/publish');
    await page.locator('[name="source"][value="folder"]').check();
    await page.locator('#folder-input').setInputFiles(small);await page.locator('[data-folder-remove]').waitFor();
    assert.match(await page.locator('#folder-result').innerText(),/兼容模式/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:join(out,'app-fallback-mobile.png'),fullPage:true});
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await page.locator('#publish-name').fill('Folder compatibility fixture');
    await page.locator('#publish-desc').fill('Synthetic local regression acceptance');
    await page.locator('#publish-category').selectOption('game');
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await page.locator('[data-media-action="cover:skip"]').click();
    await page.locator('[data-media-action="video:skip"]').click();
    await page.getByRole('button',{name:'确认并发布',exact:true}).click();
    await page.waitForURL(/#\/published\//);
    const appState=await (await page.request.get(appBase+'/__workspace')).json();
    assert(appState.writes.some(item=>item.path==='/api/works'&&item.status===201));assert.deepEqual(pageErrors,[]);
    records.push({mode:'real-publish-form',fallback:true,mobileNoOverflow:true,publishedLocally:true,pageErrors});
    await page.close();
  }finally{fixture.kill('SIGTERM');await once(fixture,'exit');}
  await writeFile(join(out,'browser-results.json'),JSON.stringify({browser:await browser.version(),records},null,2));
  console.log(JSON.stringify({passed:records.length,output:resolve(out),browser:await browser.version()},null,2));
}finally{await browser.close();server.close();await rm(temp,{recursive:true,force:true});}
