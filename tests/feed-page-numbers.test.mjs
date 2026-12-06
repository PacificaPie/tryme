import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,html} from './helpers/router-fixture.mjs';

// 看全部 pages by number: ?page=N is the Nth slice of the same order the Feed's cursor walks.
async function works(f,count){for(let i=0;i<count;i++)await f.publish({name:'Page work '+i,bytes:html('page '+i)});}
const ids=page=>page.works.map(work=>work.id);

test('page N is the Nth slice of the same order, for signed-in and signed-out readers, in every order',async t=>{
  const f=fixture(t);await works(f,5);
  for(const [path,owner] of [['/api/discover',undefined],['/api/public/discover',null]]){
    for(const sort of ['recommended','newest','likes','comments']){
      const all=await f.api(path+'?limit=48&sort='+sort,{owner});assert.equal(all.status,200,JSON.stringify(all));assert.equal(all.works.length,5);
      const pages=[];
      for(const page of [1,2,3]){
        const result=await f.api(path+'?limit=2&sort='+sort+'&page='+page,{owner});
        assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.page,page);assert.equal(result.total,5);pages.push(...ids(result));
      }
      assert.deepEqual(pages,ids(all),path+' '+sort);
      // The cursor walk and the numbered pages agree.
      const first=await f.api(path+'?limit=2&sort='+sort,{owner}),second=await f.api(path+'?limit=2&sort='+sort+'&cursor='+encodeURIComponent(first.nextCursor),{owner});
      assert.deepEqual(ids(second),ids(all).slice(2,4));assert.equal(first.page,undefined,'A cursor read has no page number');
      const past=await f.api(path+'?limit=2&sort='+sort+'&page=4',{owner});
      assert.equal(past.status,200);assert.deepEqual(past.works,[]);assert.equal(past.total,5,'A page past the end still says how many there are');
    }
  }
  const category=await f.api('/api/public/discover?category=other&sort=recommended&limit=2&page=2',{owner:null});
  assert.equal(category.status,200,JSON.stringify(category));assert.equal(category.page,2);
});

test('a page number is a whole number from 1 to 1000 and is never mixed with a cursor',async t=>{
  const f=fixture(t);await works(f,3);
  for(const path of ['/api/discover','/api/public/discover']){
    const owner=path.includes('public')?null:undefined;
    for(const page of ['0','-1','1.5','x','','1001']){
      const result=await f.api(path+'?limit=1&page='+page,{owner});assert.equal(result.status,422,path+' '+page);assert.equal(result.error.code,'INVALID_PAGE');
    }
    const first=await f.api(path+'?limit=1',{owner});
    const both=await f.api(path+'?limit=1&page=2&cursor='+encodeURIComponent(first.nextCursor),{owner});
    assert.equal(both.status,422);assert.equal(both.error.code,'INVALID_PAGE');
    assert.equal((await f.api(path+'?limit=1&page=1000',{owner})).status,200);
  }
});
