// Starts a fresh loopback fixture per scenario, so daily publication quotas and
// other sessions' fixtures are preserved. Real frontend + HTTP router + SQLite;
// synthetic auth/memory storage. GitHub
// download bytes are stubbed locally. No production, cloud build or capture.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let base, fixture;
async function startFixture() {
  const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  fixture = spawn(process.execPath, ['tests/fixtures/creator-workspace-browser-server.mjs'], { env: { ...process.env, CREATOR_WORKSPACE_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(Error('Fixture startup timed out: ' + log)), 15000);
    fixture.once('error', error => { clearTimeout(timer); reject(error); });
    fixture.once('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code + ': ' + log)); });
    fixture.stderr.on('data', chunk => { log += chunk; });
    fixture.stdout.on('data', chunk => { log += chunk; if (log.includes('Workspace fixture:')) { clearTimeout(timer); resolve(); } });
  });
}
async function stopFixture() { if (fixture && fixture.exitCode === null) { const closed = once(fixture, 'exit'); fixture.kill('SIGTERM'); await closed; } fixture = null; }
const out = process.env.PUBLISH_CARD_EVIDENCE || '.preview/publish-card-prompt';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const records = [], errors = [];
const widths = process.env.PUBLISH_CARD_EDGES_ONLY ? [] : process.env.PUBLISH_CARD_WIDTHS?.split(',').map(Number) || [1440, 390, 320];
let page;
const ready = async selector => { await page.locator(selector).first().waitFor(); await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); }); };
const visit = async (route, selector) => { await page.goto(base + '/site.html#' + route); await ready(selector); };
const offered = () => page.locator('.published-card-prompt:visible');
const state = async context => (await context.request.get(base + '/__workspace')).json();
const draft = owner => page.evaluate(owner => JSON.parse(sessionStorage.getItem('funtrack.real.card:' + owner)), owner);
const noOverflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
let serial = 0;
async function publish(kind, { failFirst = false } = {}) {
  await visit('/publish', '#publish-form');
  assert.equal(await offered().count(), 0);
  const token = 'prompt-' + Date.now() + '-' + (++serial), html = `<!doctype html><html><body><button>${token}</button></body></html>`;
  if (kind === 'html') await page.locator('#game-file').setInputFiles({ name: 'prompt.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  if (kind === 'url') {
    await page.route('**/api/imports/title', route => route.fulfill({ json: { title: 'Local site' } }));
    await page.locator('[name="source"][value="url"]').check();
    await page.locator('#publish-url').fill('https://example.com/' + token);
  }
  if (kind === 'folder') {
    // A folder input cannot be filled with
    // in-memory files, so it is handed File objects that carry webkitRelativePath,
    // as a picked folder does; the page packs them into one HTML file.
    await page.locator('[name="source"][value="folder"]').check();
    await page.evaluate(content => {
      const file = new File([content], 'index.html', { type: 'text/html' }), input = document.querySelector('#folder-input');
      Object.defineProperty(file, 'webkitRelativePath', { value: 'prompt-site/index.html' });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true })); delete input.files;
    }, html);
    await page.locator('[data-folder-remove]').waitFor();
  }
  if (kind === 'github') {
    await page.route('**/api/imports/github', route => route.fulfill({ json: { html, filename: 'index.html', sourceUrl: 'https://github.com/local/fixture/blob/main/index.html', repository: 'local/fixture', commitSha: 'a'.repeat(40), path: 'index.html' } }));
    await page.locator('[name="source"][value="github"]').check();
    await page.locator('#github-url').fill('https://github.com/local/fixture/blob/main/index.html'); await page.locator('#github-read').click();
    await page.waitForFunction(() => !document.querySelector('#github-read').disabled);
  }
  await page.getByRole('button', { name: /^(下一步|Next)$/ }).click(); await ready('#publish-name');
  await page.locator('#publish-name').fill('新作品 · A small world');
  await page.locator('#publish-desc').fill('一件用于本地验收的新作品。A local acceptance work.');
  await page.locator('#publish-category').selectOption('game');
  if (kind === 'folder') await page.locator('#cover-file').setInputFiles('public/examples/orbit.png');
  await page.waitForFunction(() => document.querySelector('#publish-form [type=submit]')?.disabled === false);
  const submit = page.getByRole('button', { name: /^(确认并发布|Confirm and publish)$/ });
  if (failFirst) {
    await page.route('**/api/works', route => route.request().method() === 'POST' ? route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Local failure test' } } }) : route.continue(), { times: 1 });
    await submit.click(); await page.waitForFunction(() => document.querySelector('#publish-error')?.textContent.includes('Local failure test'));
    assert.equal(await offered().count(), 0); assert.equal(new URL(page.url()).hash, '#/publish');
  }
  // Two submit events in one task exercise the application's pending guard.
  await submit.evaluate(button => { button.click(); button.click(); });
  await ready('.published-card-prompt');
  assert.equal(await offered().count(), 1);
  return new URL(page.url()).hash.split('/published/')[1];
}
try {
  for (const width of widths) for (const locale of ['zh-CN', 'en']) for (const mode of ['first', 'saved', 'draft']) {
    await startFixture();
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1050 : 844 }, reducedMotion: 'reduce', colorScheme: locale === 'en' ? 'dark' : 'light' });
    await context.addInitScript(locale => localStorage.setItem('funtrack.locale', locale), locale);
    page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    const owner = mode === 'first' ? 'workspace-empty' : 'publication-owner';
    await context.request.get(base + '/__workspace?account=' + (mode === 'first' ? 'empty' : 'existing'));
    const before = await state(context), kind = { first: 'html', saved: 'folder', draft: 'github' }[mode];
    await visit('/studio/works', '.creator-workspace');
    const profile = page.locator('.creator-workspace-links a[href^="#/author/"]');
    assert.equal(await profile.innerText(), locale === 'en' ? 'Go to profile ↗' : '前往个人主页 ↗');
    assert.equal(await profile.getAttribute('href'), '#/author/' + owner);
    if (locale === 'zh-CN' && mode === 'saved') await page.screenshot({ path: `${out}/${width}-workspace.png` });
    // A draft is always a new card (city, ink back) since 2026-12-02; an earlier layout would be moved to it on load.
    const originalDraft = mode === 'draft' ? { ids: [before.works[2]], template: 'city', signature: 'Keep my draft', backStyle: 'ink' } : await draft(owner);
    if (mode === 'draft') {
      await page.evaluate(({ owner, value }) => sessionStorage.setItem('funtrack.real.card:' + owner, JSON.stringify(value)), { owner, value: originalDraft });
      await page.reload(); await ready('.creator-workspace');
    }
    const cardCalls = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/cards') || path === '/api/me/card-face') cardCalls.push([request.method(), path]);
    });
    const id = await publish(kind, { failFirst: width === 1440 && locale === 'zh-CN' && mode === 'first' });
    assert.deepEqual(await draft(owner), originalDraft, 'publishing must not alter a card draft');
    assert.deepEqual((await state(context)).cards, before.cards, 'publication must not save or replace cards');
    await noOverflow();
    const layout = await offered().evaluate(el => ({ text: el.innerText, top: el.getBoundingClientRect().top, buttons: [...el.querySelectorAll('button')].map(button => { const rect = button.getBoundingClientRect(); return { width: rect.width, height: rect.height, left: rect.left, right: rect.right }; }) }));
    for (const button of layout.buttons) { assert(button.height >= 44); assert(button.left >= 0 && button.right <= width); }
    assert.match(layout.text, locale === 'en' ? /Add this work to your card/ : /要把这件作品加入名片吗/);
    assert.doesNotMatch(layout.text, /preview|预览|制作/);
    assert(layout.top < 600, 'question is prominent before the work tile');
    await page.screenshot({ path: `${out}/${width}-${locale}-${mode}-offer.png`, fullPage: true });
    // Same-route language changes keep the offer and its functional controls.
    for (const english of [locale !== 'en', locale === 'en']) {
      await page.locator('#locale-toggle').click();
      await ready(english ? '.published-card-prompt:has-text("Add this work")' : '.published-card-prompt:has-text("要把这件作品")');
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

    assert.deepEqual(cardCalls, [], 'no card requests before explicit acceptance');
    await page.locator('[data-published-card="add"]').evaluate(button => { button.click(); button.click(); });
    await ready('.published-card-saved');
    assert.equal(new URL(page.url()).hash, '#/published/' + id);
    assert.equal(await offered().count(), 0);
    assert.match(await page.locator('.published-card-saved').innerText(), locale === 'en' ? /Added to your card/ : /已加入名片/);
    assert.deepEqual(cardCalls, [['POST', '/api/cards/me/works']]);
    assert.deepEqual(await draft(owner), originalDraft);
    const after = await state(context);
    assert.equal(after.cards.length, before.cards.length + 1);
    assert.deepEqual(after.cards.slice(0, -1), before.cards);
    const saved = after.cards.at(-1), snapshot = JSON.parse(saved.snapshot_json);
    assert.deepEqual(snapshot.workIds, mode === 'first' ? [id] : [...before.works.slice(0, 2), id]);
    assert.equal(snapshot.template, mode === 'first' ? 'city' : 'wall');
    assert.equal(await page.locator('.published-card-saved a').getAttribute('href'), '#/card/' + saved.id);
    await noOverflow();
    await page.screenshot({ path: `${out}/${width}-${locale}-${mode}-saved.png`, fullPage: true });
    await page.locator('.published-card-saved a').click(); await ready('.card-view');
    assert.equal(new URL(page.url()).hash, '#/card/' + saved.id);
    await page.goBack(); await ready('.published-result'); assert.equal(await offered().count(), 0);
    await page.reload(); await ready('.published-result'); assert.equal(await offered().count(), 0);
    await profile.click(); await ready('.creator-home-card .creator-card-stage');
    assert.equal(new URL(page.url()).hash, '#/author/' + owner);
    assert.equal(await page.locator('.creator-home-card .creator-card-stage').getAttribute('href'), '#/card/' + saved.id);
    // The next publication can be skipped without opening the editor or touching any card.
    cardCalls.length = 0;
    const laterId = await publish(kind);
    await page.locator('[data-published-card="later"]').focus(); await page.keyboard.press('Space');
    assert.equal(await offered().count(), 0); assert.equal(new URL(page.url()).hash, '#/published/' + laterId);
    assert.deepEqual(await draft(owner), originalDraft);
    assert.equal(await page.locator('#published-work-tile .work-entry').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.locator('#published-card-choice a').count(), 0);
    assert.deepEqual(cardCalls, []);
    await page.reload(); await ready('.published-result'); assert.equal(await offered().count(), 0);
    await page.locator('#published-work-tile .tile-title a').click(); await ready('.work-page');
    await page.goBack(); await ready('.published-result'); assert.equal(await offered().count(), 0);
    assert.deepEqual((await state(context)).cards, after.cards);
    records.push({ width, locale, mode, source: kind, id, laterId, layout, result: 'passed' });
    console.log(`Passed ${width} ${locale} ${mode}: direct save + not now`);
    await context.close();
    await stopFixture();
  }
  await startFixture();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  await context.request.get(base + '/__workspace?account=empty');
  const before = await state(context), id = await publish('html');
  await page.locator('#published-work-tile .tile-title a').click(); await ready('.work-page');
  await page.goBack(); await ready('.published-result'); assert.equal(await offered().count(), 0);
  await page.goForward(); await ready('.work-page'); await page.goBack(); await ready('.published-result'); assert.equal(await offered().count(), 0);
  const initial = { ids: [id], template: 'city', signature: 'Unfinished', backStyle: 'ink' };
  await page.evaluate(value => sessionStorage.setItem('funtrack.real.card:workspace-empty', JSON.stringify(value)), initial);
  await page.reload(); await ready('.published-result');
  const freshId = await publish('url');
  // Drop the response after the real write, then switch language during the retry.
  const keys = [];
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  await page.route('**/api/cards/me/works', async route => {
    keys.push(route.request().headers()['idempotency-key']);
    const response = await route.fetch();
    if (keys.length === 1) return route.abort('failed');
    await blocked; await route.fulfill({ response });
  });
  await page.locator('[data-published-card="add"]').click(); await ready('.published-card-prompt [role="alert"]');
  assert.equal(await page.locator('.published-card-saved').count(), 0);
  assert.equal(new URL(page.url()).hash, '#/published/' + freshId);
  await page.locator('[data-published-card="add"]').click();
  await page.locator('#locale-toggle').click();
  await ready('.published-card-prompt button:disabled:has-text("Adding")');
  release(); await ready('.published-card-saved');
  assert.equal(keys.length, 2); assert(keys[0] && keys[0] === keys[1]);
  const after = await state(context);
  assert.equal(after.cards.length, before.cards.length + 1);
  assert.deepEqual(JSON.parse(after.cards.at(-1).snapshot_json).workIds, [freshId]);
  assert.deepEqual(await draft('workspace-empty'), initial);
  assert.equal(new URL(page.url()).hash, '#/published/' + freshId);
  await noOverflow();
  records.push({ result: 'passed', checks: 'Leave/back, independent unsaved draft, lost reply, retry, language switch during save' });
  await context.close();
  assert.deepEqual(errors, []);
  await writeFile(out + '/results.json', JSON.stringify({ passed: true, browser: browser.version(), base, scope: 'Local fixture only, synthetic auth/data; real frontend/router/SQLite, stubbed GitHub file download; no real cloud build, capture, staging, production or physical-device acceptance', records, errors }, null, 2) + '\n');
} catch (error) {
  await page?.screenshot({ path: out + '/failure.png', fullPage: true });
  console.error(page?.url(), (await page?.locator('#main').innerText())?.slice(0, 2500)); throw error;
} finally { await browser.close(); await stopFixture(); }
