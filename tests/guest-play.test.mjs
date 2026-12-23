import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,handleAPI,gameResponse,html,OWNER,OTHER} from './helpers/router-fixture.mjs';
import {createStandaloneHandler} from '../lib/funtrack/standalone-auth.mjs';
import {makeRuntimePackage} from '../public/runtime-package.js';

// 2026-12-23, at the product owner's request: playing a game and browsing a website no longer need an
// account. Publishing, saves, likes, comments and everything else about an account still do.

const origin='https://site.test';
const env={APP_ORIGIN:origin,CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.site.test$').toString('base64'),CLERK_SECRET_KEY:'sk_live_test_fixture'};
// A signed-out browser behind the real boundary. It also sends the identity headers of the work's
// author on every request, which must never count for anything.
function visitor(id=randomUUID()){
  const handler=createStandaloneHandler({
    fetch:request=>{const path=new URL(request.url).pathname;return path.startsWith('/game/')?gameResponse(request,path.split('/')[2]):handleAPI(request);},
    createClerkClient:()=>({authenticateRequest:async()=>({status:'signed-out',isAuthenticated:false,tokenType:'session_token',toAuth:()=>null})}),
  });
  const forged={'oai-authenticated-user-id':OWNER,'oai-authenticated-user-email':OWNER+'@example.test','x-clerk-auth-user-id':'user_forged'};
  const send=(path,init={})=>{
    const headers={...forged,...init.headers};for(const name of Object.keys(headers))if(headers[name]===null)delete headers[name];
    return handler(new Request(origin+path,{...init,headers}),env);
  };
  const read=async path=>{const response=await send(path);return {status:response.status,headers:response.headers,...await response.json()};};
  const post=async(path,body,headers={})=>{
    const response=await send(path,{method:'POST',headers:{Origin:origin,'X-Funtrack-CSRF':'1','Content-Type':'application/json','X-Funtrack-Guest':id,...headers},body:JSON.stringify(body)});
    return {status:response.status,...await response.json()};
  };
  return {id,actor:'guest:'+id,send,read,post};
}
const start=()=>[{id:randomUUID(),type:'play_start',seq:1,elapsedMs:10}];
// The document a visitor's page asks for; without the mark the route is an account's, as it always was.
const doc=version=>'/game/'+version+'?guest=1';
const view=work=>({eventId:randomUUID(),type:'work_view',workId:work.id,versionId:work.versionId});
const stats=f=>({...f.database.prepare('SELECT viewers,opens,own_opens FROM ft_creator_stats WHERE owner_id=?').get(OWNER)});
// Guest play is a deployment's choice (FUNTRACK_GUEST_PLAY_ENABLED=1 in its wrangler config); these tests make it.
const open=(t,bindings={})=>fixture(t,{bindings:{FUNTRACK_GUEST_PLAY_ENABLED:'1',...bindings}});

test('a visitor reads one listed work with what its page needs to open it, and nothing else about it',async t=>{
  const f=open(t),v=visitor();
  const game=(await f.publish({name:'Rain game',cover:true,category:'game'})).work;
  const link=(await f.publish({name:'Garden site',source:'url',url:'https://external.example/garden'})).work;
  const tables=['ft_profiles','ft_events','ft_play_sessions','ft_creator_stats','ft_guest_budget'],before=tables.map(f.count);
  const a=await v.read('/api/public/works/'+game.id);
  assert.equal(a.status,200,JSON.stringify(a));assert.match(a.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Object.keys(a.work).sort(),['authorAvatarUrl','authorName','category','commentsCount','coverUrl','createdAt','desc','id','likesCount','name','source','version','versionId','viewsCount']);
  assert.equal(a.work.versionId,game.versionId);assert.equal(a.work.category,'game');assert.equal(a.work.coverUrl,`/api/public/works/${game.id}/cover`);
  const b=await v.read('/api/public/works/'+link.id);
  assert.equal(b.status,200);assert.equal(b.work.source,'url');assert.equal(b.work.url,'https://external.example/garden');assert.equal(b.work.coverUrl,'');
  assert.deepEqual(Object.keys(b.work).sort(),[...Object.keys(a.work),'url'].sort());
  const head=await v.send('/api/public/works/'+game.id,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.deepEqual(tables.map(f.count),before,'reading writes nothing');
  // The list a visitor browses stays as small as it was: what opens a work is given for one work at a time.
  const listed=(await v.read('/api/public/discover')).works;
  assert.equal(listed.length,2);for(const work of listed){assert.equal(work.versionId,undefined);assert.equal(work.url,undefined);}
});

test('what the Feed does not show stays behind sign-in for a visitor: unlisted, hidden and archived works, and ids that are no work',async t=>{
  const f=open(t),v=visitor(),now=new Date().toISOString();
  const unlisted=(await f.publish({name:'Unlisted',bytes:html('unlisted')})).work;await f.discovery(unlisted.id,'hide');
  const hidden=(await f.publish({name:'Hidden',bytes:html('hidden')})).work;
  f.database.prepare('INSERT INTO ft_work_operations(work_id,revision,hidden,excluded,boost,updated_at) VALUES(?,1,1,0,0,?)').run(hidden.id,now);
  const archived=(await f.publish({name:'Archived',bytes:html('archived')})).work;f.database.prepare('UPDATE ft_works SET archived_at=? WHERE id=?').run(now,archived.id);
  const missing={id:'no-such-work-1234',versionId:randomUUID()};
  for(const work of [unlisted,hidden,archived,missing]){
    for(const path of ['/api/public/works/'+work.id,'/api/public/works/'+work.id+'/embed',doc(work.versionId)]){
      const answer=await v.read(path);assert.equal(answer.status,401,path);assert.equal(answer.error.code,'AUTH_REQUIRED');
    }
    for(const [path,body] of [['/api/public/sessions',{workId:work.id,versionId:work.versionId}],['/api/public/events',view(work)]]){
      const answer=await v.post(path,body);assert.equal(answer.status,401,path);assert.equal(answer.error.code,'AUTH_REQUIRED');
    }
  }
  assert.equal(f.count('ft_play_sessions'),0);assert.equal(f.count('ft_events'),0);
  // An account that has the address still opens them, as before.
  for(const work of [unlisted,hidden,archived])assert.equal((await f.api('/api/works/'+work.id,{owner:OTHER})).status,200);
  // Restoring a work opens it again.
  await f.discovery(unlisted.id,'restore');assert.equal((await v.read('/api/public/works/'+unlisted.id)).status,200);
});

test('a visitor plays the current version: its document carries no save, and the play is counted like anyone else\'s',async t=>{
  const f=open(t),v=visitor(),work=(await f.publish({name:'Counted',bytes:html('play me')})).work;
  // The author has progress of their own; none of it may reach a visitor.
  assert.equal((await f.api('/api/works/'+work.id+'/save',{method:'POST',body:{data:{level:'author-progress-7'}}})).status,200);
  const session=await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId});
  assert.equal(session.status,201,JSON.stringify(session));assert.equal(session.gameUrl,doc(work.versionId));assert.equal(session.token.length,64);assert.equal(session.runtime,undefined);
  const page=await v.send(session.gameUrl);
  assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/^sandbox allow-scripts/);assert.match(page.headers.get('cache-control'),/no-store/);
  const text=await page.text();assert(text.includes('play me'));assert(!text.includes('author-progress-7'));assert(text.includes(',kept=null,'));
  const mine=await (await gameResponse(f.request('/game/'+work.versionId),work.versionId)).text();
  assert(mine.includes('author-progress-7'),'the signed-in author still starts from their save');
  // The mark decides, not who is asking: a visitor's document holds no save even when an account requests it,
  // and the account's own address is never answered for someone signed out.
  const asked=await (await gameResponse(f.request(doc(work.versionId)),work.versionId)).text();
  assert(asked.includes('play me'));assert(!asked.includes('author-progress-7'));assert(asked.includes(',kept=null,'));
  const plain=await v.read('/game/'+work.versionId);assert.equal(plain.status,401);assert.equal(plain.error.code,'AUTH_REQUIRED');
  assert.equal((await gameResponse(new Request(origin+'/game/'+work.versionId),work.versionId)).status,401,'nor by the application itself');
  const events=[...start(),{id:randomUUID(),type:'game_complete',seq:2,elapsedMs:4000,result:{score:12}},{id:randomUUID(),type:'session_end',seq:3,elapsedMs:4100}];
  const sent=await v.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events});
  assert.equal(sent.status,200,JSON.stringify(sent));assert.equal(sent.accepted.length,3);
  assert.deepEqual({...f.database.prepare('SELECT actor_id,work_id,version_id FROM ft_play_sessions WHERE id=?').get(session.id)},{actor_id:v.actor,work_id:work.id,version_id:work.versionId});
  assert.deepEqual(f.database.prepare('SELECT DISTINCT actor_id FROM ft_events').all().map(row=>row.actor_id),[v.actor]);
  assert.deepEqual(stats(f),{viewers:0,opens:1,own_opens:0});
  // Nothing was created for the visitor beyond the play itself: no profile, no save.
  assert.equal(f.database.prepare('SELECT COUNT(*) n FROM ft_profiles WHERE id LIKE ?').get('guest:%').n,0);
  assert.equal(f.database.prepare('SELECT COUNT(*) n FROM ft_work_saves WHERE actor_id LIKE ?').get('guest:%').n,0);
});

test('a visitor\'s look at a work and their click out to a linked one are counted; no other event is theirs to send',async t=>{
  const f=open(t),v=visitor(),second=visitor();
  const game=(await f.publish({name:'Seen'})).work,link=(await f.publish({name:'Linked',source:'url',url:'https://external.example/x'})).work;
  const seen=view(game),first=await v.post('/api/public/events',seen);
  assert.equal(first.status,200,JSON.stringify(first));assert.equal(first.duplicate,false);assert.equal(first.receipt.clientEventId,seen.eventId);
  assert.equal((await v.post('/api/public/events',seen)).duplicate,true,'a retry is the same look');
  assert.equal((await second.post('/api/public/events',view(game))).status,200);
  assert.equal((await v.read('/api/public/works/'+game.id)).work.viewsCount,2);
  assert.equal((await f.api('/api/works/'+game.id,{owner:OTHER})).work.viewsCount,2,'an account sees the same count');
  // Looks are counted; people are not. Nothing but the browser itself says two guest ids are two people, so a
  // visitor never becomes one of the "people who looked" on the creator's card. An account still does.
  assert.equal(f.count('ft_creator_viewers'),0);assert.deepEqual(stats(f),{});
  assert.equal((await f.api('/api/events',{method:'POST',owner:OTHER,body:view(game)})).status,200);
  assert.deepEqual(stats(f),{viewers:1,opens:0,own_opens:0});
  assert.equal((await v.post('/api/public/events',{eventId:randomUUID(),type:'outbound_click',workId:link.id})).status,200);
  assert.deepEqual(stats(f),{viewers:1,opens:1,own_opens:0});
  assert.equal((await v.post('/api/public/events',{eventId:randomUUID(),type:'outbound_click',workId:game.id})).status,422,'a hosted work has no link to click');
  const card=(await f.api('/api/cards',{method:'POST',body:{name:'Test',template:'city',workIds:[game.id]}})).card;
  for(const body of [{type:'card_view',cardId:card.id},{type:'play_start',workId:game.id},{type:'like',workId:game.id},{workId:game.id}])
    assert.equal((await v.post('/api/public/events',{eventId:randomUUID(),...body})).status,422,JSON.stringify(body));
  assert.equal(f.count('ft_events'),4);
});

test('a visitor writes only as the guest their browser named, only from this site, and only to their own session',async t=>{
  const f=open(t),v=visitor(),second=visitor(),work=(await f.publish({name:'Guarded'})).work,body={workId:work.id,versionId:work.versionId};
  for(const headers of [{'X-Funtrack-Guest':null},{'X-Funtrack-Guest':'clerk:user_1'},{'X-Funtrack-Guest':OWNER},{'X-Funtrack-Guest':v.actor}]){
    const answer=await v.post('/api/public/sessions',body,headers);assert.equal(answer.status,422,JSON.stringify(headers));assert.equal(answer.error.code,'INVALID_GUEST');
  }
  for(const headers of [{Origin:'https://elsewhere.example'},{Origin:null},{'X-Funtrack-CSRF':null}]){
    const answer=await v.post('/api/public/sessions',body,headers);assert.equal(answer.status,403,JSON.stringify(headers));assert.equal(answer.error.code,'CSRF_REJECTED');
  }
  assert.equal(f.count('ft_play_sessions'),0);
  const session=await v.post('/api/public/sessions',body);assert.equal(session.status,201);
  assert.equal((await second.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events:start()})).status,404,'another browser');
  assert.equal((await v.post('/api/public/sessions/'+session.id+'/events',{token:'0'.repeat(64),events:start()})).status,403,'a wrong token');
  // An account's session cannot be fed by a visitor who learned its id and token, nor a visitor's through the account route.
  const account=await f.api('/api/sessions',{method:'POST',owner:OTHER,body});assert.equal(account.status,201);
  assert.equal((await v.post('/api/public/sessions/'+account.id+'/events',{token:account.token,events:start()})).status,404);
  assert.equal((await f.api('/api/sessions/'+session.id+'/events',{method:'POST',owner:OTHER,body:{token:session.token,events:start()}})).status,404);
  assert.equal(f.count('ft_events'),0);
  assert.equal((await v.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events:start()})).status,200);
  assert.equal(f.database.prepare('SELECT actor_id FROM ft_events').get().actor_id,v.actor,'the author\'s forged headers named no one');
});

test('a visitor gets the version that is current; an older one, or another work\'s, needs an account',async t=>{
  const f=open(t),v=visitor(),work=(await f.publish({name:'Versions',bytes:html('first')})).work;
  assert.equal((await f.version(work.id,{bytes:html('second')})).status,201);
  const current=(await v.read('/api/public/works/'+work.id)).work.versionId;assert.notEqual(current,work.versionId);
  for(const answer of [await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId}),await v.read(doc(work.versionId))]){
    assert.equal(answer.status,401);assert.equal(answer.error.code,'AUTH_REQUIRED');
  }
  assert.equal((await v.post('/api/public/sessions',{workId:work.id,versionId:current})).status,201);
  const page=await v.send(doc(current));assert.equal(page.status,200);assert((await page.text()).includes('second'));
  const other=(await f.publish({name:'Another',bytes:html('another')})).work;
  assert.equal((await v.post('/api/public/sessions',{workId:work.id,versionId:other.versionId})).status,422,'a version of another work');
  assert.equal((await v.post('/api/public/sessions',{workId:work.id})).status,422,'no version named');
  const link=(await f.publish({name:'Link',source:'url',url:'https://external.example/y'})).work;
  assert.equal((await v.post('/api/public/sessions',{workId:link.id,versionId:link.versionId})).status,422,'a linked work is not hosted here');
  assert.equal((await v.read(doc(link.versionId))).status,401,'and has no document to give a visitor');
  // The signed-in routes still open any version an account has the address of.
  assert.equal((await f.api('/api/sessions',{method:'POST',owner:OTHER,body:{workId:work.id,versionId:work.versionId}})).status,201);
});

test('a work that connects to the network is not opened for a visitor, and its runtime is never started for one',async t=>{
  let launched=0;
  const bindings={APP_ORIGIN:origin,FUNTRACK_GAME_RUNTIME_ENABLED:'1',GAME_CONTENT_DOMAIN:'tryme-content.test',GAME_CONTENT_DOMAIN_APPROVED:'1',GAME_NETWORK_ORIGINS:'{}',GAME_ASSET_RATE_LIMIT:{limit:async()=>({success:true})},GAME_TICKET_SECRET:'synthetic-runtime-key-not-a-platform-secret-12345',
    FUNTRACK_GAME_RUNTIME:{launch:async()=>{launched++;throw Error('no runtime in this test');}}};
  const f=open(t,bindings),v=visitor();
  const file=await makeRuntimePackage([{path:'index.html',file:new File(['<!doctype html><script src="app.js"></script>'],'index.html')},{path:'app.js',file:new File(['window.loaded=true;'],'app.js')}],{network:{}});
  const published=await f.publish({name:'Connected',bytes:new Uint8Array(await file.arrayBuffer())});assert.equal(published.status,201,JSON.stringify(published));
  const work=published.work;
  assert.equal((await v.read('/api/public/works/'+work.id)).status,200,'its page is still public');
  for(const answer of [await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId}),await v.read(doc(work.versionId))]){
    assert.equal(answer.status,401);assert.equal(answer.error.code,'AUTH_REQUIRED');
  }
  assert.equal(launched,0);assert.equal(f.count('ft_play_sessions'),0);
});

test('one guest is held to the pace of one account',async t=>{
  const f=open(t),v=visitor(),work=(await f.publish({name:'Paced'})).work,body={workId:work.id,versionId:work.versionId};
  for(let i=0;i<30;i++)assert.equal((await v.post('/api/public/sessions',body)).status,201,'session '+i);
  const refused=await v.post('/api/public/sessions',body);assert.equal(refused.status,429);assert.equal(refused.error.code,'RATE_LIMITED');
  assert.equal((await visitor().post('/api/public/sessions',body)).status,201,'another browser is not held back by this one');
  assert.equal(f.count('ft_play_sessions'),31);
});

test('all guests together have a budget of writes per minute; past it nothing is recorded, and the work still opens',async t=>{
  const f=open(t,{FUNTRACK_GUEST_WRITES_PER_MINUTE:'4'}),work=(await f.publish({name:'Budgeted'})).work,body={workId:work.id,versionId:work.versionId};
  // Each of these is a different browser, so no per-guest limit is anywhere near.
  for(let i=0;i<2;i++)assert.equal((await visitor().post('/api/public/sessions',body)).status,201);
  for(let i=0;i<2;i++)assert.equal((await visitor().post('/api/public/events',view(work))).status,200);
  const rows=()=>[f.count('ft_play_sessions'),f.count('ft_events')];assert.deepEqual(rows(),[2,2]);
  for(const [path,payload] of [['/api/public/sessions',body],['/api/public/events',view(work)]]){
    const answer=await visitor().post(path,payload);assert.equal(answer.status,429,path);assert.equal(answer.error.code,'GUEST_BUSY');
  }
  assert.deepEqual(rows(),[2,2]);
  const last=visitor();
  assert.equal((await last.read('/api/public/works/'+work.id)).status,200);assert.equal((await last.send(doc(work.versionId))).status,200,'reading and playing are not writes');
  // Accounts are not part of the guests' budget.
  assert.equal((await f.api('/api/sessions',{method:'POST',owner:OTHER,body})).status,201);
  // A new minute is a new budget.
  f.database.prepare("UPDATE ft_guest_budget SET minute='2000-01-01T00:00'").run();
  assert.equal((await visitor().post('/api/public/sessions',body)).status,201);
  assert.deepEqual({...f.database.prepare('SELECT COUNT(*) n,MAX(writes) writes FROM ft_guest_budget').get()},{n:1,writes:1},'one row, however long the site runs');
  // What does not get as far as being a guest's write costs nothing.
  for(let i=0;i<5;i++)assert.equal((await visitor().post('/api/public/sessions',body,{'X-Funtrack-CSRF':null})).status,403);
  assert.equal(f.database.prepare('SELECT writes FROM ft_guest_budget').get().writes,1);
});

test('a budget of zero records nothing for guests and still lets them play',async t=>{
  const f=open(t,{FUNTRACK_GUEST_WRITES_PER_MINUTE:'0'}),v=visitor(),work=(await f.publish({name:'Unrecorded'})).work;
  assert.equal((await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId})).error.code,'GUEST_BUSY');
  assert.equal((await v.post('/api/public/events',view(work))).error.code,'GUEST_BUSY');
  assert.equal((await v.send(doc(work.versionId))).status,200);
  assert.equal(f.count('ft_play_sessions'),0);assert.equal(f.count('ft_events'),0);assert.equal(f.count('ft_guest_budget'),0);
});

for(const [label,bindings] of [['not set',{}],['"0"',{FUNTRACK_GUEST_PLAY_ENABLED:'0'}],['anything but "1"',{FUNTRACK_GUEST_PLAY_ENABLED:'true'}]])test('with FUNTRACK_GUEST_PLAY_ENABLED '+label+', play stays behind sign-in for visitors and nothing changes for accounts',async t=>{
  const f=fixture(t,{bindings}),v=visitor(),work=(await f.publish({name:'Closed again',cover:true})).work,body={workId:work.id,versionId:work.versionId};
  for(const answer of [await v.read('/api/public/works/'+work.id),await v.read('/api/public/works/'+work.id+'/embed'),await v.read(doc(work.versionId)),await v.post('/api/public/sessions',body),await v.post('/api/public/events',view(work))]){
    assert.equal(answer.status,401);assert.equal(answer.error.code,'AUTH_REQUIRED');
  }
  // Browsing stays public, as it was before visitors could play.
  assert.equal((await v.read('/api/public/discover')).works.length,1);assert.equal((await v.send('/api/public/works/'+work.id+'/cover')).status,200);
  assert.equal((await f.api('/api/sessions',{method:'POST',owner:OTHER,body})).status,201);
  assert.equal((await gameResponse(f.request('/game/'+work.versionId,{owner:OTHER}),work.versionId)).status,200);
});

test('a visitor learns whether a linked work\'s site may be shown in the page, for listed works only',async t=>{
  const f=open(t),v=visitor(),game=(await f.publish({name:'Hosted'})).work;
  const answer=await v.read('/api/public/works/'+game.id+'/embed');
  assert.equal(answer.status,200);assert.deepEqual(answer.embed,{allowed:false},'a hosted work has no outside site');
});

test('a visitor\'s views do not move the Feed\'s order; an account\'s still do',async t=>{
  const f=open(t),older=(await f.publish({name:'Older',bytes:html('older')})).work;
  await new Promise(resolve=>setTimeout(resolve,5));
  const newer=(await f.publish({name:'Newer',bytes:html('newer')})).work;
  // The Feed page asks for its default order by name; it is the one that leads with the most viewed.
  const order=async()=>(await visitor().read('/api/public/discover?sort=recommended')).works.map(work=>work.name);
  assert.deepEqual(await order(),['Newer','Older']);
  for(let i=0;i<6;i++)assert.equal((await visitor().post('/api/public/events',view(older))).status,200);
  // The number on the tile counts every look, so a creator sees their visitors; the order does not follow it,
  // because anyone can post any number of looks without an account.
  assert.equal((await visitor().read('/api/public/works/'+older.id)).work.viewsCount,6);
  assert.deepEqual(await order(),['Newer','Older']);
  assert.deepEqual((await f.api('/api/discover?sort=recommended',{owner:OTHER})).works.map(work=>work.name),['Newer','Older']);
  assert.equal((await f.api('/api/events',{method:'POST',owner:OTHER,body:view(older)})).status,200);
  assert.deepEqual(await order(),['Older','Newer'],'one account\'s look is enough to lead');
});

test('the budget is spent by every kind of guest write, and its default is one account\'s pace for all guests together',async t=>{
  const f=open(t,{FUNTRACK_GUEST_WRITES_PER_MINUTE:'2'}),v=visitor(),work=(await f.publish({name:'Events too'})).work;
  const session=await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId});assert.equal(session.status,201);
  assert.equal((await v.post('/api/public/events',view(work))).status,200);
  const refused=await v.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events:start()});
  assert.equal(refused.status,429);assert.equal(refused.error.code,'GUEST_BUSY');assert.equal(f.count('ft_events'),1,'only the view was recorded');
  f.database.prepare("UPDATE ft_guest_budget SET minute='2000-01-01T00:00'").run();
  assert.equal((await v.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events:start()})).status,200);
  // A repeat of what is already recorded writes nothing and costs nothing.
  const kept=f.database.prepare('SELECT writes FROM ft_guest_budget').get().writes;
  assert.equal((await v.post('/api/public/events',{...view(work),eventId:'guest-repeat-1'})).status,200);
  assert.equal((await v.post('/api/public/events',{...view(work),eventId:'guest-repeat-1'})).duplicate,true);
  assert.equal(f.database.prepare('SELECT writes FROM ft_guest_budget').get().writes,kept+1);
});

test('without a setting, all guests together may write 240 times a minute',async t=>{
  const f=open(t),work=(await f.publish({name:'Default budget'})).work;
  for(let i=0;i<240;i++){const answer=await visitor().post('/api/public/events',view(work));if(answer.status!==200)assert.fail('write '+i+' answered '+answer.status);}
  const next=await visitor().post('/api/public/events',view(work));assert.equal(next.status,429);assert.equal(next.error.code,'GUEST_BUSY');
  assert.equal(f.count('ft_events'),240);
});

test('a play that began while the work was open may finish after the work leaves the Feed, and no new one begins',async t=>{
  const f=open(t),v=visitor(),work=(await f.publish({name:'Withdrawn mid-play'})).work;
  const session=await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId});assert.equal(session.status,201);
  await f.discovery(work.id,'hide');
  assert.equal((await v.post('/api/public/sessions/'+session.id+'/events',{token:session.token,events:start()})).status,200);
  assert.equal((await v.post('/api/public/sessions',{workId:work.id,versionId:work.versionId})).status,401);
  assert.equal((await v.read(doc(work.versionId))).status,401);assert.equal((await v.post('/api/public/events',view(work))).status,401);
});

test('every order that counts views counts accounts\' views only',async()=>{
  // The Feed's default order and the homepage shelves both rank by views. A visitor's look is shown in the
  // number on a tile, and must never be a ranking signal: it costs nothing to post any number of them.
  const {readFileSync}=await import('node:fs');
  for(const file of ['recommendation-service.mjs','homepage-service.mjs']){
    const source=readFileSync(new URL('../lib/funtrack/'+file,import.meta.url),'utf8');
    const ranking=source.split('\n').filter(line=>line.includes("e.event_type='work_view'")&&/AS feed_views|DESC,/.test(line));
    assert.equal(ranking.length,1,file);assert.match(ranking[0],/e\.actor_id<>w\.author_id AND e\.actor_id NOT LIKE 'guest:%'/,file);
  }
});
