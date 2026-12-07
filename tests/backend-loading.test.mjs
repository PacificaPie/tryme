import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {fixture,OWNER,OTHER,handleAPI} from './helpers/router-fixture.mjs';
import {cardIdentity} from '../lib/funtrack/card-identity.mjs';

function intercept(db,match,method,run){
  const prepare=db.prepare.bind(db);
  db.prepare=query=>{
    const statement=prepare(query);
    if(match(query)){
      const execute=statement[method].bind(statement);
      statement[method]=()=>run(execute,statement);
    }
    return statement;
  };
}
function gate(){let release,enter;return {wait:new Promise(resolve=>{release=resolve;}),entered:new Promise(resolve=>{enter=resolve;}),release:()=>release(),enter:()=>enter()};}

test('work-view index preserves author, timestamp and rowid bounds and avoids other event types',async t=>{
  const f=fixture(t,{through:32}),w=f.seed(),at='2026-02-01T00:00:00.000Z';
  const insert=f.database.prepare('INSERT INTO ft_events(id,client_event_id,actor_id,work_id,version_id,event_type,received_at) VALUES(?,?,?,?,?,?,?)');
  [['outside',OTHER,'work_view',at],['self',OWNER,'work_view',at],['play',OTHER,'play_start',at],['future',OTHER,'work_view','2026-03-01T00:00:00.000Z']].forEach(([id,actor,type,time])=>insert.run(id,id,actor,w.id,w.versionId,type,time));
  const watermark=f.database.prepare('SELECT MAX(rowid) n FROM ft_events').get().n;
  insert.run('late','late',OTHER,w.id,w.versionId,'work_view',at);
  const query=`SELECT COUNT(*) n FROM ft_events e WHERE e.work_id=? AND e.event_type='work_view' AND e.actor_id<>? AND e.received_at<=? AND e.rowid<=?`;
  const values=[w.id,OWNER,at,watermark],before=f.database.prepare(query).get(...values);
  const events=f.database.prepare('SELECT * FROM ft_events ORDER BY rowid').all();
  f.database.exec(readFileSync(new URL('../drizzle/0033_work_view_index.sql',import.meta.url),'utf8'));
  assert.equal(before.n,1);assert.deepEqual(f.database.prepare(query).get(...values),before);
  assert.deepEqual(f.database.prepare('SELECT * FROM ft_events ORDER BY rowid').all(),events);
  const plan=f.database.prepare('EXPLAIN QUERY PLAN '+query).all(...values).map(row=>row.detail).join('\n');
  assert.match(plan,/USING COVERING INDEX ft_events_view_work_received/);
  const all=await f.api('/api/discover?sort=recommended');assert.equal(all.status,200);assert.equal(all.works[0].viewsCount,3);
});

test('work details read the live profile once and keep viewer bookmarks isolated',async t=>{
  const f=fixture(t),w=f.seed();
  f.database.prepare('INSERT INTO ft_profiles(id,name,avatar_url) VALUES(?,?,?)').run(OWNER,'Current name','/api/public/avatars/avatar_123');
  f.database.prepare('INSERT INTO ft_work_favorites VALUES(?,?,?)').run(w.id,OTHER,'2026-01-01T00:00:00.000Z');
  let profiles=0;intercept(f.db,q=>q.includes('FROM ft_profiles'),'all',async execute=>{profiles++;return execute();});
  intercept(f.db,q=>q.includes('FROM ft_profiles'),'first',async execute=>{profiles++;return execute();});
  const a=await f.get(w.id);assert.equal(a.status,200);assert.equal(profiles,1);assert.equal(a.work.authorName,'Current name');assert.equal(a.work.favoritedByMe,false);
  f.database.prepare('UPDATE ft_profiles SET name=?,avatar_url=? WHERE id=?').run('Renamed','',OWNER);
  const b=await f.api('/api/works/'+w.id,{owner:OTHER});assert.equal(b.work.authorName,'Renamed');assert.equal(b.work.authorAvatarUrl,'');assert.equal(b.work.favoritedByMe,true);
  const guest=await handleAPI(new Request('https://site.test/api/public/discover'));
  assert.equal(guest.headers.get('Cache-Control'),'no-store');const publicWork=(await guest.json()).works[0];
  for(const field of ['authorId','versionId','likedByMe','favoritedByMe'])assert(!Object.hasOwn(publicWork,field),field);
  assert.equal(publicWork.authorName,'Renamed');
});

test('Feed preview metadata starts while counts are outstanding; a preview failure keeps the works',async t=>{
  const f=fixture(t);f.seed();const counts=gate();let preview=false;
  intercept(f.db,q=>q.includes('FROM ft_work_likes'),'all',async execute=>{counts.enter();await counts.wait;return execute();});
  intercept(f.db,q=>q.includes('FROM ft_video_preview_jobs'),'all',async()=>{preview=true;throw Error('preview unavailable');});
  const pending=f.api('/api/discover');
  try{await counts.entered;await setImmediate();assert.equal(preview,true,'The optional preview must not wait for counts');}
  finally{counts.release();}
  const result=await pending;assert.equal(result.status,200);assert.equal(result.works.length,1);assert.equal(result.works[0].likesCount,0);assert(!result.works[0].preview);
});

test('opened card stats start with its profile; content-only reads never query stats',async t=>{
  const f=fixture(t);f.seed();const profile=gate();let stats=0;
  intercept(f.db,q=>q.includes('FROM ft_profiles'),'first',async execute=>{profile.enter();await profile.wait;return execute();});
  intercept(f.db,q=>q.includes('FROM ft_creator_stats'),'first',async execute=>{stats++;return execute();});
  const snapshot={authorId:OWNER,name:'Legacy',works:[]},pending=cardIdentity(f.db,snapshot);
  try{await profile.entered;await setImmediate();assert.equal(stats,1,'Stats are independent of the profile');}
  finally{profile.release();}
  const card=await pending;assert.equal(card.stats.works,1);
  await cardIdentity(f.db,snapshot,OWNER,{stats:false});assert.equal(stats,1);
});

test('live statistics errors still fail the read instead of serving misleading zero counts',async t=>{
  const f=fixture(t);f.seed();
  intercept(f.db,q=>q.includes('FROM ft_work_likes'),'all',async()=>{throw Error('database unavailable');});
  const response=await f.api('/api/discover');assert.equal(response.status,500);assert.equal(response.error.code,'INTERNAL_ERROR');
});
