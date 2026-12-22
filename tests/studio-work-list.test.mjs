import test from 'node:test';
import assert from 'node:assert/strict';
import { selectWorkPage, mountWorkList } from '../public/studio-work-list.js';

const works = Array.from({length:76}, (_, i) => ({
  id:String(i), name:'作品 ' + i, desc:i % 2 ? 'Ocean' : '星际',
}));

test('creator search spans all pages and matches names and descriptions without mutating order', () => {
  const original = structuredClone(works);
  assert.equal(selectWorkPage(works, ' 作品 ７５ ', 1).items[0].id, '75');
  const result = selectWorkPage(works, 'oCeAn', 4);
  assert.deepEqual([result.current, result.total, result.pages], [4, 38, 4]);
  assert.deepEqual(result.items.map(w=>w.id), ['61','63','65','67','69','71','73','75']);
  assert.equal(selectWorkPage(works,'星际',1).total,38);
  assert.equal(selectWorkPage(works,'   ',1).total,76);
  assert.deepEqual(works, original);
});

test('empty results, a shrinking last page and a publication target beyond the first cursor', () => {
  const empty = selectWorkPage(works,'[missing]',8);
  assert.deepEqual([empty.items,empty.current,empty.pages],[[],1,0]);
  assert.equal(selectWorkPage(works.slice(0,70),'',8).current,7);
  const target = selectWorkPage(works,'星际',2,'75');
  assert.equal(target.current,8);
  assert.equal(target.items.at(-1).id,'75');
  assert.equal(target.query,'');
  assert.equal(selectWorkPage(works,'Ocean',2,'missing').current,2);
});

test('searching, returning and switching creators keep the correct list and page', () => {
  let releases = 0;
  function mount(owner, focusId) {
    const input = {focus() {}}, clear = {}, status = {};
    const results = {querySelector: () => null};
    const elements = { input, button:clear, '[role=status]':status, '#works-results':results };
    mountWorkList({querySelector: key=>elements[key], scrollIntoView(){}}, {
      owner, works, focusId, releaseTarget:()=>releases++, renderRow: work=>'<article>'+work.id+'</article>',
    });
    return {input,clear,results};
  }
  const a = mount('first','75');
  assert.equal(releases,0);
  a.input.value = 'Ocean';
  a.input.oninput({isComposing:true});
  assert.match(a.results.innerHTML,/^<article>70</);
  a.input.oncompositionend();
  assert.match(a.results.innerHTML,/^<article>1</);
  a.results.onclick({target:{closest:()=>({dataset:{page:'3'},hasAttribute:()=>false})}});
  assert.equal(releases,1);
  const back = mount('first');
  assert.equal(back.input.value,'Ocean');
  assert.match(back.results.innerHTML,/^<article>41</);
  assert.match(back.results.innerHTML,/aria-current="page"/);
  const other = mount('second');
  assert.equal(other.input.value,'');
  assert.match(other.results.innerHTML,/^<article>0</);
  assert.match(other.results.innerHTML,/data-page="8"/);
  other.input.value='not present';
  other.input.oninput({});
  assert.equal(other.results.innerHTML,'');
  other.clear.onclick();
  assert.equal(other.input.value,'');
  assert.match(other.results.innerHTML,/^<article>0</);
});
