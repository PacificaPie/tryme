import {categoryField} from '../public/publication-controls.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WORK_CATEGORIES,PICKABLE_CATEGORIES,isPickableCategory,isWorkCategory,workCategoryLabel} from '../public/work-categories.js';
import {normalizePublishDraft,publishStepIssue} from '../public/publish-wizard.js';
import {fixture} from './helpers/router-fixture.mjs';

test('games are the only new choice, while both retired ids keep their labels',()=>{
  assert.deepEqual(PICKABLE_CATEGORIES.map(category=>category.id),['game']);
  assert.deepEqual(WORK_CATEGORIES.map(category=>category.id),['website','game','other']);
  for(const category of ['website','other']){
    assert(!isPickableCategory(category));assert(isWorkCategory(category));
    assert(workCategoryLabel(category));assert.notEqual(workCategoryLabel(category),'游戏');
    const legacy=categoryField({category},category);
    assert(legacy.includes('value="'+category+'" selected'));
    assert.match(legacy,/value="game"/);
    assert.doesNotMatch(legacy,category==='other'?/value="website"/:/value="other"/);
  }
  assert.doesNotMatch(categoryField({category:'game'},'game'),/select|website|other/);
});

test('saved retired drafts require explicit confirmation, including after restoring twice',()=>{
  for(const category of ['website','other']){
    const draft=normalizePublishDraft({source:'url',category,name:'x'});
    assert.equal(draft.confirmGame,true);assert.equal(normalizePublishDraft(draft).confirmGame,true);
    assert.equal(publishStepIssue(1,{name:'x',desc:'y',category}).field,'publish-category');
  }
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.match(site,/type="hidden" id="publish-category" name="category" value="game"/);
  assert.match(site,/d\.confirmGame&&!\$\('#confirm-game',form\)\.checked/);
  assert.doesNotMatch(site,/category-hint|mountCategoryHint|categoryKept|<select id="publish-category"/);
});

test('a missing category defaults to game, explicit stale requests fail, legacy owners may opt into game',async t=>{
  const f=fixture(t);
  assert.equal((await f.publish({category:null})).work.category,'game');
  for(const category of ['website','other']){
    assert.equal((await f.publish({category})).error.code,'GAME_ONLY');
    const {id}=f.seed({category});
    assert.equal((await f.get(id)).work.category,category);
    assert.equal((await f.discovery(id,'categorize',{category})).work.category,category);
    assert.equal((await f.discovery(id,'categorize',{category:'game'})).work.category,'game');
  }
});
