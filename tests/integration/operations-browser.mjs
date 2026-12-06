// PLAYWRIGHT_MODULE may point to an already-installed optional Playwright.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {testPNG} from '../../diagnostics/ai-smoke.mjs';
import {startOperationsPreview} from './operations-preview.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'../../.preview/node_modules/playwright/index.mjs');
const output='.preview/operations',report={scope:'Local fixture: real router + SQLite, synthetic identities, no production or provider calls',checks:[],errors:[]};
await mkdir(output,{recursive:true});
const preview=await startOperationsPreview(),browser=await chromium.launch({headless:true});report.browser=browser.version();
try{
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const page=await browser.newPage({viewport,isMobile:viewport.width<500,hasTouch:viewport.width<500});
    page.on('pageerror',error=>report.errors.push(error.message));
    await page.goto(preview.origin+'/operations.html');await page.locator('.work').first().waitFor();
    assert.equal(await page.locator('.work').count(),25);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:output+`/list-${viewport.width}.png`,fullPage:false});
    await page.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#list-count').textContent.includes('第 2 页'));
    await page.getByRole('button',{name:'上一页',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#list-count').textContent.includes('第 1 页'));
    await page.getByLabel('搜索作品或作者').fill('微光计时器 25');await page.getByRole('button',{name:'查询',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.work').length===1);
    await page.locator('.work').click();await page.locator('#action-form').waitFor();
    await page.getByLabel('操作',{exact:true}).selectOption('categorize');await page.getByLabel('新分类').selectOption('game');await page.getByLabel('操作原因').fill('浏览器验收：核对玩法后调整分类');
    await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
    assert.match(await page.locator('.facts').innerText(),/游戏/);
    await page.getByLabel('操作',{exact:true}).selectOption('recommend');await page.getByLabel('加权分数（0–200）').fill('100');await page.getByLabel('操作原因').fill('浏览器验收：有限的推荐加权');
    await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
    assert.match(await page.locator('.facts').innerText(),/推荐加权 \+100/);
    await page.getByLabel('操作',{exact:true}).selectOption('hide');await page.getByLabel('操作原因').fill('浏览器验收：可恢复下架');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
    assert.match(await page.locator('.facts').innerText(),/运营已下架/);
    await page.screenshot({path:output+`/hidden-${viewport.width}.png`,fullPage:true});
    await page.getByLabel('操作原因').fill('浏览器验收：恢复展示');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
    assert.match(await page.locator('.facts').innerText(),/公开展示中/);
    await page.getByLabel('操作',{exact:true}).selectOption('recommend');await page.getByLabel('推荐模式').selectOption('1');assert.equal(await page.getByLabel('加权分数（0–200）').inputValue(),'0');assert(await page.getByLabel('加权分数（0–200）').isDisabled());await page.getByLabel('操作原因').fill('浏览器验收：排除推荐');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));assert.match(await page.locator('.facts').innerText(),/排除推荐/);
    await page.getByLabel('操作',{exact:true}).selectOption('recommend');await page.getByLabel('推荐模式').selectOption('0');await page.getByLabel('操作原因').fill('浏览器验收：恢复默认算法');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));assert.match(await page.locator('.facts').innerText(),/默认推荐/);
    await page.getByLabel('操作',{exact:true}).selectOption('cover');
    await page.getByLabel('新封面图片').setInputFiles({name:'new-cover.png',mimeType:'image/png',buffer:Buffer.from(testPNG())});
    await page.waitForFunction(()=>document.querySelector('#cover-preview').naturalWidth===256);
    await page.getByLabel('操作原因').fill('浏览器验收：更换首页作品封面');
    await page.screenshot({path:output+`/cover-preview-${viewport.width}.png`,fullPage:true});
    const coverBefore=preview.f.count('ft_operation_cover_actions');let dropCover=viewport.width===1440;
    if(dropCover)await page.route('**/api/operations/works/*/cover',async route=>{if(dropCover){dropCover=false;await route.fetch();await route.abort('failed');}else await route.continue();});
    await page.getByRole('button',{name:'确认执行',exact:true}).click();
    if(viewport.width===1440){
      await page.waitForFunction(()=>document.querySelector('#action-status').textContent.includes('可直接重试'));
      assert.equal(preview.f.count('ft_operation_cover_actions'),coverBefore+1);
      assert.equal(await page.getByLabel('新封面图片').evaluate(input=>input.files.length),1);
      await page.getByRole('button',{name:'确认执行',exact:true}).click();
    }
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
    assert.equal(preview.f.count('ft_operation_cover_actions'),coverBefore+1);
    await page.unroute('**/api/operations/works/*/cover');
    await page.waitForFunction(()=>document.querySelector('.cover-current img')?.naturalWidth===256);
    assert.match(await page.locator('#history-list article').first().innerText(),/更换首页封面/);
    await page.screenshot({path:output+`/cover-saved-${viewport.width}.png`,fullPage:true});
    report.checks.push({viewport,coverUpload:true,previewBeforeCommit:true,savedImageLoaded:true});
    // Concurrent author category write after the admin loaded the detail.
    assert.equal(await page.locator('.work').count(),1,'Mutation refresh preserves the search even while inputs are disabled');
    const id=await page.locator('.work[aria-current=true]').getAttribute('data-id');preview.f.database.prepare('UPDATE ft_work_discovery SET revision=revision+1 WHERE work_id=?').run(id);
    await page.getByLabel('操作原因').fill('浏览器验收：过期表单不可覆盖');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#action-status').textContent.includes('状态已变化'));
    await page.screenshot({path:output+`/conflict-${viewport.width}.png`,fullPage:true});
    await page.getByRole('button',{name:'刷新详情',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#action-status').textContent==='');
    if(viewport.width===1440){
      const before=preview.f.count('ft_operation_actions');let drop=true;
      await page.route('**/api/operations/works/*',async route=>{
        if(drop&&route.request().method()==='POST'){drop=false;await route.fetch();await route.abort('failed');}else await route.continue();
      });
      await page.getByLabel('操作原因').fill('浏览器验收：提交后断网重试');await page.getByRole('button',{name:'确认执行',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#action-status').textContent.includes('可直接重试'));
      assert.equal(preview.f.count('ft_operation_actions'),before+1,'The first request committed before its response was dropped');
      await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
      assert.equal(preview.f.count('ft_operation_actions'),before+1,'UI retry reuses its idempotency key');
      await page.unroute('**/api/operations/works/*');
      await page.getByLabel('操作原因').fill('浏览器验收：重试后恢复');await page.getByRole('button',{name:'确认执行',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已完成'));
      report.checks.push({lostResponseRetry:true,auditWrittenOnce:true});
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    report.checks.push({viewport,pagination:true,search:true,category:true,boost:true,hideRestore:true,excludeRestore:true,concurrentConflict:true,horizontalOverflow:false});await page.close();
  }
  for(const actor of ['author','guest']){const page=await browser.newPage();await page.goto(preview.origin+'/operations.html?actor='+actor);await page.waitForFunction(()=>!document.querySelector('#status').textContent.includes('正在验证'));assert(await page.locator('#console').isHidden());report.checks.push({actor,consoleDenied:true});await page.screenshot({path:output+`/denied-${actor}.png`});await page.close();}
  assert.deepEqual(report.errors,[]);
}finally{await writeFile(output+'/browser-report.json',JSON.stringify(report,null,2));await browser.close();await preview.close();}
console.log(JSON.stringify(report,null,2));
