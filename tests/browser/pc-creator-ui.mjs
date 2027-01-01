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
  await stamp.hover();
  await detail.waitFor();
  assert.match(await detail.innerText(), /发布于.*\d{2}:\d{2}/);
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
  await menu.locator('summary').click();
  assert(!await detail.isVisible());
  const actions = menu.locator('.action-menu-panel :is(a,button):visible');
  assert.deepEqual(await actions.allInnerTexts(),
    ['编辑作品信息','上传新版本','版本历史','数据','互动','加入名片','归档作品']);
  const workId = await row.getAttribute('data-work-row-id');
  for (const [index, target] of ['edit','update','versions','data?work=','notifications?work=','me?addWork='].entries()) {
    const href = await actions.nth(index).getAttribute('href');
    assert(href.includes(target) && href.includes(workId), href);
  }
  assert.equal(await actions.last().getAttribute('data-work-archive'), 'archive');
  await page.keyboard.press('Escape');
  assert(!await actions.count());
  console.log('Publication time and seven original work actions passed');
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
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
