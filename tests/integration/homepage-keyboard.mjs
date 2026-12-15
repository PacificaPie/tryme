// Exercise browser key routing with a real same-origin preview frame, not
// dispatchEvent on the parent document. All mutations stay on the test server.
import assert from 'node:assert/strict';
import {startOperationsPreview} from './operations-preview.mjs';
const browsers=await import(process.env.PLAYWRIGHT_MODULE||'../../.preview/node_modules/playwright/index.mjs');
const engine=process.env.TEST_ENGINE||'chromium';
const browser=await browsers[engine].launch({headless:true,executablePath:process.env.TEST_BROWSER_PATH});
const instance=await startOperationsPreview(8978);
const page=await browser.newPage({viewport:{width:1024,height:664}});
const errors=[];
page.setDefaultTimeout(4500);
page.on('pageerror',e=>errors.push(e.message));
const el=s=>page.locator(s);
const press=key=>page.keyboard.press(key);
const focus=async selector=>assert.equal(await el(selector).evaluate(node=>node.ownerDocument.activeElement===node),true,'expected focus on '+selector);
const opener='[data-rec="preview"]',reason='#rec-publish input',close='#rec-preview [data-rec="close"]',toggle='[data-rec="settings"]';
const frame=page.frameLocator('#rec-frame');
const review=async()=>{
  await el(opener).focus();await press('Enter');
  await frame.locator('#feed-hero-title').waitFor();
};
const closed=async()=>{
  await el('#rec-preview').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement===document.querySelector('[data-rec="preview"]'));
};
try{
  await page.goto(instance.origin+'/operations.html#recommendations');
  await page.waitForFunction(()=>document.querySelector('.rec-grid:not([aria-busy]) .rec-slot')&&!document.querySelector('#recommendations').inert);
  await review();
  assert(await el('#rec-confirm').isDisabled());
  await el(reason).focus();await press('Tab');await focus('#rec-lang');
  await press('Shift+Tab');await focus(reason);
  await press('Escape');await closed();
  console.log(engine,'disabled publish skipped and input Escape restores focus');
  await el('[name="title-zh"]').fill('键盘验收');
  await review();
  await el(reason).click();await press('Tab');await focus('#rec-confirm');
  await press('Tab');await focus('#rec-lang');
  await press('Shift+Tab');await focus('#rec-confirm');
  await el(toggle).click();await el('#rec-confirm').focus();
  await press('Tab');await focus(toggle);await press('Shift+Tab');await focus('#rec-confirm');
  await el(close).focus();await press('Tab');await focus('#rec-frame');
  assert(await frame.locator(':focus').count()>0);
  await press('Shift+Tab');await focus(close);
  await el(reason).focus();await press('Shift+Tab');await focus('#rec-frame');
  await press('Tab');await focus(reason);
  await el(close).focus();await press('Tab');await focus('#rec-frame');
  await press('Escape');await closed();
  console.log(engine,'forward and reverse Tab wrap, including both iframe boundaries, and Escape from frame');
  await review();
  await el('#rec-lang').selectOption('en');
  await frame.locator('#shelf-game').filter({hasText:'Games'}).click();
  await press('Escape');await closed();
  await review();await el(reason).fill('仅测试退出');await press('Escape');await closed();
  assert.equal(await el('[name="title-zh"]').inputValue(),'键盘验收');
  assert.equal(instance.f.count('ft_runtime_config_revisions'),0);
  await review();await el(close).click();await closed();
  const choose='[data-slot="0"] .rec-buttons [data-rec="choose"]';
  await el(choose).focus();await press('Enter');
  await el('#rec-results button').first().waitFor();
  await el('#rec-picker [data-rec=close]').focus();await press('Shift+Tab');await focus('[data-days="0"]');
  await press('Tab');await focus('#rec-picker [data-rec=close]');
  await el('#rec-query').focus();await press('Escape');
  await el('#rec-picker').waitFor({state:'hidden'});await focus(choose);
  console.log(engine,'pointer focus, close button and picker restore; Escape never publishes');
  await el('[data-work-tab=list]').click();
  const quick=el('#works [data-recommend]').first();
  await quick.focus();await press('Enter');await el('#rec-picker').waitFor();await press('Escape');
  await page.waitForFunction(()=>document.activeElement===document.querySelector('#works [data-recommend]'));
  await el('.work').first().click();
  await el('#detail [data-recommend]').click();await el('#rec-picker').waitFor();await press('Escape');
  await page.waitForFunction(()=>document.activeElement===document.querySelector('#detail [data-recommend]'));
  await press('Escape');await el('#work-drawer').waitFor({state:'hidden'});
  await el('[data-work-tab=recommendations]').click();
  await page.waitForFunction(()=>document.querySelector('.rec-grid:not([aria-busy]) .rec-slot'));
  console.log(engine,'quick placement cancel restores list and drawer controls');
  await review();await el(reason).fill('键盘确认测试');
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/operations/recommendations/publish',async route=>{await blocked;await route.continue();},{times:1});
  await el('#rec-confirm').click();
  await page.waitForFunction(()=>document.querySelector('#rec-preview-status')?.textContent==='正在发布…');
  try{
    await press('Escape');assert(await el('#rec-preview').isVisible());
  }finally{release();}
  await closed();
  assert.equal(instance.f.count('ft_runtime_config_revisions'),1);
  assert.deepEqual(errors,[]);
  console.log(engine,'in-flight publish protected and successful publish restores focus');
}finally{
  await browser.close();await instance.close();
}
