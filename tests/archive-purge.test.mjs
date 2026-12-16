import {COVER_RESERVATIONS,VIDEO_RESERVATIONS} from '../lib/funtrack/media-budget.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,OTHER,OWNER} from './helpers/router-fixture.mjs';
const post=body=>({method:'POST',body});
const archive=(f,w,action='archive')=>f.api('/api/works/'+w.id+'/archive',post({action,expectedRevision:w.revision}));
test('purge requires ownership, archive, unchanged impact and atomic completion',async t=>{
 const f=fixture(t),{work:w}=await f.publish({cover:true}),{work:b}=await f.publish({bytes:'<!doctype html><html>another</html>'});
 const path='/api/works/'+w.id+'/purge';
 assert.equal((await f.api(path)).status,409);
 const {card}=await f.api('/api/cards',post({name:'Test',template:'city',workIds:[w.id,b.id]}));
 const draft=await f.api('/api/card-drafts',post({action:'save',id:'test-draft',revision:0,draft:{ids:[w.id,b.id],signature:'keep'}}));
 assert.equal(draft.status,200);
 const {work:archived}=await archive(f,w);
 assert.equal((await f.api(path,{owner:OTHER})).status,404);
 const impact=await f.api(path);
 assert.deepEqual([impact.cards,impact.drafts],[1,1]);
 const body={...impact,action:'purge'};
 assert.equal((await f.api(path,post({...body,cards:0}))).status,409);
 f.faults.beforeCommit=true;
 assert.equal((await f.api(path,post(body))).status,500);
 assert.equal(f.count('ft_works'),2);
 assert.equal((await f.api(path,post(body))).status,200);
 assert.equal(f.count('ft_works'),1);
 assert.equal(f.count('ft_work_versions'),1);
 assert.equal((await f.get(w.id)).status,404);
 assert.deepEqual((await f.api('/api/cards/'+card.id)).card.works.map(x=>x.id),[b.id]);
 const [saved]=(await f.api('/api/card-drafts')).drafts;
 assert.deepEqual(saved.draft.ids,[b.id]);assert.equal(saved.draft.signature,'keep');
 assert.equal(f.objects.size,1);
 assert.equal((await f.publish({cover:true})).status,201);
 assert.deepEqual(f.database.prepare('pragma foreign_key_check').all(),[]);
});
test('restore cancels a pending purge',async t=>{
 const f=fixture(t),{work:w}=await f.publish(),{work:hidden}=await archive(f,w);
 const path='/api/works/'+w.id+'/purge',body={...await f.api(path),action:'purge'};
 await archive(f,hidden,'restore');
 assert.equal((await f.api(path,post(body))).status,409);
 assert.equal(f.count('ft_works'),1);
});

test('last work disappears from an accessible card; retries and shared files are safe',async t=>{
 const f=fixture(t),{work:w}=await f.publish({cover:true});
 const {card}=await f.api('/api/cards',post({name:'Test',template:'city',workIds:[w.id]}));
 const {work:b}=await f.publish({bytes:'<!doctype html><html>shared</html>'});
 const {cover_key}=f.database.prepare('SELECT cover_key FROM ft_work_versions WHERE work_id=?').get(w.id);
 f.database.prepare('UPDATE ft_work_versions SET cover_key=? WHERE work_id=?').run(cover_key,b.id);
 await archive(f,w);
 const path='/api/works/'+w.id+'/purge',body={...await f.api(path),action:'purge'};
 const remove=f.bucket.delete;f.bucket.delete=async()=>{throw Error('offline');};
 assert.equal((await f.api(path,post(body))).status,200);
 assert.equal(f.count('ft_purge_objects'),1);
 f.bucket.delete=remove;
 await f.api('/api/works?mine=1&state=archived');
 assert.equal(f.count('ft_purge_objects'),0);
 assert(f.objects.has(cover_key));
 const kept=(await f.api('/api/cards/'+card.id)).card;
 assert.deepEqual(kept.works,[]);assert.deepEqual(kept.workIds,[]);
 assert.equal((await f.api(path,post(body))).status,404);
});
test('purge removes multiple versions, likes, feedback and events only after confirmation',async t=>{
 const f=fixture(t),{work}=await f.publish({cover:true});
 const send=(path,body)=>f.api(path,{...post(body),owner:OTHER});
 const ref={workId:work.id,versionId:work.versionId};
 assert.equal((await send('/api/events',{...ref,eventId:crypto.randomUUID(),type:'work_view'})).status,200);
 assert.equal((await send('/api/feedback',{...ref,eventId:crypto.randomUUID(),type:'建议',text:'Review'})).status,201);
 assert.equal((await send('/api/works/'+work.id+'/like',{liked:true})).status,200);
 await f.version(work.id);
 assert.equal(f.count('ft_work_versions'),2);
 await archive(f,(await f.get(work.id)).work);
 const path='/api/works/'+work.id+'/purge',body={...await f.api(path),action:'purge'};
 assert.equal((await send(path,body)).status,404);
 assert.equal(f.count('ft_work_likes'),1);
 assert.equal((await f.api(path,post(body))).status,200);
 for(const table of ['ft_works','ft_work_versions','ft_work_metadata','ft_feedback','ft_work_likes','ft_events','ft_notifications'])
   assert.equal(f.count(table),0,table);
 assert.equal(f.objects.size,0);
});

test('purging jobs preserves global daily and monthly browser charges exactly once',async t=>{
 const f=fixture(t),{work}=await f.publish({cover:true});
 const db=f.database;
 for(const name of ['auto_cover','cover_review','video_preview']){
   const extra=name==='cover_review'?',base_revision':name==='video_preview'?',content_hash':'';
   const value=name==='cover_review'?',1':name==='video_preview'?",'hash'":'';
   const job=crypto.randomUUID();
   db.prepare(`INSERT INTO ft_${name}_jobs(id,work_id,version_id,owner_id,status,created_at,updated_at${extra}) VALUES(?,?,?,?,'queued','2026-12-11','2026-12-11'${value})`).run(job,work.id,work.versionId,OWNER);
   for(const day of ['10','11','11'])db.prepare(`INSERT INTO ft_${name}_attempts(id,job_id,reserved_seconds,created_at) VALUES(?,?,90,?)`).run(crypto.randomUUID(),job,`2026-12-${day}T12:00:00Z`);
 }
 const totals=()=>[COVER_RESERVATIONS,VIDEO_RESERVATIONS].map(view=>db.prepare(`SELECT sum(reserved_seconds) monthly,sum(CASE WHEN created_at>='2026-12-11' THEN reserved_seconds ELSE 0 END) daily FROM ${view} WHERE created_at>='2026-12'`).get());
 const before=totals();
 assert.equal(before[1].monthly,270);
 await archive(f,work);
 const path='/api/works/'+work.id+'/purge',body={...await f.api(path),action:'purge'};
 f.faults.beforeCommit=true;
 assert.equal((await f.api(path,post(body))).status,500);
 assert.equal(f.count('ft_purged_media_usage'),0);
 assert.equal((await f.api(path,post(body))).status,200);
 assert.deepEqual(totals(),before);
 assert.equal(f.count('ft_purged_media_usage'),4);
 assert.equal(f.count('ft_video_preview_attempts'),0);
});
