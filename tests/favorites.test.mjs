import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,html,handleAPI} from './helpers/router-fixture.mjs';
import {createStandaloneHandler} from '../lib/funtrack/standalone-auth.mjs';
import {FAVORITES_PER_MINUTE,createFavoriteService} from '../lib/funtrack/favorite-service.mjs';

// Real router, SQL and migrations. Identities are the fixture's test headers.
const START=Date.parse('2026-12-02T09:00:00.000Z');
const at=ms=>new Date(ms).toISOString();
const favorite=(f,id,value=true,owner=OWNER,options={})=>f.api('/api/works/'+id+'/favorite',{method:'POST',owner,body:{favorite:value},...options});
const state=(f,id,owner=OWNER)=>f.api('/api/works/'+id+'/favorite',{owner});
const mine=(f,owner=OWNER,query='')=>f.api('/api/favorites'+query,{owner});
const ids=page=>{assert.equal(page.status,200,JSON.stringify(page));return page.works.map(work=>work.id);};
const stored=f=>f.database.prepare('SELECT work_id,actor_id,created_at FROM ft_work_favorites ORDER BY created_at,work_id').all().map(row=>({...row}));
const archive=async(f,id,action='archive')=>{const {work}=await f.get(id),result=await f.api('/api/works/'+id+'/archive',{method:'POST',body:{action,expectedRevision:work.revision}});assert.equal(result.status,200,JSON.stringify(result));return result.work;};
const anonymous=async(path,init={})=>{const response=await handleAPI(new Request('https://site.test'+path,init));return {status:response.status,...await response.json()};};

test('migration 0024 is additive: existing works, interactions, cards and notifications are untouched',async t=>{
  const f=fixture(t,{through:23,operationsPrerequisite:true}),{work}=await f.publish({cover:true}),legacy=f.seed({owner:OTHER});
  assert.equal((await f.api('/api/works/'+work.id+'/like',{method:'POST',owner:OTHER,body:{liked:true}})).status,200);
  // Historical schema: use the pre-reply-target writer's columns.
  f.database.prepare('INSERT INTO ft_comments(id,work_id,author_id,author_name,body,created_at,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),work.id,OTHER,OTHER,'Before favourites',at(START),randomUUID(),'legacy-hash');
  assert.equal((await f.api('/api/creators/'+OWNER+'/follow',{method:'POST',owner:OTHER,body:{following:true}})).status,200);
  assert.equal((await f.api('/api/cards',{method:'POST',body:{name:'Creator',bio:'',template:'editorial',workIds:[work.id]}})).status,201);
  const objects=type=>f.database.prepare("SELECT name FROM sqlite_master WHERE type=? AND name NOT LIKE 'sqlite_%' ORDER BY name").all(type).map(row=>row.name);
  const tables=objects('table'),triggers=objects('trigger'),rows=()=>tables.map(name=>f.database.prepare(`SELECT * FROM "${name}"`).all());
  assert(!tables.includes('ft_work_favorites'));assert(f.count('ft_notifications')>0,'The fixture holds real pre-existing interactions');
  const before=rows();
  // Apply 0024 alone, so this stays a statement about this migration whichever later ones exist.
  f.database.exec(readFileSync('drizzle/0024_work_favorites.sql','utf8'));
  assert.deepEqual(rows(),before);assert.deepEqual(objects('trigger'),triggers,'Favourites add no trigger, so nothing can notify or count');
  assert.deepEqual(objects('table').filter(name=>!tables.includes(name)),['ft_work_favorites']);
  assert.deepEqual(f.database.prepare('PRAGMA table_info(ft_work_favorites)').all().map(column=>[column.name,column.type.toLowerCase(),column.notnull,column.pk]),[['work_id','text',1,1],['actor_id','text',1,2],['created_at','text',1,0]]);
  assert.deepEqual(f.database.prepare("PRAGMA index_info('ft_work_favorites_actor_created')").all().map(column=>column.name),['actor_id','created_at','work_id']);
  assert.equal(f.count('ft_work_favorites'),0);
  assert.equal((await f.get(work.id)).work.favoritedByMe,false);assert.deepEqual(ids(await mine(f)),[]);
  assert.equal((await favorite(f,legacy.id)).favorite,true,'Works published before the migration can be favourited');
  assert.equal((await favorite(f,work.id,true,OTHER)).favorite,true);
  assert.throws(()=>f.database.prepare('INSERT INTO ft_work_favorites(work_id,actor_id,created_at) VALUES(?,?,?)').run('missing-work',OWNER,at(START)),/FOREIGN KEY/);
  assert.throws(()=>f.database.prepare('INSERT INTO ft_work_favorites(work_id,actor_id,created_at) VALUES(?,?,?)').run(legacy.id,OWNER,at(START)),/UNIQUE|PRIMARY/);
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert(journal.some(entry=>entry.idx===24&&entry.tag==='0024_work_favorites'));
  assert.deepEqual(readdirSync('drizzle').filter(file=>file.startsWith('0024')),['0024_work_favorites.sql'],'One migration owns number 0024');
});

test('a favourite is an explicit, idempotent set for the signed-in account and never trusts identity in the body',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),{work}=await f.publish({owner:OTHER}),path='/api/works/'+work.id+'/favorite';
  assert.deepEqual(await state(f,work.id),{status:200,workId:work.id,favorite:false});
  assert.deepEqual(await favorite(f,work.id),{status:200,workId:work.id,favorite:true});
  assert.deepEqual(stored(f),[{work_id:work.id,actor_id:OWNER,created_at:at(START)}]);
  t.mock.timers.setTime(START+5000);
  assert.deepEqual(await favorite(f,work.id),{status:200,workId:work.id,favorite:true});
  assert.deepEqual(stored(f),[{work_id:work.id,actor_id:OWNER,created_at:at(START)}],'Repeating true keeps one row and its original time');
  assert.deepEqual(await state(f,work.id),{status:200,workId:work.id,favorite:true});
  assert.deepEqual(await favorite(f,work.id,false),{status:200,workId:work.id,favorite:false});assert.deepEqual(stored(f),[]);
  assert.deepEqual(await favorite(f,work.id,false),{status:200,workId:work.id,favorite:false},'Repeating false is not an error');
  for(const body of [{favorite:'true'},{favorite:1},{favorite:0},{favorite:null},{},{liked:true},{favorited:true}]){
    const invalid=await f.api(path,{method:'POST',body});assert.equal(invalid.status,422,JSON.stringify(body));assert.equal(invalid.error.code,'INVALID_FAVORITE');
  }
  assert.deepEqual(stored(f),[],'Invalid input never toggles');
  const spoofed=await f.api(path,{method:'POST',body:{favorite:true,actorId:OTHER,actor_id:OTHER,userId:REVIEWER,workId:randomUUID()}});
  assert.deepEqual(spoofed,{status:200,workId:work.id,favorite:true});assert.deepEqual(stored(f).map(row=>[row.work_id,row.actor_id]),[[work.id,OWNER]]);
  for(const missing of [randomUUID(),'x'.repeat(129)]){
    for(const result of [await state(f,missing),await favorite(f,missing),await favorite(f,missing,false)]){assert.equal(result.status,404);assert.equal(result.error.code,'WORK_NOT_FOUND');}
  }
  assert.equal(f.count('ft_work_favorites'),1);
});

test('favouriting is private: the creator gets no notification, count, credit, event or readable state',async t=>{
  const f=fixture(t),{work}=await f.publish();
  const session=await f.api('/api/sessions',{method:'POST',owner:OTHER,body:{workId:work.id,versionId:work.versionId}});
  assert.equal((await f.api('/api/sessions/'+session.id+'/events',{method:'POST',owner:OTHER,body:{token:session.token,events:[{id:randomUUID(),type:'play_start',seq:1}]}})).status,200);
  const tables=['ft_notifications','ft_events','ft_contribution_credits','ft_feed_impressions','ft_work_likes','ft_comments','ft_creator_follows','ft_profiles','ft_works','ft_work_discovery'];
  const rows=()=>tables.map(name=>f.database.prepare('SELECT * FROM '+name).all()),before=rows(),creatorView=JSON.stringify((await f.get(work.id)).work);
  assert.equal((await favorite(f,work.id,true,OTHER)).favorite,true);assert.equal((await favorite(f,work.id,true,REVIEWER)).favorite,true);
  assert.deepEqual(rows(),before,'A like after a play would notify and earn credit; a favourite writes only its own row');
  assert.equal(JSON.stringify((await f.get(work.id)).work),creatorView,'The creator sees no favourite count or state change');
  assert.deepEqual(await state(f,work.id),{status:200,workId:work.id,favorite:false},'State is always the caller’s own');
  assert.deepEqual(ids(await mine(f)),[]);
  assert.equal((await f.api('/api/notifications?expectedRecipientId='+OWNER)).items.length,0);
  assert.equal((await favorite(f,work.id,false,OTHER)).favorite,false);assert.deepEqual(rows(),before);
  assert.deepEqual(stored(f).map(row=>row.actor_id),[REVIEWER]);
});

test('favourites are isolated per account, including state, lists and cursors',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),a=(await f.publish({owner:REVIEWER,bytes:html('a'),name:'A'})).work,b=(await f.publish({owner:REVIEWER,bytes:html('b'),name:'B'})).work,c=(await f.publish({owner:REVIEWER,bytes:html('c'),name:'C'})).work;
  await favorite(f,a.id,true,OWNER);t.mock.timers.setTime(START+1000);await favorite(f,c.id,true,OWNER);await favorite(f,b.id,true,OTHER);
  assert.deepEqual(ids(await mine(f,OWNER)),[c.id,a.id]);assert.deepEqual(ids(await mine(f,OTHER)),[b.id]);assert.deepEqual(ids(await mine(f,REVIEWER)),[]);
  for(const [owner,expected] of [[OWNER,[true,false,true]],[OTHER,[false,true,false]],[REVIEWER,[false,false,false]]]){
    assert.deepEqual(await Promise.all([a,b,c].map(async work=>(await f.api('/api/works/'+work.id,{owner})).work.favoritedByMe)),expected,owner);
    assert.deepEqual(await Promise.all([a,b,c].map(async work=>(await state(f,work.id,owner)).favorite)),expected,owner);
  }
  assert.equal((await favorite(f,a.id,false,OTHER)).favorite,false);assert.deepEqual(ids(await mine(f,OWNER)),[c.id,a.id],'Removing a favourite one never had cannot remove another account’s');
  const first=await mine(f,OWNER,'?limit=1');assert(first.nextCursor);
  const foreign=await mine(f,OTHER,'?limit=1&cursor='+encodeURIComponent(first.nextCursor));assert.equal(foreign.status,400);assert.equal(foreign.error.code,'INVALID_CURSOR');
  assert(!JSON.stringify(await mine(f,OTHER)).includes(a.id));
});

test('the list is newest favourite first with stable keyset pages',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),works=[];
  for(let i=0;i<6;i++)works.push((await f.publish({owner:OTHER,bytes:html('favourite-'+i),name:'Work '+i})).work);
  for(const [step,index] of [3,0,5,1].entries()){t.mock.timers.setTime(START+1000*(step+1));assert.equal((await favorite(f,works[index].id)).status,200);}
  t.mock.timers.setTime(START+10000);await favorite(f,works[2].id);await favorite(f,works[4].id);
  const tied=[works[2].id,works[4].id].sort().reverse(),expected=[...tied,works[1].id,works[5].id,works[0].id,works[3].id];
  const all=await mine(f);assert.deepEqual(ids(all),expected);assert.equal(all.total,6);assert.equal(all.unavailableCount,0);assert.equal(all.nextCursor,null);
  for(const size of [1,2,4,5]){
    const pages=[];let cursor=null,guard=0;
    do{const page=await mine(f,OWNER,'?limit='+size+(cursor?'&cursor='+encodeURIComponent(cursor):''));pages.push(...ids(page));assert.equal(page.total,6);assert(page.works.length<=size);cursor=page.nextCursor;}while(cursor&&++guard<10);
    assert.deepEqual(pages,expected,'limit '+size);
  }
  const first=await mine(f,OWNER,'?limit=2');assert.deepEqual(ids(first),expected.slice(0,2));
  // Changes during a traversal: a removal cannot shift, repeat or drop the
  // remaining rows; a new or renewed favourite belongs to the next reload.
  t.mock.timers.setTime(START+20000);
  await favorite(f,works[0].id,false);await favorite(f,works[3].id,false);await favorite(f,works[3].id);
  const rest=await mine(f,OWNER,'?limit=48&cursor='+encodeURIComponent(first.nextCursor));
  assert.deepEqual(ids(rest),[works[1].id,works[5].id]);assert.equal(rest.nextCursor,null);assert.equal(rest.total,5);
  assert.deepEqual(ids(await mine(f)),[works[3].id,...tied,works[1].id,works[5].id],'Favouriting again moves the work to the top');
  for(const limit of ['0','49','1.5','x','-1']){const invalid=await mine(f,OWNER,'?limit='+limit);assert.equal(invalid.status,422,limit);assert.equal(invalid.error.code,'INVALID_LIMIT');}
  const tampered=Buffer.from(JSON.stringify({v:1,owner:OWNER,at:'not a date',id:works[0].id})).toString('base64url');
  for(const cursor of ['%','not-a-cursor',tampered,'x'.repeat(1025)]){const invalid=await mine(f,OWNER,'?cursor='+encodeURIComponent(cursor));assert.equal(invalid.status,400,cursor);assert.equal(invalid.error.code,'INVALID_CURSOR');}
});

test('every signed-in work DTO carries favoritedByMe and the list returns exactly the signed-in Feed DTO',async t=>{
  const f=fixture(t),a=(await f.publish({name:'Bookmarked',cover:true})).work,b=(await f.publish({name:'Plain',bytes:html('plain')})).work;
  await f.api('/api/works/'+a.id+'/like',{method:'POST',owner:REVIEWER,body:{liked:true}});await f.api('/api/works/'+a.id+'/comments',{method:'POST',owner:REVIEWER,body:{body:'Nice'}});
  assert.equal((await favorite(f,a.id,true,OTHER)).favorite,true);
  const readers={
    detail:async owner=>Promise.all([a,b].map(async work=>(await f.api('/api/works/'+work.id,{owner})).work)),
    works:async owner=>(await f.api('/api/works',{owner})).works,
    discover:async owner=>(await f.api('/api/discover',{owner})).works,
    recommended:async owner=>(await f.api('/api/discover?sort=recommended',{owner})).works,
    mixed:async owner=>(await f.api('/api/discover?type=all',{owner})).items.filter(item=>item.type==='work'),
    author:async owner=>(await f.api('/api/discover?author='+encodeURIComponent(OWNER),{owner})).works,
  };
  for(const [name,read] of Object.entries(readers))for(const [owner,expected] of [[OTHER,true],[OWNER,false],[REVIEWER,false]]){
    const works=await read(owner),byId=Object.fromEntries(works.map(work=>[work.id,work]));
    assert.equal(byId[a.id].favoritedByMe,expected,name+' '+owner);assert.equal(byId[b.id].favoritedByMe,false,name+' '+owner);
  }
  const owned=(await f.api('/api/works?mine=1')).works;assert(owned.every(work=>work.favoritedByMe===false));
  const feedWork=(await f.api('/api/discover',{owner:OTHER})).works.find(work=>work.id===a.id),[listed]=(await mine(f,OTHER)).works;
  assert.deepEqual(listed,feedWork);assert.equal(listed.favoritedByMe,true);assert.equal(listed.likedByMe,false);assert.equal(listed.likesCount,1);assert.equal(listed.commentsCount,1);
  assert.equal(listed.coverUrl,'/media/'+a.metadataId);assert.equal(listed.versionId,a.versionId);
});

test('favourites reach public and frozen DTOs only as one total on an opened card, never who',async t=>{
  const f=fixture(t),{work}=await f.publish({cover:true});
  await favorite(f,work.id,true,OWNER);await favorite(f,work.id,true,OTHER);
  const saved=await f.api('/api/cards',{method:'POST',body:{name:'Creator',bio:'',template:'editorial',workIds:[work.id]}});assert.equal(saved.status,201);
  assert.equal((await f.api('/api/cards/'+saved.card.id+'/discovery',{method:'PATCH',body:{listed:true,expectedRevision:0}})).status,409);
  const published=await f.publish({bytes:html('second')});
  const signedHeaders={'oai-authenticated-user-id':OTHER,'oai-authenticated-user-email':OTHER+'@example.test'};
  for(const [name,value] of [
    ['public works',await anonymous('/api/public/discover')],['public mixed',await anonymous('/api/public/discover?type=all')],['public cards',await anonymous('/api/public/discover?type=cards')],
    ['public feed with identity headers',await anonymous('/api/public/discover',{headers:signedHeaders})],
    ['public card',await anonymous('/api/public/cards/'+saved.card.id)],['saved card',saved],['read card',await f.api('/api/cards/'+saved.card.id,{owner:OTHER})],['publication receipt',published],
  ]){
    assert.equal(value.status<300,true,name+' '+JSON.stringify(value));
    // Decided 2026-12-03: an opened card prints how many people bookmarked its creator's works.
    // That one number is the only trace; lists, the Feed and receipts still carry none.
    const total=value.card?.stats?.favorites;
    if(['public card','saved card','read card'].includes(name))assert.equal(total,1,name+': the creator\u2019s own bookmark is not counted');
    else assert.equal(total,undefined,name);
    const rest=JSON.parse(JSON.stringify(value),(key,item)=>key==='stats'&&item&&typeof item==='object'?{works:item.works,plays:item.plays}:item);
    assert(!/favorit/i.test(JSON.stringify(rest)),name);
  }
  // Public Feed reads never touch the favourites table, with or without identity headers.
  const queries=[],prepare=f.db.prepare;f.db.prepare=function(query){queries.push(query);return prepare.call(this,query);};
  const feed=await anonymous('/api/public/discover');await anonymous('/api/public/discover?type=all',{headers:signedHeaders});
  assert(queries.length>2);assert(!queries.some(query=>/ft_work_favorites/.test(query)),'Anonymous Feed responses are built without reading any favourite');
  // An opened card reads it once, and only to count distinct people.
  queries.length=0;const opened=await anonymous('/api/public/cards/'+saved.card.id);f.db.prepare=prepare;
  const counting=queries.filter(query=>/ft_work_favorites/.test(query));assert.equal(counting.length,1);
  assert.match(counting[0],/COUNT\(DISTINCT f\.actor_id\)/);assert.equal(counting[0].split('ft_work_favorites').length,2,'One aggregate, no second read');
  assert(!JSON.stringify(opened).includes(OTHER),'The card never says who');
  assert.equal(feed.works.length,2);
  assert.deepEqual(Object.keys(feed.works.find(item=>item.id===work.id)).sort(),['id','name','desc','source','category','authorName','authorAvatarUrl','coverUrl','likesCount','commentsCount','viewsCount'].sort());
  assert.equal((await f.api('/api/discover',{owner:OTHER})).works.find(item=>item.id===work.id).favoritedByMe,true,'The same work stays marked for its signed-in reader');
});

test('hidden works stay bookmarked; archived works are withheld from other accounts without losing the bookmark',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),listed=(await f.publish({name:'Listed work',bytes:html('listed')})).work,hidden=(await f.publish({name:'Hidden work',bytes:html('hidden')})).work,archived=(await f.publish({name:'Archived work',bytes:html('archived')})).work;
  for(const [step,work] of [listed,hidden,archived].entries()){t.mock.timers.setTime(START+1000*(step+1));await favorite(f,work.id,true,OTHER);await favorite(f,work.id,true,OWNER);}
  assert.equal((await f.discovery(hidden.id,'hide')).status,200);
  let page=await mine(f,OTHER);
  assert.deepEqual(ids(page),[archived.id,hidden.id,listed.id],'Hiding from the Feed keeps the link, so it keeps the bookmark');
  assert.equal(page.works[1].discovery.visibility,'unlisted');assert.equal(page.total,3);assert.equal(page.unavailableCount,0);
  assert.deepEqual((await f.api('/api/discover',{owner:OTHER})).works.map(work=>work.id).sort(),[archived.id,listed.id].sort(),'The Feed itself still excludes the hidden work');
  await archive(f,archived.id);
  page=await mine(f,OTHER);
  assert.deepEqual(ids(page),[hidden.id,listed.id]);assert.equal(page.total,2);assert.equal(page.unavailableCount,1);
  assert(!JSON.stringify(page).includes(archived.id)&&!JSON.stringify(page).includes('Archived work'),'No name, cover or ID of the withheld work is returned');
  assert.equal(f.count('ft_work_favorites'),6,'Archiving never deletes a bookmark');
  const direct=await f.api('/api/works/'+archived.id,{owner:OTHER});assert.equal(direct.status,200);assert.equal(direct.work.favoritedByMe,true,'The direct work page keeps its existing access and shows the saved state');
  assert.equal((await state(f,archived.id,OTHER)).favorite,true);
  const own=await mine(f,OWNER);assert.deepEqual(ids(own),[archived.id,hidden.id,listed.id],'The author keeps their own archived favourite');assert.equal(own.unavailableCount,0);assert(own.works[0].archivedAt);
  const one=await mine(f,OTHER,'?limit=1');assert.deepEqual(ids(one),[hidden.id]);assert.equal(one.unavailableCount,1);
  const two=await mine(f,OTHER,'?limit=1&cursor='+encodeURIComponent(one.nextCursor));assert.deepEqual(ids(two),[listed.id]);assert.equal(two.nextCursor,null);
  // A new favourite on an archived work mirrors likes: accepted, but withheld.
  const late=(await f.publish({name:'Late archive',bytes:html('late')})).work;await archive(f,late.id);
  t.mock.timers.setTime(START+9000);assert.deepEqual(await favorite(f,late.id,true,OTHER),{status:200,workId:late.id,favorite:true});
  page=await mine(f,OTHER);assert.deepEqual(ids(page),[hidden.id,listed.id]);assert.equal(page.unavailableCount,2);
  assert.deepEqual(await favorite(f,late.id,false,OTHER),{status:200,workId:late.id,favorite:false},'A withheld bookmark can still be removed from the work page');
  assert.equal((await mine(f,OTHER)).unavailableCount,1);
  await archive(f,archived.id,'restore');
  page=await mine(f,OTHER);
  assert.deepEqual(ids(page),[archived.id,hidden.id,listed.id],'Restoring returns the bookmark to its original place');assert.equal(page.unavailableCount,0);
  assert.equal(page.works[0].discovery.visibility,'unlisted');assert.deepEqual((await f.api('/api/discover',{owner:OTHER})).works.map(work=>work.id),[listed.id]);
});

test('a work archived between the page read and the DTO read is still withheld from the response',async t=>{
  // The service runs on the real SQL; only the DTO reader is replaced, to return
  // what a concurrent archive would produce after the page of IDs was chosen.
  const f=fixture(t),theirs=(await f.publish({bytes:html('theirs')})).work,own=(await f.publish({owner:OTHER,bytes:html('own')})).work;
  await favorite(f,theirs.id,true,OTHER);await favorite(f,own.id,true,OTHER);
  const archivedAt=at(START),asked=[];
  const service=createFavoriteService({db:()=>f.db,json:value=>Response.json(value),bodyJSON:async request=>request.json(),getWork:async()=>({}),
    readWorks:async(workIds,user)=>{asked.push([workIds,user.id]);return workIds.map(id=>({id,archivedAt,authorId:id===own.id?OTHER:OWNER}));}});
  const page=await (await service.handle(new Request('https://site.test/api/favorites'),{id:OTHER})).json();
  assert.deepEqual(asked.map(([workIds,user])=>[[...workIds].sort(),user]),[[[theirs.id,own.id].sort(),OTHER]]);
  assert.deepEqual(page.works.map(work=>work.id),[own.id],'Only the caller’s own archived work may be returned');assert.equal(page.total,2);
  assert.equal(await service.handle(new Request('https://site.test/api/works'),{id:OTHER}),null,'Other routes are left to the main router');
  assert.equal(await service.handle(new Request('https://site.test/favorites'),{id:OTHER}),null);
});

test('a favourite cannot outlive its work: the foreign key blocks deletion and a stray row is never returned',async t=>{
  const f=fixture(t),{work}=await f.publish({owner:OTHER}),gone=f.seed({owner:OTHER}),plain=f.seed({owner:OTHER,bytes:html('never favourited')});
  await favorite(f,work.id);await favorite(f,gone.id);
  // Without its other dependents, only the favourite still pins the work row.
  const remove=id=>{for(const table of ['ft_work_discovery','ft_work_versions'])f.database.prepare(`DELETE FROM ${table} WHERE work_id=?`).run(id);f.database.prepare('DELETE FROM ft_works WHERE id=?').run(id);};
  assert.doesNotThrow(()=>remove(plain.id));assert.throws(()=>remove(gone.id),/FOREIGN KEY/);
  f.database.exec('PRAGMA foreign_keys=OFF');f.database.prepare('DELETE FROM ft_works WHERE id=?').run(gone.id);f.database.exec('PRAGMA foreign_keys=ON');
  assert.equal(f.count('ft_work_favorites'),2);
  const page=await mine(f);assert.deepEqual(ids(page),[work.id]);assert.equal(page.total,1);assert.equal(page.unavailableCount,0);
  assert.equal((await state(f,gone.id)).status,404);assert.equal((await favorite(f,gone.id,false)).status,404);
  assert.equal((await f.get(work.id)).work.favoritedByMe,true);
});

test('favourites require a signed-in, same-origin request from the page’s own account',async t=>{
  const f=fixture(t),{work}=await f.publish(),path='/api/works/'+work.id+'/favorite';
  const write={method:'POST',headers:{Origin:'https://site.test','X-Funtrack-CSRF':'1','Content-Type':'application/json'},body:JSON.stringify({favorite:true})};
  for(const [url,init] of [['/api/favorites',{}],[path,{}],[path,write]]){const result=await anonymous(url,init);assert.equal(result.status,401,url);assert.equal(result.error.code,'AUTH_REQUIRED');}
  // The standalone Clerk boundary must not treat the new routes as public reads.
  const env={APP_ORIGIN:'https://site.test',CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.site.test$').toString('base64'),CLERK_SECRET_KEY:'sk_live_test_fixture'};
  const boundary=createStandaloneHandler({fetch:handleAPI,createClerkClient:()=>({authenticateRequest:async()=>({status:'signed-out',isAuthenticated:false,tokenType:'session_token',toAuth:()=>null})})});
  for(const [url,init] of [['/api/favorites',{}],[path,{}],[path,write]]){
    const spoofed={...init,headers:{...init.headers,'oai-authenticated-user-id':OWNER,'oai-authenticated-user-email':OWNER+'@example.test'}};
    assert.equal((await boundary(new Request(env.APP_ORIGIN+url,spoofed),env)).status,401,url);
  }
  for(const extraHeaders of [{'X-Funtrack-CSRF':''},{Origin:'https://evil.test'},{Origin:'null'}]){
    const rejected=await f.api(path,{method:'POST',body:{favorite:true},extraHeaders});assert.equal(rejected.status,403);assert.equal(rejected.error.code,'CSRF_REJECTED');
  }
  for(const [url,method,body] of [[path,'POST',{favorite:true}],[path,'GET'],['/api/favorites','GET']]){
    const stale=await f.api(url,{method,body,owner:OTHER,extraHeaders:{'X-Funtrack-Expected-User':OWNER}});assert.equal(stale.status,409,url);assert.equal(stale.error.code,'AUTH_SESSION_CHANGED');
  }
  const form=new FormData();form.set('favorite','true');
  assert.equal((await f.api(path,{method:'POST',body:form})).error.code,'JSON_REQUIRED');
  for(const [url,method] of [[path,'PATCH'],['/api/favorites','POST'],['/api/favorites','PATCH']]){const result=await f.api(url,{method,body:{favorite:true}});assert.equal(result.status,405,url);assert.equal(result.error.code,'METHOD_NOT_ALLOWED');}
  assert.equal(f.count('ft_work_favorites'),0);
  assert.deepEqual(await favorite(f,work.id,true,OWNER,{extraHeaders:{'X-Funtrack-Expected-User':OWNER}}),{status:200,workId:work.id,favorite:true});
});

test('new favourites are capped per account per minute without blocking repeats, removals or other accounts',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),works=Array.from({length:FAVORITES_PER_MINUTE+27},(_,index)=>f.seed({owner:REVIEWER,bytes:html('cap-'+index)}));
  for(let i=0;i<FAVORITES_PER_MINUTE;i++){t.mock.timers.setTime(START+i);assert.equal((await favorite(f,works[i].id)).status,200,String(i));}
  const next=works[FAVORITES_PER_MINUTE].id,limited=await favorite(f,next);
  assert.equal(limited.status,429);assert.equal(limited.error.code,'RATE_LIMITED');assert.equal(f.count('ft_work_favorites'),FAVORITES_PER_MINUTE);assert.equal((await state(f,next)).favorite,false);
  assert.equal((await favorite(f,works[0].id)).favorite,true,'Repeating an existing favourite is not a new write');
  assert.equal((await favorite(f,next,true,OTHER)).status,200,'The cap is per account');
  assert.equal((await favorite(f,works[1].id,false)).favorite,false,'Removal is never limited');
  assert.equal((await favorite(f,next)).status,200);assert.equal((await favorite(f,works[FAVORITES_PER_MINUTE+1].id)).status,429);
  t.mock.timers.setTime(START+60000+FAVORITES_PER_MINUTE);
  for(let i=1;i<=24;i++)assert.equal((await favorite(f,works[FAVORITES_PER_MINUTE+i].id)).status,200,'A new minute admits new favourites');
  const total=FAVORITES_PER_MINUTE+24,first=await mine(f);
  assert.equal(first.works.length,12);assert.equal(first.total,total);assert(first.nextCursor);
  const wide=await mine(f,OWNER,'?limit=48');assert.equal(wide.works.length,48);
  const rest=await mine(f,OWNER,'?limit=48&cursor='+encodeURIComponent(wide.nextCursor));assert.equal(rest.works.length,total-48);assert.equal(rest.nextCursor,null);
  assert.equal(new Set([...ids(wide),...ids(rest)]).size,total);
  // More works than one bound-parameter batch still resolve every mark.
  const marks=Object.fromEntries((await f.api('/api/works')).works.map(work=>[work.id,work.favoritedByMe]));
  assert.equal(Object.keys(marks).length,works.length);assert.equal(Object.values(marks).filter(Boolean).length,total);
  assert.equal(marks[works[1].id],false);assert.equal(marks[works[0].id],true);assert.equal(marks[works.at(-1).id],false);
});

test('a page reads the per-account index in order instead of sorting every favourite',async t=>{
  t.mock.timers.enable({apis:['Date'],now:START});
  const f=fixture(t),works=[];
  for(let i=0;i<3;i++){works.push(f.seed({owner:OTHER,bytes:html('plan-'+i)}));t.mock.timers.setTime(START+i);await favorite(f,works[i].id);}
  const statements=[],prepare=f.db.prepare;
  f.db.prepare=function(query){const statement=prepare.call(this,query);statements.push(statement);return statement;};
  const first=await mine(f,OWNER,'?limit=1');await mine(f,OWNER,'?limit=1&cursor='+encodeURIComponent(first.nextCursor));
  f.db.prepare=prepare;
  const pages=statements.filter(statement=>/FROM ft_work_favorites/.test(statement.query)&&/ORDER BY/.test(statement.query));
  assert.equal(pages.length,2,'One ordered page query per request');
  for(const statement of pages){
    const plan=f.database.prepare('EXPLAIN QUERY PLAN '+statement.query).all(...statement.values).map(step=>step.detail).join('\n');
    assert.match(plan,/ft_work_favorites_actor_created/,plan);assert.doesNotMatch(plan,/TEMP B-TREE/,plan);assert.doesNotMatch(plan,/SCAN f(\s|$)/m,plan);
  }
  await favorite(f,works[0].id);const marks=[];f.db.prepare=function(query){const statement=prepare.call(this,query);marks.push(statement);return statement;};
  await f.get(works[0].id);f.db.prepare=prepare;
  const mark=marks.find(statement=>/FROM ft_work_favorites/.test(statement.query));assert(mark);
  assert.doesNotMatch(f.database.prepare('EXPLAIN QUERY PLAN '+mark.query).all(...mark.values).map(step=>step.detail).join('\n'),/SCAN/);
});

test('code deployed ahead of the migration keeps the Feed and work pages working; only favourites fail',async t=>{
  // through:23 stops before 0024, the state of a database whose migration has not run yet.
  const f=fixture(t,{through:23,operationsPrerequisite:true}),{work}=await f.publish({cover:true});
  const feed=await f.api('/api/discover');assert.equal(feed.status,200,JSON.stringify(feed.error));assert.equal(feed.works.length,1);assert.equal(feed.works[0].favoritedByMe,false);
  const page=await f.api('/api/works/'+work.id);assert.equal(page.status,200);assert.equal(page.work.favoritedByMe,false);assert.equal(page.work.likedByMe,false);
  assert.equal((await f.api('/api/works?mine=1')).status,200);
  assert((await f.api('/api/favorites')).status>=500,'The feature itself reports the problem');
  assert((await f.api('/api/works/'+work.id+'/favorite',{method:'POST',body:{favorite:true}})).status>=500);
  f.migrate();
  assert.deepEqual(await f.api('/api/works/'+work.id+'/favorite',{method:'POST',body:{favorite:true}}),{status:200,workId:work.id,favorite:true});
  assert.equal((await f.api('/api/discover')).works[0].favoritedByMe,true);
  // Any other failure of the flag is not hidden.
  const service=createFavoriteService({db:()=>({prepare:()=>({bind:()=>({all:async()=>{throw new Error('D1_ERROR: database is locked');}})})}),bodyJSON:async()=>({}),json:value=>value,getWork:async()=>({}),readWorks:async()=>[]});
  await assert.rejects(service.marks('account',['work-12345']),/database is locked/);
  const absent=createFavoriteService({db:()=>({prepare:()=>({bind:()=>({all:async()=>{throw new Error('D1_ERROR: no such table: ft_work_favorites: SQLITE_ERROR');}})})}),bodyJSON:async()=>({}),json:value=>value,getWork:async()=>({}),readWorks:async()=>[]});
  assert.equal((await absent.marks('account',['work-12345'])).size,0);
});
