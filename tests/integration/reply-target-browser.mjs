// Run comment-context-browser-server.mjs first. Fictional accounts, loopback only.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.REPLY_TARGET_URL||'http://127.0.0.1:4896';
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('Local fixture only');
const out=process.env.REPLY_TARGET_EVIDENCE||'.preview/reply-target';await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors=[],checks=[];
const account=async(role,viewport={width:1440,height:1000})=>{
  const ctx=await browser.newContext({viewport,reducedMotion:'reduce',locale:'zh-CN'});
  await ctx.addCookies([{name:'fixture-account',value:role,url:base}]);
  await ctx.addInitScript(()=>localStorage.setItem('funtrack.locale','zh-CN'));
  const page=await ctx.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  return {ctx,page};
};
try{
  const sender=await account('owner'),target=await account('target',{width:390,height:844}),root=await account('root');
  const state=async()=>await (await sender.ctx.request.get(base+'/fixture-state')).json();
  const before=await state(),{workId,rootId,deepReplyId}=before;
  await sender.page.goto(base+'/site.html#/work/'+workId+'?comment='+deepReplyId);
  await sender.page.locator('#comment-'+deepReplyId+'.comment-highlight').waitFor();
  assert.equal(await sender.page.locator('#comment-'+deepReplyId).count(),1);
  await sender.page.locator('[data-reply="'+deepReplyId+'"]').click();
  await sender.page.locator('.reply-box:not([hidden])').waitFor();
  assert.equal(await sender.page.locator('.comment-highlight').count(),0);
  assert(await sender.page.locator('.comment-before').innerText().then(s=>s.includes('旧版回复 6')));
  const message='浏览器真实目标回复 '+Date.now();
  await sender.page.locator('#reply-input').fill(message);
  const sent=sender.page.waitForResponse(r=>r.url().endsWith('/comments')&&r.request().method()==='POST');
  await sender.page.locator('.reply-box [type=submit]').click();
  const receipt=await (await sent).json(),reply=receipt.comment;assert(reply,JSON.stringify(receipt));
  assert.equal(reply.parentId,rootId);assert.equal(reply.replyToId,deepReplyId);assert.equal(reply.replyToAuthorId,'publication-reviewer');
  await sender.page.locator('.reply-box').waitFor({state:'hidden'});
  checks.push('Desktop: second-page root / sixth reply found once, highlight cleared on action, inline reply saved with target ID');
  const snapshot=await state(),recipients=snapshot.notifications.filter(n=>n.target_id===reply.id).map(n=>n.recipient_id).sort();
  assert.deepEqual(recipients,['publication-other','publication-reviewer']);
  // B opens the bell: category-open marks read, and the full history still has it.
  await target.page.goto(base+'/site.html#/feed');await target.page.locator('.notification-bell').click();
  await target.page.locator('.notification-popover [href*="comment='+reply.id+'"]').waitFor();
  assert.deepEqual(await target.page.locator('.notification-popover [data-notification-filter]').evaluateAll(nodes=>nodes.map(n=>n.dataset.notificationFilter)),['comment','like','follow']);
  await target.page.waitForFunction(async id=>{const s=await (await fetch('/fixture-state')).json();return s.notifications.some(n=>n.recipient_id==='publication-reviewer'&&n.target_id===id&&n.read_at);},reply.id);
  await target.page.locator('.notification-popover .notification-footer a').click();
  await target.page.locator('main .notification-open[href*="comment='+reply.id+'"]').waitFor();
  await target.page.screenshot({path:out+'/mobile-target-inbox.png',fullPage:true});
  await target.page.locator('main .notification-open[href*="comment='+reply.id+'"]').click();
  await target.page.locator('#comment-'+reply.id+'.comment-highlight').waitFor();
  assert.equal(await target.page.locator('#comment-'+reply.id).count(),1);
  await target.page.screenshot({path:out+'/mobile-comment-highlight.png',fullPage:false});
  await target.page.locator('[data-reply="'+reply.id+'"]').click();
  await target.page.locator('.reply-box:not([hidden])').waitFor();
  assert.equal(await target.page.locator('.comment-highlight').count(),0);
  assert(await target.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await target.page.screenshot({path:out+'/mobile-inline-reply.png',fullPage:false});
  checks.push('390px Chromium: B receives notification; three categories and category-open read preserved; history link opens original reply once with highlight and inline composer');
  await root.page.goto(base+'/site.html#/notifications?filter=comment');
  await root.page.locator('main .notification-open[href*="comment='+reply.id+'"]').waitFor();
  checks.push('Separate root account receives one notification; sender account receives none for its own action');
  // The top composer still starts a separate root, even with an inline reply open.
  await target.page.locator('#comment-input').fill('顶层评论回归');
  const rootSent=target.page.waitForResponse(r=>r.url().endsWith('/comments')&&r.request().method()==='POST');
  await target.page.locator('.comment-composer [type=submit]').click();
  const rootReceipt=await (await rootSent).json();assert.equal(rootReceipt.comment.parentId,null);assert.equal(rootReceipt.comment.replyToId,null);
  checks.push('Top composer creates a root with null parent and reply target');
  assert.deepEqual(errors,[]);
  await writeFile(out+'/browser-results.json',JSON.stringify({checks,errors,scope:'Local real router + SQLite + headless Chrome. Mobile viewport simulation; no real device or production messages.',replyId:reply.id,recipients},null,2));
  console.log(checks.join('\n'));
}finally{await browser.close();}
