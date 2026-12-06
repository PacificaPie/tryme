import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WORK_CATEGORIES,PICKABLE_CATEGORIES,isPickableCategory,isWorkCategory,workCategoryLabel} from '../public/work-categories.js';
import {normalizePublishDraft,publishStepIssue} from '../public/publish-wizard.js';
import {fixture} from './helpers/router-fixture.mjs';

// PM 组会 2026-12-05: only websites and games are offered. 可交互趣味作品 (`other`) is retired, not removed.
test('creators choose between websites and games; the retired category still names the works filed under it',()=>{
  assert.deepEqual(PICKABLE_CATEGORIES.map(category=>category.id),['website','game']);
  assert.equal(isPickableCategory('other'),false);assert.equal(isPickableCategory('game'),true);assert.equal(isPickableCategory(''),false);
  assert.equal(isWorkCategory('other'),true,'Still a valid stored category');
  assert.equal(workCategoryLabel('other'),'可交互趣味作品');
  assert.deepEqual(WORK_CATEGORIES.map(category=>category.id),['website','game','other'],'Ids stay: they are in D1 and card snapshots');
});

test('a saved draft with the retired category asks for a new choice, and step two will not pass with it',()=>{
  assert.equal(normalizePublishDraft({source:'html',category:'other',name:'x'}).category,'');
  assert.equal(normalizePublishDraft({source:'url',category:'game'}).category,'game');
  assert.equal(normalizePublishDraft({source:'unknown',category:'other'}).category,'');
  assert.equal(publishStepIssue(1,{name:'作品',desc:'介绍',category:'other'}).field,'publish-category');
});

test('the publish form and the edit page list only the two categories',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),controls=readFileSync(new URL('../public/publication-controls.js',import.meta.url),'utf8');
  assert.match(site,/<select id="publish-category" name="category" required>.*\$\{PICKABLE_CATEGORIES\.map\(/);
  assert.match(controls,/<select id="work-category" required>\$\{isPickableCategory\(work\.category\)\?'':`<option value="" disabled selected>\$\{t\('选择作品类型'\)\}<\/option>`\}\$\{PICKABLE_CATEGORIES\.map\(/,'A retired category shows as "choose", not as a wrong choice');
  assert.match(controls,/if\(button\.disabled\|\|!select\.value\)return;/,'Nothing is saved until one is chosen');
});

test('the server still accepts the retired category, so older works and clients keep working',async t=>{
  const f=fixture(t);
  const legacy=await f.publish({category:'other'});assert.equal(legacy.status,201);assert.equal(legacy.work.category,'other');
  const moved=await f.api('/api/works/'+legacy.work.id+'/discovery',{method:'PATCH',body:{action:'categorize',category:'game',expectedRevision:legacy.work.discovery.revision}});
  assert.equal(moved.status,200);assert.equal(moved.work.category,'game');
});

test('the publish page no longer guesses the category from the file',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  assert.doesNotMatch(site,/category-hint|mountCategoryHint|categoryKept/,'No hint under the category field, and nothing new kept with the draft');
  assert.match(site,/<small>\$\{t\('按作品内容选择，与上传方式无关。之后可在展示设置中修改。'\)\}<\/small><\/div>/,'The short guidance under the field stays');
});
