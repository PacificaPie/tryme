// Local only: real router + SQLite, synthetic data and optional binding latency.
// Run from the checkout to measure (including an unchanged baseline checkout):
// node /path/to/this/script.mjs [--latency] > result.json
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';

const {fixture,handleAPI,gameResponse}=await import(pathToFileURL(resolve('tests/helpers/router-fixture.mjs')));
const {createStandaloneHandler}=await import(pathToFileURL(resolve('lib/funtrack/standalone-auth.mjs')));
const delayed=process.argv.includes('--latency'),samples=Number(process.env.SAMPLES||20),workCount=Number(process.env.WORKS||300),eventCount=Number(process.env.EVENTS||120000);
assert(workCount>=3&&samples>=2&&eventCount>=0);
const wait=ms=>ms?new Promise(resolve=>setTimeout(resolve,ms)):Promise.resolve();
const cleanup=[],f=fixture({after:fn=>cleanup.push(fn)}),owner='clerk:user_owner';
const at='2026-01-01T00:00:00.000Z',works=[];
f.database.exec('BEGIN');
for(let i=0;i<workCount;i++)works.push(f.seed({id:'work-'+String(i).padStart(8,'0'),owner:i%3?owner:'clerk:user_other'}));
const event=f.database.prepare('INSERT INTO ft_events(id,client_event_id,actor_id,work_id,version_id,event_type,received_at) VALUES(?,?,?,?,?,?,?)');
for(let i=0;i<eventCount;i++){
  const work=works[i%works.length],id='event-'+i;
  event.run(id,id,i%7?owner:'reader',work.id,work.versionId,i%10?'external_open':'work_view',at);
}
for(const work of works){
  f.database.prepare('INSERT INTO ft_work_likes VALUES(?,?,?)').run(work.id,'reader',at);
  f.database.prepare('UPDATE ft_work_discovery SET category=? WHERE work_id=?').run('game',work.id);
}
const card='11111111-1111-4111-8111-111111111111';
f.database.prepare('INSERT INTO ft_cards(id,author_id,snapshot_json,created_at) VALUES(?,?,?,?)').run(card,owner,JSON.stringify({id:card,authorId:owner,name:'Creator',template:'wall',works:works.slice(0,3).map(w=>({...w,name:'Game',source:'html'}))}),at);
f.database.exec('COMMIT');

let current=null;
// Measure actual synchronous SQL separately from injected service latency.
const prepareSQLite=f.database.prepare.bind(f.database);
f.database.prepare=query=>{
  const statement=prepareSQLite(query);
  for(const method of ['get','all','run']){
    const execute=statement[method].bind(statement);
    statement[method]=(...values)=>{
      const start=performance.now();try{return execute(...values);}finally{if(current)current.sql.push({query,values,ms:performance.now()-start});}
    };
  }
  return statement;
};
async function span(kind,label,ms,run){
  const record=current,entry={kind,label,start:performance.now()};
  if(record)record.spans.push(entry);
  try{await wait(ms);return await run();}finally{entry.end=performance.now();}
}
const prepare=f.db.prepare.bind(f.db),batch=f.db.batch.bind(f.db),get=f.bucket.get.bind(f.bucket);
f.db.prepare=query=>{
  const statement=prepare(query);
  for(const method of ['first','all','run']){
    const execute=statement[method].bind(statement);
    statement[method]=()=>span('d1',query,delayed?8:0,execute);
  }
  return statement;
};
f.db.batch=statements=>span('d1','batch',delayed?8:0,()=>batch(statements));
f.bucket.get=key=>span('r2','get',delayed?20:0,()=>get(key));
const env={APP_ORIGIN:'https://site.test',CLERK_TEST_MODE:'1',CLERK_PUBLISHABLE_KEY:'pk_test_Y2xlcmsuZXhhbXBsZS50ZXN0JA',CLERK_SECRET_KEY:'sk_test_fixture'};
const handler=createStandaloneHandler({fetch:request=>new URL(request.url).pathname.startsWith('/game/')?gameResponse(request,new URL(request.url).pathname.split('/').pop()):handleAPI(request),createClerkClient:()=>({
  authenticateRequest:()=>span('auth','authenticateRequest',delayed?2:0,async()=>({status:'signed-in',isAuthenticated:true,tokenType:'session_token',headers:new Headers(),toAuth:()=>({userId:'user_owner',sessionId:'sess_fixture'})})),
  users:{getUser:()=>span('auth','getUser',delayed?25:0,async()=>({id:'user_owner',firstName:'Creator',lastName:'',banned:false,locked:false,primaryEmailAddressId:'email_1',emailAddresses:[{id:'email_1',emailAddress:'owner@example.test',verification:{status:'verified'}}]}))},
})});
const routes={
  'guest-likes':'/api/public/discover?sort=likes&limit=5',
  'guest-recommended':'/api/public/discover?sort=recommended&category=game&limit=8',
  'signed-recommended':'/api/discover?sort=recommended&category=game&limit=8',
  'signed-work':'/api/works/'+works[1].id,
  'guest-card':'/api/public/cards/'+card,
  'signed-card':'/api/cards/'+card,
  'signed-game':'/game/'+works[1].versionId,
};
// An optional loopback-only endpoint for real browser transport measurements.
// Clerk, D1 transport and R2 remain the same explicitly synthetic bindings.
if(process.argv.includes('--serve')){
  const server=createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'){res.writeHead(405);res.end();return;}
      if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Backend transport fixture</title>');return;}
      if(req.url==='/fixture-routes'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(routes));return;}
      if(!Object.values(routes).includes(req.url)){res.writeHead(404);res.end();return;}
      const start=performance.now(),response=await handler(new Request('https://site.test'+req.url),env,{}),body=Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status,{...Object.fromEntries(response.headers),'Server-Timing':`fixture;dur=${(performance.now()-start).toFixed(3)}`});res.end(body);
    }catch{res.writeHead(500);res.end('Fixture failed');}
  });
  server.listen(Number(process.env.PORT||8793),'127.0.0.1',()=>console.error('Backend fixture ready'));
  process.once('SIGTERM',()=>server.close(()=>{for(const close of cleanup)close();process.exit(0);}));
  await new Promise(()=>{});
}
function union(spans){
  const intervals=spans.map(x=>[x.start,x.end]).sort((a,b)=>a[0]-b[0]);let total=0,end=0;
  for(const [a,b] of intervals){total+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);}return total;
}
const median=values=>{const s=[...values].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const results={environment:'Node '+process.version+'; in-memory SQLite; synthetic accounts; no live Clerk/R2',works:works.length,events:eventCount,samplesPerRoute:samples,delays:delayed?{d1:8,r2:20,authVerify:2,authProfile:25}:null,routes:{}};
for(const [name,path] of Object.entries(routes)){
  const records=[];
  for(let i=0;i<samples;i++){
    current={sql:[],spans:[]};const start=performance.now();
    const response=await handler(new Request('https://site.test'+path),env,{}),ready=performance.now(),body=await response.text(),end=performance.now();
    assert.equal(response.status,200,name+': '+body);
    const record=current;current=null;
    const output=body.startsWith('{')?JSON.parse(body):null;
    // IDs of seeded versions vary by fixture; normalize for comparison.
    const contract=output?.works?.map(w=>({id:w.id,likes:w.likesCount,comments:w.commentsCount,views:w.viewsCount,liked:w.likedByMe,favorite:w.favoritedByMe}))||output?.card?.stats||null;
    records.push({totalMs:end-start,handlerMs:ready-start,bodyMs:end-ready,bindingWallMs:union(record.spans),computeAndSerializeMs:ready-start-union(record.spans),sqlMs:record.sql.reduce((n,q)=>n+q.ms,0),sqlStatements:record.sql.length,d1:record.spans.filter(s=>s.kind==='d1').length,r2:record.spans.filter(s=>s.kind==='r2').length,auth:record.spans.filter(s=>s.kind==='auth').length,bytes:Buffer.byteLength(body),contract});
    if(i===0){
      results.routes[name]={path:path.replace(works[1].versionId,'<version>'),cache:response.headers.get('cache-control'),trace:record.spans.map(s=>({...s,start:s.start-start,end:s.end-start})),queries:record.sql.map(q=>({...q,plan:prepareSQLite('EXPLAIN QUERY PLAN '+q.query).all(...q.values)}))};
    }
  }
  const out=results.routes[name];out.first=records[0];out.warmMedians=Object.fromEntries(['totalMs','handlerMs','bodyMs','bindingWallMs','computeAndSerializeMs','sqlMs','sqlStatements','d1','r2','auth','bytes'].map(k=>[k,median(records.slice(1).map(r=>r[k]))]));out.samples=records;
  out.contractHash=createHash('sha256').update(JSON.stringify(records[0].contract)).digest('hex');
}
try{results.viewIndex=prepareSQLite("SELECT SUM(pgsize) bytes,SUM(ncell) cells FROM dbstat WHERE name='ft_events_view_work_received'").get();}catch{results.viewIndex=null;}
for(const close of cleanup)close();
console.log(JSON.stringify(results,null,2));
