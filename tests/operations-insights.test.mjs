import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {fixture,REVIEWER,OWNER,OTHER} from './helpers/router-fixture.mjs';
import {reachMarkup} from '../public/operations-reach.js';
import {attributionOf} from '../public/reach-contract.js';
import {visitFunnel} from '../public/site-reach.js';
import {reportWindow} from '../lib/funtrack/site-reach.mjs';

const bindings={FUNTRACK_SITE_REACH:'1',FUNTRACK_ADMIN_IDS:REVIEWER};
const admin={owner:REVIEWER};
const endpoint='/api/operations/insights',reach='/api/operations/reach';
const sample=()=>({visit:randomUUID(),device:'mobile',channel:'social',entry:'feed',surface:'recommend',
  source:'xhs',attribution:'tag',site:'cn',audience:'guest',stage:1,direct:0,second:0,ttfb:'fast'});
const send=(f,data)=>f.api('/api/public/reach',{method:'POST',body:data});

test('UTC windows include the seven complete preceding days, reject unbounded or duplicated parameters',()=>{
  const at=Date.parse('2027-01-02T18:00Z');
  assert.deepEqual(reportWindow(new URLSearchParams('offset=1'),at),
    {from:'2026-12-26',through:'2027-01-01',partial:false,utc:true});
  for(const query of ['days=1&days=1','offset=2','days=1&offset=8','days=1&offset=-1','days=1&site=cn','days='])
    assert.throws(()=>reportWindow(new URLSearchParams(query),at));
});
test('sources only carry approved enumerations and QA is explicit',()=>{
  const get=(tag,ref='')=>attributionOf(new URL('https://trymecard.cn/?utm_source='+tag+'#/work/private?agent=secret'),ref);
  assert.deepEqual(get('RedNote'),{channel:'social',source:'xhs',attribution:'tag'});
  assert.equal(get('wechat').source,'wechat');assert.equal(get('','https://mp.weixin.qq.com/private').source,'wechat');
  assert.equal(get('','https://wx.qq.com.evil.cn/').source,'other');
  assert.equal(get('','https://www.xiaohongshu.com/secret').source,'xhs');
  assert.equal(get('qa').source,'qa');assert.equal(get('','https://trymecard.cn/').source,'internal');
  assert.equal(get('email@example.net','https://mp.weixin.qq.com').source,'other');
  assert.equal(get('creator','https://www.baidu.com').source,'creator');
});
test('direct landing follows only the original work and never sends IDs, raw timing, events or tokens',()=>{
  const sent=[],v=visitFunnel({entry:'work'},x=>sent.push(x),'secret-a');
  const a={work:{id:'secret-a'},queue:{startedAt:performance.now()-5600,guest:false,token:'secret'}};
  const b={work:{id:'secret-b'}};
  v.detail(a.work.id);v.detail(b.work.id);v.ready(b);v.input(b);v.engage(b);
  assert.equal(sent.at(-1).landing,1);
  v.detail(a.work.id);v.ready(a);v.input(a);v.engage(a);
  assert.equal(sent.at(-1).landing,4);assert.equal(sent.at(-1).stage,0);
  assert.equal(sent.at(-1).second,1);assert.equal(sent.at(-1).audience,'member');
  assert(!JSON.stringify(sent).includes('secret'));
});
test('old data stays unknown and stale writes cannot reset channel, audience, location or direct progress',async t=>{
  const f=fixture(t,{bindings,through:46});
  f.database.exec("INSERT INTO ft_site_reach VALUES(date('now'),'legacy','social','desktop','work','none',0,2,0)");
  assert.equal((await f.api(reach,admin)).state,'unavailable');
  assert.equal((await send(f,sample())).status,503);
  f.migrate();
  const s=sample();assert((await send(f,s)).advanced);
  assert((await send(f,{...s,site:'com',audience:'member',source:'wechat',stage:5,direct:3,latency:'medium'})).advanced);
  assert.equal((await send(f,s)).advanced,false);
  const direct={...sample(),site:'com',entry:'work',landing:1,surface:'none',stage:0};
  assert((await send(f,direct)).advanced);
  assert((await send(f,{...direct,landing:4,direct:3,latency:'fast'})).advanced);
  assert.equal((await send(f,direct)).advanced,false);
  assert((await send(f,{...sample(),source:'qa',channel:'qa'})).advanced);
  const report=await f.api(reach,admin);
  assert.equal(report.qa,1);assert.equal(report.totals.visits,3);
  assert.equal(report.totals.workEntries,1);assert.equal(report.totals.workEngaged,1);
  assert.equal(report.totals.started,1);assert.equal(report.totals.allStarts,3);
  assert.equal(report.sites.find(x=>x.site==='unknown').visits,1);
  assert.equal(report.sites.find(x=>x.site==='cn').visits,1);
  assert.equal(report.audiences.find(x=>x.audience==='guest').visits,2);
  assert.equal(report.sources.find(x=>x.source==='xhs').visits,2);
  assert.equal(report.surfaces[0].surface,'recommend');
  assert(!JSON.stringify(report).includes(s.visit));
  assert.match(reachMarkup(report),/小红书/);assert.match(reachMarkup(report,'play'),/作品直达/);
  // Simulate a rollback. The previous collector still inserts with its original columns.
  f.database.exec("INSERT INTO ft_site_reach(day,visit,channel,device,entry,surface,stage,direct,second) VALUES(date('now'),'older','social','desktop','feed','none',0,0,0)");
});
test('additional telemetry is optional, correlated and strictly bounded',async t=>{
  const f=fixture(t,{bindings});
  for(const props of [{site:'private'},{audience:'alice'},{source:'google'},{attribution:'none'},{latency:'slow'},
    {ttfb:204},{landing:1},{entry:'work',landing:3},{entry:'work',landing:5},{url:'private'},{source:'creator'},{audience:null}])
    assert.equal((await send(f,{...sample(),...props})).status,422);
  assert.equal(f.count('ft_site_reach'),0);
});
test('administrator aggregates count indexed business events separately, with typed stock and upload limits',async t=>{
  const f=fixture(t,{bindings:{...bindings,FUNTRACK_SITE_REACH:'0'}});
  assert.equal((await f.api(endpoint)).status,403);assert.equal((await f.api(endpoint+'?days=90',admin)).status,422);
  const {id,versionId}=f.seed({at:new Date().toISOString()});
  f.seed({source:'url',url:'https://site.test',owner:OTHER});f.seed({category:'website'});
  f.database.exec("UPDATE ft_works SET devices='both',gameplay='puzzle' WHERE source='url'");
  for(const [actor,type] of [[OWNER,'work_view'],[OTHER,'play_start'],['guest:'+randomUUID(),'game_complete']])
    f.database.prepare('INSERT INTO ft_events(id,client_event_id,actor_id,work_id,version_id,event_type,received_at) VALUES(?,?,?,?,?,?,?)')
      .run(randomUUID(),randomUUID(),actor,id,versionId,type,new Date().toISOString());
  f.database.exec("INSERT INTO ft_upload_guard_reservations(id,owner_id,bytes,day,state,expires_at,policy_json,created_at) VALUES('test','test-owner',20,date('now'),'active','2000-01-01','{}',date('now'))");
  const report=await f.api(endpoint,admin);
  assert.equal(report.catalog.published,1);assert.equal(report.catalog.games,2);assert.equal(report.catalog.authors,2);
  assert.equal(report.catalog.mobile,1);assert.equal(report.catalog.desktop,1);assert.equal(report.catalog.unknown,1);
  assert.equal(report.catalog.missingGameplay,1);assert.equal(report.catalog.missingCover,2);
  assert.equal(report.reservations.expired,1);assert.equal(report.system.inventoryReady,0);
  assert.equal(report.ledger.rows.find(x=>x.audience==='guest').completions,1);
  assert.equal(report.ledger.rows.find(x=>x.audience==='member').starts,1);
  assert.equal(report.ledger.rows.find(x=>x.audience==='author').views,1);
  for(const secret of [id,versionId,OWNER,OTHER,'guest:','test-owner'])assert(!JSON.stringify(report).includes(secret));
  assert.match(reachMarkup({state:'disabled'},'supply',report),/上传配额/);
  f.database.exec('DROP TABLE ft_guest_budget');
  const degraded=await f.api(endpoint,admin);assert.equal(degraded.system.state,'unavailable');
  assert.equal(degraded.catalog.visible,2);assert.equal(degraded.ledger.state,'ok');
});

test('capacity denies new advances with 429 and acknowledges replays without extra budget',async t=>{
  const f=fixture(t,{bindings:{...bindings,FUNTRACK_REACH_PER_MINUTE:'1'}});
  const first=sample();assert((await send(f,first)).advanced);
  const replay=await send(f,first);assert.equal(replay.status,200);assert.equal(replay.advanced,false);
  const limited=await send(f,{...first,direct:2,stage:4,latency:'medium'});
  assert.equal(limited.status,429);assert.equal(limited.limited,true);
  assert.equal((await send(f,sample())).status,429);
  const r=await f.api(reach,admin);assert.equal(r.totals.visits,1);assert.equal(r.totals.started,0);
});
