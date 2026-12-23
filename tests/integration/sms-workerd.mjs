// Local workerd/D1. The only outbound service is an in-process PNVS double.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {fixture} from '../helpers/router-fixture.mjs';
const {outputFiles}=await build({stdin:{contents:`import {handleAPI} from './lib/funtrack/server.ts';
import {createStandaloneHandler} from './lib/funtrack/standalone-auth.mjs';
export default {fetch:createStandaloneHandler({fetch:handleAPI,createClerkClient:()=>({authenticateRequest:async()=>({status:'signed-out',toAuth(){}})})})}`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers','node:*']});
const origin='https://site.test';
const env={APP_ORIGIN:origin,CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('login.site.test$').toString('base64'),CLERK_SECRET_KEY:'sk_live_test',TRYME_SMS_ENABLED:'1',TRYME_SMS_KEY_ID:'example',TRYME_SMS_KEY_SECRET:'fixture-for-integration',TRYME_SMS_SIGN:'测试签名',TRYME_SMS_PEPPER:'locally-generated-throwaway-fixture-salt'};
let count=0;
const mf=new Miniflare({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],bindings:env,d1Databases:['DB'],r2Buckets:['BUCKET'],outboundService:req=>{
  const u=new URL(req.url);
  if(u.hostname!=='dypnsapi.aliyuncs.com'||!req.headers.get('authorization')?.startsWith('ACS3-HMAC-SHA256 '))return new Response('External network disabled',{status:403});
  count++;
  return Response.json({Code:'OK',Success:true,Model:{OutId:u.searchParams.get('OutId'),VerifyResult:u.searchParams.get('VerifyCode')==='123456'?'PASS':'UNKNOWN'}});
}});
const f=fixture({after:()=>{}});
try{
  const schema=f.database.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
  const db=await mf.getD1Database('DB');for(const row of schema)await db.prepare(row.sql).run();
  await db.prepare('INSERT INTO ft_onboarding_rollout(id,started_at) VALUES(1,1)').run();
  const call=(action,data,cookie)=>mf.dispatchFetch(origin+'/api/auth/sms/'+action,{method:'POST',headers:{'content-type':'application/json','x-funtrack-csrf':'1',origin,...(cookie?{cookie}:{})},body:JSON.stringify(data)});
  const phone='13800000000';
  assert.equal((await (await mf.dispatchFetch(origin+'/api/auth/config')).json()).smsEnabled,true);
  const res=await call('send',{phone});
  const sent=await res.json();assert(sent.id,JSON.stringify(sent.error));
  const double=await call('send',{phone});assert.equal(double.status,429);
  const results=await Promise.all([1,2].map(()=>call('check',{phone,id:sent.id,code:'123456'})));
  assert.deepEqual(results.map(x=>x.status).sort(),[200,400]);
  const cookie=results.find(x=>x.ok).headers.get('set-cookie').split(';')[0];
  const me=await (await mf.dispatchFetch(origin+'/api/me',{headers:{cookie}})).json();
  assert(me.user?.id.startsWith('sms:'),JSON.stringify(me.error));
  assert.equal(me.onboarding.required,true);
  const logout=await call('logout',{},cookie);assert.equal(logout.status,200);
  assert.equal((await mf.dispatchFetch(origin+'/api/me',{headers:{cookie}})).status,401);
  console.log('PASS real workerd, D1, Worker fetch transport (mock PNVS), race control, cookie, me, logout',count);
}finally{await mf.dispose();f.database.close()}
