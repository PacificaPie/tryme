import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,OWNER,OTHER,handleAPI} from './helpers/router-fixture.mjs';
const publicGet=async path=>{const response=await handleAPI(new Request('https://site.test'+path));return {status:response.status,...await response.json()};};
async function seed(f){
  const works=[];
  for(let i=0;i<3;i++)works.push((await f.publish({name:'Fixture '+i,bytes:'<html>Fixture '+i+'</html>',cover:true})).work);
  const {card}=await f.api('/api/cards',{method:'POST',body:{name:'Creator',template:'city',workIds:[works[0].id]}});
  f.database.prepare('INSERT INTO ft_card_feed_selections(author_id,card_id,created_at) VALUES (?,?,?)').run(OWNER,card.id,new Date().toISOString());
  return {card,works};
}
test('phase one serves works for retired cards/mixed URLs to guests and signed-in viewers',async t=>{
  const f=fixture(t);const {works}=await seed(f);
  for(const read of [publicGet,path=>f.api(path.replace('/api/public/','/api/'))])for(const type of ['cards','all','works']){
    const result=await read('/api/public/discover?type='+type+'&limit=10');assert.equal(result.status,200);
    assert.deepEqual(new Set(result.works.map(w=>w.id)),new Set(works.map(w=>w.id)));
    assert((result.items||[]).every(item=>item.type==='work'));
  }
  assert.equal((await publicGet('/api/public/discover?type=bad')).status,422);
});
test('retired URLs discard old mixed cursors but paginate works without repetitions',async t=>{
  const f=fixture(t);await seed(f);
  const old=Buffer.from(JSON.stringify({v:2,scope:'guest',filters:{type:'cards'}})).toString('base64url');
  let page=await publicGet('/api/public/discover?type=cards&limit=1&cursor='+old),ids=[];
  while(true){assert.equal(page.status,200);ids.push(...page.works.map(w=>w.id));if(!page.nextCursor)break;assert(ids.length<4);page=await publicGet('/api/public/discover?type=cards&limit=1&cursor='+page.nextCursor);}
  assert.equal(ids.length,3);assert.equal(new Set(ids).size,3);
  assert.equal((await publicGet('/api/public/discover?type=cards&cursor=garbage')).status,400);
  assert.equal((await publicGet('/api/public/discover?type=cards&category=game&sort=likes')).status,200);
});
test('pause preserves saved selections and cards while blocking changes and discovery cover URLs',async t=>{
  const f=fixture(t),{card,works}=await seed(f);
  const before=f.database.prepare('SELECT * FROM ft_card_feed_selections').all();
  const state=await f.api('/api/cards/'+card.id+'/discovery');
  assert.deepEqual(state.discovery,{listed:true,eligible:false,available:false,revision:before[0].seq});
  for(const listed of [true,false]){
    const result=await f.api('/api/cards/'+card.id+'/discovery',{method:'PATCH',body:{listed,expectedRevision:before[0].seq}});
    assert.equal(result.status,409);assert.equal(result.error.code,'CARD_FEED_PAUSED');
  }
  assert.equal((await f.api('/api/cards/'+card.id+'/discovery',{owner:OTHER})).status,404);
  assert.deepEqual(f.database.prepare('SELECT * FROM ft_card_feed_selections').all(),before);
  const base='/api/public/discover/cards/'+card.id+'/works/'+works[0].id+'/cover';
  for(const method of ['GET','HEAD'])assert.equal((await handleAPI(new Request('https://site.test'+base,{method}))).status,404);
  for(const path of ['/api/cards/me','/api/cards/'+card.id,'/api/creators/'+OWNER])assert.equal((await f.api(path)).card.id,card.id);
  assert.equal((await publicGet('/api/public/cards/'+card.id)).card.id,card.id);
  assert.equal((await handleAPI(new Request('https://site.test/api/public/cards/'+card.id+'/works/'+works[0].id+'/cover'))).status,200);
  assert.equal(f.count('ft_cards'),1);assert.equal(f.count('ft_works'),3);
});
test('following, search and private favorites remain scoped when retired card URLs fall back to works',async t=>{
  const f=fixture(t),{works}=await seed(f);
  await f.api('/api/creators/'+OWNER+'/follow',{method:'POST',owner:OTHER,body:{following:true}});
  const page=await f.api('/api/discover?type=cards&following=1&q=Fixture&sort=newest',{owner:OTHER});
  assert.equal(page.status,200);assert.equal(page.works.length,works.length);
  assert.equal((await publicGet('/api/public/discover?type=cards&following=1')).status,422);
  await f.discovery(works[0].id,'hide');const publicPage=await publicGet('/api/public/discover?type=all');
  assert.equal(publicPage.works.length,2);assert(!publicPage.works.some(w=>w.id===works[0].id));
  const serialized=JSON.stringify(publicPage);for(const field of [OWNER,OTHER,'actor_id','favorites','owner_id'])assert(!serialized.includes(field));
});
