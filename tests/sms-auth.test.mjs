import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash, randomUUID } from 'node:crypto';
import {fixture,handleAPI} from './helpers/router-fixture.mjs';
import {createStandaloneHandler} from '../lib/funtrack/standalone-auth.mjs';
import {cleanupSms} from '../lib/funtrack/sms-auth.mjs';
import {createAuthClient} from '../public/auth-client.js';

const origin='https://site.test',phone='13800000000',code='043201';
const user='user_existing',owner='clerk:'+user;
const auth={'X-Funtrack-Expected-User':owner,Authorization:'Bearer fixture'};
const cookieOf=response=>response.headers.get('set-cookie')?.split(';')[0];
const sha=value=>createHash('sha256').update(value).digest('hex');

function setup(t){
  const f=fixture(t),calls=[],tickets=[];
  const env={DB:f.db,APP_ORIGIN:origin,CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('login.site.test$').toString('base64'),
    CLERK_SECRET_KEY:'sk_live_test',TRYME_SMS_ENABLED:'1',TRYME_SMS_SIGN:'测试签名',TRYME_SMS_KEY_ID:'example',
    TRYME_SMS_KEY_SECRET:'fixture-access-secret',TRYME_SMS_PEPPER:'example-only-index-key-for-local-fixtures'};
  const profile={id:user,emailAddresses:[{emailAddress:'old@example.test',verification:{status:'verified'}}]};
  const session={userId:user,status:'active',createdAt:Date.now()};
  const clerk={
    authenticateRequest:async req=>req.headers.get('Authorization')===auth.Authorization?
      {status:'signed-in',isAuthenticated:true,tokenType:'session_token',toAuth:()=>({userId:user,sessionId:'sess_fixture'})}:
      {status:'signed-out',toAuth:()=>null},
    users:{getUser:async id=>{assert.equal(id,user);return profile;}},
    sessions:{getSession:async()=>session},
    signInTokens:{createSignInToken:async data=>{tickets.push(data);return {token:'one-time-ticket'};}},
  };
  let provider;
  async function smsTransport(url,init){
    const {hostname,pathname,protocol,search,searchParams}=new URL(url);
    const h=init.headers,params=Object.fromEntries(searchParams);
    calls.push({params,action:h['x-acs-action']});
    assert.equal(hostname,'dypnsapi.aliyuncs.com');assert.equal(pathname,'/');assert.equal(protocol,'https:');
    assert.equal(init.method,'POST');assert.equal(init.redirect,'manual');
    assert.equal(h['x-acs-version'],'2017-05-25');
    assert.equal(h['x-acs-content-sha256'],sha(''));
    const names='host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version';
    const canonical=names.split(';').map(k=>k+':'+(k==='host'?hostname:h[k])).join('\n')+'\n';
    const stringToSign='ACS3-HMAC-SHA256\n'+sha(['POST','/',search.slice(1),canonical,names,sha('')].join('\n'));
    const expected=createHmac('sha256',env.TRYME_SMS_KEY_SECRET).update(stringToSign).digest('hex');
    assert.equal(h.authorization,'ACS3-HMAC-SHA256 Credential=example,SignedHeaders='+names+',Signature='+expected);
    assert.deepEqual(Object.keys(params),Object.keys(params).sort());
    if(provider)return provider(params);
    return Response.json({Code:'OK',Success:true,Model:{OutId:params.OutId,VerifyResult:params.VerifyCode===code?'PASS':'FAIL'}});
  }
  const handler=createStandaloneHandler({fetch:handleAPI,createClerkClient:()=>clerk,smsTransport});
  const call=(path,init={})=>handler(new Request(env.APP_ORIGIN+path,init),env);
  const api=(action,data={},headers={})=>call('/api/auth/sms/'+action,{method:'POST',headers:{Origin:env.APP_ORIGIN,
    'Content-Type':'application/json','X-Funtrack-CSRF':'1','CF-Connecting-IP':'192.0.2.1',...headers},body:JSON.stringify(data)});
  const send=async (binding=false,number=phone)=>{
    const res=await api(binding?'bind/send':'send',{phone:number},binding?auth:{});
    assert.equal(res.status,200,await res.clone().text());return (await res.json()).id;
  };
  return {...f,env,calls,api,call,send,clerk,tickets,session,profile,provider:fn=>{provider=fn;}};
}

test('feature stays off without the full production configuration, and does not affect Clerk',async t=>{
  const f=setup(t);
  for(const key of ['TRYME_SMS_KEY_ID','TRYME_SMS_KEY_SECRET','TRYME_SMS_SIGN','TRYME_SMS_PEPPER','TRYME_SMS_ENABLED']){
    const saved=f.env[key];delete f.env[key];
    const config=await (await f.call('/api/auth/config')).json();
    assert.equal(config.smsEnabled,undefined);assert.equal(config.provider,'clerk');
    assert.equal((await f.api('send',{phone})).status,503);
    f.env[key]=saved;
  }
  assert.equal((await f.call('/api/me',{headers:auth})).status,200);
  assert.equal(f.calls.length,0);
});

test('pure phone identity can sign in, onboard, publish and sign out without email or disclosing a phone',async t=>{
  const f=setup(t),id=await f.send();
  assert.equal(f.calls[0].action,'SendSmsVerifyCode');
  const params=f.calls[0].params;
  assert.equal(params.TemplateCode,'100001');assert.equal(params.CodeLength,'6');assert.equal(params.ReturnVerifyCode,'false');
  assert.equal(params.CountryCode,'86');assert.equal(params.SignName,f.env.TRYME_SMS_SIGN);
  assert.equal(JSON.parse(params.TemplateParam).code,'##code##');
  assert.equal((await f.api('check',{phone,id,code:'000000'})).status,400);
  const result=await f.api('check',{phone:'+86'+phone,id,code});
  assert.deepEqual(await result.json(),{ok:true});
  assert.equal(f.calls.at(-1).action,'CheckSmsVerifyCode');
  assert.equal(f.calls.at(-1).params.OutId,id);
  const cookie=cookieOf(result);
  assert.match(result.headers.get('set-cookie'),/^__Host-tryme_sms=[a-f0-9]{64}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);
  const headers={cookie,'oai-authenticated-user-id':owner,'oai-authenticated-user-email':'forged@example.org'};
  const config=await (await f.call('/api/auth/config',{headers})).json();
  assert.equal(config.smsEnabled,true);
  const {user:me,onboarding}=await (await f.call('/api/me',{headers})).json();
  assert.equal(config.smsSubject,me.id);
  assert.match(me.id,/^sms:/);assert.equal(onboarding.required,true);
  assert(!JSON.stringify({me,config}).includes(phone));
  const write={...headers,Origin:origin,'X-Funtrack-CSRF':'1','X-Funtrack-Expected-User':me.id,'Idempotency-Key':randomUUID()};
  const onboard=await f.call('/api/me/onboarding',{method:'POST',headers:{...write,'Content-Type':'application/json'},body:JSON.stringify({intent:'create',name:'林'})});
  assert.equal(onboard.status,200);
  const form=new FormData();
  form.set('name','First game');form.set('desc','Created after SMS login');form.set('source','html');
  form.set('file',new File(['<!doctype html><html><body>Welcome</body></html>'],'index.html',{type:'text/html'}));
  const published=await f.call('/api/works',{method:'POST',headers:write,body:form});
  assert.equal(published.status,201,await published.clone().text());
  assert.equal((await published.json()).work.authorId,me.id);
  assert.equal((await f.call('/api/me',{headers:{...headers,'X-Funtrack-Expected-User':owner}})).status,409);
  assert.equal((await f.call('/api/me',{headers:{...headers,...auth}})).status,409);
  const dump=['ft_sms_accounts','ft_sms_sessions','ft_sms_requests'].map(n=>f.database.prepare('SELECT * FROM '+n).all());
  for(const sensitive of [phone,cookie.split('=')[1],'192.0.2.1',f.env.TRYME_SMS_PEPPER])assert(!JSON.stringify(dump).includes(sensitive));
  assert.equal((await f.api('check',{phone,id,code})).status,400);
  const out=await f.api('logout',{},{cookie});
  assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await f.call('/api/me',{headers})).status,401);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  f.env.APP_ORIGIN='https://test.cn';
  const another=await f.api('check',{phone,id:await f.send(),code});
  assert.equal((await (await f.call('/api/me',{headers:{cookie:cookieOf(another)}})).json()).user.id,me.id);
  f.database.prepare('UPDATE ft_sms_sessions SET expires_at=0').run();
  assert.equal((await f.call('/api/me',{headers:{cookie:cookieOf(another)}})).status,401);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=0').run();await cleanupSms(f.db);
  assert.equal(f.count('ft_sms_sessions'),0);assert.equal(f.count('ft_sms_requests'),0);assert.equal(f.count('ft_sms_accounts'),1);
});

test('CSRF, bad numbers, forged users and oversized payloads cannot dispatch SMS',async t=>{
  const f=setup(t);
  for(const value of ['+12025550123','12800000000',13800000000,'',phone+'\n0'])assert.equal((await f.api('send',{phone:value})).status,400);
  assert.equal((await f.api('send',{phone,extra:'x'.repeat(2000)})).status,400);
  assert.equal((await f.api('send',{phone},{Origin:'https://other.test'})).status,403);
  assert.equal((await f.api('send',{phone},{'X-Funtrack-CSRF':'0'})).status,403);
  assert.equal((await f.call('/api/auth/sms/send')).status,405);
  const spoof={'oai-authenticated-user-id':'sms:'+randomUUID(),'oai-authenticated-user-phone-verified':'1'};
  assert.equal((await f.call('/api/me',{headers:spoof})).status,401);
  assert.equal((await f.api('bind/send',{phone},spoof)).status,401);
  assert.equal(f.calls.length,0);
});

test('one atomic reservation covers concurrent sends, per-number attempts, cooldown, daily budgets and expiry',async t=>{
  const f=setup(t);
  const pair=await Promise.all([f.api('send',{phone}),f.api('send',{phone})]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,429]);assert.equal(f.calls.length,1);
  const {id}=await pair.find(r=>r.ok).json();
  assert.equal((await f.api('check',{phone:'13800000001',id,code})).status,400);
  assert.equal((await f.api('bind/check',{phone,id,code},auth)).status,400);
  assert.equal(f.calls.length,1);
  for(let i=0;i<5;i++)assert.equal((await f.api('check',{phone,id,code:'123456'})).status,400);
  assert.equal((await f.api('check',{phone,id,code})).status,400);
  assert.equal(f.calls.length,6);
  f.env.TRYME_SMS_DAY_LIMIT='1';
  assert.equal((await f.api('send',{phone:'13800000002'})).status,429);
  f.env.TRYME_SMS_DAY_LIMIT='100';
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000, attempts=0').run();
  const next=await f.send();
  assert.equal((await f.api('check',{phone,id,code})).status,400);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-301000').run();
  assert.equal((await f.api('check',{phone,id:next,code})).status,400);
  assert.equal(f.count('ft_sms_accounts'),0);
});

test('a double submit issues a single cookie even when both provider responses say PASS',async t=>{
  const f=setup(t),id=await f.send();
  const pair=await Promise.all([f.api('check',{phone,id,code}),f.api('check',{phone,id,code})]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,400]);assert.equal(f.count('ft_sms_sessions'),1);
});

test('an API success alone, an unmatched receipt or provider failure cannot log a user in or leak details',async t=>{
  const f=setup(t),id=await f.send();
  for(const fn of [()=>Response.json({Code:'OK',Success:true}),()=>Response.json({Code:'OK',Success:true,Model:{OutId:'wrong',VerifyResult:'PASS'}}),
    ()=>Response.json({Code:'ERROR',Success:true,Model:{VerifyResult:'PASS'}}),()=>{throw Error('contains '+phone);}]){
    f.provider(fn);
    const res=await f.api('check',{phone,id,code});
    assert(!res.ok);assert(!JSON.stringify(await res.json()).includes(phone));assert.equal(cookieOf(res),undefined);
  }
  assert.equal(f.count('ft_sms_accounts'),0);
});

test('only a recent Clerk session can link a number; subsequent phone login uses a short Clerk ticket',async t=>{
  const f=setup(t);
  f.session.createdAt-=700000;
  assert.equal((await f.api('bind/send',{phone},auth)).status,403);
  f.session.createdAt=Date.now();
  assert.equal((await f.api('bind/send',{phone},{...auth,'X-Funtrack-Expected-User':'other'})).status,409);
  const id=await f.send(true);
  assert.equal(f.calls.at(-1).params.TemplateCode,'100004');
  assert.equal((await f.api('check',{phone,id,code})).status,400);
  assert.equal((await f.api('bind/check',{phone,id,code},auth)).status,200);
  assert.deepEqual(await (await f.api('bind/status',{},auth)).json(),{linked:true});
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  const res=await f.api('check',{phone,id:await f.send(),code});
  assert.equal(cookieOf(res),undefined);
  assert.deepEqual(await res.json(),{ticket:'one-time-ticket'});
  assert.deepEqual(f.tickets,[{userId:user,expiresInSeconds:60}]);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  f.profile.locked=true;
  assert.equal((await f.api('check',{phone,id:await f.send(),code})).status,403);
  assert.equal(f.tickets.length,1);
  f.profile.locked=false;
  assert.equal((await f.api('bind/remove',{},auth)).status,200);
  assert.equal(f.count('ft_sms_accounts'),0);
});

test('linking never transfers ownership of a phone-only account',async t=>{
  const f=setup(t);
  const signed=await f.api('check',{phone,id:await f.send(),code});
  const original=f.database.prepare('SELECT owner_id FROM ft_sms_accounts').get().owner_id;
  assert.equal(signed.status,200);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  const res=await f.api('bind/check',{phone,id:await f.send(true),code},auth);
  assert.equal(res.status,409);
  assert.equal(f.database.prepare('SELECT owner_id FROM ft_sms_accounts').get().owner_id,original);
});

test('phone-only sessions do not require a browser Clerk session, and logout is a same-origin POST',async()=>{
  const id='sms:'+randomUUID(),calls=[],redirects=[];
  const client=createAuthClient({loadClerk:async()=>assert.fail('Clerk should not load'),location:()=>({origin,assign:url=>redirects.push(url)}),
    fetchImpl:async(path,init)=>{calls.push({path,init});return Response.json({provider:'clerk',environment:'production',configured:true,
      publishableKey:'pk_live_'+Buffer.from('login.site.test$').toString('base64'),smsEnabled:true,smsSubject:id});}});
  assert.deepEqual(await client.authHeaders(id),{});
  assert.throws(()=>client.assertAuthAccount(owner),/账号已变化/);
  await client.signOut({returnTo:'https://elsewhere.example/'});
  assert.equal(calls.at(-1).path,'/api/auth/sms/logout');
  assert.equal(calls.at(-1).init.method,'POST');
  assert.deepEqual(redirects,['/site.html#/feed']);
});

test('a changed account index key cannot silently split identities across hosts',async t=>{
  const f=setup(t),id=await f.send();
  assert.equal((await f.api('check',{phone,id,code})).status,200);
  f.env.TRYME_SMS_PEPPER='different-local-configuration-on-the-other-host';
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=0').run();
  assert.equal((await f.api('send',{phone})).status,503);
  assert.equal(f.calls.length,2);
  assert.equal(f.count('ft_sms_accounts'),1);
});

test('MFA and administrative accounts keep their existing login security',async t=>{
  const f=setup(t);
  f.profile.twoFactorEnabled=true;
  assert.equal((await f.api('bind/send',{phone},auth)).status,403);
  f.profile.twoFactorEnabled=false; f.env.FUNTRACK_ADMIN_IDS=owner;
  assert.equal((await f.api('bind/send',{phone},auth)).status,403);
  assert.equal(f.calls.length,0);
});

test('network and phone quotas cover both login and binding, including failed dispatches',async t=>{
  const f=setup(t);
  f.provider(()=>Response.json({Code:'FREQUENCY_FAIL',Success:false},{status:400}));
  for(let i=0;i<8;i++){
    await f.api('send',{phone});
    f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  }
  assert.equal(f.calls.length,8);
  assert.equal((await f.api('bind/send',{phone},auth)).status,429);
  assert.equal(f.calls.length,8);
  for(let i=1;i<=13;i++)await f.api('send',{phone:String(Number(phone)+i)});
  assert.equal(f.calls.length,20);
  assert.equal(f.count('ft_sms_accounts'),0);
});
