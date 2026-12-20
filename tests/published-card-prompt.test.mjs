import {UPLOAD_REQUEST_TIMEOUT_MS} from '../public/request-recovery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createPublishedCardPrompt, mountPublishedCardChoice, publishedCardChoiceMarkup, explainFirstCard } from '../public/published-card-prompt.js';

const owner = 'owner', work = { id: 'new-work-123', authorId: owner };

test('only the successful, owned, active work is offered, once per publication', () => {
  const prompt = createPublishedCardPrompt();
  assert.equal(prompt.shouldOffer(owner, work), false);
  for (const unavailable of [null, { ...work, id: '' }, { ...work, authorId: 'other' }, { ...work, archivedAt: 'today' }]) {
    assert.equal(prompt.published(owner, unavailable), false);
  }
  assert.equal(prompt.published(owner, work), true);
  assert.equal(prompt.shouldOffer('other', work), false);
  assert.equal(prompt.shouldOffer(owner, { ...work, id: 'different-work' }), false);
  assert.equal(prompt.shouldOffer(owner, { ...work, archivedAt: 'today' }), false);
  assert.equal(prompt.shouldOffer(owner, work), true);
  assert.equal(prompt.resolve(owner, work), true);
  assert.equal(prompt.resolve(owner, work), false);
  assert.equal(prompt.published(owner, work), false);
});

test('same-route rerenders keep the choice; leaving, returning and refresh do not reopen it', () => {
  const prompt = createPublishedCardPrompt(), path = '/published/' + work.id;
  prompt.published(owner, work);
  prompt.onRoute(path); prompt.onRoute(path);
  assert.equal(prompt.shouldOffer(owner, work), true);
  prompt.onRoute('/studio/works'); prompt.onRoute(path);
  assert.equal(prompt.shouldOffer(owner, work), false);
  assert.equal(createPublishedCardPrompt().shouldOffer(owner, work), false);
  assert.equal(prompt.published(owner, { ...work, id: 'another-work' }), true);
});

test('confirmation navigates once; not-now returns to the published work; stale callbacks cannot resolve a choice', () => {
  for (const choice of ['add', 'later']) for (const stale of [false, true]) {
    const prompt = createPublishedCardPrompt(); prompt.published(owner, work);
    let handler, focused = 0;
    const navigation = [], panel = { hidden: false }, later = { hidden: true, querySelector: () => ({ focus: () => focused++ }) };
    const root = { querySelectorAll: () => [{ dataset: { publishedCard: choice }, addEventListener: (_, fn) => { handler = fn; } }], querySelector: selector => selector === '.published-card-prompt' ? panel : later };
    mountPublishedCardChoice(root, { prompt, owner, work, current: () => !stale, go: path => navigation.push(path) });
    handler(); handler();
    assert.deepEqual(navigation, stale ? [] : [choice === 'add' ? '/cards/me?addWork='+work.id+'&from=published' : '/studio/works?work='+work.id]);
    assert.equal(panel.hidden, !stale); assert.equal(later.hidden, stale);
    assert.equal(focused,0);
    assert.equal(prompt.shouldOffer(owner, work), stale);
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
    assert.equal(f.prompt.shouldOffer(owner, work), success);
    assert.deepEqual(f.paths, success ? ['/published/' + work.id] : []);
    assert.equal(f.requests.length, options.invalid ? 0 : 1);
  }
});

test('the published page keeps only the card prompt and the work, with no action row or note',async()=>{
  const {readFileSync}=await import('node:fs');
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const start=site.indexOf('async function renderPublished('),page=site.slice(start,site.indexOf('\n}\n',start));
  assert.match(page,/publishedCardChoiceMarkup\(/);assert.match(page,/id="published-work-tile"/);
  assert(page.indexOf('id="published-work-tile"')<page.indexOf('publishedCardChoiceMarkup('),'Preview precedes the optional card action');
  assert.doesNotMatch(page,/form-footer|published-result-note|version-secondary/);
  for(const text of ['返回作品管理','完成，去看 Feed','试玩作品','展示设置','可以查看展示效果'])assert.doesNotMatch(page,new RegExp(text));
});

test('published card action stays consistent for an initial offer and a repeat visit',()=>{
  for(const offered of [true,false]){
    const html=publishedCardChoiceMarkup(owner,work,offered);
    assert.doesNotMatch(html,/草稿|制作第一张名片|加入或更新名片/);
    assert.match(html,/加入名片/);
    assert.match(html,/暂不加入/);
  }
  const source=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const page=source.slice(source.indexOf('async function renderPublished(')).split('\n}')[0];
  assert.doesNotMatch(page,/api\/cards\/me|加入或更新名片/);
  assert.equal(page.match(/esc\(work.name\)/g).length,1);
});

test('declining either direct offer returns to the correct work only once',async()=>{
  for(const [response,current,offer] of [[{card:null},true,true],[{card:{}},true,true],[{status:503},true,false],[{status:404,code:'CARD_NOT_FOUND'},true,true],[{card:null},false,false]]){
    const navigation=[],go=path=>navigation.push(path);
    const skip={hidden:true},label={},link={focus(){}};
    const later={querySelector:key=>key==='a'?link:key==='[data-card-label]'?label:skip};
    const root={isConnected:true,querySelector:()=>later};
    const api=async(path,opts)=>{assert.equal(path,'/api/cards/me');assert.equal(opts.method??'GET','GET');if(response.status)throw response;return response;};
    await explainFirstCard(root,{api,work,go,current:()=>current});
    assert.equal(!skip.hidden,offer);
    if(offer){
      assert.equal(skip.textContent,response.card?'暂不加入':'暂不制作');
      assert.equal(label.textContent,response.card?'加入名片':'制作你的第一张名片');
      skip.onclick();skip.onclick();
      assert.deepEqual(navigation,['/studio/works?work='+work.id]);
      await explainFirstCard(root,{api,work,go,current:()=>true});
      assert.equal(skip.hidden,true);
      assert.equal(label.textContent,response.card?'加入名片':'制作名片');
    }
  }
});

test('card actions follow a single titled playable preview', async()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const page=site.slice(site.indexOf('async function renderPublished(')).split('\n}')[0];
  assert.equal(page.match(/esc\(work.name\)/g).length,1);

  assert.match(page,/workTile\(work,\{published:true,publishedActions:publishedCardChoiceMarkup\(.*\)\}\)/);
  const {createWorkTiles}=await import('../public/work-tiles.js');
  const {workTile}=createWorkTiles({});
  for(const desc of ['Demo','点击体验游戏','Click to explore the game','A real description']){
    const html=workTile({...work,name:'Demo',category:'game',desc,authorId:owner},{published:true,publishedActions:publishedCardChoiceMarkup(owner,work,true)});
    assert(html.indexOf('id="published-card-choice"')>html.indexOf('creator-link'));
    assert.match(html,/result-open/);
    assert.equal(html.includes('tile-desc'),desc==='A real description');
  }
});
