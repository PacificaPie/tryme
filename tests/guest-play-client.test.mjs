import test from 'node:test';
import assert from 'node:assert/strict';
import {guestSession,guestSaves,sessionEventsPath,answerIsFinal,guestDiscussionMarkup,withParam} from '../public/guest-play.js';
import {setLocale} from '../public/i18n.js';

const work={id:'work-1234',versionId:'11111111-2222-4333-8444-555555555555'};
const refusal=(status,code)=>Object.assign(new Error(code),{status,code});

test('a visitor\'s play is asked for the public way and opens whether or not it could be counted',async()=>{
  const calls=[],counted={id:'session-1',token:'t'.repeat(64),gameUrl:'/game/'+work.versionId+'?guest=1',expiresAt:'2026-12-23T12:00:00.000Z'};
  const ok=await guestSession(async(path,options)=>{calls.push({path,options});return counted;},work);
  assert.equal(ok,counted);assert.deepEqual(calls,[{path:'/api/public/sessions',options:{method:'POST',body:{workId:work.id,versionId:work.versionId}}}]);
  // Too many visitors this minute, a server error, no network: the work still opens, with nothing to post to.
  for(const error of [refusal(429,'GUEST_BUSY'),refusal(429,'RATE_LIMITED'),refusal(503,'STORAGE_UNAVAILABLE'),refusal(0,'NETWORK'),new TypeError('fetch failed')]){
    const uncounted=await guestSession(async()=>{throw error;},work,Date.parse('2026-12-23T11:00:00.000Z'));
    assert.deepEqual(uncounted,{id:null,token:'',gameUrl:'/game/'+work.versionId+'?guest=1',expiresAt:'2026-12-23T12:00:00.000Z'},'the saveless copy, asked for by name');
  }
  // "Sign in" is the one answer that is not worked around: the work is not open to visitors.
  await assert.rejects(guestSession(async()=>{throw refusal(401,'AUTH_REQUIRED');},work),error=>error.status===401);
});

test('a visitor\'s game runs with no save; the toolbar says so once, when the game first tries to save',async()=>{
  const note={textContent:'',hidden:true,dataset:{}},saves=guestSaves(note);
  assert.equal(saves.hasPending,false);assert.equal(note.hidden,true,'nothing is said before there is something to say');
  saves.receive({data:{level:'2'}});
  assert.equal(note.textContent,'未登录，进度不会保存');assert.equal(note.hidden,false);assert.equal(note.dataset.saveState,'guest');
  note.textContent='changed elsewhere';saves.receive({data:{level:'3'}});assert.equal(note.textContent,'changed elsewhere','said once');
  assert.equal(await saves.flush(),true);assert.equal(await saves.close(),undefined);saves.suspend();saves.discardPending();
  // A page that opens by itself (a hosted website) has no such place in its toolbar.
  const quiet=guestSaves(null);quiet.receive({data:{}});assert.equal(await quiet.flush(),true);
});

test('session events go to the route that matches who is playing, and final answers are not asked again',()=>{
  assert.equal(sessionEventsPath({id:'abc/1',guest:true}),'/api/public/sessions/abc%2F1/events');
  assert.equal(sessionEventsPath({id:'abc'}),'/api/sessions/abc/events');
  for(const status of [400,403,404,422]){assert.equal(answerIsFinal(refusal(status),false),true);assert.equal(answerIsFinal(refusal(status),true),true);}
  assert.equal(answerIsFinal(refusal(410),false),false);assert.equal(answerIsFinal(refusal(410),false,[410]),true);
  // An account's 401 may be a session that is being refreshed; a visitor's is the work having closed to visitors.
  for(const status of [401,429]){assert.equal(answerIsFinal(refusal(status),false),false,String(status));assert.equal(answerIsFinal(refusal(status),true),true,String(status));}
  for(const error of [refusal(500),refusal(503),refusal(0),new TypeError('fetch failed'),undefined])assert.equal(answerIsFinal(error,true),false);
});

test('where the discussion would be, a visitor is told it needs an account, with the way to sign in',t=>{
  t.after(()=>setLocale('zh-CN',{persist:false}));setLocale('zh-CN',{persist:false});
  const esc=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const markup=guestDiscussionMarkup({count:12,signInHref:'/auth/sign-in.html?return_to=%2Fsite.html%23%2Fwork%2Fa%3Fx%3D"1"',esc,n:String});
  assert.match(markup,/<h2>讨论<span>12<\/span><\/h2>/);assert.match(markup,/登录后可以查看和参与讨论。/);
  assert.match(markup,/<a class="button quiet" href="\/auth\/sign-in\.html\?return_to=[^"]*&quot;1&quot;" target="_top">登录 \/ 注册<\/a>/);
  assert.doesNotMatch(guestDiscussionMarkup({count:0,signInHref:'/a',esc,n:String}),/<span>/,'no count when there is nothing to count');
  setLocale('en',{persist:false});
  assert.doesNotMatch(guestDiscussionMarkup({count:3,signInHref:'/a',esc,n:String}),/[\u4e00-\u9fff]/);
});

test('a route keeps its own parameters when one more is added',()=>{
  assert.equal(withParam('/work/a','play','1'),'/work/a?play=1');
  assert.equal(withParam('/work/a?from=%2Ffeed','play','1'),'/work/a?from=%2Ffeed&play=1');
  assert.equal(withParam('/work/a?from=%2Ffeed&play=1','play','1'),'/work/a?from=%2Ffeed&play=1','not added twice');
  assert.equal(withParam('/work/a?from=%2Ffeed%3Fplay%3D1','discussion','1'),'/work/a?from=%2Ffeed%3Fplay%3D1&discussion=1');
});
