import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, OWNER, OTHER, handleAPI } from './helpers/router-fixture.mjs';
import { CARD_TEMPLATES } from '../public/card-templates.js';
import { planCardAddition, hasCardDraft } from '../public/card-addition.js';
import { consumeCardView, includedNotice, additionBack, profileBack, renderCardDraftStart } from '../public/card-draft-flow.js';
import { withCardIdentity, cardPreviewFingerprint } from '../public/card-identity.js';
import { prepareCardPreview, previewReferences } from '../public/versioning-state.js';

const save = (f, draft, works, user, key = randomUUID()) => {
  const selected = draft.ids.map(id => works.find(work => work.id === id));
  const card = withCardIdentity({ authorId: OWNER, ...draft, workIds: draft.ids, works: selected }, user);
  const preview = prepareCardPreview(null, { ...card, fingerprint: cardPreviewFingerprint(card) }, key);
  return f.api('/api/cards', { method: 'POST', key, body: { ...preview, workRefs: previewReferences(preview) } });
};
const publicRead = async id => (await handleAPI(new Request('https://site.test/api/public/cards/' + id))).json();

for (const { id: template } of CARD_TEMPLATES) test(`${template}: new card preserves previous link and snapshot while both project live identity`, async t => {
  const f = fixture(t);
  await f.api('/api/me/profile', { method: 'POST', body: { name: 'Before', bio: 'A maker', avatarPreset: 'sun' } });
  const user = (await f.api('/api/me')).user;
  const { work: oldWork } = await f.publish({ cover: true });
  const first = await save(f, { ids: [oldWork.id], template, signature: 'First', backStyle: 'cobalt' }, [oldWork], user);
  assert.equal(first.status, 201);
  const stored = f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(first.card.id).snapshot_json;
  const oldPublic = (await publicRead(first.card.id)).card;
  await f.version(oldWork.id);
  const current = (await f.get(oldWork.id)).work;
  const { work: newWork } = await f.publish({ name: 'New creation', bytes: '<html><body>New creation</body></html>' });
  const original = structuredClone(first.card);
  const planned = planCardAddition({ workId: newWork.id, works: [current, newWork], ownerId: OWNER, card: first.card, source: 'card' });
  assert.deepEqual(first.card, original);
  // Session serialization, navigation away and recovery keep the candidate order/style.
  const restored = JSON.parse(JSON.stringify(planned.draft));
  const key = randomUUID(), next = await save(f, restored, [current, newWork], user, key);
  assert.equal(next.status, 201); assert.notEqual(next.card.id, first.card.id);
  // A card continued from any saved layout is a new card: the one layout and ink back made now.
  assert.equal(next.card.template, 'city'); assert.equal(next.card.backStyle, 'ink'); assert.equal(next.card.signature, 'First');
  assert.equal(next.card.works[0].versionId, current.versionId);
  assert.deepEqual(next.card.workIds, [oldWork.id, newWork.id]);
  const replay = await save(f, restored, [current, newWork], user, key);
  assert.equal(replay.card.id, next.card.id); assert.equal(f.count('ft_cards'), 2);
  await f.api('/api/me/profile', { method: 'POST', body: { name: 'Current identity', bio: 'Updated profile', avatarPreset: 'moon' } });
  for (const id of [first.card.id, next.card.id]) {
    const card = (await publicRead(id)).card;
    assert.equal(card.name, 'Current identity'); assert.equal(card.avatarUrl, '/avatars/moon.svg');
    for (const forbidden of ['authorId', 'game_key', 'metadataId', 'gameUrl', 'email', OWNER]) assert(!JSON.stringify(card).includes(forbidden));
  }
  const kept = (await publicRead(first.card.id)).card;
  assert.equal(kept.template, template); assert.equal(kept.backStyle, 'cobalt');
  assert.equal(kept.works[0].versionId, oldPublic.works[0].versionId);
  assert.equal(kept.works[0].coverUrl, oldPublic.works[0].coverUrl);
  assert.equal(kept.works[0].desc, oldPublic.works[0].desc);
  assert.equal(f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(first.card.id).snapshot_json, stored);
});

test('stale or foreign selection cannot save; unavailable items are disclosed when seeding a new draft', async t => {
  const f = fixture(t), { work } = await f.publish(), { work: foreign } = await f.publish({ owner: OTHER });
  const user = (await f.api('/api/me')).user;
  const selected = { ids: [work.id], template: 'city', signature: '', backStyle: 'ivory' };
  const first = await save(f, selected, [work], user);
  const archive = await f.api('/api/works/' + work.id + '/archive', { method: 'POST', body: { action: 'archive', expectedRevision: work.revision } });
  assert.equal(archive.status, 200);
  const planned = planCardAddition({ works: [], ownerId: OWNER, card: first.card, source: 'card' });
  assert.equal(planned.removedCount, 1); assert.deepEqual(planned.draft.ids, []);
  assert.equal((await save(f, selected, [work], user)).status, 409);
  const denied = await save(f, { ...selected, ids: [foreign.id] }, [foreign], user);
  assert.equal(denied.status, 403); assert.equal(f.count('ft_cards'), 1);
  assert.equal((await publicRead(first.card.id)).card.works.length, 1);
});

test('draft presence is selected works, a signature or a preview; the fixed template and back are never a draft', () => {
  assert(!hasCardDraft({ template: 'city' })); assert(!hasCardDraft({ backStyle: 'ivory' }));
  assert(!hasCardDraft({ ids: [], template: 'wall', signature: '', backStyle: 'ink' }));
  assert(!hasCardDraft({ ids: [], template: 'city', signature: '', backStyle: 'ink' }));
  assert(hasCardDraft({ ids: ['work-one'] })); assert(hasCardDraft({ signature: 'A line' })); assert(hasCardDraft({}, { works: [] }));
});

test('publication offers only saved or new; never opens an existing draft', async t => {
  const oldDocument = globalThis.document; t.after(() => { globalThis.document = oldDocument; });
  for (const source of ['card','new']) for (const stale of [false, true]) {
    let active = true, commits = [], html = '', handler, navigations=0;
    const card = { id: randomUUID(), authorId: OWNER, workIds: ['work-old'], template: 'city' };
    // The draft competes with the saved card through its own signature; its layout is always the same.
    const draft = { ids: ['work-old'], template: 'city', signature: 'Unsaved line' }, preview = { saveKey: 'old-preview' };
    const before = structuredClone({ card, draft, preview });
    const button={dataset:{addSource:source},focus(){},addEventListener:(_,fn)=>{handler=fn;}};
    globalThis.document={querySelectorAll:()=>[button]};
    draft.previousDraft={draft:{ids:['earlier'],signature:'earlier'},preview:{saveKey:'recover'}};
    before.draft=structuredClone(draft);
    await renderCardDraftStart({ params: new URLSearchParams({ addWork: 'work-new' }) }, {
      api: async () => ({ card }), readMine: async () => ['work-old', 'work-new'].map(id => ({ id, authorId: OWNER })), owner: OWNER,
      current: () => active, getDraft: () => draft, getPreview: () => preview, commit: value => commits.push(value),
      render: value => { html = value; return true; }, esc: String, notify() {}, go() {navigations++;},
    });
    assert.equal(commits.length, 0); assert.deepEqual({ card, draft, preview }, before);
    assert.doesNotMatch(html,/草稿|上次没做完|确认替换|data-add-source="draft"/);
    assert.match(html,/加入现有名片/);assert.match(html,/新建名片/);
    if(stale)active=false;
    handler();handler();
    assert.deepEqual({card,draft,preview},before);
    assert.equal(navigations,stale?0:1);
    assert.equal(commits.length, stale ? 0 : 1);
    if(!stale){
      assert.deepEqual(commits[0].ids,source==='new'?['work-new']:['work-old','work-new']);
      assert.equal(commits[0].signature,'');
    }
  }
});

test('a draft matching the saved card is not offered as unfinished, while newer preview versions are retained', () => {
  const draft = { ids: ['work-one'], template: 'city', signature: '', backStyle: 'ink' };
  const card = { ...draft, ids: undefined, workIds: draft.ids, works: [{ id: 'work-one', versionId: 'v1', metadataId: 'm1' }] };
  assert.equal(hasCardDraft(draft, { works: card.works }, card), false);
  assert.equal(hasCardDraft(draft, { works: [{ ...card.works[0], versionId: 'v2' }] }, card), true);
  assert.equal(hasCardDraft({ ...draft, signature: 'New signature' }, null, card), true);
});

test('empty or ambiguous start parameters fail before data loading or draft mutation', async () => {
  for (const query of ['addWork=', 'editCard=', 'addWork=work-new&editCard=71160f2c-1946-4d96-a85c-bfdaf5940fe8']) {
    await assert.rejects(renderCardDraftStart({ params: new URLSearchParams(query) }, { api() { throw Error('must not load'); } }), error => error.status === 404);
  }
});

test('source choices explain the result, distinguish duplicate and full cards and omit unused draft controls', async () => {
  const works = Array.from({length:31}, (_,i) => ({
    id:'work-demo-'+i, authorId:OWNER, name:'Demo '+i, coverUrl:i===1?'https://external.invalid/private':'/media/cover-'+i
  }));
  for (const [n,index,expected] of [[17,17,'保留原有作品，再加上这一件'],[17,2,'查看当前名片'],[30,30,'名片已满（30 件）'],[30,29,'查看当前名片']]) {
    const card={id:randomUUID(),authorId:OWNER,template:'city',works:works.slice(0,n)};
    let markup;
    await renderCardDraftStart({params:new URLSearchParams({addWork:works[index].id})}, {
      api:async()=>({card}),readMine:async()=>works,owner:OWNER,current:()=>true,
      getDraft:()=>({ids:[]}),getPreview:()=>null,esc:String,render:html=>{markup=html;return false;}
    });
    assert(markup.includes(expected));
    assert.equal(markup.includes('保留原来 17 件'),n===17&&index===17);
    assert.match(markup,/只放这件作品/);
    assert.doesNotMatch(markup,/17 → 18|暂不加入/);
    assert.match(markup,/新建名片/);
    assert.match(markup,/data-add-source="new"/);
    if(index<n || n===30){
      assert.doesNotMatch(markup,/data-add-source="card"/);
      assert.match(markup,/查看当前名片/);
      assert(markup.includes('#/cards/'+card.id+(index<n?'?focusWork='+works[index].id+'&':'?')+'sourceWork='+works[index].id+'&from=works"'));
    }else assert.match(markup,/data-add-source="card"/);
    assert.match(markup,/src="\/media\/cover-0"/);
    assert.doesNotMatch(markup,/external.invalid|replace-draft|data-add-source="draft"|31 件/);
  }
});

test('unavailable saved works offer archive recovery instead of dropping pinned selections',async()=>{
  const active={id:'active-work',authorId:OWNER,name:'New'};
  const card={id:randomUUID(),authorId:OWNER,template:'city',works:[{id:'archived-work',authorId:OWNER}]};
  let html;
  await renderCardDraftStart({params:new URLSearchParams({addWork:active.id})},{
    api:async()=>({card}),readMine:async()=>[active],owner:OWNER,current:()=>true,esc:String,
    render:value=>{html=value;return false;},commit:()=>assert.fail('must not overwrite the selection')
  });
  assert.match(html,/当前名片有 1 件作品不可用/);
  assert.match(html,/#\/studio\/works\?state=archived/);
  assert.match(html,/查看当前名片/);
  assert.doesNotMatch(html,/data-add-source="card"/);
  assert.match(html,/data-add-source="new"/);
});

test('card choice only returns to a named origin and keeps it on the preview round trip',()=>{
  const work='work-12345678';
  for(const query of ['', 'from=works','from=https://example.org','from=published&from=works']){
    assert.deepEqual(additionBack(work,new URLSearchParams(query)),{href:'#/studio/works',label:'返回我的作品'});
  }
  const origin=new URLSearchParams('from=published');
  assert.equal(additionBack('../bad',origin).href,'#/studio/works');
  const choice=additionBack(work,origin,true);
  assert.equal(choice.label,'返回名片选择');
  const params=new URLSearchParams(choice.href.split('?')[1]);
  assert.deepEqual(additionBack(params.get('addWork'),params),{href:'#/published/'+work,label:'返回发布完成页'});
});

test('profile keeps the new-card origin after preview only for the same editor and selected work',()=>{
  const id='work-12345678',empty=new URLSearchParams();
  for(const from of ['published','works'])for(const choice of ['0','1']){
    const editor={draft:{ids:[id]}},entry=new URLSearchParams({sourceWork:id,from,choice});
    const expected=additionBack(id,entry,choice==='1');
    assert.deepEqual(profileBack(editor,[id],entry),expected);
    assert.deepEqual(profileBack(editor,[id],empty),expected);
    assert.equal(profileBack(editor,['other'],empty),null);
    assert.equal(profileBack({},[id],empty),null);
    assert.deepEqual(editor.draft,{ids:[id]});
  }
});

test('only a work already on the current card announces that no addition is needed', async t => {
  const previous = globalThis.document;
  t.after(() => { if(previous) globalThis.document=previous; else delete globalThis.document; });
  let click;
  const link={hash:'#/cards/current?focusWork=existing-work',addEventListener:(_,fn)=>{click=fn;}};
  globalThis.document={querySelectorAll:selector=>selector.includes('a.card-source')?[link]:[]};
  const works=['existing-work' ,'another-work'].map(id=>({id,name:id,authorId:OWNER}));
  const card={id:randomUUID(),authorId:OWNER,template:'city',works:works.slice(0,1)};
  for(const work of works){
    click=undefined;
    const notices=[];let rendered;
    await renderCardDraftStart({params:new URLSearchParams({addWork:work.id})},{
      api:async()=>({card}),readMine:async()=>works,owner:OWNER,current:()=>true,
      getDraft:()=>({ids:[]}),getPreview:()=>null,esc:String,render:html=>{rendered=html;return true;},notify:value=>notices.push(value)
    });
    assert.deepEqual(notices,[]);
    assert.equal(rendered.split('class="card-source"').length,3);
    assert.doesNotMatch(rendered,/card-included-toast|已在名片中|已在当前名片中/);
    assert.equal(consumeCardView(link.hash),false);
    assert.equal(Boolean(click),work===works[0]);
    if(click){
      click({ctrlKey:true});
      assert.equal(consumeCardView(link.hash),false);
      click({});
      assert.equal(consumeCardView(link.hash),true);
      assert.equal(consumeCardView(link.hash),false);
      assert.match(includedNotice(),/这件作品已在当前名片中/);
    }
  }
});
