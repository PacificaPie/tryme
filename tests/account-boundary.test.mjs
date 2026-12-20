import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,handleAPI} from './helpers/router-fixture.mjs';
import {createAuthClient} from '../public/auth-client.js';

const expected=id=>({'X-Funtrack-Expected-User':id});
test('stale page identity is rejected before profile, interaction and publication writes or receipts',async t=>{
  const f=fixture(t),{work}=await f.publish();
  const comment=(await f.api(`/api/works/${work.id}/comments`,{method:'POST',body:{body:'Seed'}})).comment;
  const paths=[
    ['/api/me/profile','POST',{name:'A draft in B',bio:'Private draft'}],
    [`/api/works/${work.id}/like`,'POST',{liked:true}],
    [`/api/comments/${comment.id}/like`,'POST',{liked:true}],
    [`/api/creators/${OWNER}/follow`,'POST',{following:true}],
    ['/api/works','POST',new FormData()],
    [`/api/works/${work.id}`,'PATCH',new FormData()],
    [`/api/works/${work.id}/discovery`,'PATCH',{action:'hide',expectedRevision:1}],
    ['/api/sessions','POST',{workId:work.id,versionId:work.versionId}],
    ['/api/imports/github','POST',{url:'https://github.com/example/repo'}],
    ['/api/builds','POST',{url:'https://github.com/example/repo'}],
    ['/api/me/avatar','POST',new FormData()],
  ];
  const before=f.database.prepare('SELECT name FROM sqlite_master WHERE type=\'table\'').all().map(({name})=>[name,f.database.prepare(`SELECT * FROM "${name}"`).all()]);
  for(const [path,method,body]of paths){const result=await f.api(path,{method,body,owner:OTHER,extraHeaders:expected(OWNER)});assert.equal(result.status,409,path);assert.equal(result.error.code,'AUTH_SESSION_CHANGED',path);}
  for(const [name,rows]of before)assert.deepEqual(f.database.prepare(`SELECT * FROM "${name}"`).all(),rows,name);
});
test('matching and legacy requests retain auth, CSRF, idempotency and ownership; private reads check expected identity too',async t=>{
  const f=fixture(t),{work}=await f.publish(),path=`/api/works/${work.id}/comments`,key=randomUUID(),body={body:'Original'};
  const accepted=await f.api(path,{method:'POST',body,key,extraHeaders:expected(OWNER)});assert.equal(accepted.status,201);
  assert.equal((await f.api(path,{method:'POST',body,key,owner:OTHER,extraHeaders:expected(OWNER)})).status,409);
  const replay=await f.api(path,{method:'POST',body,key});assert.equal(replay.status,200);assert.equal(replay.comment.id,accepted.comment.id);
  for(const id of ['', ' ', 'x'.repeat(257),OTHER])assert.equal((await f.api('/api/me',{extraHeaders:expected(id)})).status,409);
  assert.equal((await f.api('/api/me',{extraHeaders:expected(OWNER)})).user.id,OWNER);
  const denied=await f.api(path,{method:'POST',body,extraHeaders:{...expected(OWNER),'X-Funtrack-CSRF':''}});assert.equal(denied.status,403);
  const anonymous=await handleAPI(new Request('https://site.test/api/me',{headers:expected(OWNER)}));assert.equal(anonymous.status,401);
  const ownership=await f.api(`/api/works/${work.id}/discovery`,{method:'PATCH',owner:OTHER,body:{action:'hide',expectedRevision:1},extraHeaders:expected(OTHER)});assert.equal(ownership.status,403);
});

// Execute the real site's API boundary, with fake transport and Clerk only.
const source=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
// Keep this transport harness scoped to the API boundary; the notification
// widget mounted immediately after it needs a real DOM and has separate tests.
const apiSource=source.slice(source.indexOf('class ApiError extends Error'),source.indexOf('const notificationCenter='));
function clientHarness(){
  let owner='clerk:a',send=async()=>({ok:true,status:200,json:async()=>({saved:true})});
  const clerk={user:{id:'a'},session:{id:'session-a',getToken:async()=> 'header.payload.signature'},signOut:async()=>{}};
  const auth=createAuthClient({fetchImpl:async()=>({ok:true,json:async()=>({provider:'clerk',configured:true,environment:'test',publishableKey:'pk_test_'+Buffer.from('demo.clerk.accounts.dev$').toString('base64')})}),loadClerk:async()=>clerk});
  // Accessors make every await observe the current account, as the real page does.
  const scope={get draftOwner(){return owner;},get me(){return {id:owner};},authHeaders:auth.authHeaders,assertAuthAccount:(...args)=>auth.assertAuthAccount(...args),fetch:(...args)=>send(...args)};
  const api=Function('scope',`with(scope){${apiSource};return api;}`)(scope);
  return {api,clerk,setOwner:value=>{owner=value;},transport:fn=>{send=fn;}};
}
test('A page cannot submit with B credentials, even when the switch precedes token acquisition',async()=>{
  const h=clientHarness();let requests=0;h.transport(async()=>{requests++;return {ok:true,json:async()=>({})};});
  h.clerk.user={id:'b'};h.clerk.session={id:'session-b',getToken:async()=> 'header.payload.signature'};
  await assert.rejects(h.api('/api/me/profile',{method:'POST',body:{name:'A draft'}}),{code:'AUTH_SESSION_CHANGED'});assert.equal(requests,0);
});
test('account headers bind JSON and multipart writes without changing the body or receipt key',async()=>{
  const h=clientHarness(),form=new FormData();form.set('name','Draft');const sent=[];
  h.transport(async(path,options)=>{sent.push(options);return {ok:true,status:200,json:async()=>({saved:true})};});
  await h.api('/api/works',{method:'POST',headers:{'Idempotency-Key':'receipt-123'},body:form});
  await h.api('/api/me/profile',{method:'POST',body:{name:'Draft'}});
  assert.equal(sent[0].headers['X-Funtrack-Expected-User'],'clerk:a');assert.equal(sent[0].headers['Idempotency-Key'],'receipt-123');assert.equal(sent[0].body,form);assert.equal(sent[0].headers['X-Funtrack-CSRF'],'1');
  assert.deepEqual(JSON.parse(sent[1].body),{name:'Draft'});
});
test('a response completing after a Clerk account switch cannot reach its caller',async()=>{
  const h=clientHarness();let release,started;const gate=new Promise(resolve=>{started=resolve;});
  h.transport(async()=>({ok:true,status:200,json:()=>{started();return new Promise(resolve=>{release=resolve;});}}));
  const pending=h.api('/api/me/profile',{method:'POST',body:{name:'A'}});await gate;h.clerk.user={id:'b'};release({user:{id:'clerk:a',name:'A'}});
  await assert.rejects(pending,{code:'AUTH_SESSION_CHANGED'});
});
test('a late response after the page identity changes cannot reach the new account',async()=>{
  const h=clientHarness();let release,started;const gate=new Promise(resolve=>{started=resolve;});
  h.transport(async()=>{started();return new Promise(resolve=>{release=resolve;});});
  const pending=h.api('/api/works?mine=1');await gate;h.setOwner('clerk:b');release({ok:true,status:200,json:async()=>({works:[{name:'A private draft'}]})});
  await assert.rejects(pending,{code:'AUTH_SESSION_CHANGED'});
});
test('guest public reads stay credential-free',async()=>{
  const h=clientHarness();h.transport(async(path,options)=>{assert.equal(options.credentials,'omit');assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers['X-Funtrack-Expected-User'],undefined);return {ok:true,status:200,json:async()=>({works:[]})};});
  assert.deepEqual(await h.api('/api/public/feed'),{works:[]});
});

test('a stale initial me response cannot hydrate a different current Clerk account',async()=>{
  const h=clientHarness();h.setOwner(null);let release,started;const gate=new Promise(resolve=>{started=resolve;});
  h.transport(async()=>({ok:true,status:200,json:()=>{started();return new Promise(resolve=>{release=resolve;});}}));
  const pending=h.api('/api/me');await gate;h.clerk.user={id:'b'};release({user:{id:'clerk:a',name:'A'}});
  await assert.rejects(pending,{code:'AUTH_SESSION_CHANGED'});
});

const authDenied=(code='AUTH_SESSION_REFRESH_REQUIRED',status=401)=>Response.json({error:{code}},{status});
test('successive uploads recover a stale session once before dispatch, preserving files and publication identity',async()=>{
  const h=clientHarness(), calls=[], tokens=[];
  h.clerk.session.getToken=async options=>{
    tokens.push(options);
    return options?.skipCache?'header.fresh.signature':'header.cached.signature';
  };
  h.transport(async(path,{headers,body})=>{
    calls.push({path,headers:{...headers},body});
    if(calls.length===2)return authDenied();
    return Response.json({saved:true});
  });
  const body=new FormData();
  body.set('game',new File(['second'],'second.html'));
  await h.api('/api/works',{method:'POST',body:new FormData()});
  await h.api('/api/works',{method:'POST',headers:{'Idempotency-Key':'second'},body});
  assert.deepEqual(tokens,[undefined,undefined,{skipCache:true}]);
  assert.equal(calls.length,3);
  assert.equal(calls[2].body,body);
  assert.deepEqual(calls[2].headers,{Authorization:'Bearer header.fresh.signature','X-Funtrack-Expected-User':'clerk:a','X-Funtrack-CSRF':'1','Idempotency-Key':'second'});
});
test('upload authentication recovery is bounded and excludes ambiguous errors',async()=>{
  for(const [code,status,count] of [['AUTH_REQUIRED',401,2],['AUTH_SESSION_REFRESH_REQUIRED',401,2],['UNAUTHORIZED',401,1],['AUTH_REQUIRED',403,1],['RATE_LIMITED',429,1],['AUTH_UNAVAILABLE',503,1]]){
    const h=clientHarness();let calls=0;
    h.transport(async()=>{calls++;return authDenied(code,status);});
    await assert.rejects(h.api('/api/publish-drafts',{method:'POST',body:{name:'demo'}}),{code,status});
    assert.equal(calls,count,code);
  }
});
test('logout, account or session replacement and cancellation prevent a second upload',async()=>{
  for(const action of ['logout','account','session','abort','during-refresh']){
    const h=clientHarness(), controller=new AbortController();let calls=0;
    h.clerk.session.getToken=async options=>{
      if(options?.skipCache&&action==='during-refresh')h.clerk.user.id='b';
      return 'header.payload.signature';
    };
    h.transport(async()=>{
      calls++;
      if(action==='logout')h.clerk.session=null;
      if(action==='account')h.clerk.user.id='b';
      if(action==='session')h.clerk.session={...h.clerk.session,id:'replacement'};
      if(action==='abort')controller.abort();
      return authDenied();
    });
    await assert.rejects(h.api('/api/uploads/part',{method:'PUT',body:new Blob(['part']),signal:controller.signal}),action==='abort'?{name:'AbortError'}:{code:'AUTH_SESSION_CHANGED'});
    assert.equal(calls,1,action);
  }
});
test('upload stages recover an auth refusal, including blob and JSON bodies and agent downloads',async()=>{
  for(const [path,options] of [
    ['/api/me',{}],['/api/uploads/id/parts/1',{method:'PUT',body:new Blob(['part'])}],
    ['/api/ai/cover',{method:'POST',body:{name:'sample'}}],['/api/work-inbox',{method:'POST',body:new FormData()}],
    ['/api/agent/handoffs/id/file',{download:true}],['/api/works/id/versions',{method:'POST',body:new FormData()}]
  ]){
    const h=clientHarness(),calls=[];
    h.transport(async(_,request)=>{
      calls.push(request);
      if(calls.length===1)return authDenied('AUTH_REQUIRED');
      return options.download?new Response('file'):Response.json({ok:true});
    });
    const result=await h.api(path,options);
    assert.equal(calls.length,2,path);
    assert.equal(calls[0].body,calls[1].body);
    if(options.download)assert.equal(await result.text(),'file');
    else assert.equal(result.ok,true);
  }
});
test('no retry on unrelated writes or if Clerk cannot issue a fresh token',async()=>{
  for(const path of ['/api/cards','/api/work-inbox','/api/works']){
    const h=clientHarness();let calls=0,refreshes=0;
    h.clerk.session.getToken=async options=>{
      if(options?.skipCache){refreshes++;return null;}
      return 'header.cached.signature';
    };
    h.transport(async()=>{calls++;return authDenied();});
    await assert.rejects(h.api(path,{method:'POST',body:{}}),{status:401});
    assert.equal(calls,1);
    assert.equal(refreshes,path==='/api/works'?1:0);
  }
});
