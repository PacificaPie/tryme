import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fixture,OWNER,OTHER,REVIEWER,html,handleAPI} from './helpers/router-fixture.mjs';
import {createPublicSharingService} from '../lib/funtrack/public-sharing.mjs';
import {latinName,publicProfilePath,safePortraitURL} from '../lib/funtrack/creator-card-face.mjs';

// The portrait face of the default card: real router, SQL and migrations.
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=','base64'));
const CODE=/^[0-9a-f]{10}$/;
const save=(f,work,options={})=>f.api('/api/cards',{method:'POST',body:{name:'Creator',bio:'Games',template:'city',workIds:[work.id]},...options});
const profile=(f,body,options={})=>f.api('/api/me/profile',{method:'POST',body,...options});
const me=async(f,owner=OWNER)=>(await f.api('/api/me',{owner})).user;
const row=(f,id)=>f.database.prepare('SELECT * FROM ft_profiles WHERE id=?').get(id);
const picture=(f,field,options={})=>{const form=new FormData();form.set(field,new File([options.bytes||png],field+'.png',{type:options.mime||'image/png'}));return f.api('/api/me/'+field,{method:'POST',body:form,owner:options.owner||OWNER});};
const favorite=(f,id,value,owner)=>f.api('/api/works/'+id+'/favorite',{method:'POST',owner,body:{favorite:value}});
const play=async(f,work,owner)=>{
  const session=await f.api('/api/sessions',{method:'POST',owner,body:{workId:work.id,versionId:work.versionId}});assert.equal(session.status,201,JSON.stringify(session));
  const sent=await f.api('/api/sessions/'+session.id+'/events',{method:'POST',owner,body:{token:session.token,events:[{id:randomUUID(),type:'play_start',seq:1}]}});assert.equal(sent.status,200,JSON.stringify(sent));
  return {session,event:sent};
};
// Someone opens a work's page; someone clicks through to a linked work.
const send=async(f,type,work,owner)=>{const sent=await f.api('/api/events',{method:'POST',owner,body:{eventId:randomUUID(),type,workId:work.id}});assert.equal(sent.status,200,JSON.stringify(sent));return sent;};
const look=(f,work,owner)=>send(f,'work_view',work,owner);
const clickThrough=(f,work,owner)=>send(f,'outbound_click',work,owner);
// Opening a hosted work to play or browse it: the session alone, before anything is done inside it.
const open=async(f,work,owner)=>{const session=await f.api('/api/sessions',{method:'POST',owner,body:{workId:work.id,versionId:work.versionId}});assert.equal(session.status,201,JSON.stringify(session));return session;};
const archive=async(f,id,action='archive')=>{const {work}=await f.get(id),result=await f.api('/api/works/'+id+'/archive',{method:'POST',body:{action,expectedRevision:work.revision}});assert.equal(result.status,200,JSON.stringify(result));};
const stats=async(f,card,owner=OWNER)=>(await f.api('/api/cards/'+card.id,{owner})).card.stats;
const anonymous=async path=>{const response=await handleAPI(new Request('https://site.test'+path));return {status:response.status,headers:response.headers,body:response.headers.get('content-type')?.includes('json')?await response.json():await response.arrayBuffer()};};
const sharing=f=>createPublicSharingService({db:()=>({prepare(query){return {bind(...values){return {async first(){return f.database.prepare(query).get(...values)||null;}};}};}}),bucket:()=>({async get(){return null;}}),origin:()=>'https://share.tryme.test'});
const visit=(f,code,method='GET')=>sharing(f).profile(new Request('https://site.test/u/'+code,{method}),code);

test('migration 0026 is additive and backfills public codes, creator numbers and play counts',async t=>{
  const f=fixture(t,{through:25,operationsPrerequisite:true}),{work}=await f.publish({cover:true}),theirs=(await f.publish({owner:OTHER,bytes:html('theirs')})).work;
  await play(f,work,OTHER);await play(f,work,REVIEWER);await play(f,work,OWNER);await play(f,theirs,OWNER);
  // OTHER saves a card first, OWNER second; REVIEWER has a profile and no card.
  const first=await save(f,theirs,{owner:OTHER});assert.equal(first.status,201,'Cards still save before the migration');
  const second=await save(f,work);assert.equal(second.status,201);assert.equal(second.card.stats,undefined,'No numbers before the counter exists');
  assert.equal((await profile(f,{name:'Reviewer'},{owner:REVIEWER})).status,200);
  const objects=type=>f.database.prepare("SELECT name FROM sqlite_master WHERE type=? AND name NOT LIKE 'sqlite_%' ORDER BY name").all(type).map(item=>item.name);
  const tables=objects('table'),columns=name=>f.database.prepare(`PRAGMA table_info("${name}")`).all().map(column=>column.name);
  const shape=Object.fromEntries(tables.map(name=>[name,columns(name)]));
  const rows=()=>tables.map(name=>f.database.prepare(`SELECT ${shape[name].map(column=>`"${column}"`).join(',')} FROM "${name}" ORDER BY 1`).all());
  const before=rows(),triggers=objects('trigger');
  f.database.exec(readFileSync('drizzle/0026_creator_card_face.sql','utf8'));
  assert.deepEqual(rows(),before,'Every value that existed is unchanged');
  assert.deepEqual(objects('table').filter(name=>!tables.includes(name)),['ft_creator_stats']);
  assert.deepEqual(objects('trigger').filter(name=>!triggers.includes(name)),['ft_cards_assign_creator_serial','ft_count_creator_play','ft_profiles_assign_creator_serial','ft_profiles_assign_public_code']);
  assert.deepEqual(columns('ft_profiles').filter(name=>!shape.ft_profiles.includes(name)),['latin_name','portrait_url','public_code','serial','joined_at']);
  const profiles=f.database.prepare('SELECT * FROM ft_profiles ORDER BY id').all();assert.equal(profiles.length,3);
  for(const item of profiles){assert.match(item.public_code,CODE);assert.equal(item.latin_name,'');assert.equal(item.portrait_url,'');}
  assert.equal(new Set(profiles.map(item=>item.public_code)).size,3);
  assert.deepEqual([row(f,OTHER).serial,row(f,OWNER).serial,row(f,REVIEWER).serial],[1,2,null],'Numbered in the order of each first saved card');
  assert.equal(row(f,OTHER).joined_at,first.card.createdAt);assert.equal(row(f,REVIEWER).joined_at,'');
  assert.deepEqual(f.database.prepare('SELECT owner_id,plays FROM ft_creator_stats ORDER BY owner_id').all().map(item=>({...item})),[{owner_id:OTHER,plays:1},{owner_id:OWNER,plays:2}].sort((a,b)=>a.owner_id<b.owner_id?-1:1),'Own plays are not counted');
  // The card's numbers are read from the counters migration 0035 adds; until it has run the card opens without them.
  assert.equal(await stats(f,second.card),undefined);
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert(journal.some(entry=>entry.idx===26&&entry.tag==='0026_creator_card_face'));
  assert.deepEqual(readdirSync('drizzle').filter(file=>file.startsWith('0026')),['0026_creator_card_face.sql'],'One migration owns number 0026');
});

test('code deployed ahead of migration 0026 still saves, reads and shares cards; only the new fields are empty',async t=>{
  const f=fixture(t,{through:25,operationsPrerequisite:true}),{work}=await f.publish(),saved=await save(f,work);
  assert.equal(saved.status,201);const read=(await f.api('/api/cards/'+saved.card.id)).card;
  assert.deepEqual([read.latin,read.serial,read.since,read.portraitUrl,read.profileUrl,read.stats],['',null,'','','',undefined]);
  const open=await anonymous('/api/public/cards/'+saved.card.id);assert.equal(open.status,200);assert.equal(open.body.card.stats,null);assert.equal(open.body.card.profileUrl,'');
  const user=await me(f);assert.deepEqual([user.latinName,user.portraitUrl,user.profileUrl,user.serial,user.since],['','','',null,'']);
  assert.equal((await profile(f,{name:'Still editable',bio:'Yes'})).status,200,'A profile save that does not touch the new fields still works');
  // The two new writes answer clearly and change nothing: no half-saved profile, no stored picture left behind.
  const early=await profile(f,{name:'Not saved',latinName:'ABC'});assert.equal(early.status,503);assert.equal(early.error.code,'CARD_FACE_UNAVAILABLE');assert.equal((await me(f)).name,'Still editable');
  const objects=f.objects.size,noPicture=await picture(f,'portrait');assert.equal(noPicture.status,503);assert.equal(noPicture.error.code,'CARD_FACE_UNAVAILABLE');assert.equal(f.objects.size,objects);
  assert.equal((await profile(f,{portrait:null})).status,503);assert.equal((await picture(f,'avatar')).status,200,'Avatars are unaffected');
  assert.equal((await visit(f,'0123456789')).headers.get('location'),'/');
});

test('every new profile row gets a public code, whichever request creates it, and the code never changes',async t=>{
  const f=fixture(t),{work}=await f.publish();
  assert.equal(row(f,OWNER),undefined);
  assert.equal((await f.api('/api/creators/'+OWNER+'/follow',{method:'POST',owner:OTHER,body:{following:true}})).status,200);
  assert.equal((await picture(f,'avatar',{owner:REVIEWER})).status,200);
  assert.equal((await save(f,work)).status,201);
  const codes=[OWNER,OTHER,REVIEWER].map(id=>row(f,id).public_code);
  for(const code of codes)assert.match(code,CODE);assert.equal(new Set(codes).size,3);
  assert.equal((await me(f)).profileUrl,'/u/'+codes[0]);
  await profile(f,{name:'Renamed',bio:'New bio',headline:'New role',avatarPreset:'moon'});await picture(f,'avatar');await save(f,work);
  assert.equal(row(f,OWNER).public_code,codes[0]);
  assert(!codes.some(code=>code.includes(OWNER)||OWNER.includes(code)),'The code says nothing about the account id');
  assert.throws(()=>f.database.prepare('UPDATE ft_profiles SET public_code=? WHERE id=?').run(codes[1],OWNER),/UNIQUE/);
});

test('the creator number is taken once, at the first saved card, in saving order',async t=>{
  const f=fixture(t),{work}=await f.publish(),theirs=(await f.publish({owner:OTHER,bytes:html('theirs')})).work;
  await profile(f,{name:'Has a profile first'});assert.equal(row(f,OWNER).serial,null);assert.equal((await me(f)).since,'');
  const mine=await save(f,work);assert.equal(mine.card.serial,1);assert.equal(mine.card.since,mine.card.createdAt.slice(0,7).replace('-','.'));
  // OTHER has no profile row yet: the card is written first, then the profile.
  const other=await save(f,theirs,{owner:OTHER});assert.equal(other.card.serial,2);assert.equal(row(f,OTHER).joined_at,other.card.createdAt);
  const again=await save(f,work);assert.equal(again.card.serial,1);assert.equal(row(f,OWNER).joined_at,mine.card.createdAt,'A later card does not move the date');
  await f.api('/api/cards/'+again.card.id+'/delete',{method:'POST'});assert.equal(row(f,OWNER).serial,1,'Deleting a card does not give the number back');
  assert.throws(()=>f.database.prepare('UPDATE ft_profiles SET serial=1 WHERE id=?').run(OTHER),/UNIQUE/);
});

test('migration 0035 is additive and counts what has already happened: people who looked, and every time a work was opened',async t=>{
  const f=fixture(t,{through:34}),{work}=await f.publish({cover:true}),theirs=(await f.publish({owner:OTHER,bytes:html('theirs')})).work;
  const linked=(await f.publish({source:'url',url:'https://example.com/a-site',name:'A linked site'})).work;
  // OWNER's works: looked at by OTHER (twice), REVIEWER and OWNER; opened by OTHER (twice), REVIEWER and OWNER; the linked one clicked through by OTHER and OWNER.
  await look(f,work,OTHER);await look(f,work,OTHER);await look(f,linked,OTHER);await look(f,work,REVIEWER);await look(f,work,OWNER);
  await play(f,work,OTHER);await open(f,work,OTHER);await open(f,work,REVIEWER);await play(f,work,OWNER);
  await clickThrough(f,linked,OTHER);await clickThrough(f,linked,OWNER);
  // OTHER's work: looked at and opened by OWNER only. REVIEWER has works of nobody's to count.
  await look(f,theirs,OWNER);await open(f,theirs,OWNER);
  const {card}=await save(f,work);assert.equal(await stats(f,card),undefined,'No numbers before the counters exist; the card still opens');
  const objects=type=>f.database.prepare("SELECT name FROM sqlite_master WHERE type=? AND name NOT LIKE 'sqlite_%' ORDER BY name").all(type).map(item=>item.name);
  const tables=objects('table'),columns=name=>f.database.prepare(`PRAGMA table_info("${name}")`).all().map(column=>column.name);
  const shape=Object.fromEntries(tables.map(name=>[name,columns(name)]));
  const rows=()=>tables.map(name=>f.database.prepare(`SELECT ${shape[name].map(column=>`"${column}"`).join(',')} FROM "${name}" ORDER BY 1`).all());
  const before=rows(),triggers=objects('trigger'),hadRows=f.database.prepare('SELECT owner_id FROM ft_creator_stats ORDER BY owner_id').all().map(item=>item.owner_id);
  f.database.exec(readFileSync('drizzle/0035_creator_card_counts.sql','utf8'));
  // Additive: one table, three columns, four triggers. Every value that was there is as it was, apart from
  // the rows this adds to the counter table for creators who had none.
  assert.deepEqual(objects('table').filter(name=>!tables.includes(name)),['ft_creator_viewers']);
  assert.deepEqual(columns('ft_creator_stats').filter(name=>!shape.ft_creator_stats.includes(name)),['viewers','opens','own_opens']);
  assert.deepEqual(objects('trigger').filter(name=>!triggers.includes(name)),['ft_count_creator_open','ft_count_creator_outbound','ft_count_creator_viewer','ft_note_creator_viewer']);
  assert(triggers.includes('ft_count_creator_play'),'The first counter and its trigger are left alone');
  const after=rows(),at=tables.indexOf('ft_creator_stats');
  for(const [index,name] of tables.entries())if(index!==at)assert.deepEqual(after[index],before[index],name+' is unchanged');
  assert.deepEqual(after[at].filter(item=>hadRows.includes(item.owner_id)),before[at],'The counters that existed keep their values');
  // The counts, for what had already happened.
  const counters=Object.fromEntries(f.database.prepare('SELECT owner_id,viewers,opens,own_opens,plays FROM ft_creator_stats').all().map(item=>[item.owner_id,{viewers:item.viewers,opens:item.opens,own:item.own_opens,plays:item.plays}]));
  assert.deepEqual(counters[OWNER],{viewers:3,opens:6,own:2,plays:1},'Three people looked (a second look is the same person); four sessions and two clicks through, two of the six the creator’s own');
  assert.deepEqual(counters[OTHER],{viewers:1,opens:1,own:0,plays:0});assert.equal(counters[REVIEWER],undefined,'Nothing to count for someone with no works');
  assert.deepEqual(f.database.prepare('SELECT owner_id,actor_id FROM ft_creator_viewers ORDER BY owner_id,actor_id').all().map(item=>item.owner_id+' < '+item.actor_id).sort(),
    [OWNER+' < '+OTHER,OWNER+' < '+OWNER,OWNER+' < '+REVIEWER,OTHER+' < '+OWNER].sort());
  assert.equal(f.database.prepare('SELECT first_at FROM ft_creator_viewers WHERE owner_id=? AND actor_id=?').get(OWNER,OTHER).first_at,
    f.database.prepare("SELECT MIN(received_at) at FROM ft_events WHERE event_type='work_view' AND actor_id=?").get(OTHER).at,'Dated by the first look');
  assert.deepEqual(await stats(f,card),{works:2,viewers:3,plays:6},'And the card prints them');
  // And it keeps counting from there.
  await look(f,work,OTHER);await look(f,linked,REVIEWER);assert.equal((await stats(f,card)).viewers,3,'People who had already looked');
  await open(f,work,REVIEWER);await clickThrough(f,linked,REVIEWER);assert.equal((await stats(f,card)).plays,8);
  const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries;
  assert.equal(journal.find(entry=>entry.idx===35)?.tag,'0035_creator_card_counts');
  assert.deepEqual(readdirSync('drizzle').filter(file=>file.startsWith('0035')),['0035_creator_card_counts.sql'],'One migration owns number 0035');
  // Every migration file has its own number: a number already taken on main is never used again.
  const numbers=readdirSync('drizzle').filter(file=>file.endsWith('.sql')).map(file=>file.slice(0,4));
  assert.equal(new Set(numbers).size,numbers.length,'No two migrations share a number');
});

test('the three numbers: works listed, people who have looked at them, and times one was opened to be played or browsed',async t=>{
  const f=fixture(t),{work}=await f.publish(),second=(await f.publish({bytes:html('second')})).work,{card}=await save(f,work);
  assert.deepEqual(await stats(f,card),{works:2,viewers:0,plays:0});
  // People who have looked: each account once, whichever of the creator's works and however many times.
  await look(f,work,OTHER);assert.equal((await stats(f,card)).viewers,1);
  await look(f,work,OTHER);await look(f,second,OTHER);assert.equal((await stats(f,card)).viewers,1,'The same person again, and on another work');
  await look(f,second,REVIEWER);assert.equal((await stats(f,card)).viewers,2);
  await look(f,work,OWNER);assert.equal((await stats(f,card)).viewers,3,'The creator’s own look counts, as on the data page');
  // The same view sent twice is one view, and no new person either way.
  const again={eventId:randomUUID(),type:'work_view',workId:work.id};
  for(let i=0;i<2;i++)assert.equal((await f.api('/api/events',{method:'POST',owner:REVIEWER,body:again})).status,200);
  assert.equal((await stats(f,card)).viewers,3);assert.equal((await stats(f,card)).plays,0,'Looking is not opening');
  // Times opened: every session, whether or not anything was done inside it, the creator’s own included.
  await open(f,work,OTHER);assert.equal((await stats(f,card)).plays,1,'Opened is enough; no first move is needed');
  await play(f,work,OTHER);await play(f,second,REVIEWER);assert.equal((await stats(f,card)).plays,3,'The same person opening again is another time');
  await play(f,work,OWNER);assert.equal((await stats(f,card)).plays,4,'The creator opening their own work counts');
  // What happens inside a session adds nothing: one opening is one, however many events follow.
  const session=await open(f,work,OTHER),event={id:randomUUID(),type:'play_start',seq:1};
  for(let i=0;i<2;i++)assert.equal((await f.api('/api/sessions/'+session.id+'/events',{method:'POST',owner:OTHER,body:{token:session.token,events:[event]}})).status,200);
  assert.equal((await stats(f,card)).plays,5);
  // A linked work has no session: clicking through to it is its opening.
  const linked=(await f.publish({source:'url',url:'https://example.com/a-site',name:'A linked site'})).work;
  assert.equal((await stats(f,card)).works,3);
  await clickThrough(f,linked,OTHER);await clickThrough(f,linked,OWNER);assert.equal((await stats(f,card)).plays,7);
  const click={eventId:randomUUID(),type:'outbound_click',workId:linked.id};
  for(let i=0;i<2;i++)assert.equal((await f.api('/api/events',{method:'POST',owner:REVIEWER,body:click})).status,200);
  assert.equal((await stats(f,card)).plays,8,'The same click sent twice is one');
  // Somebody else’s works are somebody else’s numbers.
  const theirs=(await f.publish({owner:OTHER,bytes:html('theirs')})).work,{card:theirCard}=await save(f,theirs,{owner:OTHER});
  await look(f,theirs,OWNER);await open(f,theirs,OWNER);
  assert.deepEqual(await stats(f,theirCard,OTHER),{works:1,viewers:1,plays:1});assert.deepEqual(await stats(f,card),{works:3,viewers:3,plays:8});
  // Bookmarks are no longer one of the numbers.
  await favorite(f,work.id,true,OTHER);await favorite(f,work.id,true,REVIEWER);
  assert.deepEqual(Object.keys(await stats(f,card)),['works','viewers','plays']);assert.deepEqual(await stats(f,card),{works:3,viewers:3,plays:8});
  // Works follow what is listed now; the other two are cumulative.
  await archive(f,second.id);assert.deepEqual(await stats(f,card),{works:2,viewers:3,plays:8});
  await archive(f,second.id,'restore');assert.equal((await stats(f,card)).works,2,'A restored work stays hidden until it is listed again');
  assert.equal((await f.discovery(second.id,'restore')).status,200);assert.equal((await stats(f,card)).works,3);
  // The creator’s own share is kept apart, so "other people only" could be shown without counting again.
  assert.deepEqual({...f.database.prepare('SELECT viewers,opens,own_opens FROM ft_creator_stats WHERE owner_id=?').get(OWNER)},{viewers:3,opens:8,own_opens:2});
  assert.equal(f.database.prepare('SELECT COUNT(*) n FROM ft_creator_viewers WHERE owner_id=? AND actor_id=?').get(OWNER,OWNER).n,1);
  // Everyone who opens the card reads the same totals, signed in or not.
  assert.deepEqual(await stats(f,card,OTHER),await stats(f,card));
  assert.deepEqual((await anonymous('/api/public/cards/'+card.id)).body.card.stats,await stats(f,card));
  assert.equal((await f.api('/api/cards')).cards[0].stats,undefined,'Lists carry no live numbers');
  // The totals are read for the opened card itself, not again for each of its cover images or for the page shell,
  // and reading them never touches the event log or the bookmarks.
  const covered=(await f.publish({cover:true,bytes:html('covered')})).work,{card:withCover}=await save(f,covered);
  const queries=[],prepare=f.db.prepare;f.db.prepare=function(query){queries.push(query);return prepare.call(this,query);};
  assert.equal((await anonymous('/api/public/cards/'+withCover.id+'/works/'+covered.id+'/cover')).status,200);
  assert.equal((await sharing(f).page(new Request('https://site.test/c/'+withCover.id),withCover.id)).status,200);
  assert(queries.length>1);assert(!queries.some(query=>/ft_creator_stats|ft_work_favorites/.test(query)),'No totals for a cover or the page shell');
  queries.length=0;assert.equal((await anonymous('/api/public/cards/'+withCover.id)).status,200);f.db.prepare=prepare;
  const totals=queries.filter(query=>/ft_creator_stats/.test(query));assert.equal(totals.length,1);
  assert(!queries.some(query=>/ft_events|ft_play_sessions|ft_work_favorites|ft_creator_viewers/.test(query)),'Counters only: no event, session, bookmark or viewer row is read to open a card');
});

test('the account address lands on the current card works and never says whether a code exists',async t=>{
  const f=fixture(t),{work}=await f.publish(),{card:old}=await save(f,work),code=row(f,OWNER).public_code;
  const first=await visit(f,code);assert.equal(first.status,302);assert.equal(first.headers.get('location'),'/c/'+old.id+'?view=works');assert.equal(first.headers.get('cache-control'),'no-store');
  assert.equal((await visit(f,code.toUpperCase())).headers.get('location'),'/c/'+old.id+'?view=works');
  assert.equal((await visit(f,code,'HEAD')).headers.get('location'),'/c/'+old.id+'?view=works');
  const {card}=await save(f,work);assert.equal((await visit(f,code)).headers.get('location'),'/c/'+card.id+'?view=works','The same code follows the newest card');
  await f.api('/api/cards/'+card.id+'/delete',{method:'POST'});
  // A creator without a current card, an unknown code and a malformed one all answer alike.
  await profile(f,{name:'No card yet'},{owner:OTHER});
  const answers=[];
  for(const value of [code,row(f,OTHER).public_code,'0123456789','not-a-code','','../c/'+old.id,OWNER]){const response=await visit(f,value);answers.push([response.status,response.headers.get('location'),await response.text()]);}
  assert.deepEqual(answers,answers.map(()=>[302,'/','']));
  assert.equal((await visit(f,code,'POST')).status,405);
  assert.equal(f.count('ft_play_sessions'),0);assert.equal(f.count('ft_events'),0);
  assert.match(readFileSync('app/u/[code]/route.ts','utf8'),/publicProfileResponse\(request, \(await context\.params\)\.code\)/);
  assert.equal(publicProfilePath(code),'/u/'+code);assert.equal(publicProfilePath('x'),'');assert.equal(publicProfilePath(null),'');
});

test('a latin name is optional, short and plain; it is saved on its own and printed on the card',async t=>{
  const f=fixture(t),{work}=await f.publish(),{card}=await save(f,work);
  const saved=await profile(f,{latinName:'  a   cheng '});assert.equal(saved.status,200);assert.equal(saved.user.latinName,'a cheng');
  assert.equal((await f.api('/api/cards/'+card.id)).card.latin,'a cheng');assert.equal((await anonymous('/api/public/cards/'+card.id)).body.card.latin,'a cheng');
  assert.equal((await profile(f,{name:'Only the name'})).user.latinName,'a cheng','Other saves leave it alone');
  assert.equal((await profile(f,{latinName:''})).user.latinName,'');
  for(const bad of ['x'.repeat(25),'<b>','阿成',12,null])assert.equal((await profile(f,{latinName:bad})).status,422,String(bad));
  assert.equal(latinName("O'Neil-Wu Jr."),"O'Neil-Wu Jr.");assert.equal(latinName('ＡＢＣ'),'ABC');
  assert.equal(latinName('O\u2019Neil'),"O'Neil",'The curly apostrophe a phone types is the same mark');assert.equal((await profile(f,{latinName:'D\u2018Arcy'})).user.latinName,"D'Arcy");
});

test('a portrait is an uploaded picture of its own, readable without signing in, and can be taken off',async t=>{
  const f=fixture(t),{work}=await f.publish(),{card}=await save(f,work);
  await profile(f,{avatarPreset:'sun'});
  const uploaded=await picture(f,'portrait');assert.equal(uploaded.status,200,JSON.stringify(uploaded));
  const url=uploaded.user.portraitUrl;assert.match(url,/^\/api\/public\/avatars\/[0-9a-f-]{36}$/);
  assert.equal(uploaded.user.avatarUrl,'/avatars/sun.svg','The avatar is a separate picture');
  const stored=f.database.prepare('SELECT object_key,owner_id,mime FROM ft_profile_avatars WHERE id=?').get(url.split('/').at(-1));
  assert.deepEqual({...stored},{object_key:'portraits/'+url.split('/').at(-1),owner_id:OWNER,mime:'image/png'});
  const open=await anonymous(url);assert.equal(open.status,200);assert.equal(open.headers.get('content-type'),'image/png');assert.deepEqual(new Uint8Array(open.body),png);
  assert.equal((await f.api('/api/cards/'+card.id,{owner:OTHER})).card.portraitUrl,url);assert.equal((await anonymous('/api/public/cards/'+card.id)).body.card.portraitUrl,url);
  // Wrong field, wrong bytes and someone else's request change nothing.
  assert.equal((await picture(f,'portrait',{bytes:new TextEncoder().encode('<svg/>'),mime:'image/svg+xml'})).status,415);
  const empty=new FormData();assert.equal((await f.api('/api/me/portrait',{method:'POST',body:empty})).status,422);
  assert.equal((await profile(f,{portrait:url})).status,422,'A portrait cannot be pointed at an address');
  assert.equal((await me(f)).portraitUrl,url);assert.equal((await me(f,OTHER)).portraitUrl,'');
  assert.equal(open.headers.get('cache-control'),'public, max-age=300','A portrait can be taken off, so its address is not promised for a year');
  // Replacing it removes the old picture: its row, its stored bytes and its public address.
  const second=await picture(f,'portrait'),newer=second.user.portraitUrl;assert.notEqual(newer,url);
  assert.equal((await anonymous(url)).status,404);assert.equal((await anonymous(newer)).status,200);
  assert.deepEqual(f.deleted,['portraits/'+url.split('/').at(-1)]);assert(!f.objects.has('portraits/'+url.split('/').at(-1)));
  assert.equal(f.database.prepare("SELECT COUNT(*) n FROM ft_profile_avatars WHERE object_key LIKE 'portraits/%'").get().n,1);
  // An uploaded avatar is a different picture and is never touched by this.
  const withAvatar=await picture(f,'avatar'),avatarUrl=withAvatar.user.avatarUrl;assert.equal((await anonymous(avatarUrl)).headers.get('cache-control'),'public, max-age=31536000, immutable');
  const removed=await profile(f,{portrait:null});assert.equal(removed.user.portraitUrl,'');assert.equal(removed.user.avatarUrl,avatarUrl);
  assert.equal((await anonymous(newer)).status,404,'A removed portrait is no longer served to anyone');assert.equal((await anonymous(avatarUrl)).status,200);
  assert.equal(f.deleted.length,2);assert.equal(f.database.prepare("SELECT COUNT(*) n FROM ft_profile_avatars WHERE object_key LIKE 'portraits/%'").get().n,0);
  // Someone else's portrait is out of reach of both actions.
  const theirs=(await picture(f,'portrait',{owner:OTHER})).user.portraitUrl;await picture(f,'portrait');await profile(f,{portrait:null});assert.equal((await anonymous(theirs)).status,200);
  assert.equal(safePortraitURL('/avatars/sun.svg'),'','An illustration preset is not a portrait');assert.equal(safePortraitURL('https://evil.test/x.png'),'');
});

test('the portrait face adds no account id, address, viewer list or bookmark list to what anyone can read',async t=>{
  const f=fixture(t),{work}=await f.publish({cover:true}),{card}=await save(f,work);
  await profile(f,{latinName:'A CHENG'});await picture(f,'portrait');await look(f,work,OTHER);await look(f,work,REVIEWER);await play(f,work,OTHER);await favorite(f,work.id,true,OTHER);await favorite(f,work.id,true,REVIEWER);
  const opened=(await anonymous('/api/public/cards/'+card.id)).body.card,raw=JSON.stringify(opened);
  // Two people looked and one opened it: totals only. Who they were, and who bookmarked, is in nothing anyone can read.
  assert.deepEqual(opened.stats,{works:1,viewers:2,plays:1});assert.deepEqual(Object.keys(opened.stats),['works','viewers','plays']);
  for(const hidden of [OWNER,OTHER,REVIEWER,'authorId','actor','email','public_code','owner_id','favorit'])assert(!raw.includes(hidden),hidden);
  assert.equal(opened.profileUrl,'/u/'+row(f,OWNER).public_code);
});
