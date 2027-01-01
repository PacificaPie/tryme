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
 const {work}=await f.publish({category:'game',cover:true,extra:{devices:'both',portrait}});
 f.database.prepare('UPDATE ft_works SET devices=NULL WHERE id=?').run(work.id);
 f.database.prepare("UPDATE ft_work_discovery SET category='website' WHERE work_id=?").run(work.id);
 const cover=aspect=>handleAPI(new Request('https://site.test/api/public/works/'+work.id+'/cover'+aspect)).then(r=>r.arrayBuffer());
 assert.deepEqual(await cover('?aspect=portrait'),await portrait.arrayBuffer());
 assert.notDeepEqual(await cover(''),await portrait.arrayBuffer());
});

test('editing either cover carries the other into an immutable snapshot, with retry and validation',async t=>{
 const f=fixture(t);
 const image=n=>new File([new Uint8Array([137,80,78,71,13,10,26,10,n])],'cover.png',{type:'image/png'});
 const {work}=await f.publish({category:'game',extra:{devices:'both',cover:image(1),portrait:image(2)}});
 const path='/api/works/'+work.id;
 const edit=(revision,pics,key,owner)=>{
   const body=new FormData();
   for(const [k,v] of Object.entries({name:work.name,desc:work.desc,expectedRevision:String(revision),...pics}))body.set(k,v);
   return f.api(path,{method:'PATCH',body,key,owner});
 };
 const check=async (a,b)=>{
   const current=(await f.api(path+'?includePortrait=1')).work;
   assert.equal(current.portraitUrl,current.coverUrl+'?aspect=portrait');
   for(const [aspect,n] of [['',a],['?aspect=portrait',b]]){
     const res=await handleAPI(new Request('https://site.test/api/public/works/'+work.id+'/cover'+aspect));
     assert.deepEqual(await res.arrayBuffer(),await image(n).arrayBuffer());
   }
 };
 await check(1,2);
 const key=crypto.randomUUID();
 assert.equal((await edit(1,{portrait:image(3)},key)).status,200);
 assert.equal((await edit(1,{portrait:image(3)},key)).status,200);
 assert.equal((await edit(1,{portrait:image(4)},key)).status,409);
 await check(1,3);
 assert.equal((await edit(2,{cover:image(4)})).status,200);
 await check(4,3);
 assert.equal((await edit(3,{cover:image(5),portrait:image(6)})).status,200);
 await check(5,6);
 assert.equal((await edit(4,{portrait:image(7)},undefined,'other-user')).status,403);
 assert.equal((await edit(4,{portrait:new File(['bad'],'x.png',{type:'image/png'})})).status,415);
 assert.equal((await edit(4,{portrait:new File([new Uint8Array(4194305)],'x.png',{type:'image/png'})})).status,413);
 assert.equal(f.count('ft_game_portraits'),4);
 assert.equal(f.count('ft_work_versions'),1);
 await check(5,6);
});
