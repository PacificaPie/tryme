import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuestVisits,guestPromptCopy,GUEST_FIFTH_OPEN,GUEST_STORAGE_KEY} from '../public/guest-visits.js';
import {guestActor,GUEST_HEADER} from '../lib/funtrack/guest-play-routes.mjs';
import {setLocale} from '../public/i18n.js';

// What the product owner asked for on 2026-12-23: the first time a signed-out visitor clicks to play a
// game, suggest signing in (they may go on without it, and are told there is then no save); suggest it
// once more when they open a work for the fifth time; after that, nothing.

function memory(initial={}){
  const data=new Map(Object.entries(initial));
  return {data,getItem:key=>data.has(key)?data.get(key):null,setItem:(key,value)=>{data.set(key,String(value));},removeItem:key=>{data.delete(key);}};
}
const visits=(store,ids=['0f8fad5b-d9cb-469f-a165-70867728950e','11111111-2222-4333-8444-555555555555'])=>createGuestVisits({storage:()=>store,makeId:()=>ids.shift()});

test('a browser keeps one guest id, in the shape the server accepts',()=>{
  const store=memory(),first=visits(store);
  const id=first.id();assert.equal(id,'0f8fad5b-d9cb-469f-a165-70867728950e');assert.equal(first.id(),id);
  assert.equal(visits(store).id(),id,'another page of the same browser');
  assert.deepEqual(guestActor(new Headers({[GUEST_HEADER]:id})),{id:'guest:'+id,guest:true});
  // The built-in id maker gives that shape too.
  assert.notEqual(guestActor(new Headers({[GUEST_HEADER]:createGuestVisits({storage:()=>memory()}).id()})),null);
});

test('the first click to play is when signing in is suggested, once for this browser',()=>{
  const store=memory(),v=visits(store);
  assert.equal(v.beforePlay(),true);assert.equal(v.beforePlay(),false);assert.equal(v.beforePlay(),false);
  assert.equal(visits(store).beforePlay(),false,'not again on a later visit');
});

test('opening a work for the fifth time is when it is suggested once more, and never after',()=>{
  assert.equal(GUEST_FIFTH_OPEN,5);
  const store=memory(),v=visits(store);
  assert.equal(v.beforePlay(),true);
  const asked=[];for(let i=1;i<=12;i++)asked.push(v.opened());
  assert.deepEqual(asked,[false,false,false,false,true,false,false,false,false,false,false,false]);
  assert.equal(visits(store).opened(),false);assert.equal(visits(store).beforePlay(),false);
});

test('the count carries over visits, and the fifth open speaks for the first play when it comes first',()=>{
  const store=memory();
  for(let i=1;i<=4;i++)assert.equal(visits(store).opened(),false,'open '+i);
  const fifth=visits(store);assert.equal(fifth.opened(),true);
  // That suggestion already said there is no save without an account, so the first game does not ask again.
  assert.equal(fifth.beforePlay(),false);assert.equal(visits(store).beforePlay(),false);
});

test('the browser remembers whether it was last seen signed in, so a sign-in outage is not mistaken for a visitor',()=>{
  const store=memory(),v=visits(store);
  assert.equal(v.wasSignedIn(),false,'a browser nobody has signed in on');
  v.signedIn(true);assert.equal(v.wasSignedIn(),true);assert.equal(visits(store).wasSignedIn(),true,'on the next visit too');
  v.signedIn(true);v.signedIn(false);assert.equal(v.wasSignedIn(),false,'signing out is known as well');assert.equal(visits(store).wasSignedIn(),false);
  // Remembering it changes nothing else, and asking does not write.
  const fresh=memory(),quiet=visits(fresh);quiet.wasSignedIn();assert.equal(fresh.data.size,0);
  quiet.signedIn(false);assert.equal(fresh.data.size,0,'nothing to remember about a browser that was never signed in');
  quiet.signedIn(true);assert.equal(quiet.beforePlay(),true);assert.equal(quiet.wasSignedIn(),true);
});

test('what is kept is small and stops growing once both suggestions have been made',()=>{
  const store=memory(),v=visits(store);v.beforePlay();
  for(let i=0;i<50;i++)v.opened();
  const kept=JSON.parse(store.data.get(GUEST_STORAGE_KEY));
  assert.deepEqual(Object.keys(kept).sort(),['account','fifth','id','opens','play']);assert.equal(kept.account,false);assert.equal(kept.opens,GUEST_FIFTH_OPEN);assert.equal(kept.play,true);assert.equal(kept.fifth,true);
  assert.equal(store.data.size,1);
});

test('a browser that refuses storage, or holds something unreadable there, still gets an id and sensible suggestions',()=>{
  const refusing={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
  const a=createGuestVisits({storage:()=>refusing,makeId:()=>'0f8fad5b-d9cb-469f-a165-70867728950e'});
  assert.equal(a.id(),'0f8fad5b-d9cb-469f-a165-70867728950e');assert.equal(a.id(),a.id());
  assert.equal(a.beforePlay(),true);assert.equal(a.beforePlay(),false,'remembered for as long as the page is open');
  assert.deepEqual([1,2,3,4,5,6].map(()=>a.opened()),[false,false,false,false,true,false]);
  const none=createGuestVisits({storage:()=>{throw Error('no storage at all');},makeId:()=>'0f8fad5b-d9cb-469f-a165-70867728950e'});
  assert.equal(none.id(),'0f8fad5b-d9cb-469f-a165-70867728950e');assert.equal(none.beforePlay(),true);
  for(const junk of ['','not json','[]','null','{"id":"someone-else","opens":"many","play":"yes"}','{"id":"clerk:user_1","opens":-4}','{"opens":1e9,"fifth":true}']){
    const store=memory({[GUEST_STORAGE_KEY]:junk}),v=visits(store);
    assert.equal(v.id(),'0f8fad5b-d9cb-469f-a165-70867728950e',junk);
    assert.equal(typeof v.opened(),'boolean');assert.equal(typeof v.beforePlay(),'boolean');
    const kept=JSON.parse(store.data.get(GUEST_STORAGE_KEY));assert(Number.isInteger(kept.opens)&&kept.opens>=1&&kept.opens<=GUEST_FIFTH_OPEN,junk);
  }
});

test('the suggestions say what the owner asked them to say, in both languages',t=>{
  t.after(()=>setLocale('zh-CN',{persist:false}));
  setLocale('zh-CN',{persist:false});
  const play=guestPromptCopy('play',{category:'game'});
  assert.match(play.body,/不登录也能直接玩/);assert.match(play.body,/进度不会保存/);assert.equal(play.signIn,'登录 / 注册');assert.equal(play.stay,'不登录，直接玩');
  assert.match(guestPromptCopy('play',{category:'other'}).body,/不登录也能直接体验/);assert.equal(guestPromptCopy('play',{category:'other'}).stay,'不登录，直接体验');
  const fifth=guestPromptCopy('fifth');
  assert.match(fifth.body,/保存游戏进度/);assert.match(fifth.body,/不登录也可以继续逛/);assert.equal(fifth.stay,'继续逛');
  // Things an account is needed for say so, and offer no way round it.
  for(const kind of ['like','favorite','open']){const copy=guestPromptCopy(kind);assert.match(copy.title,/登录/);assert.equal(copy.stay,'取消');}
  for(const unknown of ['nonsense','comment',''])assert.throws(()=>guestPromptCopy(unknown));
  setLocale('en',{persist:false});
  const english=[guestPromptCopy('play',{category:'game'}),guestPromptCopy('play',{category:'other'}),guestPromptCopy('fifth'),guestPromptCopy('like'),guestPromptCopy('favorite'),guestPromptCopy('open')];
  for(const copy of english)for(const text of Object.values(copy))assert(!/[\u4e00-\u9fff]/.test(text),'untranslated: '+text);
  assert.match(english[0].body,/won.t be saved/i);
});
