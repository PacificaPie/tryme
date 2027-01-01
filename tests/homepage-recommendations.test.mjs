import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,handleAPI} from './helpers/router-fixture.mjs';
import {defaultHomepage,HOME_TITLE} from '../public/homepage-rules.js';
import {moveRecommendation} from '../public/operations-recommendations.js';

const now=Date.parse('2026-12-14T15:00:00Z'),iso=ms=>new Date(ms).toISOString();
const base='/api/operations/recommendations';
function setup(t){
  t.mock.timers.enable({apis:['Date'],now});
  const f=fixture(t,{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
  const seed=(area,count)=>Array.from({length:count},(_,i)=>{
    const w=f.seed({at:iso(now-10000-i*1000)});
    f.database.prepare('UPDATE ft_work_discovery SET category=? WHERE work_id=?').run(area,w.id);
    return w;
  });
  const views=(w,n,author=false)=>{
    for(let i=0;i<n;i++)f.database.prepare("INSERT INTO ft_events(id,client_event_id,actor_id,work_id,version_id,event_type,received_at) VALUES(?,?,?,?,?,'work_view',?)")
      .run(randomUUID(),randomUUID(),author?OWNER:OTHER,w.id,w.versionId,iso(now-100));
  };
  const likes=(w,n)=>{
    for(let i=0;i<n;i++)f.database.prepare('INSERT INTO ft_work_likes(work_id,actor_id,created_at) VALUES(?,?,?)').run(w.id,'fan-'+i,iso(now-500));
  };
  return {...f,seed,views,likes};
}
const inspect=async f=>(await f.api(base,{owner:REVIEWER})).state;
const send=(f,action,body,options={})=>f.api(base+'/'+action,{method:'POST',owner:REVIEWER,body,...options});
const publish=(f,config,expectedRevision=0,options)=>send(f,'publish',{config,expectedRevision,reason:'本地测试'},options);
const read=(f,area,signed=false)=>f.api('/api/'+(signed?'':'public/')+'discover?type=works&shelf='+area);
const ids=works=>works.map(w=>w.id);
const pin=(w,extra={})=>({workId:w.id,...extra});

test('moving one of five identical likes slots pins just that work through preview, draft and publication',async t=>{
  const f=setup(t),games=f.seed('game',8),config=defaultHomepage();
  const initial=(await read(f,'featured')).works;
  assert.deepEqual(ids(initial),ids(games.slice(0,5)));
  assert.equal(moveRecommendation(config.featured,initial,1,1),null);
  assert.equal(moveRecommendation(config.featured,initial,0,-1),null);
  assert.equal(moveRecommendation(config.featured,initial,4,5),null);
  const moved=moveRecommendation(config.featured,initial,1,2);
  assert(moved.newPin);
  assert.deepEqual(config,defaultHomepage());
  config.featured=moved.slots;
  assert.deepEqual(config.featured.filter(s=>s.pin),[{rule:'likes',pin:{workId:initial[1].id,start:null,end:null}}]);
  assert(config.featured[2].pin);
  const expected=[0,2,1,3,4].map(i=>games[i].id);
  assert.deepEqual(ids((await send(f,'preview',{config})).shelves.featured),expected);
  assert.equal((await send(f,'draft',{config,expectedRevision:0})).status,200);
  assert.deepEqual((await inspect(f)).draft,config);
  assert.deepEqual(ids((await read(f,'featured')).works),ids(initial));
  assert.equal((await publish(f,config,1)).status,200);
  for(const signed of [false,true])assert.deepEqual(ids((await read(f,'featured',signed)).works),expected);
  f.likes(games[6],12);
  assert.deepEqual(ids((await read(f,'featured')).works),[6,0,1,2,3].map(i=>games[i].id));
  f.likes(games[1],20);
  assert.deepEqual(ids((await read(f,'featured')).works),[6,0,1,2,3].map(i=>games[i].id));
  delete config.featured[2].pin;
  assert.equal((await publish(f,config,2)).status,200);
  assert.deepEqual(ids((await read(f,'featured')).works),[1,6,0,2,3].map(i=>games[i].id));
});

test('moving a scheduled choice preserves its pin and rule, duplicate pins and empty slots cannot be moved as new choices',()=>{
  const {game}=defaultHomepage(),works=game.map((_,i)=>({id:'work-'+i}));
  const scheduled={rule:'newest',pin:pin(works[2],{start:iso(now+4000),end:iso(now+8000)})};
  game[6]=scheduled;
  const moved=moveRecommendation(game,works,6,1);
  assert.equal(moved.newPin,false);
  assert.deepEqual(moved.slots[1],scheduled);
  assert.equal(moved.slots.filter(s=>s.pin).length,1);
  assert.match(moveRecommendation(game,works,2,0).error,/第 07 位/);
  assert.match(moveRecommendation(game,[],0,1).error,/暂无作品/);
  assert.deepEqual(game[6],scheduled);
});

test('default category order matches hot-v1; pins reserve later positions before automatic selection and stay scoped to home',async t=>{
  const f=setup(t),games=f.seed('game',18),sites=f.seed('website',10);
  f.views(games[17],20);f.views(games[16],19);f.views(games[8],100,true);f.views(sites[8],60);
  f.likes(games[17],20);f.likes(games[14],10);f.likes(games[13],8);f.likes(sites[9],12);
  const original=await f.api('/api/discover?category=game&sort=recommended&limit=8');
  assert.deepEqual(ids((await read(f,'game')).works),ids(original.works));
  assert.deepEqual(ids((await read(f,'featured')).works).slice(0,3),[games[17].id,games[14].id,games[13].id]);
  assert.deepEqual((await read(f,'featured')).title,HOME_TITLE);
  const config=defaultHomepage();
  config.game[1].rule='likes';config.game[2].rule='newest';
  config.game[6].pin=pin(games[17]);config.game[7].pin=pin(games[12]);
  config.website[0].rule='newest';
  config.featured[0].pin=pin(games[12]);config.featured[1].rule='views';
  config.title={zh:'  周末精选  ',en:'  '};
  const preview=await send(f,'preview',{config});
  assert.equal(preview.status,200);
  assert.equal(f.count('ft_runtime_config_revisions'),0);
  assert.equal((await publish(f,config)).status,200);
  const game=await read(f,'game'),hero=await read(f,'featured'),site=await read(f,'website');
  assert.deepEqual(ids(game.works),[16,14,0,1,2,13,17,12].map(i=>games[i].id));
  assert.deepEqual(ids(game.works),ids(preview.shelves.game));
  assert.deepEqual(ids(game.works),ids((await read(f,'game',true)).works));
  assert.deepEqual(site.works,[]);assert.equal(preview.shelves.website,undefined);
  assert.deepEqual(ids(hero.works),ids(preview.shelves.featured));
  assert.equal(hero.works[0].id,games[12].id);assert.equal(hero.works[1].id,games[17].id);
  assert.deepEqual(hero.title,{zh:'周末精选',en:HOME_TITLE.en});
  assert.equal(hero.sort,'recommended');
  assert.deepEqual(ids((await f.api('/api/discover?category=game&sort=recommended&limit=8')).works),ids(original.works));
  assert.equal((await f.api('/api/public/discover?sort=likes')).works[0].id,games[17].id);
  assert.equal(f.count('ft_feed_impressions'),0);
});

test('preview and shared drafts never change live content; publication, replay and stale-editor protection cover the whole layout',async t=>{
  const f=setup(t),games=f.seed('game',10),config=defaultHomepage();
  config.title.zh='未经发布的标题';config.featured[0].pin=pin(games[9]);
  const key=randomUUID(),body={config,expectedRevision:0};
  const saved=await send(f,'draft',body,{key});
  assert.equal(saved.state.revision,1);assert.equal(saved.state.publishedRevision,0);
  assert.equal((await send(f,'draft',body,{key})).duplicate,true);
  assert.equal((await inspect(f)).draft.title.zh,config.title.zh);
  for(const signed of [true,false]){
    const result=await read(f,'featured',signed);
    assert(!JSON.stringify(result).includes(config.title.zh));
    assert(!JSON.stringify(result).includes(games[9].id));
  }
  assert.equal((await publish(f,config,0)).status,409);
  assert.equal((await publish(f,config,1,{key})).status,409);
  const publishKey=randomUUID(),live=await publish(f,config,1,{key:publishKey});
  assert.equal(live.state.draft,null);assert.equal(live.state.publishedRevision,2);
  const other=defaultHomepage();other.title.zh='下一期';
  const results=await Promise.all([send(f,'draft',{config:other,expectedRevision:2}),send(f,'draft',{config:other,expectedRevision:2})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const replay=await publish(f,config,1,{key:publishKey});
  assert.equal(replay.receipt.revision,2);assert.equal(replay.state.revision,3);assert.equal(replay.duplicate,true);
  assert.equal(f.count('ft_runtime_config_revisions'),3);
  const guest=await read(f,'featured');
  assert.equal(guest.works[0].id,games[9].id);assert.equal(guest.title.zh,config.title.zh);
  assert.doesNotMatch(JSON.stringify(guest),/下一期|actorId|authorId|likedByMe|pin|draft|reason|publishedRevision/);
  assert(!JSON.stringify(await f.api('/api/operations/config',{owner:REVIEWER})).includes('下一期'));
  assert.equal((await f.api('/api/operations/config/feed.homepage',{owner:REVIEWER})).status,404);
  const row=f.database.prepare('SELECT * FROM ft_runtime_config_revisions WHERE revision=2').get();
  assert.equal(row.actor_id,REVIEWER);assert.equal(row.reason,'本地测试');
  assert.equal(JSON.parse(row.previous_json).draft.title.zh,config.title.zh);
  assert.throws(()=>f.database.exec('DELETE FROM ft_runtime_config_revisions'),/IMMUTABLE/);
});

test('a scheduled pin uses inclusive start and exclusive end on new requests; simulation never changes the clock or rank data',async t=>{
  const f=setup(t),games=f.seed('game',10),config=defaultHomepage();
  const start=iso(now+1000),end=iso(now+2000);
  config.game[0]={rule:'likes',pin:pin(games[9],{start,end})};f.likes(games[8],5);
  assert.equal((await publish(f,config)).status,200);
  assert.equal((await send(f,'preview',{config,at:start})).shelves.game[0].id,games[9].id);
  assert.equal((await read(f,'game')).works[0].id,games[8].id);
  t.mock.timers.setTime(now+1000);
  assert.equal((await read(f,'game')).works[0].id,games[9].id);
  t.mock.timers.setTime(now+2000);
  assert.equal((await read(f,'game')).works[0].id,games[8].id);
  assert.equal(f.count('ft_runtime_config_revisions'),1);
});

test('operator exclusion, author hide, admin hide, archive and recategorization take precedence over pins and fill automatically',async t=>{
  const f=setup(t),games=f.seed('game',16),config=defaultHomepage();
  for(const a of ['featured','game'])for(let i=0;i<5;i++)config[a][i].pin=pin(games[i]);
  assert.equal((await publish(f,config)).status,200);
  const change=async(w,action,extra={})=>{
    const path='/api/operations/works/'+w.id,expected=(await f.api(path,{owner:REVIEWER})).work.revisions;
    const r=await f.api(path,{owner:REVIEWER,method:'POST',body:{action,expected,reason:'测试',...extra}});
    assert.equal(r.status,200);
  };
  await change(games[0],'recommend',{excluded:true,boost:0});
  await change(games[1],'hide');
  assert.equal((await f.discovery(games[2].id,'hide')).status,200);
  assert.equal((await f.api('/api/works/'+games[3].id+'/archive',{method:'POST',body:{action:'archive',expectedRevision:1}})).status,200);
  await change(games[4],'categorize',{category:'website'});
  for(const signed of [true,false]){
    const hero=await read(f,'featured',signed),row=await read(f,'game',signed);
    assert.equal(hero.works.length,5);assert.equal(row.works.length,8);
    assert.deepEqual(ids(row.works),ids(games.slice(5,13)));
    assert(!ids(hero.works).some(id=>ids(games.slice(0,4)).includes(id)));
    assert(!ids(hero.works).includes(games[4].id));
  }
  const list=await f.api('/api/operations/works?state=recommendable&category=game',{owner:REVIEWER});
  assert.deepEqual(new Set(ids(list.works)),new Set(ids(games.slice(5))));
  assert(ids((await f.api('/api/public/discover?sort=likes')).works).includes(games[0].id));
  config.title.en='Next';assert.equal((await publish(f,config,1)).status,200,'unrelated edits are not blocked by stale live pins');
  const invalid=defaultHomepage();invalid.featured[2].pin=pin(games[0]);
  assert.equal((await publish(f,invalid,2)).status,422);
});

test('authorization, CSRF, account check, strict layout, schedule and category checks prevent invalid changes',async t=>{
  const f=setup(t),[game]=f.seed('game',1),[site]=f.seed('website',1),config=defaultHomepage();
  assert.equal((await handleAPI(new Request('https://site.test'+base))).status,401);
  assert.equal((await f.api(base)).status,403);
  for(const action of ['preview','draft','publish'])
    assert.equal((await send(f,action,{config},{owner:OTHER})).status,403);
  assert.equal((await publish(f,config,0,{extraHeaders:{'X-Funtrack-CSRF':''}})).status,403);
  assert.equal((await publish(f,config,0,{extraHeaders:{'X-Funtrack-Expected-User':OTHER}})).status,409);
  for(const mutate of [
    c=>c.game.pop(),c=>c.featured.push({rule:'likes'}),c=>c.website[0].rule='random',
    c=>c.game[0].rule='constructor',c=>c.title.zh='x'.repeat(49),c=>c.title.en='a\nb',
    c=>c.game[0].pin=pin(site),c=>c.game[0].pin=pin({id:'missing-id'}),
    c=>c.game[0].pin=c.game[1].pin=pin(game),c=>c.game[0].pin=pin(game,{end:iso(now-1)}),
    c=>c.game[0].pin=pin(game,{start:iso(now+1),end:iso(now+1)}),
    c=>c.website[0].pin=pin(site,{start:'invalid'}),c=>c.extra='unsupported'
  ]){
    const bad=defaultHomepage();mutate(bad);
    assert.equal((await publish(f,bad)).status,422,JSON.stringify(bad));
  }
  for(const query of ['shelf=unknown','shelf=featured&at=tomorrow','shelf=game&category=website','shelf=game&cursor=bogus','shelf=game&limit=900','shelf=featured&draft=true'])
    assert.equal((await f.api('/api/public/discover?'+query)).status,422);
  assert.equal(f.count('ft_runtime_config_revisions'),0);
});

test('past and future previews apply only the pin clock; current works, eligibility, dates and metrics are never rewound or projected',async t=>{
  const day=86400000;
  const f=setup(t),games=f.seed('game',14),config=defaultHomepage();
  // Even the oldest work was created after the past preview time.
  const past=iso(now-day),future=iso(now+day);
  config.game[0].rule='views';config.game[1].rule='likes';config.game[2].rule='newest';
  config.game[3].pin=pin(games[9],{start:iso(now-2*day),end:iso(now-day/2)});
  config.game[4].pin=pin(games[10],{start:iso(now+day/2),end:iso(now+2*day)});
  f.views(games[5],10);f.views(games[6],8);f.likes(games[7],8);
  // Artificial rows later than the actual read time must not be included,
  // even when the simulated pin clock would be late enough to include them.
  f.database.prepare('UPDATE ft_works SET created_at=? WHERE id=?').run(iso(now+1000),games[13].id);
  f.views(games[11],20);f.likes(games[12],20);
  f.database.prepare('UPDATE ft_events SET received_at=? WHERE work_id=?').run(iso(now+1000),games[11].id);
  f.database.prepare('UPDATE ft_work_likes SET created_at=? WHERE work_id=?').run(iso(now+1000),games[12].id);
  const simulate=async at=>{
    const response=await send(f,'preview',{config,at});
    assert.equal(response.status,200);
    return ids(response.shelves.game);
  };
  const pastOrder=await simulate(past),futureOrder=await simulate(future);
  for(const order of [pastOrder,futureOrder]){
    assert.deepEqual(order.slice(0,3),[games[5].id,games[7].id,games[0].id]);
    assert(!order.includes(games[13].id));
  }
  assert.equal(pastOrder[3],games[9].id);assert(!pastOrder.includes(games[10].id));
  assert.equal(futureOrder[4],games[10].id);assert(!futureOrder.includes(games[9].id));
  // Updating current visibility and popularity changes even the same past preview.
  assert.equal((await f.discovery(games[5].id,'hide')).status,200);
  assert.equal((await f.discovery(games[9].id,'hide')).status,200);
  f.likes(games[8],9);
  const again=await simulate(past);
  assert.deepEqual(again.slice(0,3),[games[6].id,games[8].id,games[0].id]);
  assert(!again.includes(games[5].id));assert(!again.includes(games[9].id));
  assert.equal(f.count('ft_runtime_config_revisions'),0);
});

test('a dormant website draft never replaces its published layout or a published game',async t=>{
  const f=setup(t),[game]=f.seed('game',1),[site]=f.seed('website',1);
  const published=defaultHomepage(),draft=defaultHomepage();
  published.website[0].pin=pin(site,{start:null,end:null});
  draft.website[4].rule='newest';
  f.database.prepare("INSERT INTO ft_runtime_config(key,revision,value_json,updated_at,updated_by) VALUES('feed.homepage',1,?,?,'operator')")
    .run(JSON.stringify({published,draft,publishedRevision:1}),iso(now));
  const next=defaultHomepage();next.game[0].pin=pin(game);
  assert.equal((await send(f,'draft',{config:next,expectedRevision:1})).status,200);
  assert.deepEqual((await inspect(f)).draft.website,draft.website);
  assert.equal((await publish(f,next,2)).status,200);
  const after=await inspect(f);
  assert.deepEqual(after.published.website,published.website);
  assert.deepEqual(after.websiteDraft,draft.website);
  next.featured[0].pin=pin(site);
  assert.equal((await publish(f,next,3)).status,422);
});
