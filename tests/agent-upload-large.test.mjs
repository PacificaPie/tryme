import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {fixture,OWNER,handleAPI} from './helpers/router-fixture.mjs';
import {withMultipart} from './helpers/multipart-bucket.mjs';
import {createStorageBudget} from '../lib/funtrack/storage-budget.mjs';
import {UPLOAD_ENGLISH,GENERIC_ENGLISH,createAgentHandoffService} from '../lib/funtrack/agent-handoff-service.mjs';

// 交给 Agent with large uploads on: the one curl command of the prompt carries an HTML file of up to the
// size the publish page allows (100 MB in production), not only the 16 MiB a buffered form can hold.
const MiB=1024*1024,PART=8*MiB;
const text=value=>new TextEncoder().encode(value),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const join=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
function setup(t,vars={},{ready=true}={}){
  const bindings={FUNTRACK_AGENT_PUBLISH_ENABLED:'1',APP_ORIGIN:'https://site.test',FUNTRACK_LARGE_UPLOAD_ENABLED:'1',...vars},f=fixture(t,{bindings});
  if(ready)f.database.prepare("UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'").run();
  const r2=withMultipart(f),budget=createStorageBudget({db:()=>f.db,bucket:()=>f.bucket,env:()=>bindings});
  const row=id=>({...f.database.prepare('SELECT * FROM ft_agent_handoffs WHERE id=?').get(id)});
  const streamed=()=>f.database.prepare("SELECT r.state,r.bytes FROM ft_upload_guard_reservations r WHERE r.id LIKE 'object:stream:%' ORDER BY r.created_at,r.id").all().map(item=>({...item}));
  return {...f,bindings,r2,budget,row,streamed};
}
const create=async f=>{const made=await f.api('/api/agent/handoffs',{method:'POST',body:{}});assert.equal(made.status,201,JSON.stringify(made));return made;};
// A complete HTML document of exactly `size` bytes.
function page(size,{head='<!doctype html><html><body><script>/*',fill=97}={}){
  const out=new Uint8Array(size).fill(fill),start=text(head),end=text('*/</script></body></html>');
  out.set(start);out.set(end,size-end.length);return out;
}
const png=size=>{const out=new Uint8Array(size).fill(7);out.set([137,80,78,71,13,10,26,10]);return out;};
// What curl -F sends, in the order of the prompt's command: the file, the three texts, then the cover.
const BOUNDARY='------------------------9d3c1b7e55aa02f4';
const work=(bytes,{name='index.html',type='text/html'}={})=>({name:'file',filename:name,type,bytes});
const field=(name,value)=>({name,bytes:text(value)});
const cover=(bytes,{name='cover.png',type='image/png'}={})=>({name:'cover',filename:name,type,bytes});
const standard=(file,...more)=>[file,field('name','Agent game'),field('desc','Made by an Agent'),field('category','game'),...more];
function body(entries){
  const out=[];
  for(const entry of entries)out.push(text(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${entry.name}"${entry.filename===undefined?'':`; filename="${entry.filename}"`}\r\n${entry.type?`Content-Type: ${entry.type}\r\n`:''}\r\n`),entry.bytes,text('\r\n'));
  out.push(text(`--${BOUNDARY}--\r\n`));return join(out);
}
// No identity, Origin or CSRF headers: the code is the credential. curl states the length of what it sends.
// `pieces`: the body arrives that many bytes at a time, as over a network, instead of all at once.
async function send(code,entries,{declared=true,payload=body(entries),length=payload.length,pieces=0}={}){
  let at=0;
  const arriving=pieces?new ReadableStream({pull(controller){if(at>=payload.length){controller.close();return;}controller.enqueue(payload.slice(at,at+pieces));at+=pieces;}}):payload;
  const response=await handleAPI(new Request('https://site.test/api/agent/upload',{method:'POST',headers:{Authorization:'Bearer '+code,'Content-Type':'multipart/form-data; boundary='+BOUNDARY,...declared?{'Content-Length':String(length)}:{}},body:arriving,duplex:'half'}));
  return {status:response.status,...await response.json()};
}
const english=line=>{assert.equal(typeof line,'string');assert(line.length>10);assert(!/[㐀-鿿]/.test(line),line);};

test('with large uploads on, the prompt\'s one command uploads an HTML file above 16 MiB',async t=>{
  const f=setup(t),{code,handoff}=await create(f),file=page(17*MiB+321),picture=png(300);
  assert.equal((await f.api('/api/uploads/capabilities')).uploads.maxBytes,100000000);
  const sent=await send(code,standard(work(file),cover(picture)),{pieces:300000});
  assert.equal(sent.status,201,JSON.stringify(sent));assert.equal(sent.ok,true);assert.equal(sent.confirmUrl,'https://site.test/site.html#/publish?agent='+handoff.id);english(sent.messageEn);
  const row=f.row(handoff.id);
  assert.equal(row.status,'uploaded');assert.equal(row.failed_attempts,0);
  assert.deepEqual([row.name,row.description,row.category,row.filename,row.game_bytes,row.content_hash,row.cover_mime],['Agent game','Made by an Agent','game','index.html',file.length,sha(file),'image/png']);
  assert.match(row.game_key,new RegExp('^agent-handoffs/'+handoff.id+'/[0-9a-f-]{36}\\.html$'));
  // Stored as it arrived, a part at a time, and whole.
  assert.deepEqual(f.r2.log.parts,[PART,PART,MiB+321]);assert.deepEqual([f.r2.log.created,f.r2.log.completed,f.r2.log.aborted],[1,1,0]);
  assert.deepEqual(f.objects.get(row.game_key),file);assert.deepEqual(f.objects.get(row.cover_key),picture);assert.equal(f.objects.size,2);
  // Charged to the creator like any upload: what was reserved covers the file.
  const reserved=f.streamed();assert.equal(reserved.length,1);assert.equal(reserved[0].state,'retained');assert(reserved[0].bytes>=file.length&&reserved[0].bytes<=file.length+picture.length+2048,String(reserved[0].bytes));
  // The creator's page downloads it and claims it, as with a small one; the copies are then deleted and the storage freed.
  const api=path=>handleAPI(f.request(path));
  const downloaded=await api('/api/agent/handoffs/'+handoff.id+'/file');
  assert.equal(downloaded.status,200);assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),file);
  assert.equal((await f.api('/api/agent/handoffs/'+handoff.id)).handoff.status,'uploaded');
  assert.equal((await f.api('/api/agent/handoffs/'+handoff.id+'/claim',{method:'POST',body:{}})).handoff.status,'claimed');
  assert.equal(f.objects.size,0);
  await f.budget.cleanup();assert.equal((await f.budget.usage()).storage,0);
  // The code is used up.
  const again=await send(code,standard(work(file)));assert.equal(again.status,409);assert.equal(again.error.code,'CODE_USED');
});

test('the largest file an Agent may send is the size the publish page shows',async t=>{
  const f=setup(t,{FUNTRACK_UPLOAD_MAX_BYTES:'20000000'});
  assert.equal((await f.api('/api/uploads/capabilities')).uploads.maxBytes,20000000);
  const over=await create(f),tooBig=await send(over.code,standard(work(page(20000001)),cover(png(100))),{pieces:300000});
  assert.equal(tooBig.status,413,JSON.stringify(tooBig));assert.equal(tooBig.error.code,'HTML_TOO_LARGE');
  assert.match(tooBig.error.message,/20 MB/);assert.match(tooBig.error.messageEn,/20 MB/);english(tooBig.error.messageEn);
  // It was being stored as it arrived; refused at the limit, the parts already stored are dropped and the reservation is given back.
  assert.deepEqual(f.r2.log.parts,[PART,PART]);assert.deepEqual(f.streamed(),[{state:'deleted',bytes:20000000}]);
  assert.equal(f.objects.size,0);assert.equal(f.r2.open.size,0,'The part-way upload is aborted');
  assert.equal(f.row(over.handoff.id).failed_attempts,1);assert.equal(f.row(over.handoff.id).status,'waiting');
  assert.equal((await f.budget.usage()).storage,0);assert.equal((await f.budget.usage()).sessions,0);
  // Exactly the limit goes through, with the same code.
  const exact=page(20000000),ok=await send(over.code,standard(work(exact)),{pieces:1000000});
  assert.equal(ok.status,201,JSON.stringify(ok));assert.equal(f.row(over.handoff.id).game_bytes,20000000);assert.equal(f.row(over.handoff.id).content_hash,sha(exact));
  // A request that could not be a legal upload at all is refused before any of it is read or reserved.
  const huge=await create(f),refused=await send(huge.code,[],{payload:new Uint8Array(10),length:20000000+2*4*MiB+128*1024+1});
  assert.equal(refused.status,413);assert.equal(refused.error.code,'BODY_TOO_LARGE');english(refused.error.messageEn);
  assert.equal(f.streamed().length,2,'Nothing new was reserved');
});

test('with large uploads off, not ready or paused, the limit stays 16 MiB and nothing changes',async t=>{
  const file=page(17*MiB);
  for(const [vars,options] of [[{FUNTRACK_LARGE_UPLOAD_ENABLED:'0'},{}],[{},{ready:false}],[{FUNTRACK_LARGE_UPLOAD_PAUSED:'1'},{}]]){
    const f=setup(t,vars,options),{code,handoff}=await create(f);
    assert.equal((await f.api('/api/uploads/capabilities')).uploads.maxBytes,16*MiB);
    const sent=await send(code,standard(work(file)));
    assert.equal(sent.status,413,JSON.stringify(sent));assert.equal(sent.error.code,'HTML_TOO_LARGE');assert.match(sent.error.message,/16 MiB/);assert.match(sent.error.messageEn,/16 MiB/);
    assert.equal(f.r2.log.created,0);assert.equal(f.objects.size,0);assert.equal(f.streamed().length,0);assert.equal(f.row(handoff.id).failed_attempts,1);
  }
});

test('a small upload takes the path it always took, large uploads on or not',async t=>{
  const f=setup(t),small=page(2000);
  for(const declared of [true,false]){
    const {code,handoff}=await create(f),sent=await send(code,standard(work(small),cover(png(200))),{declared});
    assert.equal(sent.status,201,JSON.stringify(sent));
    const row=f.row(handoff.id);assert.equal(row.game_bytes,2000);assert.equal(row.content_hash,sha(small));assert.deepEqual(f.objects.get(row.game_key),small);
  }
  assert.equal(f.r2.log.created,0,'No multipart upload for a file a form can hold');assert.equal(f.streamed().length,0);
  // Up to 16 MiB in all is still the buffered form, whatever the file's share of it.
  const {code,handoff}=await create(f),edge=page(16*MiB-4096),sent=await send(code,standard(work(edge)));
  assert.equal(sent.status,201,JSON.stringify(sent));assert.equal(f.r2.log.created,0);assert.deepEqual(f.objects.get(f.row(handoff.id).game_key),edge);
  // A file of 16 MiB and a cover beside it is more than a buffered form reads whole, so it is streamed; it is still accepted.
  const beside=await create(f),full=page(16*MiB),both=await send(beside.code,standard(work(full),cover(png(3*MiB))));
  assert.equal(both.status,201,JSON.stringify(both));assert.equal(f.r2.log.created,1);assert.deepEqual(f.objects.get(f.row(beside.handoff.id).game_key),full);
  assert.equal(f.objects.get(f.row(beside.handoff.id).cover_key).length,3*MiB);
});

test('what a large upload gets wrong is refused as for a small one, and nothing of it stays stored',async t=>{
  const f=setup(t),{code,handoff}=await create(f),good=page(17*MiB);
  const notUtf8=page(17*MiB);notUtf8[9*MiB]=0xff;notUtf8[9*MiB+1]=0xfe;
  const cases=[
    ['no description',[work(good),field('name','Agent game'),field('category','game')],422,'INVALID_FIELD'],
    ['a name that is too long',[work(good),field('name','n'.repeat(81)),field('desc','d'),field('category','game')],422,'INVALID_FIELD'],
    ['another category',[work(good),field('name','n'),field('desc','d'),field('category','other')],422,'INVALID_CATEGORY'],
    ['sent as plain text',standard(work(good,{type:'text/plain'})),415,'INVALID_HTML'],
    ['not named .html',standard(work(good,{name:'game.zip'})),415,'INVALID_HTML'],
    ['not an HTML document',standard(work(page(17*MiB,{head:'PK\u0003\u0004 not a page'}))),422,'INVALID_HTML'],
    ['not UTF-8',standard(work(notUtf8)),422,'INVALID_HTML'],
    ['a cover over 4 MiB',standard(work(good),cover(png(4*MiB+1))),413,'COVER_TOO_LARGE'],
    ['a cover that is not the picture it says',standard(work(good),cover(png(100),{name:'cover.webp',type:'image/webp'})),415,'INVALID_COVER'],
    ['a cover sent as text',standard(work(good),field('cover','cover.png')),422,'INVALID_COVER'],
    ['the file sent as text',[field('file','index.html'),field('name','n'),field('desc','d'),field('category','game'),cover(png(100)),{name:'pad',filename:'pad.bin',type:'application/octet-stream',bytes:new Uint8Array(0)}],422,'FILE_REQUIRED',17*MiB],
    ['two files',standard(work(good),work(page(1000))),400,'INVALID_FORM'],
    ['far more text than a form needs',standard(work(good),field('notes','x'.repeat(200*1024))),413,'BODY_TOO_LARGE'],
  ];
  let failures=0;
  for(const [what,entries,status,errorCode,pad] of cases){
    // `pad` states a length above 16 MiB for a form with no large file in it, so that it is read as a large upload.
    const payload=body(entries),sent=await send(code,entries,pad?{payload:join([payload,new Uint8Array(pad)]),length:payload.length+pad}:{});
    assert.equal(sent.status,status,what+': '+JSON.stringify(sent));assert.equal(sent.error.code,errorCode,what);
    assert(sent.error.message,what);english(sent.error.messageEn);assert.notEqual(sent.error.messageEn,GENERIC_ENGLISH,what);
    assert.equal(f.objects.size,0,what+': nothing stays in the bucket');assert.equal(f.r2.open.size,0,what+': no upload is left part-way');
    // Each is the Agent's mistake and counts against the code (the tenth would lock it, so the count is set back before that).
    const row=f.row(handoff.id);assert.equal(row.failed_attempts,++failures,what);assert.equal(row.status,'waiting',what);assert.equal(row.game_key,null,what);
    if(failures===9){f.database.prepare('UPDATE ft_agent_handoffs SET failed_attempts=0 WHERE id=?').run(handoff.id);failures=0;}
  }
  await f.budget.cleanup();
  const usage=await f.budget.usage();assert.equal(usage.storage,0,'Every refused upload gave its storage back');assert.equal(usage.sessions,0);
  // Corrected, the same code uploads.
  const fixed=await send(code,standard(work(good)));assert.equal(fixed.status,201,JSON.stringify(fixed));assert.deepEqual(f.objects.get(f.row(handoff.id).game_key),good);
});

test('a file that says it is not an HTML page is refused before any of it is stored or charged',async t=>{
  const f=setup(t),{code,handoff}=await create(f),good=page(17*MiB);
  for(const entry of [work(good,{type:'text/plain'}),work(good,{name:'game.zip'}),work(good,{type:''}),work(good,{name:'index.html.txt'})]){
    const sent=await send(code,standard(entry),{pieces:300000});
    assert.equal(sent.status,415,JSON.stringify(sent));assert.equal(sent.error.code,'INVALID_HTML');english(sent.error.messageEn);
  }
  // Its name and type come before its bytes, so nothing was reserved, stored or taken from the day's budget.
  assert.equal(f.r2.log.created,0);assert.equal(f.streamed().length,0);assert.equal((await f.budget.usage()).daily,0);
  assert.equal(f.row(handoff.id).failed_attempts,4);assert.equal(f.row(handoff.id).status,'waiting');
});

test('a form made of a flood of parts is refused, and fields a form does not have are not kept',async t=>{
  const f=setup(t),{code,handoff}=await create(f),good=page(17*MiB);
  // Thousands of empty fields with long names: every one is a part to read, none is anything an upload has.
  const flood=Array.from({length:5000},(_,index)=>field('x'.repeat(300)+index,''));
  const sent=await send(code,[...flood,...standard(work(good))],{pieces:300000});
  assert.equal(sent.status,400,JSON.stringify(sent));assert.equal(sent.error.code,'INVALID_FORM');
  assert.equal(f.r2.log.created,0,'Refused before the file among them is reached');assert.equal(f.objects.size,0);assert.equal(f.row(handoff.id).failed_attempts,1);
  // A few fields the form does not define are passed over, as a buffered form passes over them.
  const extra=await send(code,[field('uploadId','0123456789abcdef'),field('buildId','0123456789abcdef'),...standard(work(good)),field('note','hello')],{pieces:300000});
  assert.equal(extra.status,201,JSON.stringify(extra));assert.deepEqual(f.objects.get(f.row(handoff.id).game_key),good);
});

test('the creator\'s budgets apply, and running into one does not count against the code',async t=>{
  const f=setup(t,{FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES:String(10*MiB)}),{code,handoff}=await create(f);
  const sent=await send(code,standard(work(page(17*MiB))));
  assert.equal(sent.status,429,JSON.stringify(sent));assert.equal(sent.error.code,'UPLOAD_BUDGET_LIMIT');english(sent.error.messageEn);assert.notEqual(sent.error.messageEn,GENERIC_ENGLISH);
  assert.equal(f.r2.log.created,0,'Refused before anything is stored');assert.equal(f.objects.size,0);
  assert.equal(f.row(handoff.id).failed_attempts,0);assert.equal(f.row(handoff.id).status,'waiting');
  // Uploads paused altogether: refused as unavailable, and that is not the Agent's mistake either.
  const g=setup(t,{FUNTRACK_UPLOAD_PAUSED:'1'}),made=await create(g);
  const paused=await send(made.code,standard(work(page(17*MiB))));
  assert.equal(paused.status,503,JSON.stringify(paused));assert.equal(paused.error.code,'UPLOAD_PAUSED');english(paused.error.messageEn);
  assert.equal(g.r2.log.created,0);assert.equal(g.objects.size,0);assert.equal(g.row(made.handoff.id).failed_attempts,0);
});

test('a code replaced while its large upload was arriving stores nothing',async t=>{
  const f=setup(t),{code,handoff}=await create(f),createUpload=f.bucket.createMultipartUpload;
  // The creator clicks 换一个码 while the first part is on its way.
  let replaced=null;f.bucket.createMultipartUpload=async(...args)=>{replaced??=await create(f);return createUpload(...args);};
  const sent=await send(code,standard(work(page(17*MiB)),cover(png(100))));
  assert.equal(sent.status,410,JSON.stringify(sent));assert.equal(sent.error.code,'CODE_EXPIRED');
  assert.equal(f.row(handoff.id).status,'replaced');assert.equal(f.row(handoff.id).game_key,null);
  assert.equal(f.objects.size,0,'Neither the work nor its cover is kept');
  await f.budget.cleanup();assert.equal((await f.budget.usage()).storage,0);
  // The new code works.
  const next=await send(replaced.code,standard(work(page(17*MiB))));assert.equal(next.status,201,JSON.stringify(next));
});

test('an upload that breaks off part-way leaves nothing behind and does not count against the code',async t=>{
  const f=setup(t),{code,handoff}=await create(f),payload=body(standard(work(page(20*MiB))));
  let sentBytes=0;
  const broken=new ReadableStream({pull(controller){if(sentBytes>=10*MiB){controller.error(new TypeError('Network connection lost.'));return;}controller.enqueue(payload.slice(sentBytes,sentBytes+256*1024));sentBytes+=256*1024;}});
  const sent=await send(code,[],{payload:broken,length:payload.length});
  assert.equal(sent.status,500,JSON.stringify(sent));assert.equal(sent.error.code,'INTERNAL_ERROR');english(sent.error.messageEn);
  assert.equal(f.objects.size,0);assert.equal(f.r2.open.size,0,'The part already stored is aborted');assert.deepEqual(f.r2.log.parts,[PART]);
  assert.equal(f.row(handoff.id).failed_attempts,0);assert.equal(f.row(handoff.id).status,'waiting');
  const usage=await f.budget.usage();assert.equal(usage.storage,0);assert.equal(usage.sessions,0);
  // A body shorter than it said it was is not a complete form.
  const short=await send(code,[],{payload:payload.slice(0,18*MiB),length:payload.length});
  assert.equal(short.status,400,JSON.stringify(short));assert.equal(short.error.code,'INVALID_FORM');assert.equal(f.objects.size,0);assert.equal(f.r2.open.size,0);
  // Sent again whole, it uploads.
  const whole=await send(code,[],{payload,length:payload.length});assert.equal(whole.status,201,JSON.stringify(whole));
});

test('every refusal a large upload can meet has a plain English line for the Agent',()=>{
  for(const code of ['HTML_TOO_LARGE','BODY_TOO_LARGE','INVALID_FORM','FORM_REQUIRED','UPLOAD_BUDGET_LIMIT','UPLOAD_PAUSED','LARGE_UPLOAD_PAUSED','LARGE_UPLOAD_DISABLED','UPLOAD_SIZE_LIMIT','UPLOAD_SIZE_INVALID','UPLOAD_INVENTORY_UNVERIFIED','UPLOAD_CONFIG_INVALID','UPLOAD_EXPIRED','UPLOAD_OBJECT_CHANGED','UPLOAD_PART_SIZE']){
    assert(code in UPLOAD_ENGLISH,code);english(UPLOAD_ENGLISH[code]);
  }
  for(const code of ['UPLOAD_BUSY'])english(UPLOAD_ENGLISH[code]);
  // The table's own line is the buffered form's, whose limit is always 16 MiB. A larger limit is live and comes with the refusal itself.
  assert.equal(UPLOAD_ENGLISH.HTML_TOO_LARGE,'The HTML file is empty or larger than 16 MiB. Pack it into one smaller self-contained file.');
  for(const line of Object.values(UPLOAD_ENGLISH))assert.doesNotMatch(line,/100 Mi?B|right now\b.*16 MiB|16 MiB.*right now/,line);
});

test('a large file sent without a stated length is told why it was read as a small upload',async t=>{
  const f=setup(t),{code}=await create(f);
  const sent=await send(code,standard(work(page(17*MiB))),{declared:false});
  assert.equal(sent.status,413,JSON.stringify(sent));assert.equal(sent.error.code,'HTML_TOO_LARGE');
  // What the refusal says of any buffered form, and then why this one was read as one.
  assert(sent.error.messageEn.startsWith(UPLOAD_ENGLISH.HTML_TOO_LARGE+' '),sent.error.messageEn);
  assert.match(sent.error.messageEn,/did not state its length/);assert.match(sent.error.messageEn,/curl -F/);english(sent.error.messageEn);
  assert.equal(f.r2.log.created,0);
  // With large uploads off there is nothing to explain: 16 MiB is simply the limit.
  const g=setup(t,{FUNTRACK_LARGE_UPLOAD_ENABLED:'0'}),made=await create(g),plain=await send(made.code,standard(work(page(17*MiB))),{declared:false});
  assert.equal(plain.error.messageEn,UPLOAD_ENGLISH.HTML_TOO_LARGE);
});

test('texts that come before the file are checked before any of the file is taken',async t=>{
  const f=setup(t),{code,handoff}=await create(f),good=page(17*MiB),texts=(name,desc,category)=>[field('name',name),field('desc',desc),field('category',category)];
  // The order of the prompt's command: the three texts, the file, the cover.
  for(const [what,entries,errorCode] of [
    ['another category',[...texts('n','d','other'),work(good)],'INVALID_CATEGORY'],
    ['a name that is too long',[...texts('n'.repeat(81),'d','game'),work(good)],'INVALID_FIELD'],
    ['an empty description',[...texts('n','   ','game'),work(good)],'INVALID_FIELD'],
    ['a text field called file ahead of the file',[field('file','index.html'),...texts('n','d','game'),work(good)],'FILE_REQUIRED'],
  ]){
    const sent=await send(code,entries,{pieces:300000});
    assert.equal(sent.status,422,what+': '+JSON.stringify(sent));assert.equal(sent.error.code,errorCode,what);
  }
  assert.equal(f.r2.log.created,0,'Nothing was stored for any of them');assert.equal(f.streamed().length,0);assert.equal((await f.budget.usage()).daily,0,'Nor taken from the creator\'s day');
  assert.equal(f.row(handoff.id).failed_attempts,4);
  const ok=await send(code,[...texts('Agent game','Made by an Agent','game'),work(good),cover(png(100))],{pieces:300000});
  assert.equal(ok.status,201,JSON.stringify(ok));assert.deepEqual(f.objects.get(f.row(handoff.id).game_key),good);assert.equal(f.row(handoff.id).cover_mime,'image/png');
});

test('an object under the handoff prefix that no record points at is swept away after an hour',async t=>{
  const f=setup(t),clock={at:Date.parse('2026-12-15T09:00:20.000Z')},{code,handoff}=await create(f);
  assert.equal((await send(code,standard(work(page(17*MiB)),cover(png(100))),{pieces:300000})).status,201);
  const row=f.row(handoff.id);
  // What a request leaves when the Worker is stopped after storing and before recording: an object, charged, with no record of it.
  const orphan='agent-handoffs/'+handoff.id+'/'+randomUUID()+'.html',recent='agent-handoffs/'+handoff.id+'/'+randomUUID()+'.cover',elsewhere='games/not-ours.html';
  const forgotten='agent-handoffs/'+randomUUID()+'/'+randomUUID()+'.html',odd='agent-handoffs/stray';
  await f.budget.put(OWNER,orphan,page(5000),{httpMetadata:{contentType:'text/html'}});await f.budget.put(OWNER,recent,png(50),{});
  for(const key of [elsewhere,forgotten,odd])await f.bucket.put(key,page(100));
  const old=new Date(clock.at-61*60000);
  for(const key of [orphan,row.game_key,row.cover_key,elsewhere,forgotten,odd])f.r2.stored.set(key,old);
  f.r2.stored.set(recent,new Date(clock.at-59*60000));
  const service=createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket,enabled:()=>true,now:()=>new Date(clock.at)});
  const queries=[],prepare=f.db.prepare;f.db.prepare=function(query){queries.push(query);return prepare.call(this,query);};
  await service.cleanup();f.db.prepare=prepare;
  assert.equal(f.objects.has(orphan),false,'An hour old and unrecorded: gone');
  assert.equal(f.objects.has(forgotten),false,'So is one whose record is gone altogether');assert.equal(f.objects.has(odd),false);
  assert(f.objects.has(recent),'Too young to be sure no request still has it');assert(f.objects.has(row.game_key)&&f.objects.has(row.cover_key),'What a record points at stays');assert(f.objects.has(elsewhere),'Only this service\'s prefix');
  // Each object's record is found by its id, which is in the key; the table is never searched by key.
  assert(queries.some(query=>/FROM ft_agent_handoffs WHERE id=\?/.test(query)));assert(!queries.some(query=>/game_key=\? OR cover_key=\?/.test(query)));
  const charged=(await f.budget.usage()).storage;await f.budget.cleanup();assert.equal((await f.budget.usage()).storage,charged-5000,'Its storage is then given back');
  // The bucket is listed four times an hour, not every minute.
  let listed=[];const list=f.bucket.list;f.bucket.list=async options=>{listed.push(options);return list(options);};
  f.r2.stored.set(recent,new Date(0));clock.at+=7*60000;await service.cleanup();assert.equal(listed.length,0);assert(f.objects.has(recent));
  clock.at+=8*60000;await service.cleanup();assert(listed.length>=1);assert.equal(f.objects.has(recent),false);
  // Each time it begins somewhere else under the prefix and comes round to the beginning, so that a prefix
  // holding more than one sweep reads is still covered over a day.
  const starts=new Set();for(let quarter=0;quarter<8;quarter++){listed=[];clock.at+=15*60000;await service.cleanup();starts.add(listed[0].startAfter);assert(listed.every(options=>options.prefix==='agent-handoffs/'&&options.limit<=100));}
  assert(starts.size>=4,[...starts].join(' '));
  // A bucket that cannot be listed just now does not stop the rest of the cleanup.
  f.bucket.list=async()=>{throw Error('R2 unavailable');};f.database.prepare("UPDATE ft_agent_handoffs SET keep_until='2026-01-01T00:00:00.000Z' WHERE id=?").run(handoff.id);
  clock.at+=15*60000;await service.cleanup();
  assert.equal(f.objects.has(row.game_key),false,'The expired upload is still released');
});

test('the sweep leaves alone what a request still under way may be about to record',async t=>{
  const f=setup(t),clock={at:Date.parse('2026-12-15T09:00:20.000Z')},waiting=await create(f);
  // A code still waiting and still valid: an upload with it can be running, its file stored, its cover still arriving.
  const stored='agent-handoffs/'+waiting.handoff.id+'/'+randomUUID()+'.html';
  await f.bucket.put(stored,page(100));f.r2.stored.set(stored,new Date(clock.at-90*60000));
  f.database.prepare('UPDATE ft_agent_handoffs SET code_expires_at=? WHERE id=?').run(new Date(clock.at+3600000).toISOString(),waiting.handoff.id);
  const service=createAgentHandoffService({db:()=>f.db,bucket:()=>f.bucket,enabled:()=>true,now:()=>new Date(clock.at)});
  await service.cleanup();assert(f.objects.has(stored),'Old, unrecorded, but its code can still succeed');
  // Once the code can no longer succeed (expired, replaced, locked, or used for another upload), nothing will record it.
  clock.at+=75*60000;await service.cleanup();
  assert.equal(f.objects.has(stored),false);
  for(const status of ['replaced','locked','uploaded','claimed']){
    const made=await create(f),key='agent-handoffs/'+made.handoff.id+'/'+randomUUID()+'.html';
    await f.bucket.put(key,page(100));f.r2.stored.set(key,new Date(clock.at-90*60000));
    f.database.prepare('UPDATE ft_agent_handoffs SET status=?,code_expires_at=? WHERE id=?').run(status,new Date(clock.at+86400000).toISOString(),made.handoff.id);
    clock.at+=15*60000;await service.cleanup();assert.equal(f.objects.has(key),false,status);
  }
});

test('only two large uploads of one creator are received at once',async t=>{
  const f=setup(t),payload=body(standard(work(page(17*MiB))));
  // Two uploads that have sent their first part and then stall.
  const stalled=[];
  for(let n=0;n<2;n++){
    const {code}=await create(f);let release,at=0;const wait=new Promise(resolve=>{release=resolve;});
    const arriving=new ReadableStream({async pull(controller){if(at>=9*MiB)await wait;if(at>=payload.length){controller.close();return;}controller.enqueue(payload.slice(at,at+300000));at+=300000;}});
    stalled.push({release,done:send(code,[],{payload:arriving,length:payload.length})});
    // Issuing another code before this stream is admitted can invalidate it on a busy runner.
    const limit=Date.now()+10000;
    while([...f.r2.open.values()].filter(u=>u.parts.size>0).length<n+1){
      if(Date.now()>=limit){
        for(const upload of stalled)upload.release();
        assert.fail('Timed out waiting for both concurrent multipart streams');
      }
      await new Promise(resolve=>setTimeout(resolve,5));
    }
  }
  // create() replaces the creator's waiting code, so the first of the two is refused in the end; both are still arriving now.
  const third=await create(f),busy=await send(third.code,standard(work(page(17*MiB))),{pieces:300000});
  assert.equal(busy.status,429,JSON.stringify(busy));assert.equal(busy.error.code,'UPLOAD_BUSY');english(busy.error.messageEn);assert.notEqual(busy.error.messageEn,GENERIC_ENGLISH);
  assert.equal(f.row(third.handoff.id).failed_attempts,0,'Being busy is not the Agent\'s mistake');
  for(const upload of stalled)upload.release();
  const results=await Promise.all(stalled.map(upload=>upload.done));
  assert.deepEqual(results.map(result=>result.status).sort(),[410,410],JSON.stringify(results));
  // Both gone, the third code uploads.
  const after=await send(third.code,standard(work(page(17*MiB))),{pieces:300000});assert.equal(after.status,201,JSON.stringify(after));
});

test('streaming a game keeps both covers and rejects an invalid portrait without leaving an HTML object',async t=>{
  const f=setup(t),{code,handoff}=await create(f),file=page(17*MiB),horizontal=png(123),vertical=png(456);
  const parts=picture=>standard(work(file),field('devices','both'),cover(horizontal),{...cover(picture),name:'portrait'});
  const bad=await send(code,parts(text('not an image')),{pieces:256000});
  assert.equal(bad.error.code,'INVALID_COVER');assert.equal(f.objects.size,0);
  const sent=await send(code,parts(vertical),{pieces:256000});
  assert.equal(sent.status,201);
  const row=f.row(handoff.id);
  assert.equal(row.devices,'both');
  assert.deepEqual(f.objects.get(row.cover_key),horizontal);
  assert.deepEqual(f.objects.get(row.portrait_key),vertical);
});
