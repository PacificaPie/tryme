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
  load:async()=>{},signOut:async()=>{},
  mountSignIn(node){
    node.innerHTML='<div class="cl-cardBox"><div class="cl-card"><h1 class="cl-headerTitle">Email login</h1><input type="email" class="cl-formFieldInput"><button class="cl-formButtonPrimary">Continue</button></div></div>';
  },
  unmountSignIn(node){node.replaceChildren()},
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
const palette=page=>page.evaluate(()=>{
  const root=getComputedStyle(document.documentElement);
  return ['--bg','--surface','--text','--border','--primary','--focus'].map(token=>root.getPropertyValue(token));
});
const controls=page=>page.evaluate(()=>{
  const field=document.querySelector('.sms-phone,.cl-formFieldInput');
  const button=document.querySelector('.sms-panel .auth-button,.cl-formButtonPrimary');
  const appearance=el=>{
    const css=getComputedStyle(el);
    return [el.offsetHeight,css.backgroundColor,css.borderRadius,css.borderColor,css.boxShadow];
  };
  return [document.querySelector('.sms-methods').offsetTop,appearance(field),appearance(button)];
});
async function checkSwitch(page){
  const sms=page.locator('.sms-methods a[href*="method=sms"]');
  const email=page.locator('.sms-methods a[href*="method=email"]');
  const bar=await page.locator('.sms-methods').elementHandle();
  const original=await page.evaluate(()=>history.length);
  await email.click();
  await page.locator('.cl-formFieldInput').focus();
  const fromEmail=await controls(page);
  await sms.focus();
  await page.keyboard.press('Enter');
  await page.locator('#sms-phone').focus();
  assert.deepEqual(await controls(page),fromEmail,'both methods share field focus, button and layout');
  assert.equal(await sms.getAttribute('aria-current'),'page');
  assert.equal(await email.getAttribute('aria-current'),null);
  assert.equal(await bar.evaluate(node=>node.isConnected),true,'switch without reloading the page');
  assert.equal(await page.evaluate(()=>history.length),original);
  assert.equal(new URL(page.url()).searchParams.get('return_to'),target);
  assert.equal(await page.locator('.auth-header .pc-return').getAttribute('href'),target);
}
async function complete(page,expected=target){
  await page.fill('#sms-code','012345');await submit(page);
  await page.waitForURL(url=>url.pathname+url.hash===expected,{waitUntil:'domcontentloaded'});
  await page.locator('.account-trigger').waitFor({state:'attached'});
  return page.locator('.account-trigger').getAttribute('data-account-id');
}
try{
  const cn='trymecard.cn',com='trymecard.com';
  const login=host=>'https://'+host+'/auth/sign-in.html?return_to='+encodeURIComponent(target);
  const visitor=await pageFor(1180,com);
  await visitor.goto('https://'+com+'/site.html#/intro');
  const account=visitor.locator('.lp-account a');
  assert.equal(new URL(await account.getAttribute('href'),visitor.url()).searchParams.get('return_to'),target);
  await account.click();
  await visitor.getByText('Email login').waitFor();
  await checkSwitch(visitor);
  await visitor.locator('.auth-header .pc-return').click();
  await visitor.waitForURL('https://'+com+target);
  const card='/c/11111111-2222-3333-4444-555555555555';
  const remix='/site.html#/cards/me?templateFrom='+card.slice(3);
  await visitor.goto('https://'+com+'/auth/sign-in.html?return_to='+encodeURIComponent(remix));
  await visitor.locator('.sms-methods a[href*="method=sms"]').click();
  assert.equal(await visitor.locator('.pc-return').getAttribute('href'),card);
  assert.equal(new URL(visitor.url()).searchParams.get('return_to'),remix);
  await visitor.close();
  console.log('OK intro login, returning to discovery, and public card back vs. post-login destination');
  const mobile=await pageFor(390,cn);
  await mobile.goto(login(cn));
  await mobile.locator('#sms-phone').waitFor();
  const phoneTheme=await palette(mobile);
  await checkSwitch(mobile);
  await mobile.fill('#sms-phone','123');await submit(mobile);
  await mobile.locator('#sms-phone[aria-invalid=true]:focus').waitFor();
  await mobile.fill('#sms-phone','');
  assert.equal(await mobile.locator('[aria-invalid=true]').count(),0);
  await mobile.screenshot({path:out+'/mobile.png'});
  await start(mobile,'13800000001');
  await mobile.screenshot({path:out+'/code.png'});
  await mobile.fill('#sms-code','111111');
  await mobile.locator('.sms-methods a[href*="method=email"]').click();
  await mobile.locator('.sms-methods a[href*="method=sms"]').click();
  assert.equal(await mobile.inputValue('#sms-code'),'111111');
  assert(await mobile.locator('[data-resend]').isDisabled());
  await submit(mobile);
  await mobile.getByText(/验证码错误/).waitFor();
  assert(await mobile.locator('#sms-code[aria-invalid=true]:focus').count());
  assert.equal(await mobile.locator('.sms-status').innerText(),'');
  const id=await complete(mobile);assert.match(id,/^sms:/);
  assert.deepEqual(await palette(mobile),phoneTheme);
  await mobile.locator('#dock .phone-me').click();
  await mobile.getByRole('button',{name:'更多账号操作'}).click();
  assert.equal(await mobile.locator('[href*="method=bind"]').count(),0);
  await mobile.locator('#phone-sheet a[href*="sign-out.html"]').click();
  await mobile.locator('[data-sign-out]').waitFor();
  assert.deepEqual(await palette(mobile),phoneTheme);
  await mobile.screenshot({path:out+'/logout.png'});
  await mobile.locator('[data-sign-out]').click();
  await mobile.waitForURL(url=>url.hash==='#/feed');
  assert.equal(f.count('ft_sms_sessions'),0);
  await mobile.close();
  console.log('OK mainland phone, bad code, registration, Feed, logout');
  const desktop=await pageFor(1280,com,true);
  await desktop.goto(login(com));await desktop.getByText('Email login').waitFor();
  const desktopTheme=await palette(desktop);
  await checkSwitch(desktop);
  assert.equal(await desktop.locator('.auth-header .pc-return').getAttribute('aria-label'),'Back');
  await desktop.screenshot({path:out+'/desktop.png'});
  f.database.prepare('UPDATE ft_sms_requests SET sent_at=sent_at-61000').run();
  await start(desktop,'+86 138 0000 0001');assert.equal(await complete(desktop),id);
  assert.deepEqual(await palette(desktop),desktopTheme);
  await desktop.close();
  console.log('OK email default, English UI and same identity on the other domain');
  const bind=await pageFor(360,com,false,true);
  await bind.goto('https://'+com+target);
  await bind.locator('.account-trigger').waitFor({state:'attached'});
  await bind.locator('#dock .phone-me').click();
  await bind.getByRole('button',{name:'更多账号操作'}).click();
  await bind.locator('#phone-sheet a[href*="method=bind"]').click();
  await start(bind,'13800000002');assert.equal(await complete(bind,'/site.html#/author/clerk%3Auser_fixture'),'clerk:user_fixture');await bind.close();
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
