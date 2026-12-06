import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI,html,gameResponse} from './helpers/router-fixture.mjs';
import {createStandaloneHandler} from '../lib/funtrack/standalone-auth.mjs';

const setup=t=>fixture(t,{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
const inspect=async(f,id)=>{const result=await f.api('/api/operations/works/'+id,{owner:REVIEWER});assert.equal(result.status,200,JSON.stringify(result));return result;};
const change=async(f,id,action,extra={},options={})=>f.api('/api/operations/works/'+id,{method:'POST',owner:REVIEWER,body:{action,reason:'Verified local test decision',expected:(await inspect(f,id)).work.revisions,...extra},...options});
const guest=async path=>{const r=await handleAPI(new Request('https://site.test'+path));return {status:r.status,...await r.json()};};
const feed=async(f,sort='recommended',anonymous=false)=>anonymous?guest('/api/public/discover?sort='+sort):f.api('/api/discover?sort='+sort);
const audit=f=>f.database.prepare('SELECT * FROM ft_operation_actions ORDER BY seq').all();

test('deny-by-default allowlist uses trusted IDs, never email, request flags or ownership; me gates the entry',async t=>{
  let f=fixture(t);const w=f.seed();
  for(const owner of [OWNER,OTHER,REVIEWER]){
    assert.equal((await f.api('/api/operations',{owner})).status,403);
    assert.equal((await f.api('/api/operations/works/'+w.id,{method:'POST',owner,body:{action:'hide'},extraHeaders:{'x-admin':'true'}})).status,403);
    assert.equal((await f.api('/api/me',{owner})).canOperate,false);
  }
  f=setup(t);assert.equal((await guest('/api/operations')).status,401);
  assert.equal((await f.api('/api/operations',{owner:OTHER,extraHeaders:{'oai-authenticated-user-email':REVIEWER}})).status,403);
  assert.equal((await f.api('/api/me',{owner:REVIEWER})).canOperate,true);
  assert.equal((await f.api('/api/operations',{owner:REVIEWER})).actorId,REVIEWER);
});

test('standalone auth strips spoofed identity headers before operations authorization',async t=>{
  setup(t);let called=false;
  const handler=createStandaloneHandler({fetch:handleAPI,createClerkClient:()=>({authenticateRequest:async request=>{
    called=true;assert.equal(request.headers.get('oai-authenticated-user-id'),null);return {status:'signed-out',isAuthenticated:false,toAuth:()=>null};
  }})});
  const response=await handler(new Request('https://site.test/api/operations',{headers:{'oai-authenticated-user-id':REVIEWER,'x-admin':'true'}}),
    {APP_ORIGIN:'https://site.test',CLERK_TEST_MODE:'1',CLERK_PUBLISHABLE_KEY:'pk_test_'+Buffer.from('test.clerk.accounts.dev$').toString('base64'),CLERK_SECRET_KEY:'sk_test_fixture'},{});
  assert(called);assert.equal(response.status,401);
});

test('list search is literal, bounded and keyset paginated; filters expose author and independent states',async t=>{
  const f=setup(t);for(let i=0;i<5;i++)f.seed({owner:i%2?OTHER:OWNER});
  const special=(await f.publish({name:'100% _ <script> Test',category:'game'})).work;
  const first=await f.api('/api/operations/works?limit=2',{owner:REVIEWER});assert.equal(first.works.length,2);assert(first.next);
  const second=await f.api('/api/operations/works?limit=2&before='+first.next,{owner:REVIEWER});assert(!second.works.some(w=>first.works.some(x=>x.id===w.id)));
  const search=await f.api('/api/operations/works?q='+encodeURIComponent('% _'),{owner:REVIEWER});assert.deepEqual(search.works.map(w=>w.id),[special.id]);assert.equal(search.works[0].authorId,OWNER);
  await change(f,special.id,'hide');assert.equal((await f.api('/api/operations/works?state=hidden',{owner:REVIEWER})).works.length,1);
  for(const query of ['limit=0','limit=101','state=bogus','before=-1','q='+('x'.repeat(101)),'actor=x'])assert.equal((await f.api('/api/operations/works?'+query,{owner:REVIEWER})).status,422);
});

test('admin hide affects guest and signed-in discovery and card feed but preserves links, artifacts, snapshots and author choices',async t=>{
  const f=setup(t),w=(await f.publish({cover:true})).work;
  const card=(await f.api('/api/cards',{method:'POST',body:{name:'Author',bio:'Games',template:'city',workIds:[w.id]}})).card;
  await f.api('/api/cards/'+card.id+'/discovery',{method:'POST',body:{listed:true,expectedRevision:0}});
  const saved=f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(card.id).snapshot_json;
  const objects=[...f.objects.keys()],before=f.readWork(w.id);
  assert.equal((await change(f,w.id,'hide')).status,200);
  for(const sort of ['recommended','newest','likes','comments'])for(const anon of [false,true])assert.equal((await feed(f,sort,anon)).works.length,0);
  for(const path of ['/api/discover?type=all','/api/public/discover?type=all'])assert.equal((await f.api(path)).items.length,0);
  assert.equal((await f.api('/api/works?mine=1')).works.length,1);
  assert.equal((await f.get(w.id)).status,200);
  assert.equal((await guest('/api/public/cards/'+card.id)).status,200);
  assert.equal((await gameResponse(f.request('/game/'+w.versionId),w.versionId)).status,200);
  assert.deepEqual(f.readWork(w.id),before);assert.deepEqual([...f.objects.keys()],objects);assert.equal(f.deleted.length,0);
  assert.equal(f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(card.id).snapshot_json,saved);
  assert.equal((await f.discovery(w.id,'restore')).status,200);assert.equal((await feed(f)).works.length,0,'Author cannot override operations hide');
  await f.discovery(w.id,'hide');await change(f,w.id,'restore');assert.equal((await feed(f)).works.length,0,'Operations cannot override author hide');
  await f.discovery(w.id,'restore');assert.equal((await feed(f)).works.length,1);
  await change(f,w.id,'recommend',{boost:0,excluded:true});
  for(const path of ['/api/discover','/api/public/discover']){
    assert.equal((await f.api(path+'?type=all&sort=recommended')).items.length,0,'Excluded work cannot reappear through its card');
    const newest=await f.api(path+'?type=all&sort=newest');
    assert.equal(newest.items.length,1,'The release keeps discovery works-only, including after an operations restore');
    assert.equal(newest.items[0].type,'work');
  }
});

test('restoration never unarchives, relists or deletes author content; category changes keep content and ownership',async t=>{
  const f=setup(t),w=(await f.publish()).work;
  await change(f,w.id,'hide');await f.api('/api/works/'+w.id+'/archive',{method:'POST',body:{action:'archive',expectedRevision:w.revision}});
  const before=f.readWork(w.id);assert(before.archived_at);
  const restored=await change(f,w.id,'restore');assert.equal(restored.status,200);assert.equal(restored.work.eligible,false);
  const category=await change(f,w.id,'categorize',{category:'website'});assert.equal(category.status,200);assert.equal(category.work.category,'website');
  assert.deepEqual(f.readWork(w.id),before);assert.equal((await feed(f)).works.length,0);
});

test('all mutations require CSRF, expected account, valid reason, bounded fields and exact revisions',async t=>{
  const f=setup(t),w=f.seed(),expected=(await inspect(f,w.id)).work.revisions;
  for(const extra of [{reason:''},{category:'other',action:'categorize',name:'hacked'},{category:'bad',action:'categorize'},{boost:201,excluded:false,action:'recommend'},{boost:-1,excluded:false,action:'recommend'},{boost:1.5,excluded:false,action:'recommend'},{boost:1,excluded:true,action:'recommend'},{boost:0,excluded:'false',action:'recommend'},{expected:{work:1,discovery:1,operations:0,extra:1}}]){
    const r=await f.api('/api/operations/works/'+w.id,{owner:REVIEWER,method:'POST',body:{action:'hide',reason:'Reason',expected,...extra}});assert.equal(r.status,422,JSON.stringify(r));
  }
  for(const headers of [{'X-Funtrack-CSRF':''},{Origin:'https://evil.test'}])assert.equal((await change(f,w.id,'hide',{}, {extraHeaders:headers})).status,403);
  assert.equal((await change(f,w.id,'hide',{}, {extraHeaders:{'X-Funtrack-Expected-User':OTHER}})).status,409);
  assert.equal(audit(f).length,0);
});

test('atomic audit captures before/after state, actor, reason, time and versions; identical retries have one receipt',async t=>{
  const f=setup(t),w=f.seed(),key=randomUUID(),expected=(await inspect(f,w.id)).work.revisions;
  const options={owner:REVIEWER,method:'POST',key,body:{action:'categorize',reason:'Move to games',category:'game',expected}};
  const first=await f.api('/api/operations/works/'+w.id,options),second=await f.api('/api/operations/works/'+w.id,options);
  assert.equal(first.status,200);assert.equal(second.duplicate,true);assert.deepEqual(second.receipt,first.receipt);assert.equal(audit(f).length,1);
  const a=audit(f)[0],before=JSON.parse(a.before_json),after=JSON.parse(a.after_json);
  assert.equal(a.actor_id,REVIEWER);assert.equal(a.reason,'Move to games');assert.equal(before.category,'other');assert.equal(after.category,'game');
  assert.equal(after.discoveryRevision,before.discoveryRevision+1);assert.equal(after.operationsRevision,1);assert.equal(after.versionId,w.versionId);assert.equal(after.workRevision,before.workRevision);assert(!Number.isNaN(Date.parse(a.created_at)));
  assert.equal((await f.api('/api/operations/works/'+w.id,{...options,body:{...options.body,category:'website'}})).status,409);
  assert.throws(()=>f.database.prepare('UPDATE ft_operation_actions SET reason=?').run('rewrite'),/OPERATIONS_AUDIT_IMMUTABLE/);
  assert.throws(()=>f.database.prepare('DELETE FROM ft_operation_actions').run(),/OPERATIONS_AUDIT_IMMUTABLE/);
  // A failed trigger rolls the audit insert back with the attempted state change.
  f.database.exec("CREATE TRIGGER injected_failure BEFORE UPDATE ON ft_work_operations BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  assert.equal((await change(f,w.id,'hide')).status,500);assert.equal(audit(f).length,1);assert.equal((await inspect(f,w.id)).work.operations.hidden,false);
});

test('concurrent admins and stale author/version edits cannot silently overwrite one another',async t=>{
  const f=setup(t),w=(await f.publish()).work,expected=(await inspect(f,w.id)).work.revisions;
  const requests=['hide','recommend'].map(action=>f.api('/api/operations/works/'+w.id,{owner:REVIEWER,method:'POST',body:{action,reason:'Concurrent request',expected,...action==='recommend'?{boost:100,excluded:false}:{}}}));
  assert.deepEqual((await Promise.all(requests)).map(r=>r.status).sort(),[200,409]);assert.equal(audit(f).length,1);
  const stale=(await inspect(f,w.id)).work.revisions;await f.discovery(w.id,'categorize',{category:'website'});
  assert.equal((await change(f,w.id,'categorize',{category:'game',expected:stale})).status,409);
  const current=(await inspect(f,w.id)).work.revisions;await f.version(w.id,{bytes:html('edited')});
  assert.equal((await change(f,w.id,'hide',{expected:current})).status,409);assert.equal(audit(f).length,1);
});

test('recommendation boost is bounded, reversible, snapshot stable and identical for guests and signed-in users; exclusion is recommended-only',async t=>{
  const f=setup(t),older=f.seed({at:'2020-01-01T00:00:00.000Z'}),newer=f.seed({at:'2020-01-02T00:00:00.000Z'}),middle=f.seed({at:'2020-01-01T12:00:00.000Z'});
  const first=await f.api('/api/discover?sort=recommended&limit=1');assert.equal(first.works[0].id,newer.id);
  await change(f,older.id,'recommend',{boost:200,excluded:false});
  for(const anon of [false,true])assert.equal((await feed(f,'recommended',anon)).works[0].id,older.id);
  assert.equal((await feed(f,'newest')).works[0].id,newer.id);
  const second=await f.api('/api/discover?sort=recommended&limit=1&cursor='+first.nextCursor);assert.equal(second.works[0].id,middle.id);
  const third=await f.api('/api/discover?sort=recommended&limit=1&cursor='+second.nextCursor);assert.equal(third.works[0].id,older.id,'In-flight traversal keeps its original score');
  await change(f,older.id,'recommend',{boost:0,excluded:true});
  for(const anon of [false,true])assert(!(await feed(f,'recommended',anon)).works.some(w=>w.id===older.id));
  assert((await feed(f,'newest')).works.some(w=>w.id===older.id));
  await change(f,older.id,'recommend',{boost:0,excluded:false});assert.deepEqual((await feed(f)).works.map(w=>w.id),[newer.id,middle.id,older.id]);
});

test('audit history is paginated and a replay cannot undo a newer decision',async t=>{
  const f=setup(t),w=f.seed(),key=randomUUID(),expected=(await inspect(f,w.id)).work.revisions;
  const options={owner:REVIEWER,method:'POST',key,body:{action:'hide',reason:'Initial decision',expected}};
  await f.api('/api/operations/works/'+w.id,options);
  for(let i=0;i<31;i++)assert.equal((await change(f,w.id,i%2?'hide':'restore')).status,200);
  const replay=await f.api('/api/operations/works/'+w.id,options);assert.equal(replay.receipt.revision,1);assert.equal(replay.work.operations.hidden,false);assert.equal(audit(f).length,32);
  const page=await inspect(f,w.id);assert.equal(page.history.length,30);assert(page.next);
  const next=await f.api('/api/operations/works/'+w.id+'?before='+page.next,{owner:REVIEWER});assert.equal(next.history.length,2);assert.equal(next.next,null);
});

test('0029 migration preserves existing data and starts with zero controls or audit records',t=>{
  const f=fixture(t,{through:28});f.seed();const tables=f.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
  const rows=()=>tables.map(table=>f.database.prepare('SELECT * FROM '+table).all());const before=rows();
  f.database.exec(readFileSync('drizzle/0029_work_operations.sql','utf8'));
  assert.deepEqual(rows(),before);assert.equal(audit(f).length,0);assert.equal(f.count('ft_work_operations'),0);
});

test('large work inventories use bounded cursor pages, combined filters and stable order after new inserts',async t=>{
  const f=setup(t),ids=[];
  for(let i=0;i<305;i++){
    const w=f.seed({source:i%2?'html':'url',url:i%2?null:'https://example.test/'+i});ids.push(w.id);
    f.database.prepare("INSERT OR REPLACE INTO ft_work_discovery(work_id,category,visibility,revision,updated_at) VALUES(?,?,'listed',1,?)").run(w.id,i%3?'game':'website',new Date().toISOString());
  }
  const first=await f.api('/api/operations/works?limit=100',{owner:REVIEWER});assert.equal(first.works.length,100);const seen=first.works.map(w=>w.id);f.seed();
  let next=first.next;
  while(next){const page=await f.api('/api/operations/works?limit=100&before='+next,{owner:REVIEWER});assert(page.works.length<=100);seen.push(...page.works.map(w=>w.id));next=page.next;}
  assert.deepEqual(seen,[...ids].reverse());
  const filtered=await f.api('/api/operations/works?category=website&source=url&state=visible&sort=oldest&limit=100',{owner:REVIEWER});
  assert.deepEqual(filtered.works.map(w=>w.id),ids.filter((_,i)=>i%6===0));
  const asc1=await f.api('/api/operations/works?sort=oldest&limit=25',{owner:REVIEWER}),asc2=await f.api('/api/operations/works?sort=oldest&limit=25&before='+asc1.next,{owner:REVIEWER});assert.deepEqual([...asc1.works,...asc2.works].map(w=>w.id),ids.slice(0,50));
  for(const query of ['category=invalid','source=github','sort=likes'])assert.equal((await f.api('/api/operations/works?'+query,{owner:REVIEWER})).status,422);
});
