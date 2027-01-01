import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,html} from './helpers/router-fixture.mjs';
test('game recommendation eligibility before pagination',async t=>{
 const f=fixture(t);
 for(const devices of ['mobile','desktop','both',undefined]){
   const result=await f.publish({category:'game',bytes:html(String(devices)),extra:devices?{devices}:{}});
   assert.equal(result.status,201);
 }
 const feed=(device,rest='')=>f.api('/api/discover?sort=recommended&device='+device+rest);
 const list=async device=>(await feed(device)).works.map(w=>w.devices||'legacy').sort();
 assert.deepEqual(await list('desktop'),['both','desktop','legacy']);
 assert.deepEqual(await list('mobile'),['both','mobile']);
 const {nextCursor}=await feed('mobile','&limit=1');
 assert.ok(nextCursor);
 assert.equal((await feed('mobile','&limit=1&cursor='+nextCursor)).status,200);
 assert.equal((await feed('desktop','&limit=1&cursor='+nextCursor)).status,400);
});

test('guest mobile recommendations exclude sites, and search ignores device gating',async t=>{
 const f=fixture(t);
 for(const [i,device] of ['desktop','mobile','both',null,'website'].entries()){
   if(device==='website'){f.seed({category:'website'});continue;}
   const res=await f.publish({name:'Example '+i,category:'game',bytes:html('sample'+i),extra:device?{devices:device}:{}});
   assert.equal(res.status,201);
 }
 const feed=async query=>(await f.api('/api/public/discover?sort=recommended&device=mobile'+query)).works.map(x=>x.name).sort();
 assert.deepEqual(await feed(''),['Example 1','Example 2']);
 assert.equal((await feed('&q=Example')).length,4);
});
