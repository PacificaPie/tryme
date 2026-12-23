// Offline Chromium exercise. Static files and the Worker run locally. Only
// Clerk and PNVS are simulated. No production cookies, credentials or SMS.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fixture,handleAPI} from '../helpers/router-fixture.mjs';
import {createStandaloneHandler} from '../../lib/funtrack/standalone-auth.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const out='.preview/sms';await mkdir(out,{recursive:true});
const errors=[],close=[];
const f=fixture({after:fn=>close.push(fn)});
const profile={id:'user_fixture',emailAddresses:[{emailAddress:'example@example.test',verification:{status:'verified'}}]};
const client={
  authenticateRequest:async req=>req.headers.get('authorization')==='Bearer header.test.signature'?
    {status:'signed-in',isAuthenticated:true,tokenType:'session_token',toAuth:()=>({userId:profile.id,sessionId:'sess_test'})}:
    {status:'signed-out',toAuth:()=>null},
  users:{getUser:async()=>profile},
  sessions:{getSession:async()=>({status:'active',createdAt:Date.now(),userId:profile.id})},
  signInTokens:{createSignInToken:async()=>({token:'test-ticket'})}
};
const handler=createStandaloneHandler({
  fetch:handleAPI,createClerkClient:()=>client,
  smsTransport:async url=>{
    const q=new URL(url).searchParams;
    return Response.json({Code:'OK',Success:true,Model:{OutId:q.get('OutId'),VerifyResult:q.get('VerifyCode')==='012345'?'PASS':'FAIL'}});
  },
});
const key='pk_live_'+Buffer.from('login.example.test$').toString('base64');
const env={DB:f.db,CLERK_PUBLISHABLE_KEY:key,CLERK_SECRET_KEY:'sk_live_test',
  TRYME_SMS_ENABLED:'1',TRYME_SMS_KEY_ID:'fixture',TRYME_SMS_KEY_SECRET:'local-only',
  TRYME_SMS_PEPPER:'locally-generated-throwaway-fixture-salt',TRYME_SMS_SIGN:'测试签名'};
const sdk=`window.Clerk={loaded:true,publishableKey:'${key}',isSignedIn:!!sessionStorage.signed,
  user:{id:'user_fixture'},session:sessionStorage.signed?{id:'sess_test',getToken:async()=>'header.test.signature'}:null,
  load:async()=>{},signOut:async()=>{},mountSignIn:node=>node.textContent='Email login',unmountSignIn(){},
  client:{signIn:{create:async data=>{
    if(data.strategy!=='ticket'||data.ticket!=='test-ticket')throw Error('Invalid ticket');
    return {status:'complete',createdSessionId:'sess_test'}
  }}},
  async setActive({session}){if(session!=='sess_test')throw Error('Wrong session'); sessionStorage.signed='1';
    this.isSignedIn=true;this.session={id:session,getToken:async()=>'header.test.signature'};}
};`;
async function pageFor(width,host,english=false,signed=false){
  const page=await browser.newPage({viewport:{width,height:880},colorScheme:english?'light':'dark',reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(({english,signed})=>{
    if(english)localStorage.setItem('funtrack.locale','en');
    if(signed)sessionStorage.signed='1';
  },{english,signed});
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.hostname==='login.example.test')return route.fulfill({contentType:'text/javascript',body:url.pathname.includes('ui@')?'window.__internal_ClerkUICtor={};':sdk});
    if(url.hostname!==host)return route.abort();
    if(url.pathname.startsWith('/api/')){
      const headers=await req.allHeaders();
      const response=await handler(new Request(url,{method:req.method(),headers,body:req.postDataBuffer()||undefined}),{...env,APP_ORIGIN:url.origin});
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    }
    const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'}[path.extname(url.pathname)];
    const body=await readFile('public'+url.pathname).catch(()=>null);
    return body?route.fulfill({body,contentType:type}):route.fulfill({status:404});
  });
  return page;
}
const submit=page=>page.locator('.sms-panel [type=submit]').click();
async function start(page,number){
  await page.fill('#sms-phone',number);
  await submit(page);
  await page.locator('#sms-code').waitFor();
  assert(await page.locator('[data-resend]').isDisabled());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
const target='/site.html#/feed';
async function complete(page){
  await page.fill('#sms-code','012345');await submit(page);
  await page.waitForURL(url=>url.pathname+url.hash===target,{waitUntil:'domcontentloaded'});
  await page.locator('.account-trigger').waitFor();
  return page.locator('.account-trigger').getAttribute('data-account-id');
}
try{
  const cn='trymecard.cn',com='trymecard.com';
  const login=host=>'https://'+host+'/auth/sign-in.html?return_to='+encodeURIComponent(target);
  const mobile=await pageFor(390,cn);
  await mobile.goto(login(cn));
  await mobile.locator('#sms-phone').waitFor();
  await mobile.screenshot({path:out+'/mobile.png'});
  await start(mobile,'13800000001');
  await mobile.screenshot({path:out+'/code.png'});
  await mobile.fill('#sms-code','111111');await submit(mobile);
  await mobile.getByText(/验证码错误/).waitFor();
  const id=await complete(mobile);assert.match(id,/^sms:/);
  await mobile.locator('.account-trigger').click();
  assert.equal(await mobile.locator('[href*="method=bind"]').count(),0);
  await mobile.locator('a[href*="sign-out.html"]').click();
  await mobile.locator('[data-sign-out]').click();
  await mobile.waitForURL(url=>url.hash==='#/feed');
  assert.equal(f.count('ft_sms_sessions'),0);
  await mobile.close();
  console.log('OK mainland phone, bad code, registration, Feed, logout');
  const desktop=await pageFor(1280,com,true);
  await desktop.goto(login(com));await desktop.getByText('Email login').waitFor();
  await desktop.locator('.sms-methods a[href*="method=sms"]').click();
  await desktop.locator('#sms-phone').waitFor();
  await desktop.screenshot({path:out+'/desktop.png'});
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  await start(desktop,'+86 138 0000 0001');assert.equal(await complete(desktop),id);
  await desktop.close();
  console.log('OK email default, English UI and same identity on the other domain');
  const bind=await pageFor(360,com,false,true);
  await bind.goto('https://'+com+target);await bind.locator('.account-trigger').click();
  await bind.locator('a[href*="method=bind"]').click();
  await start(bind,'13800000002');assert.equal(await complete(bind),'clerk:user_fixture');await bind.close();
  const linked=await pageFor(320,cn);
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  await linked.goto(login(cn));await start(linked,'13800000002');
  assert.equal(await complete(linked),'clerk:user_fixture');
  await linked.close();
  console.log('OK link existing account, one-time ticket, 320px');
  env.TRYME_SMS_ENABLED='0';
  const old=await pageFor(390,cn);
  await old.goto(login(cn));await old.getByText('Email login').waitFor();
  assert.equal(await old.locator('.sms-methods').count(),0);
  await old.close();
  assert.deepEqual(errors,[]);
  console.log('OK disabled state remains email only');
}finally{await browser.close();close.forEach(fn=>fn());}
