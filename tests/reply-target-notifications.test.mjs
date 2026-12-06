import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,digest,handleAPI} from './helpers/router-fixture.mjs';

const post=(f,w,body,owner=OTHER,key=randomUUID())=>f.api('/api/works/'+w.id+'/comments',{method:'POST',body,owner,key});
const checked=(r,status=201)=>{assert.equal(r.status,status,JSON.stringify(r));return r.comment;};
const inbox=(f,owner)=>f.api('/api/notifications?filter=comment&expectedRecipientId='+owner,{owner});
const events=(f,id)=>f.database.prepare('SELECT recipient_id,kind FROM ft_notifications WHERE target_id=? ORDER BY recipient_id').all(id).map(r=>({...r}));
const sort=rows=>rows.sort((a,b)=>a.recipient_id.localeCompare(b.recipient_id));
function partitions(values=[0],size=4){
  if(values.length===size)return [values];
  return Array.from({length:Math.max(...values)+2},(_,n)=>partitions([...values,n],size)).flat();
}

test('all 15 role overlaps route to the target, root and owner once, excluding the sender',async t=>{
  // All set partitions of [work owner, root author, reply author, sender].
  const cases=partitions();assert.equal(cases.length,15);
  for(const roles of cases){
    const f=fixture(t),[owner,rootAuthor,targetAuthor,sender]=roles.map(i=>'role-'+i),w=(await f.publish({owner})).work;
    const root=checked(await post(f,w,{body:'Root'},rootAuthor));
    const target=checked(await post(f,w,{body:'B reply',parentId:root.id,replyToId:root.id},targetAuthor));
    const reply=checked(await post(f,w,{body:'Reply to B',parentId:root.id,replyToId:target.id,replyToAuthorId:'forged-recipient',authorId:'forged-actor'},sender));
    assert.equal(reply.replyToId,target.id);assert.equal(reply.replyToAuthorId,targetAuthor);assert.equal(reply.authorId,sender);
    const recipients=new Set([targetAuthor,rootAuthor,owner]);recipients.delete(sender);
    assert.deepEqual(events(f,reply.id),sort([...recipients].map(recipient_id=>({recipient_id,kind:[rootAuthor,targetAuthor].includes(recipient_id)?'reply':'comment'}))),JSON.stringify(roles));
    for(const recipient of recipients){
      const list=await inbox(f,recipient),item=list.items.find(n=>n.commentId===reply.id);
      assert(item?.available);assert.equal(item.workId,w.id);assert.equal(item.body,'Reply to B');assert.equal(item.actor.id,sender);
      // The link still points at the new reply in its original, flat thread.
      const context=await f.api('/api/comments/'+item.commentId+'/context',{owner:recipient});
      assert.equal(context.status,200);assert.equal(context.thread.id,root.id);
      assert.deepEqual(context.thread.replies.map(c=>[c.id,c.replyToId,c.replyToAuthorId]),[[reply.id,target.id,targetAuthor]]);
    }
    assert(!(await inbox(f,sender)).items.some(n=>n.commentId===reply.id));
  }
});

test('target must be a comment in the same work and root; private feedback and forged identities cannot route',async t=>{
  const f=fixture(t),w=(await f.publish()).work,otherWork=(await f.publish({bytes:'<!doctype html><body>Foreign work'})).work;
  const root=checked(await post(f,w,{body:'Root'})),second=checked(await post(f,w,{body:'Other root'}));
  const target=checked(await post(f,w,{body:'Target',parentId:root.id},REVIEWER));
  const otherThread=checked(await post(f,w,{body:'Wrong thread',parentId:second.id}));
  const foreign=checked(await post(f,otherWork,{body:'Foreign'}));
  const feedback=await f.api('/api/feedback',{method:'POST',owner:REVIEWER,body:{eventId:randomUUID(),workId:w.id,type:'建议',text:'Private feedback'}});
  assert.equal(feedback.status,201);
  const count=f.count('ft_comments'),notifications=f.count('ft_notifications');
  const cases=[
    [{body:'No root',replyToId:target.id},422],
    [{body:'Cross work',parentId:root.id,replyToId:foreign.id},422],
    [{body:'Cross thread',parentId:root.id,replyToId:otherThread.id},422],
    [{body:'Other root',parentId:root.id,replyToId:second.id},422],
    [{body:'Nested parent',parentId:target.id,replyToId:target.id},422],
    [{body:'Missing',parentId:root.id,replyToId:randomUUID()},404],
    [{body:'Private',parentId:root.id,replyToId:feedback.feedback.id},404],
    ...[false,{},42,'','x'.repeat(129)].map(replyToId=>[{body:'Malformed',parentId:root.id,replyToId},422]),
    [{body:'Stale account',parentId:root.id,replyToId:target.id,expectedAuthorId:OWNER},409],
  ];
  for(const [body,status] of cases)assert.equal((await post(f,w,body)).status,status,JSON.stringify(body));
  const anon=await handleAPI(new Request('https://site.test/api/works/'+w.id+'/comments',{method:'POST'}));assert.equal(anon.status,401);
  const csrf=await f.api('/api/works/'+w.id+'/comments',{method:'POST',owner:OTHER,body:{body:'Forged',parentId:root.id,replyToId:target.id},extraHeaders:{'X-Funtrack-CSRF':''}});assert.equal(csrf.status,403);
  assert.equal(f.count('ft_comments'),count);assert.equal(f.count('ft_notifications'),notifications);
  const plain=checked(await post(f,w,{body:'@A name does not route',parentId:root.id,replyToAuthorId:REVIEWER}));
  assert.equal(plain.replyToId,null);assert.equal(plain.replyToAuthorId,null);assert.deepEqual(events(f,plain.id),[{recipient_id:OWNER,kind:'comment'}]);
  assert.equal((await inbox(f,'forged-recipient')).items.length,0);
});

test('transaction rechecks a deleted target and rolls back the source and all notifications',async t=>{
  const f=fixture(t),w=(await f.publish()).work,root=checked(await post(f,w,{body:'Root'}));
  const target=checked(await post(f,w,{body:'Deleted B',parentId:root.id},REVIEWER)),body={body:'Race',parentId:root.id,replyToId:target.id};
  const batch=f.db.batch.bind(f.db);let intercepted=false;
  f.db.batch=async statements=>{
    if(!intercepted&&statements.some(s=>s.query.includes('INSERT INTO ft_comments'))){intercepted=true;f.database.prepare('DELETE FROM ft_comments WHERE id=?').run(target.id);}
    return batch(statements);
  };
  const notifications=f.count('ft_notifications'),result=await post(f,w,body);
  assert.equal(result.status,409);assert.equal(result.error.code,'COMMENT_TARGET_UNAVAILABLE');assert(intercepted);
  assert.equal(f.count('ft_comments'),1);assert.equal(f.count('ft_notifications'),notifications);
  assert.equal((await post(f,w,body)).status,404);
  const gone=(await inbox(f,OWNER)).items.find(n=>n.commentId===target.id||!n.available);
  assert(gone);assert.equal(gone.available,false);assert.equal(gone.body,null);
});

test('lost responses, concurrent retries and deletion after success retain receipts without rerouting',async t=>{
  const f=fixture(t),w=(await f.publish()).work,root=checked(await post(f,w,{body:'Root'}));
  const target=checked(await post(f,w,{body:'Target',parentId:root.id},REVIEWER));
  const key=randomUUID(),body={body:'Once',parentId:root.id,replyToId:target.id,versionId:w.versionId};
  f.faults.beforeCommit=true;assert.equal((await post(f,w,body,OWNER,key)).status,500);assert.equal(f.count('ft_comments'),2);
  f.faults.afterCommit=true;assert.equal((await post(f,w,body,OWNER,key)).status,500);
  const results=await Promise.all(Array.from({length:6},()=>post(f,w,body,OWNER,key)));
  results.forEach(r=>assert.equal(r.status,200));assert.equal(new Set(results.map(r=>r.comment.id)).size,1);
  const reply=results[0].comment;assert.equal(events(f,reply.id).length,2);
  const concurrentKey=randomUUID(),parallel=await Promise.all(Array.from({length:6},()=>post(f,w,{...body,body:'Parallel'},OWNER,concurrentKey)));
  assert.equal(parallel.filter(r=>r.status===201).length,1);assert(parallel.every(r=>[200,201].includes(r.status)));assert.equal(events(f,parallel[0].comment.id).length,2);
  for(const replyToId of [root.id,null,undefined])assert.equal((await post(f,w,{...body,replyToId},OWNER,key)).status,409);
  f.database.prepare('DELETE FROM ft_comments WHERE id=?').run(target.id);
  const replay=checked(await post(f,w,body,OWNER,key),200);assert.deepEqual(replay,reply);
  assert.equal(events(f,reply.id).length,2);assert.equal((await post(f,w,body,OWNER)).status,404);
  const list=await inbox(f,REVIEWER);assert(list.items.find(n=>n.commentId===reply.id).available,'Deleting the answered target does not delete the new reply');
  f.database.prepare('UPDATE ft_works SET archived_at=? WHERE id=?').run(new Date().toISOString(),w.id);
  const unavailable=(await inbox(f,REVIEWER)).items.find(n=>n.id===list.items.find(n=>n.commentId===reply.id).id);
  assert.equal(unavailable.available,false);assert.equal(unavailable.body,null);assert.equal(unavailable.workId,null);
});

test('database rejects a spoofed author and cross-thread raw insert even without API validation',async t=>{
  const f=fixture(t),w=(await f.publish()).work,root=checked(await post(f,w,{body:'Root'})),second=checked(await post(f,w,{body:'Second'}));
  const target=checked(await post(f,w,{body:'Target',parentId:root.id},REVIEWER)),before=f.count('ft_notifications');
  const insert=f.database.prepare('INSERT INTO ft_comments(id,work_id,author_id,author_name,body,parent_id,reply_to_id,reply_to_author_id,created_at,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  for(const [parent,targetId,author] of [[root.id,target.id,OTHER],[second.id,target.id,REVIEWER],[null,target.id,REVIEWER],[root.id,randomUUID(),REVIEWER]]){
    assert.throws(()=>insert.run(randomUUID(),w.id,OWNER,OWNER,'Raw',parent,targetId,author,new Date().toISOString(),randomUUID(),'hash'),/INVALID_COMMENT_REPLY_TARGET/);
  }
  assert.throws(()=>insert.run(randomUUID(),w.id,OWNER,OWNER,'Raw',root.id,null,REVIEWER,new Date().toISOString(),randomUUID(),'hash'),/CHECK constraint/);
  assert.equal(f.count('ft_comments'),3);assert.equal(f.count('ft_notifications'),before);
});

test('migration does not infer targets from old @text or replay historical events; old receipts and writers work',async t=>{
  const f=fixture(t,{through:31}),w=f.seed(),rootId=randomUUID(),replyId=randomUUID(),key=randomUUID();
  const insert=f.database.prepare('INSERT INTO ft_comments(id,work_id,version_id,author_id,author_name,body,parent_id,created_at,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?)');
  insert.run(rootId,w.id,null,OTHER,OTHER,'Root',null,new Date().toISOString(),randomUUID(),'root');
  const body='@Somebody historical reply',content={workId:w.id,body,parentId:rootId},hash=digest(JSON.stringify({...content,versionId:w.versionId}));
  insert.run(replyId,w.id,w.versionId,REVIEWER,REVIEWER,body,rootId,new Date().toISOString(),key,hash);
  const old=f.database.prepare('SELECT * FROM ft_comments ORDER BY seq').all(),notifications=f.database.prepare('SELECT * FROM ft_notifications ORDER BY seq').all();
  f.migrate();
  assert.deepEqual(f.database.prepare('SELECT * FROM ft_comments ORDER BY seq').all().map(r=>({...r})),old.map(r=>({...r,reply_to_id:null,reply_to_author_id:null})));
  assert.deepEqual(f.database.prepare('SELECT * FROM ft_notifications ORDER BY seq').all(),notifications);
  const retry=checked(await post(f,w,{body,parentId:rootId,versionId:w.versionId},REVIEWER,key),200);assert.equal(retry.id,replyId);assert.equal(retry.replyToId,null);
  assert.equal((await post(f,w,{body,parentId:rootId,replyToId:rootId,versionId:w.versionId},REVIEWER,key)).status,409,'An upgrade must not silently reinterpret an old receipt');
  const legacy=checked(await post(f,w,{body:'Old client new reply',parentId:rootId},REVIEWER));
  assert.equal(legacy.replyToId,null);assert.deepEqual(events(f,legacy.id),sort([{recipient_id:OWNER,kind:'comment'},{recipient_id:OTHER,kind:'reply'}]));
  const current=checked(await post(f,w,{body:'Reply to historical reply',parentId:rootId,replyToId:replyId},OWNER));assert.equal(current.replyToAuthorId,REVIEWER);
});
