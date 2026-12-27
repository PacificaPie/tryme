import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,handleAPI,OTHER,html} from './helpers/router-fixture.mjs';
import {saveUpload,inboxRows,deleteInboxRow} from '../public/work-inbox.js';
const path='/api/work-inbox',remove=(f,d)=>f.api(path,{method:'POST',body:{...d,action:'delete'}});
const save=(f,name,inbox)=>saveUpload(f.api,{name,desc:'desc',source:'html',inbox},new File([html(name)],'work.html',{type:'text/html'}));
test('account work drafts are private, independent, revision guarded and remove their files',async t=>{
 const f=fixture(t),a=await save(f,'A'),b=await save(f,'B');
 assert.equal(a.status,200);assert.equal(f.objects.size,2);
 assert.equal((await f.api(path,{owner:OTHER})).items.length,0);
 const file=path+'?part=game&id='+a.id+'&revision=1';
 assert.equal((await handleAPI(f.request(file,{owner:OTHER}))).status,409);
 assert.equal(await (await handleAPI(f.request(file))).text(),html('A'));
 const next=await save(f,'Updated',a);assert.equal(next.revision,2);
 assert.equal(f.objects.size,2);
 assert.equal((await remove(f,a)).status,409);
 assert.equal((await remove(f,next)).deleted,true);
 assert.equal((await save(f,'stale',next)).status,409);
 assert.equal(f.objects.size,1);
 assert.equal((await f.api(path)).items[0].id,b.id);
 assert.equal(f.count('ft_work_inbox'),1);
});
test('publication consumes only the matching revision in the same transaction',async t=>{
 const f=fixture(t),a=await save(f,'A'),b=await save(f,'B');
 const publish=revision=>f.publish({extra:{inboxId:a.id,inboxRevision:String(revision)}});
 assert.equal((await publish(2)).status,409);
 assert.equal(f.count('ft_works'),0);assert.equal(f.count('ft_work_inbox'),2);
 f.faults.beforeCommit=true;
 assert.equal((await publish(1)).status,500);
 assert.equal(f.count('ft_work_inbox'),2);
 assert.equal((await publish(1)).status,201);
 assert.deepEqual((await f.api(path)).items.map(d=>d.id),[b.id]);
 assert.equal(f.objects.size,2);
});

test('resume local progress once per matching account revision, never by title',()=>{
 const draft={name:'Same'},a={id:'a',revision:1,draft},b={...a,id:'b'};
 const local={...draft,inbox:{id:a.id,revision:1}};
 const rows=inboxRows(local,[b,a]);
 assert.equal(rows.length,2);
 assert.equal(rows[0].draft,local);
 assert.equal(rows[0].saved,a);
 assert.equal(rows[1],b);
 assert.equal(inboxRows(draft,[a,b]).length,3);
 assert.equal(inboxRows(local,[])[0].saved,undefined);
 assert.equal(inboxRows(local,[{...a,revision:2}]).length,2);
 assert.deepEqual(inboxRows(null,[a,b]),[a,b]);
});

test('one delete removes a resumed draft and its editor only after account success',async t=>{
 const f=fixture(t),a=await save(f,'Same'),b=await save(f,'Same');
 const items=(await f.api(path)).items;
 const [row,other]=inboxRows({name:'Renamed',inbox:a},items);
 let clears=0;
 const clear=value=>{assert.equal(value,null);clears++};
 await assert.rejects(deleteInboxRow(row,async()=>{throw Error('conflict')},clear,()=>true));
 assert.equal(clears,0);
 await deleteInboxRow(other,f.api,clear,()=>true);
 assert.equal(clears,0);
 assert.equal(other.id,b.id);
 await deleteInboxRow(row,f.api,clear,()=>true);
 assert.equal(clears,1);
 assert.equal(f.count('ft_work_inbox'),0);
 assert.equal(f.objects.size,0);
});
test('local-only removal cannot delete a newer revision or clear another editor',async()=>{
 const local={name:'A',inbox:{id:'a',revision:1}};
 const [row]=inboxRows(local,[{id:'a',revision:2}]);
 await deleteInboxRow(row,assert.fail,assert.fail,()=>false);
 let cleared=false;
 await deleteInboxRow(row,assert.fail,()=>{cleared=true},()=>true);
 assert.ok(cleared);
});

test('dual-device covers round trip independently, with owner checks and revision cleanup',async t=>{
 const f=fixture(t);
 const image=name=>new File([name],name+'.png',{type:'image/png'});
 const savePair=inbox=>saveUpload(f.api,{category:'game',devices:'both',source:'html',inbox},null,image('wide'),image('tall'));
 const a=await savePair();
 const read=(part,ref,owner)=>handleAPI(f.request(path+'?part='+part+'&id='+ref.id+'&revision='+ref.revision,{owner}));
 assert.equal((await read('portrait',a,OTHER)).status,409);
 assert.equal(await (await read('portrait',a)).text(),'tall');
 assert.equal(await (await read('cover',a)).text(),'wide');
 const b=await savePair(a);
 assert.equal((await read('portrait',a)).status,409);
 assert.equal(f.objects.size,2);
 assert.equal((await remove(f,b)).deleted,true);
 assert.equal(f.objects.size,0);
});
