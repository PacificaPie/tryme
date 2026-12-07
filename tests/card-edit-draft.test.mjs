import test from 'node:test';
import assert from 'node:assert/strict';
import {planCardEdit} from '../public/card-edit-draft.js';
import {renderCardDraftStart} from '../public/card-draft-flow.js';
const id='71160f2c-1946-4d96-a85c-bfdaf5940fe8',owner='owner';
const works=['work-first','work-second','work-other'].map(id=>({id,authorId:owner}));
const card={id,authorId:owner,workIds:['work-second','work-first'],template:'city',backStyle:'ink',signature:'Saved line'};
test('direct editing retains saved work order and signature and keeps an unrelated draft recoverable',()=>{
 const draft={ids:['work-other'],signature:'Unfinished',template:'city',backStyle:'ink'},preview={saveKey:'unsaved-preview'},before=structuredClone({card,draft,preview});
 const edit=planCardEdit({card,works,ownerId:owner,draft,preview});
 assert.deepEqual(edit.draft.ids,card.workIds);assert.equal(edit.draft.signature,'Saved line');assert.equal(edit.draft.editingCardId,id);
 assert.deepEqual(edit.draft.previousDraft,{draft,preview});assert.deepEqual({card,draft,preview},before);
 const resumed=planCardEdit({card,works,ownerId:owner,draft:{...edit.draft,signature:'Edited'},preview:null});
 assert.equal(resumed.draft.signature,'Edited');assert.deepEqual(resumed.draft.previousDraft,edit.draft.previousDraft);
});
test('direct edits exclude archived works and reject foreign cards even when a draft claims that card',()=>{
 const filtered=planCardEdit({card,works:works.filter(w=>w.id!=='work-second'),ownerId:owner});assert.deepEqual(filtered.draft.ids,['work-first']);assert.equal(filtered.removedCount,1);
 assert.equal(planCardEdit({card,works,ownerId:'other',draft:{editingCardId:id}}).error,'CARD_UNAVAILABLE');
});
test('edit route opens the populated editor directly and stale loads cannot replace a draft',async()=>{
 for(const active of [true,false]){
  const commits=[],routes=[],renders=[];
  await renderCardDraftStart({params:new URLSearchParams({editCard:id})},{api:async()=>({card}),readMine:async()=>works,owner,current:()=>active,getDraft:()=>({ids:[]}),getPreview:()=>null,commit:d=>commits.push(d),go:()=>{throw Error('Auto edit must not push a history entry');},replace:p=>routes.push(p),render:h=>renders.push(h),notify(){},esc:String});
  assert.deepEqual(renders,[]);assert.equal(commits.length,active?1:0);assert.deepEqual(routes,active?['/cards/me/template']:[]);
 }
});
