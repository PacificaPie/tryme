import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,handleAPI} from './helpers/router-fixture.mjs';
test('portrait follows the source, visibility and permanent deletion',async t=>{
 const f=fixture(t),portrait=new File([new Uint8Array([137,80,78,71,13,10,26,10,8,9,10])],'p.png',{type:'image/png'});
 const publish=devices=>f.publish({category:'game',cover:true,extra:{devices,portrait}});
 assert.equal((await publish('desktop')).status,422);
 const {work}=await publish('both');
 const path='/api/works/'+work.id;
 const get=()=>handleAPI(new Request("https://site.test/api/public/works/"+work.id+"/cover?aspect=portrait"));
 const response=await get();
 assert.deepEqual(await response.arrayBuffer(),await portrait.arrayBuffer());
 const post=body=>({method:'POST',body});
 await f.api(path+'/archive',post({action:'archive',expectedRevision:work.revision}));
 assert.equal((await get()).status,404);
 const impact=await f.api(path+'/purge');
 await f.api(path+'/purge',post({...impact,action:'purge'}));
 assert.equal(f.count('ft_game_portraits'),0);
 assert.ok(![...f.objects.keys()].some(k=>k.endsWith('-portrait')));
});

test('websites can store a second cover without a game device label',async t=>{
 const f=fixture(t),portrait=new File([new Uint8Array([137,80,78,71,13,10,26,10,8,9,10])],'p.png',{type:'image/png'});
 const {work}=await f.publish({category:'website',cover:true,extra:{portrait}});
 const cover=aspect=>handleAPI(new Request('https://site.test/api/public/works/'+work.id+'/cover'+aspect)).then(r=>r.arrayBuffer());
 assert.deepEqual(await cover('?aspect=portrait'),await portrait.arrayBuffer());
 assert.notDeepEqual(await cover(''),await portrait.arrayBuffer());
});
