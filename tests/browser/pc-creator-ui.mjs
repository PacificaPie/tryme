// Run tests/fixtures/creator-workspace-browser-server.mjs first.
// Uses the production UI, the loopback router and disposable SQLite data.
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.CREATOR_WORKSPACE_URL || 'http://127.0.0.1:4937');
if (!['127.0.0.1','localhost'].includes(base.hostname)) throw Error('Local fixture only');
const browser = await chromium.launch({channel:'chrome'});
const page = await browser.newPage({viewport:{width:1180,height:780}});
page.setDefaultTimeout(6000);
const errors = [];
page.on('pageerror', err => errors.push(err.message));
const at = path => page.goto(new URL('/site.html#/'+path, base).href);
const find = selector => page.locator(selector).first();
const account = find('#identity .avatar');
const panel = find('.accountLinks');
const bell = find('.notification-bell');
const notices = find('.notification-popover');
const current = notices.locator('[aria-pressed=true]');
const focused = el => el.evaluate(node => node === document.activeElement);
const failOnce = pattern => page.route(pattern, route => route.fulfill({
  status:503, json:{error:{message:'本地测试暂时失败'}}
}), {times:1});

try {
  await at('feed');
  await account.click();
  await find('.pc-nav a[href="#/favorites"]').waitFor();
  assert.equal(await panel.locator('a[href="#/favorites"]:visible').count(),0);
  await panel.locator('a[href="#/studio/works"]').click();
  const row = find('.work-row');
  await row.waitFor();
  const stamp = row.locator('.pc-work-date button'), detail = row.locator('.pc-date-detail');
  const date = await stamp.locator('time').getAttribute('datetime');
  assert(Number.isFinite(Date.parse(date)));
  assert(!await detail.isVisible());
  const initialBounds = await stamp.boundingBox();
  await stamp.hover();
  await detail.waitFor();
  assert.match(await detail.innerText(), /^\d{2}:\d{2}$/);
  assert.match(await stamp.getAttribute('aria-label'), /发布于.*\d{2}:\d{2}$/);
  assert.deepEqual(await stamp.boundingBox(),initialBounds,'time expands in place');
  const descriptionBounds = await row.locator('p').boundingBox();
  assert((await detail.boundingBox()).y >= descriptionBounds.y + descriptionBounds.height);
  await row.locator('h3').hover();
  await detail.waitFor({state:'hidden'});
  await row.locator('h3').locator('..').focus();
  await page.keyboard.press('Tab');
  assert(await focused(stamp));
  await detail.waitFor();
  await page.keyboard.press('Escape');
  assert(!await detail.isVisible());
  assert(await focused(stamp));
  await stamp.click();
  await detail.waitFor();
  const menu = row.locator('.work-row-more');
  const trigger = menu.locator('summary');
  await trigger.click();
  assert(!await detail.isVisible());
  const actions = menu.locator('.action-menu-panel :is(a,button):visible');
  const shortcuts = row.locator('.pc-work-shortcuts a:visible');
  const workId = await row.getAttribute('data-work-row-id');
  const all = ['编辑作品信息','上传新版本','版本历史','数据','互动','加入名片','归档作品'];
  const links = row.locator('.row-actions a:visible');
  // Resize with the menu open. Each command must be reachable exactly once.
  for (const width of [1180,1099,1100]) {
    await page.setViewportSize({width,height:780});
    if (!await menu.evaluate(el=>el.open)) await trigger.click();
    const wide = width>=1100;
    assert.deepEqual(await shortcuts.allInnerTexts(),wide?['编辑信息','数据']:[]);
    assert.deepEqual(await actions.allInnerTexts(),wide?['上传新版本','版本历史','互动','加入名片','归档作品']:all);
    const hrefs = await links.evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
    assert.equal(hrefs.length,6);
    for (const target of ['edit','update','versions','data?work=','notifications?work=','me?addWork=']) {
      assert.equal(hrefs.filter(href=>href.includes(target)&&href.includes(workId)).length,1,target);
    }
    assert.equal(await actions.last().getAttribute('data-work-archive'), 'archive');
    await trigger.focus();
    for (let i=0;i<await actions.count();i++) {
      await page.keyboard.press('ArrowDown');
      assert(await focused(actions.nth(i)), 'keyboard item '+i+' at '+width);
    }
    await page.keyboard.press('Home');
    assert(await focused(actions.first()));
  }
  await page.keyboard.press('Escape');
  assert(!await actions.count());
  assert(await focused(trigger));
  await page.setViewportSize({width:1180,height:780});
  console.log('Inline local time and seven unique work actions across the shortcut breakpoint passed');

  const variants = await browser.newPage({viewport:{width:1280,height:800}});
  variants.setDefaultTimeout(6000);
  variants.on('pageerror', err => errors.push(err.message));
  await variants.route('**/api/works?mine=1&state=active&*', async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.works[0].source = 'url';
    await route.fulfill({response,json});
  });
  await variants.goto(new URL('/site.html#/studio/works',base).href);
  const variant = variants.locator('.work-row').first();
  const more = variant.locator('summary');
  const commands = variant.locator('.action-menu-panel :is(a,button):visible');
  await more.click();
  assert.deepEqual(await commands.allInnerTexts(),['互动','加入名片','归档作品']);
  await variants.setViewportSize({width:900,height:800});
  if (!await more.evaluate(el=>el.parentElement.open)) await more.click();
  assert.deepEqual(await commands.allInnerTexts(),['编辑作品信息','数据','互动','加入名片','归档作品']);
  await variants.setViewportSize({width:1280,height:800});
  await variants.request.get(new URL('/__workspace?account=archived',base).href);
  await variants.goto(new URL('/site.html?case=archive#/studio/works?state=archived',base).href);
  await variant.locator('[data-work-archive="restore"]').waitFor();
  await more.click();
  assert.deepEqual(await commands.allInnerTexts(),['版本历史','数据','互动','永久删除']);
  assert.match(await commands.nth(1).getAttribute('href'),/via=archive$/);
  await variants.close();
  console.log('External work and archived work menus passed');
  await account.click();
  assert.equal(await panel.locator('a[href="#/favorites"]:visible').count(),0);
  await find('.pc-nav a[href="#/favorites"]').waitFor();
  await bell.click();
  assert(!await panel.isVisible());
  await notices.locator('.notification-none').waitFor();
  assert(!await current.evaluate(node => node.matches(':focus-visible')));
  await page.keyboard.press('Escape');
  assert(await focused(bell));
  await bell.press('Enter');
  await notices.locator('.notification-none').waitFor();
  assert(await focused(current));
  await page.keyboard.press('ArrowRight');
  // The list replaces its tabs once for loading and again on completion.
  await notices.locator('[data-notification-filter=like][aria-pressed=true]').waitFor();
  await notices.locator('.notification-none').waitFor();
  assert(await focused(current));
  await notices.locator('.notification-footer a').click();
  await find('.notifications-page').waitFor();
  assert(!await notices.isVisible());
  await page.setViewportSize({width:390,height:820});
  await find('.account-menu').waitFor({state:'attached'});
  assert.equal(await page.locator('.pc-account').count(),0);
  await page.setViewportSize({width:1180,height:780});
  await account.waitFor();
  console.log('Shared account, favorites, pointer, keyboard, notification page and mobile shell passed');

  await account.click();
  await panel.locator('.accountIdentity').click();
  await find('.creator-home-hero').waitFor();
  await account.click();
  await panel.locator('a[href="#/studio/works"]').click();
  await find('.pc-work-shortcuts a[href$="/edit"]').click();
  const name = find('#work-edit-name');
  await name.waitFor();
  const status = find('#work-edit-status'), originalName = await name.inputValue();
  assert(!await status.isVisible());
  await name.fill('新名称');
  await status.waitFor();
  assert.equal(await status.textContent(),'未保存');
  await name.fill(originalName);
  await status.waitFor({state:'hidden'});
  console.log('Public profile, studio navigation and edit status passed');

  await at('publish?category=game');
  await find('.pc-upload-files').waitFor();
  const chooser = find('.pc-upload-choice');
  const sourceTabs = find('.source-picker .segmented');
  const frame = () => find('#publish-form').evaluate(el => {
    const {x,width} = el.getBoundingClientRect();
    return {x,width};
  });
  const start = await frame();
  assert(await find('.publish-progress .current').isVisible());
  await failOnce('**/api/publish-drafts');
  await failOnce('**/api/work-inbox');
  await find('#game-file').setInputFiles({
    name:'quick-test.html',mimeType:'text/html',
    buffer:Buffer.from('<!doctype html><html><body>TryMe</body></html>')
  });
  const description = find('#publish-desc');
  await description.fill('本地验收，检查保存失败和重试');
  await find('[data-upload-retry]').click();
  await find('#publish-upload-status .upload-ready').waitFor({state:'attached'});
  assert(!await find('#publish-upload-status').isVisible());
  const failure = find('.form-footer .draft-note[data-state=failed]');
  await failure.waitFor();
  await page.waitForTimeout(2600);
  assert(await failure.isVisible());
  await description.fill('本地验收，检查保存成功');
  const saved = find('.form-footer .draft-note[data-state=saved]');
  await saved.waitFor();
  await saved.waitFor({state:'hidden'});
  console.log('Upload failure, retry, persistent unsynced warning and temporary success passed');

  assert.deepEqual(await frame(),start);
  await find('#publish-name').fill('手动填写的名称');
  await find('#main-gameplay').selectOption('action');
  await find('.publish-step-back').click();
  await chooser.waitFor();
  assert.deepEqual(await frame(),start);
  assert(!await sourceTabs.isVisible());
  assert.equal(await find('.pc-selected-file span').innerText(),'quick-test.html');
  assert(await focused(find('[data-resume-file]')));
  await page.keyboard.press('Enter');
  await description.waitFor();
  assert.equal(await find('#publish-name').inputValue(),'手动填写的名称');
  assert.equal(await description.inputValue(),'本地验收，检查保存成功');
  assert.equal(await find('#main-gameplay').inputValue(),'action');
  assert.equal(await find('#game-file-name').textContent(),'quick-test.html');
  console.log('Quick file Back restores the chooser, file and manual details without a second upload');

  await page.locator('.game-devices .device-choice button').nth(1).click();
  await page.locator('.cover-targets button').nth(1).click();
  const phone = find('.publish-cover-slot-body.phone-only .cover-slot');
  await phone.waitFor();
  for (const width of [1440,1180,980,820,721]) {
    await page.setViewportSize({width,height:800});
    const box = await phone.boundingBox(), hint = await find('#cover-upload-hint').boundingBox();
    assert(Math.abs(box.x-hint.x)<1 && Math.abs(box.width-hint.width)<1, 'Cover bounds at '+width);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
  }
  await find('[data-save-upload]').click();
  await find('.work-inbox [data-open]').click();
  await description.waitFor();
  assert.equal(await description.inputValue(),'本地验收，检查保存成功');
  assert.equal(await find('#game-file-name').textContent(),'quick-test.html');
  console.log('Phone cover alignment and draft recovery passed');

  // A restored draft has no previous chooser. Retain its source controls and keyboard navigation.
  await find('.form-footer [data-return-step]').click();
  await sourceTabs.waitFor();
  await sourceTabs.locator('input:checked').focus();
  await page.keyboard.press('ArrowRight');
  await find('#folder-field').waitFor();
  const focus = sourceTabs.locator('label:has(input:focus-visible)');
  assert(await focus.evaluate(el => getComputedStyle(el).outlineStyle==='none' && getComputedStyle(el).boxShadow!=='none'));

  const linksPage = await browser.newPage({viewport:{width:1160,height:770}});
  linksPage.setDefaultTimeout(6000);
  linksPage.on('pageerror', err => errors.push(err.message));
  await linksPage.goto(new URL('/site.html#/publish?category=game',base).href);
  const url = linksPage.locator('#pc-publish-link');
  await linksPage.locator('[data-link-kind=url]').click();
  await url.fill('example.org/test');
  await url.press('Enter');
  await linksPage.fill('#publish-desc','保留这段介绍');
  for (const back of ['.form-footer [data-return-step]','.pc-return']) {
    await linksPage.click(back);
    await url.waitFor();
    assert(await focused(url));
    assert.equal(await url.inputValue(),'example.org/test');
    assert(!await linksPage.locator('.source-picker').isVisible());
    await linksPage.click('[data-use-link]');
    await linksPage.waitForSelector('#publish-desc');
    assert.equal(await linksPage.inputValue('#publish-desc'),'保留这段介绍');
  }
  await linksPage.click('.publish-step-back');
  await linksPage.click('[data-link-kind=github]');
  await url.fill('https://github.com/owner/project');
  await linksPage.click('[data-use-link]');
  await linksPage.waitForSelector('#github-url');
  assert(!await linksPage.locator('.source-picker .segmented').isVisible());
  await linksPage.fill('#github-url','https://github.com/owner/other');
  await linksPage.click('.pc-change-method');
  assert.equal(await url.inputValue(),'https://github.com/owner/other');
  await linksPage.click('[data-link-kind=url]');
  assert.equal(await url.inputValue(),'example.org/test');
  await linksPage.close();
  console.log('Draft source keyboard focus, URL Back and independent GitHub input passed');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
