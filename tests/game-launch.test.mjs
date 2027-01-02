import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import {fixture,html,OTHER,REVIEWER} from './helpers/router-fixture.mjs';
import {suggestGameplay,gameplayLabels} from '../public/gameplay.js';
import {tagsFor} from '../public/pc-gallery.js';
import {gameScript} from '../public/game-document.js';
import {channelOf,redirectSource} from '../public/reach-contract.js';
import {visitFunnel} from '../public/site-reach.js';
import {expireReach,reachReport} from '../lib/funtrack/site-reach.mjs';
import {reachMarkup} from '../public/operations-reach.js';
import {guideHTML} from '../lib/funtrack/publish-guide.mjs';

test('gameplay is optional, validated, request-bound and guarded by owner + discovery revision',async t=>{
  const f=fixture(t),key=randomUUID(),publish=gameplay=>f.publish({key,extra:{gameplay,devices:'both'}});
  const {work}=await publish('puzzle');
  assert.equal(work.gameplay,'puzzle');
  assert.equal((await publish('puzzle')).status,200);
  assert.equal((await publish('action')).error.code,'IDEMPOTENCY_CONFLICT');
  assert.equal((await publish('bogus')).error.code,'INVALID_GAMEPLAY');
  assert.equal((await f.publish({category:'website',extra:{gameplay:'action'}})).status,422);
  assert.equal((await f.api('/api/public/discover')).works[0].gameplay,'puzzle');
  const edit=(gameplay,owner,rev=1)=>f.api('/api/works/'+work.id+'/discovery',{owner,method:'PATCH',body:{
    action:'categorize',category:'game',expectedRevision:rev,gameplay}});
  assert.equal((await edit('story',OTHER)).status,403);
  assert.equal((await edit(['story'])).status,422);
  assert.equal((await edit('story')).work.gameplay,'story');
  assert.equal((await edit('action')).status,409);
  assert.equal((await f.discovery(work.id,'categorize',{category:'game',devices:'mobile'})).work.gameplay,'story');
  assert.equal((await edit('',undefined,3)).work.gameplay,undefined);
  assert.equal((await edit('party',undefined,4)).work.devices,'mobile');
  assert.equal((await f.discovery(work.id,'categorize',{category:'website'})).status,422);
  assert.equal(f.readWork(work.id).gameplay,'party');
  f.database.prepare("UPDATE ft_work_discovery SET category='website' WHERE work_id=?").run(work.id);
  assert.equal(f.readWork(work.id).gameplay,null);
  assert.throws(()=>f.database.prepare("UPDATE ft_works SET gameplay='foo'").run(),/CHECK/);
});

test('old games stay nullable, website and unknown remain shareable and editable outside discovery',async t=>{
  const f=fixture(t,{through:44,bindings:{FUNTRACK_GUEST_PLAY_ENABLED:'1'}});
  const site=f.seed({category:'website'}),other=f.seed({category:'other'}),game=f.seed();
  const count=()=>f.database.prepare(readFileSync('scripts/game-inventory.sql','utf8')).get();
  const before=count();assert.equal(before.unclassified,1);assert.equal(before.websites,1);assert.equal(before.desktop_pool,1);
  f.migrate();assert.deepEqual(count(),before);assert.equal(f.readWork(game.id).gameplay,null);
  const mobile=await f.publish({source:'url',url:'https://example.com/play',extra:{devices:'both',gameplay:'action'}});
  assert.equal(mobile.work.gameplay,'action');assert.equal(count().mobile_pool,1);
  for(const path of ['/api/public/discover?q=Legacy','/api/discover?type=all','/api/discover?type=cards','/api/works']){
    const page=await f.api(path);assert.equal(page.status,200);
    assert(page.works.length>0&&page.works.every(w=>w.category==='game'));
  }
  for(const w of [site,other]){
    const r=await f.api('/api/public/works/'+w.id);assert.equal(r.status,200);
    assert.equal((await f.version(w.id,{bytes:html(w.id)})).status,201);
    assert.equal((await f.get(w.id)).work.category,w===site?'website':'other');
  }
  assert.equal((await f.api('/api/works?mine=1')).works.length,4);
  const card=await f.api('/api/cards',{method:'POST',body:{template:'fold',name:'Creator',workIds:[site.id,other.id]}});
  assert.equal(card.status,201);
  assert.equal((await f.api('/api/public/cards/'+card.card.id)).card.works.length,2);
  assert.equal((await f.api('/api/public/discover?category=other')).total,0);
  assert.deepEqual((await f.api('/api/discover?shelf=website')).works,[]);
});

test('the PC genre and AI use the same keys, manual blank wins, source invalidation clears only guesses',()=>{
  const d={category:'game'};
  assert(suggestGameplay(d,'action'));assert.equal(d.gameplay,'action');
  suggestGameplay(d,null);assert.equal(d.gameplay,'');
  assert(!suggestGameplay(d,'toString'));
  for(const key of Object.keys(gameplayLabels)){
    assert(suggestGameplay(d,key));
    assert.deepEqual(tagsFor({...d,name:'puzzle shooter'}),[Object.keys(gameplayLabels).indexOf(key)+1]);
  }
  d.gameplayManual=true;d.gameplay='';
  assert(!suggestGameplay(d,'party'));assert.equal(d.gameplay,'');
  assert(!suggestGameplay({category:'website'},'action'));
  const manual={category:'game',gameplay:'puzzle'};
  suggestGameplay(manual,'action');assert.equal(manual.gameplay,'puzzle');
});

test('the SDK requires visible, trusted, non-repeated, spaced inputs, never a timer alone',()=>{
  const listeners={},events=[];let time=0;
  const document={readyState:'complete',addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn)};
  vm.runInNewContext(gameScript('https://site.test','null'),{URLSearchParams,location:{hash:'#bridge=b&reach=1'},document,window:{},
    performance:{now:()=>time},parent:{postMessage:m=>events.push(m.type)}});
  const input=(at,overrides={})=>{time=at;listeners.keydown[0]({isTrusted:true,...overrides});};
  input(0,{isTrusted:false});input(1000);input(1001);input(6700,{repeat:true});
  assert.deepEqual(events,['ready','input']);
  document.hidden=true;listeners.visibilitychange.forEach(fn=>fn());input(7000);document.hidden=false;
  input(8000);input(23000);input(23100);input(28000);assert.equal(events.length,2);
  input(28500);input(35000);assert.deepEqual(events,['ready','input','engaged']);
});

test('UTM has priority, host matching is bounded, arbitrary URLs, search terms and names never become labels',()=>{
  const classify=(source,ref='')=>channelOf(new URL('https://site.test/'+(source?'?utm_source='+encodeURIComponent(source):'')+'#/work/private?q=secret'),ref);
  for(const tag of ['chatgpt.com','gemini.google.com','chatgpt','DeepSeek','doubao','kimi'])assert.equal(classify(tag),'ai');
  for(const tag of ['xhs','weixin','wechat','douyin','bilibili','zhihu','weibo','qq'])assert.equal(classify(tag),'social');
  assert.equal(classify('','https://gemini.google.com/app/question'),'ai');
  assert.equal(classify('','https://www.google.com/search?q=secret'),'search');
  assert.equal(classify('','https://chatgpt.com.evil.example/'),'other');
  assert.equal(classify('creator','https://www.google.com'),'creator');
  assert.equal(classify('','https://site.test/w'),'internal');
  for(const tag of ['a@example.net','__proto__','https://foo.test/private'])assert.equal(classify(tag),'other');
  assert.equal(classify(''),'direct');
  assert.equal(redirectSource('ChatGPT.com'),'chatgpt.com');
  assert.equal(redirectSource('private@domain.test'),'other');
  assert.equal(redirectSource(['xhs','weibo']),'');
});

test('ordered visit matching does not mix different games or sessions, replays do not count as a second game',()=>{
  const sent=[],v=visitFunnel({},event=>sent.push(event));
  const a={work:{id:'secret-A'}},b={work:{id:'secret-B'}};
  v.see(a.work.id,'grid');v.detail(b.work.id);v.ready(b);v.input(b);v.engage(b);v.input(b);
  assert.equal(sent.at(-1).stage,1);assert.equal(sent.at(-1).direct,3);assert.equal(sent.at(-1).second,0);
  v.detail(a.work.id);v.ready(a);v.input(b);v.engage(a);assert.equal(sent.at(-1).stage,3);
  v.input(a);v.engage(a);assert.equal(sent.at(-1).stage,5);assert.equal(sent.at(-1).second,1);
  assert(!JSON.stringify(sent).includes('secret'));
});

const endpoint='/api/public/reach',admin='/api/operations/reach';
const options={FUNTRACK_ADMIN_IDS:REVIEWER,FUNTRACK_SITE_REACH:'1'};
const body=()=>({visit:randomUUID(),device:'mobile',entry:'feed',channel:'social',surface:'featured',stage:1,direct:0,second:0});
test('production rejects over-budget reach or missing/broken limiter before D1',async t=>{
  for(const [REACH_LIMIT,status] of [[undefined,503],[{limit:()=>{throw Error('offline');}},503],[{limit:({key})=>({success:key!=='site-reach'})},429],[{limit:()=>({success:true})},200]]){
    const f=fixture(t,{bindings:{...options,APP_ORIGIN:'https://trymecard.com',REACH_LIMIT}});
    assert.equal((await f.api(endpoint,{method:'POST',body:body()})).status,status);
    assert.equal(f.database.prepare('SELECT count(*) n FROM ft_site_reach').get().n,status===200?1:0);
  }
});

test('off switch, DNT, origin, schema, payload and operations gates fail closed',async t=>{
  const disabled=fixture(t,{bindings:{FUNTRACK_ADMIN_IDS:REVIEWER}});
  assert.equal((await disabled.api(endpoint,{method:'POST',body:body()})).enabled,false);
  assert.equal((await disabled.api(admin,{owner:REVIEWER})).state,'disabled');
  const f=fixture(t,{bindings:options});
  assert.equal((await f.api(admin)).status,403);
  assert.equal((await f.api(admin+'?days=90',{owner:REVIEWER})).status,422);
  assert.equal((await f.api(admin,{owner:REVIEWER})).state,'empty');
  const post=(obj,extraHeaders)=>f.api(endpoint,{method:'POST',body:obj,extraHeaders});
  for(const h of [{DNT:'1'},{'Sec-GPC':'1'}])assert.equal((await post(body(),h)).enabled,false);
  assert.equal((await post(body(),{Origin:'https://wrong.test'})).status,403);
  for(const invalid of [{referrer:'private'},{visit:'email'},{channel:'someone'},{stage:5},{stage:42},{second:1},{device:'__proto__'}])
    assert.equal((await post({...body(),...invalid})).status,422);
  assert.equal((await post({text:'x'.repeat(600)})).status,413);
  assert.equal(f.count('ft_site_reach'),0);
  f.database.exec('DROP TABLE ft_site_reach');
  assert.equal((await f.api(admin,{owner:REVIEWER})).state,'unavailable');
  assert.equal((await post(body())).status,503);
});

test('one row per visit, monotone updates, channel preserved, bounded budget and cleanup',async t=>{
  const f=fixture(t,{bindings:{...options,FUNTRACK_REACH_PER_MINUTE:'2'}});
  const data=body(),post=body=>f.api(endpoint,{method:'POST',body});
  assert((await post(data)).advanced);
  assert.equal((await post(data)).advanced,false);
  assert((await post({...data,channel:'search',stage:5,direct:3,second:1})).advanced);
  assert.equal((await post(body())).advanced,false);
  assert.equal(f.count('ft_site_reach'),1);
  const report=await f.api(admin+'?days=1',{owner:REVIEWER});
  assert.equal(report.state,'ok');assert.equal(report.channels[0].channel,'social');
  assert.equal(report.totals.engaged,1);assert.equal(report.totals.second,1);
  assert(!JSON.stringify(report).includes(data.visit));
  assert.match(reachMarkup(report),/100.0%/);
  assert.equal(report.peak,2);assert.match(reachMarkup(report),/达到当前预算/);
  f.database.exec("UPDATE ft_reach_budget SET minute='old'");
  assert((await post({...body(),entry:'guide'})).advanced);
  const next=await f.api(admin,{owner:REVIEWER});
  assert.equal(next.peak,2);assert.equal(next.totals.guides,1);
  f.database.exec("UPDATE ft_reach_budget SET day=date('now','-8 days')");
  f.database.exec("UPDATE ft_site_reach SET day=date('now','-8 days')");
  assert.equal((await f.api(admin,{owner:REVIEWER})).state,'empty');
  await expireReach(f.db);assert.equal(f.count('ft_reach_budget'),0);assert.equal(f.count('ft_site_reach'),0);
  for(const state of ['disabled','unavailable','empty','overflow'])assert.doesNotMatch(reachMarkup({state}),/0.0%/);
});

test('the operations ceiling refuses partial totals, and a missing denominator is never zero percent',async t=>{
  const f=fixture(t,{bindings:options});
  await f.api(endpoint,{method:'POST',body:{...body(),stage:0,surface:'none'}});
  const read=()=>reachReport(new URLSearchParams(),{env:options,db:()=>f.db});
  assert.match(reachMarkup(await read()),/—/);
  f.database.exec("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<20000) INSERT INTO ft_site_reach(day,visit,channel,device,entry,surface,stage,direct,second) SELECT date('now'),i,'other','mobile','feed','none',0,0,0 FROM n");
  assert.equal((await read()).state,'overflow');
});

test('indexable guide is static and canonical, no user, draft, secret or game URLs in sitemap',()=>{
  const schema=JSON.parse(guideHTML.match(/application\/ld\+json">([^<]+)/)[1]);
  assert.equal(schema.url,'https://trymecard.com/publish-games');
  assert(guideHTML.includes('<h1>'+schema.name+'</h1>'));
  assert.doesNotMatch(guideHTML,/Bearer|agent\/upload|noindex|Idempotency|authToken/i);
  const sitemap=readFileSync('public/sitemap.xml','utf8');
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]*)/g)].map(m=>m[1]),[schema.url]);
  assert.match(readFileSync('public/robots.txt','utf8'),/Sitemap: https:\/\/trymecard.com\/sitemap.xml/);
});

test('anonymous sites and Clerk visitors can sign in even without a route, and a failed SDK keeps the publish link',()=>{
  const site=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
  const render=provider=>vm.runInNewContext(
    site.slice(site.indexOf('function pageError('),site.indexOf('function head('))+';pageError',
    {me:null,identity(){},getAuthConfig:()=>({provider}),signInState:action=>action,signinLink:label=>label,t:s=>s}
  );
  assert.equal(render('sites')({status:401}),'使用 ChatGPT 登录');
  const clerk=render('clerk');
  assert.equal(clerk({status:401}),'登录 / 注册');
  assert.equal(clerk({status:401},{path:'/studio/works'}),'登录 / 注册');
  assert.equal(clerk({status:503,code:'AUTH_LOAD_FAILED'},{path:'/publish'}),'登录 / 注册');
});
