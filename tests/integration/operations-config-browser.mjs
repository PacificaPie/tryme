import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {startOperationsPreview} from './operations-preview.mjs';
import {REVIEWER} from '../helpers/router-fixture.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'../../.preview/node_modules/playwright/index.mjs');
const output='.preview/operations',report={scope:'Local fixture: actual page/router/SQLite; synthetic identities; no provider or production writes',checks:[],errors:[]};
await mkdir(output,{recursive:true});
const preview=await startOperationsPreview(),browser=await chromium.launch({headless:true});
try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:1000}});page.on('pageerror',e=>report.errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(preview.origin+'/operations.html');await page.locator('.work').first().waitFor();
  await page.getByLabel('每页作品数量').selectOption('50');await page.waitForFunction(()=>document.querySelectorAll('.work').length===26);
  await page.getByLabel('筛选分类').selectOption('game');await page.waitForFunction(()=>document.querySelectorAll('.work').length===9);assert(new URL(page.url()).searchParams.get('category')==='game');
  await page.reload();await page.locator('.work').first().waitFor();assert.equal(await page.getByLabel('筛选分类').inputValue(),'game');assert.equal(await page.getByLabel('每页作品数量').inputValue(),'50');
  await page.getByRole('button',{name:'重置',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.work').length===25);
  await page.getByLabel('搜索作品或作者').fill('NO_MATCH_1728');await page.getByRole('button',{name:'查询',exact:true}).click();await page.locator('#empty-results').waitFor();
  await page.getByRole('button',{name:'重置',exact:true}).click();await page.locator('.work').first().waitFor();await page.locator('.work').first().click();await page.locator('#action-form').waitFor();await page.keyboard.press('Escape');assert(!(await page.locator('#work-drawer').isVisible()));
  await page.getByRole('button',{name:'AI 动态配置',exact:false}).click();await page.getByLabel('提示词内容').waitFor();
  // The retry and concurrent edit below target polish, which is no longer the first prompt.
  await page.locator('[data-config-key="prompt.polish"]').click();
  await page.locator('[data-config-key="prompt.polish"][aria-current=true]').waitFor();
  const current=await page.getByLabel('提示词内容').inputValue(),prompt='用清楚自然的语言介绍作品；优先解释用途和操作，不编造材料中没有的功能。'+width;
  await page.getByLabel('提示词内容').fill(prompt);await page.getByRole('button',{name:'预览改动',exact:true}).click();assert.equal(await page.locator('[data-diff-current]').innerText(),current.trim());assert.equal(await page.locator('[data-diff-next]').innerText(),prompt);
  await page.getByLabel('配置修改原因').fill('浏览器验收：更新简介提示词');await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:output+`/config-diff-${width}.png`,fullPage:true});
  const count=preview.f.count('ft_runtime_config_revisions');let drop=width===1440;
  if(drop)await page.route('**/api/operations/config/prompt.polish',async route=>{if(drop&&route.request().method()==='POST'){drop=false;await route.fetch();await route.abort('failed');}else await route.continue();});
  await page.getByRole('button',{name:'发布配置',exact:true}).click();
  if(width===1440){await page.waitForFunction(()=>document.querySelector('.config-status')?.textContent.includes('可直接重试'));assert.equal(preview.f.count('ft_runtime_config_revisions'),count+1);await page.getByRole('button',{name:'发布配置',exact:true}).click();}
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已发布'));assert.equal(preview.f.count('ft_runtime_config_revisions'),count+1);await page.unroute('**/api/operations/config/prompt.polish');
  await page.getByRole('button',{name:'恢复默认值',exact:true}).click();await page.getByLabel('配置修改原因').fill('浏览器验收：恢复默认');await page.getByRole('button',{name:'发布配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#config-source')?.textContent==='使用默认值');
  await page.locator('#config-history-list article').nth(1).getByRole('button',{name:'载入此版本',exact:true}).click();assert.equal(await page.getByLabel('提示词内容').inputValue(),prompt);
  assert.equal(preview.f.count('ft_runtime_config_revisions'),count+2,'Loading history does not publish');
  await page.getByLabel('配置修改原因').fill('浏览器验收：恢复已验证的旧版本');await page.getByRole('button',{name:'发布配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#config-source')?.textContent==='自定义配置');
  const state=await preview.f.api('/api/operations/config/prompt.polish',{owner:REVIEWER});
  const external=await preview.f.api('/api/operations/config/prompt.polish',{owner:REVIEWER,method:'POST',body:{value:prompt+'另一管理员',expectedRevision:state.config.revision,reason:'Concurrent administrator'}});assert.equal(external.status,200);
  await page.getByLabel('提示词内容').fill(prompt+'过期草稿');await page.getByLabel('配置修改原因').fill('过期表单');await page.getByRole('button',{name:'发布配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.config-status')?.textContent.includes('其他管理员'));
  await page.getByRole('button',{name:'刷新配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('textarea[name=value]')?.value.endsWith('另一管理员'));
  await page.getByRole('button',{name:'功能与额度',exact:true}).click();await page.getByLabel('配置值',{exact:true}).waitFor();await page.getByLabel('配置值',{exact:true}).selectOption('false');await page.getByLabel('配置修改原因').fill('验收功能开关');await page.getByRole('button',{name:'发布配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#config-source')?.textContent==='自定义配置');
  await page.locator('[data-config-key="limit.polish"]').click();await page.getByLabel('配置值',{exact:true}).fill('6');await page.getByLabel('配置修改原因').fill('验收额度');await page.getByRole('button',{name:'发布配置',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#config-source')?.textContent==='自定义配置');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:output+`/config-limits-${width}.png`,fullPage:true});
  report.checks.push({width,filterPersistence:true,emptyResults:true,drawerEscape:true,promptDiff:true,publish:true,restore:true,conflict:true,switchAndQuota:true,darkTheme:true,horizontalOverflow:false});await page.close();
 }
 assert.deepEqual(report.errors,[]);
}finally{await writeFile(output+'/config-browser-report.json',JSON.stringify(report,null,2));await browser.close();await preview.close();}
console.log(JSON.stringify(report,null,2));
