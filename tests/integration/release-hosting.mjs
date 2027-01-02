// Manual test. Managed Worker on loopback only, fresh local D1 + R2. See launch checklist.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {packFolder} from '../../public/folder-pack.js';
const base='http://127.0.0.1:18751',owner='qa-'+randomUUID(),other='qa-other',out='.preview/hosting';
await mkdir(out,{recursive:true});
const form=obj=>{const f=new FormData();for(const [k,v] of Object.entries(obj))f.set(k,v);return f;};
const html=label=>'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#071925;color:#def;margin:0;font:18px system-ui}button{padding:12px;font-size:20px;background:#8cebd7;border:0}h2{text-align:center;margin-top:30vh}</style></head><body><button id="tap">Tap 0</button><h2>Tap test · '+label+'</h2><script>let n=0;document.querySelector("button").onclick=e=>e.target.textContent="Tap "+(++n)</script></body></html>';
const file=bytes=>new File([bytes],'game.html',{type:'text/html'});
const cover=new File([await readFile('public/examples/orbit.png')],'cover.png',{type:'image/png'});
async function api(path,body,status=200,{user=owner,key=randomUUID(),bearer,raw=false}={}){
 const binary=body instanceof Uint8Array,isForm=body instanceof FormData;
 const headers=bearer?{Authorization:'Bearer '+bearer}:{
   ...(user?{'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.test','oai-authenticated-user-full-name':user}:{}),
   ...(body?{Origin:base,'X-Funtrack-CSRF':'1','Idempotency-Key':key,...isForm?{}:{'Content-Type':binary?'application/octet-stream':'application/json'}}:{})};
 const res=await fetch(base+path,{method:body?'POST':'GET',headers,body:body&&(binary||isForm?body:JSON.stringify(body)),redirect:'error'});
 if(res.status!==status){
   const txt=await res.text();let err;try{err=JSON.parse(txt).error;}catch{if(!bearer)console.log(txt.slice(0,250));}
   throw Error(path+' got '+res.status+' expected '+status+' '+err?.code+' '+err?.message);
 }
 return raw?res.text():res.json();
}
const guest=path=>api(path,undefined,200,{user:null,raw:true});
const game=id=>guest('/game/'+id+'?guest=1');
const stats=async()=>(await api('/api/operations/reach',undefined,200,{user:'qa-owner'})).totals||{};
async function publish(label,fields){
 const source=fields.url?'url':'html',name='QA '+label+' '+randomUUID().slice(0,8);
 const draft=await api('/api/publish-drafts',form({id:randomUUID(),source,...fields}));
 assert(draft.id&&draft.contentHash);
 await api('/api/publish-drafts/'+draft.id,undefined,404,{user:other});
 const data={name,desc:'Tap the mint button',source,devices:'both',gameplay:'action',draftId:draft.id,coverChoice:'manual',videoChoice:'skip',cover,...fields};
 const key=randomUUID();
 if(label==='single')await api('/api/works',form({...data,gameplay:'invalid'}),422,{key});
 const {work}=await api('/api/works',form(data),201,{key});
 assert.equal(work.category,'game');assert.equal(work.gameplay,'action');
 assert.equal((await api('/api/works',form(data),200,{key})).work.id,work.id);
 const saved=JSON.parse(await guest('/api/public/works/'+work.id)).work;
 if(!fields.url)assert((await game(saved.versionId)).includes('Tap test · '+label));else assert.equal(saved.url,fields.url);
 console.log('PASS',label,'draft, owner gate, publish, replay and public read');
 return saved;
}
await api('/api/operations/reach',undefined,401,{user:null});
await api('/api/operations/reach',undefined,403,{user:other});
const first=await publish('single',{file:file(html('single'))});
const versions='/api/works/'+first.id+'/versions',update=form({file:file(html('updated-game')),expectedRevision:1,releaseNotes:'Mint version'});
await api(versions,update,403,{user:other});
// Verify the local worker is still serving after rejection of a multipart body.
await api('/api/operations/insights',undefined,401,{user:null});
await api('/api/operations/insights',undefined,403,{user:other});
const v2=await api(versions,update,201);
assert.equal((await api(versions)).currentVersionId,v2.version.id);
assert((await game(v2.version.id)).includes('updated-game'));
await api('/game/'+first.versionId+'?guest=1',undefined,401,{user:null});
assert((await api('/game/'+first.versionId,undefined,200,{raw:true})).includes('Tap test · single'));
const card=await api('/api/cards',{name:'QA',template:'fold',workIds:[first.id]},201);
assert((await guest('/c/'+card.card.id)).includes(first.name));
console.log('PASS version, owner gate, history and card');
const packed=packFolder({'index.html':html('folder').replace('</head>','<link rel="stylesheet" href="style.css"></head>'),'style.css':'h2{color:gold}'});
assert(packed.ok&&packed.html.includes('gold'));
const folder=await publish('folder',{file:file(packed.html)});
const {code,handoff}=await api('/api/agent/handoffs',{},201);
const agent=form({name:'Mint',desc:'Tap mint',devices:'both',file:file(html('agent'))});
await api('/api/agent/upload',agent,201,{bearer:code});
const handoffPath='/api/agent/handoffs/'+handoff.id;
const incoming=await api(handoffPath+'/file',undefined,200,{raw:true});
assert(incoming.includes('Tap test · agent'));
await api(handoffPath+'/claim',{});
await publish('agent',{file:file(incoming)});
await publish('link',{url:'https://example.com/game'});
const {uploads}=await api('/api/uploads/capabilities');
assert(uploads.enabled);
const bytes=Buffer.from(html('multipart').replace('</body>','<!--'+'x'.repeat(17*1024*1024)+'--></body>'));
const chunks=Array.from({length:Math.ceil(bytes.length/uploads.partBytes)},(_,i)=>bytes.subarray(i*uploads.partBytes,(i+1)*uploads.partBytes));
const {id:uploadId}=await api('/api/uploads',{id:randomUUID(),name:'game.html',size:bytes.length,parts:chunks.map(c=>createHash('sha256').update(c).digest('hex'))},201);
for(const n of [2,1,2,3])await api('/api/uploads/'+uploadId+'/parts/'+n,chunks[n-1]);
await api('/api/uploads/'+uploadId+'/complete',{});
await publish('multipart',{uploadId});
console.log('PASS multipart 17 MiB out-of-order, repeated part and completed read');
const prior=await stats();
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
 for(const mobile of [true,false]){
  const page=await browser.newPage({reducedMotion:'reduce',isMobile:mobile,hasTouch:mobile,locale:'zh-CN',viewport:mobile?{width:390,height:844}:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  page.on('pageerror',e=>console.error(e.message.slice(0,100)));
  const click=el=>mobile?el.tap():el.click();
  try{
    for(const work of [first,folder]){
      if(work===first)await page.goto(base+'/site.html#/work/'+work.id);
      else await page.evaluate(id=>{location.hash='/work/'+id;},work.id);
      await click(page.locator('[data-action=start-game]').first());
      const button=page.frameLocator('#game-frame').locator('#tap');
      const confirm=page.getByText('不登录，直接玩',{exact:true});
      await Promise.race([button.waitFor(),confirm.waitFor()]);
      if(await confirm.isVisible())await click(confirm);
      await page.locator('[data-game-status=ready]').waitFor();
      await button.waitFor();
      await click(button);await page.waitForTimeout(600);await click(button);
      if(work===first)await page.waitForTimeout(4900);
      await click(button);assert.equal(await button.innerText(),'Tap 3');
      await page.waitForTimeout(850);
      if(work===first)await page.screenshot({path:out+'/'+(mobile?'touch':'desktop')+'.png'});
    }
  }catch(error){await page.screenshot({path:out+'/failed.png'});throw error;}
  await page.close();
 }
 const totals=await stats();
 const actual=await api('/api/operations/insights',undefined,200,{user:'qa-owner'});
 for(const section of ['catalog','reservations','system','ledger'])assert.equal(actual[section].state,'ok',section);
 assert(actual.catalog.published>=4);
 assert.equal(actual.system.inventoryReady,1);
 assert(actual.reservations.retained>=1);
 assert(actual.ledger.rows.some(row=>row.audience==='guest'&&row.starts>=4));
 assert(!JSON.stringify(actual).includes(owner));
 console.log('PASS D1 supply, inventory, reservations and separate guest event ledger',actual.catalog,actual.reservations);

 for(const key of ['allStarts','allEngaged','second'])assert(totals[key]>=(prior[key]||0)+2,key);
 console.log('PASS desktop and mobile touch, top left button, sustained input and second game, admin only');
}finally{await browser.close();}
