import {UPLOAD_REQUEST_TIMEOUT_MS} from '../public/request-recovery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createPublishedCardPrompt, mountPublishedCardChoice } from '../public/published-card-prompt.js';

const owner = 'owner', work = { id: 'new-work-123', authorId: owner };

test('only the successful, owned, active work is offered, once per publication', () => {
  const prompt = createPublishedCardPrompt();
  assert.equal(Boolean(prompt.choiceFor(owner, work)), false);
  for (const unavailable of [null, { ...work, id: '' }, { ...work, authorId: 'other' }, { ...work, archivedAt: 'today' }]) {
    assert.equal(prompt.published(owner, unavailable), false);
  }
  assert.equal(prompt.published(owner, work), true);
  assert.equal(Boolean(prompt.choiceFor('other', work)), false);
  assert.equal(Boolean(prompt.choiceFor(owner, { ...work, id: 'different-work' })), false);
  assert.equal(Boolean(prompt.choiceFor(owner, { ...work, archivedAt: 'today' })), false);
  assert.equal(Boolean(prompt.choiceFor(owner, work)), true);
  assert.equal(prompt.dismiss(owner, work), true);
  assert.equal(prompt.dismiss(owner, work), false);
  assert.equal(prompt.published(owner, work), false);
});

test('same-route rerenders keep the choice; leaving, returning and refresh do not reopen it', () => {
  const prompt = createPublishedCardPrompt(), path = '/published/' + work.id;
  prompt.published(owner, work);
  prompt.onRoute(path); prompt.onRoute(path);
  assert.equal(Boolean(prompt.choiceFor(owner, work)), true);
  prompt.onRoute('/studio/works'); prompt.onRoute(path);
  assert.equal(Boolean(prompt.choiceFor(owner, work)), false);
  assert.equal(Boolean(createPublishedCardPrompt().choiceFor(owner, work)), false);
  assert.equal(prompt.published(owner, { ...work, id: 'another-work' }), true);
});

const cardId = '74408da1-fa69-4af6-bd84-ac85283a2184';
function mounted(api) {
  const prompt = createPublishedCardPrompt();
  prompt.published(owner, work);
  const view = { active: true, saved: 0, dismissed: 0 };
  const root = {
    addEventListener(_, fn) { view.click = action => fn({ target: { closest: () => ({ dataset: { publishedCard: action } }) } }); },
    querySelector() { return null; },
    replaceChildren() { this.innerHTML = ''; },
  };
  mountPublishedCardChoice(root, { prompt, owner, work, api, current: () => view.active,
    onSaved: () => view.saved++, onDismiss: () => view.dismissed++ });
  return { root, view };
}

test('one click saves only this work, suppresses double submits and shows the saved link in place', async () => {
  const calls = [];
  const { root, view } = mounted(async (path, options) => { calls.push({ path, options }); return { cardId }; });
  assert.match(root.innerHTML, /加入名片/);
  assert.doesNotMatch(root.innerHTML, /预览|制作|cards\/me/);
  assert.equal(calls.length, 0);
  const save = view.click('add');
  assert.equal((root.innerHTML.match(/disabled/g) || []).length, 2);
  await Promise.all([view.click('add'), view.click('later'), save]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/cards/me/works');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(calls[0].options.body, { workId: work.id });
  assert.equal(view.saved, 1); assert.equal(view.dismissed, 0);
  assert.match(root.innerHTML, /已加入名片/);
  assert(root.innerHTML.includes('#/card/' + cardId));
});

test('deferral dismisses the question without any writes and stale clicks do nothing', async () => {
  let writes = 0;
  for (const stale of [true, false]) {
    const { root, view } = mounted(async () => { writes++; });
    view.active = !stale;
    await view.click('later'); await view.click('add');
    assert.equal(view.dismissed, stale ? 0 : 1);
    assert.equal(root.innerHTML === '', !stale);
  }
  assert.equal(writes, 0);
});

test('a late reply cannot replace another page and errors never show success', async () => {
  const { root, view } = mounted(async () => ({ cardId }));
  const pending = view.click('add');
  view.active = false;
  root.innerHTML = 'another page';
  await pending;
  assert.equal(root.innerHTML, 'another page');
  for (const code of ['CARD_FULL', 'WORK_ARCHIVED', 'CARD_CHANGED', 'NETWORK']) {
    const { root, view } = mounted(async () => { throw Object.assign(Error(), { code }); });
    await view.click('add');
    assert.match(root.innerHTML, /role="alert"/);
    assert.doesNotMatch(root.innerHTML, /已加入名片|cards\/me/);
    assert.match(root.innerHTML, ['CARD_FULL', 'WORK_ARCHIVED'].includes(code) ? /管理名片/ : /重试/);
    assert.equal(view.saved, 0);
  }
});

// Execute the actual shared submit handler so each source, failed request and
// background completion exercises the integration point, not a copied handler.
const source = ts.createSourceFile('site.js', readFileSync(new URL('../public/site.js', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const submit = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'submitPublish').getText(source);
function submission(kind, { fail = false, leave = false, invalid = false } = {}) {
  const prompt = createPublishedCardPrompt(), paths = [], requests = [];
  const context = vm.createContext({
    UPLOAD_REQUEST_TIMEOUT_MS, FormData, URL, Promise, encodeURIComponent, publishedCardPrompt: prompt,
    publishDraft: { source: kind, name: 'New work', desc: 'Description', url: 'https://example.test/work', key: 'request-key' },
    publishPending: false, githubPending: false, publishError: '', publishFailure: null, publishFile: invalid ? null : {}, coverFile: null,
    draftOwner: owner, me: { id: owner }, uid: () => 'next-key',
    htmlFileError: () => '', githubReady: () => !invalid, safeExternal: value => invalid ? '' : value,
    publishUploadDraft: { canPublish: true, choices: () => ({}) }, publishSource: () => ({}), sourceForm: () => new FormData(),
    api: async (...args) => { requests.push(args); if (fail) throw Error('Publish failed'); return { work }; },
    stopBuildPolling() {}, refreshPublishState() {}, refreshCoverPreview() {}, savePublish() {}, fileStore: async () => {}, clearDiscovery() {},
    route: () => ({ path: leave ? '/studio/works' : '/publish' }), go: path => paths.push(path), notify() {}, t: value => value, importErrorText: error => error.message,
  });
  vm.runInContext(submit, context);
  return { prompt, paths, requests, context };
}
// The publish form offers a single HTML file, a folder packed into one, a
// GitHub project, or a link to a site that is already live.
for (const kind of ['html', 'folder', 'github', 'url']) test(`${kind}: only successful foreground publication offers the card question`, async () => {
  for (const options of [{}, { fail: true }, { leave: true }, { invalid: true }]) {
    const f = submission(kind, options);
    await Promise.all([f.context.submitPublish(), f.context.submitPublish()]);
    const success = !options.fail && !options.leave && !options.invalid;
    assert.equal(Boolean(f.prompt.choiceFor(owner, work)), success);
    assert.deepEqual(f.paths, success ? ['/published/' + work.id] : []);
    assert.equal(f.requests.length, options.invalid ? 0 : 1);
  }
});

test('the published page keeps only the card prompt and the work, with no action row or note',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const start=site.indexOf('async function renderPublished('),page=site.slice(start,site.indexOf('\n}\n',start));
  assert.match(page,/mountPublishedCardChoice\(/);assert.match(page,/id="published-work-tile"/);
  assert.doesNotMatch(page,/form-footer|published-result-note|version-secondary/);
  for(const text of ['返回作品管理','完成，去看 Feed','试玩作品','展示设置','可以查看展示效果'])assert.doesNotMatch(page,new RegExp(text));
});

test('one-click choice stays above a single titled playable preview', async()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const page=site.slice(site.indexOf('async function renderPublished(')).split('\n}')[0];
  assert.equal(page.match(/esc\(work.name\)/g).length,1);
  assert(page.indexOf('id="published-card-choice"')<page.indexOf('id="published-work-tile"'));
  assert.match(page,/workTile\(work,\{published:true\}\)/);
  const {createWorkTiles}=await import('../public/work-tiles.js');
  const {workTile}=createWorkTiles({});
  for(const desc of ['Demo','点击体验游戏','Click to explore the game','A real description']){
    const html=workTile({...work,name:'Demo',category:'game',desc},{published:true});
    assert.match(html,/result-open/);
    assert.equal(html.includes('tile-desc'),desc==='A real description');
  }
});
