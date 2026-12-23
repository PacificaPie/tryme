import test from 'node:test';
import assert from 'node:assert/strict';
import {beginEdit,inbox,inboxMarkup,migrateInbox} from '../public/card-inbox.js';

const draft={ids:['a','b'],signature:'Old',template:'city',backStyle:'ink'};
const preview={authorId:'alice',saveKey:'once',works:[{id:'a',versionId:'v2'}]};
function store(){
  const data=new Map();
  return {removeItem:key=>data.delete(key),getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
}
test('opening, previewing and reverting do not count as editing',()=>{
  const session=beginEdit('alice',draft,preview);
  assert.equal(session.changed(session.draft),false);
  session.preview.saveKey='other';
  assert.equal(session.changed(session.draft),false);
  for(const change of [{ids:['a']},{ids:['b','a']},{signature:''},{template:'new'},{backStyle:'paper'}]){
    assert(session.changed({...draft,...change}));
  }
  session.draft.ids.reverse();session.draft.ids.reverse();
  assert(!session.changed(session.draft));
  assert.equal(preview.saveKey,'once');
});
test('explicit draft saves are scoped, replace one entry only and preserve versioned selections',()=>{
  const db=store(),a=inbox(db,'alice'),b=inbox(db,'bob');
  assert.deepEqual(a.list(),[]);
  a.save('old',draft,preview);a.save('new',{...draft,ids:['c']},null);
  const next=beginEdit('alice',a.list()[0].draft,null,'new');
  next.draft.signature='Discard';
  assert.equal(a.list()[0].draft.signature,'Old');
  assert.deepEqual(b.list(),[]);assert.throws(()=>b.save('x',draft,preview));
  a.save('new',next.draft,null);assert.equal(a.list().length,2);
  a.finish('new');assert.deepEqual(a.list(),[{id:'old',draft,preview}]);
  db.setItem=()=>{throw Error('quota');};
  assert.throws(()=>a.save('new',draft,null));
  assert.deepEqual(a.list()[0].preview,preview);
});
test('inbox only appears with explicit entries and escapes user text',()=>{
  assert.match(inboxMarkup([],[],String),/暂无草稿/);
  const markup=inboxMarkup([{draft:{...draft,signature:'<unsafe>'}}],[{id:'a',name:'<title>'}],s=>s.replaceAll('<','&lt;'));
  assert.doesNotMatch(markup,/<unsafe>|<title>/);
  assert.match(markup,/data-open-edit="0"/);
});

test('finishing an older draft preserves its nested backup including pinned works',()=>{
  const box=inbox(store(),'alice');
  const previous={draft,preview};
  box.save('legacy',{...draft,previousDraft:previous},null);
  box.finish('legacy',previous);
  assert.deepEqual(box.list(),[{id:'legacy-previous',draft,preview}]);
});

test('draft page shows separate thumbnails without visible editing prose or external images',()=>{
  const items=[{draft:{template:'city',ids:['a','b'],signature:'Private line'}},{draft:{template:'city',ids:['b']}}];
  const works=[{id:'a',name:'Sky',coverUrl:'/media/valid-id'},{id:'b',name:'Sea',coverUrl:'https://outside.invalid/x'}];
  const markup=inboxMarkup(items,works,String);
  assert.equal((markup.match(/data-card-face-preview/g)||[]).length,2);
  assert.match(markup,/<section class="card-inbox">/);
  assert.match(markup,/href="#\/cards"/);
  assert.equal((markup.match(/data-open-edit=/g)||[]).length,2);
  assert.match(markup,/src="\/media\/valid-id"/);
  assert.doesNotMatch(markup,/outside.invalid|仅此标签页|Private line/);
  assert.doesNotMatch(markup.replace(/<[^>]+>/g,''),/继续编辑|名片中有/);
  assert.deepEqual(items[0].draft.ids,['a','b']);
});

test('tab inbox migrates once, survives reopening and never replaces another owner',async()=>{
  const tab=store(),db=store(),key='funtrack.card.inbox:alice';
  inbox(tab,'alice').save('d',draft,preview);
  const source=tab.getItem(key);
  await migrateInbox('alice',tab,db);
  assert.equal(tab.getItem(key),undefined);
  assert.deepEqual(inbox(db,'alice').list(),[{id:'d',draft,preview}]);
  assert.deepEqual(inbox(db,'bob').list(),[]);
  inbox(db,'alice').finish('d');
  tab.setItem(key,source);
  await migrateInbox('alice',tab,db);
  assert.deepEqual(inbox(db,'alice').list(),[]);
});
test('failed migration keeps the old tab copy intact',async()=>{
  const tab=store(),db=store();
  inbox(tab,'alice').save('d',draft,preview);
  db.setItem=()=>{throw Error('quota');};
  await assert.rejects(migrateInbox('alice',tab,db));
  assert.deepEqual(inbox(tab,'alice').list(),[{id:'d',draft,preview}]);
});
test('stale edits save separately and stale publication cannot delete a newer draft',()=>{
  const db=store(),box=inbox(db,'alice');
  box.save('d',draft,preview);
  const expected=JSON.stringify(box.list()[0]);
  box.save('d',{...draft,signature:'Newest'},preview,expected);
  assert.equal(box.save('d',draft,preview,expected),true);
  box.finish('d',null,expected);
  assert.deepEqual(box.list().map(item=>item.draft.signature),['Old','Newest']);
});

test('draft thumbnails use pinned covers and fall back to live covers for new selections',()=>{
  const item={draft:{...draft,update:{works:[{id:'a',coverUrl:'/media/pinned-cover'}]}}};
  const html=inboxMarkup([item],[{id:'a',coverUrl:'/media/newer-cover'},{id:'b',coverUrl:'/media/added-cover'}],String);
  assert.match(html,/pinned-cover/);
  assert.match(html,/added-cover/);
  assert.doesNotMatch(html,/newer-cover/);
});

test('card draft deletion is inside collapsed actions for account and legacy items',()=>{
  const draft={ids:[],signature:'example'};
  const html=inboxMarkup([{draft,revision:1},{draft}],[],String);
  const menus=[...html.matchAll(/<details class="draft-more" name="card-draft-actions">([\s\S]*?)<\/details>/g)];
  assert.equal(menus.length,2);
  assert.match(menus[0][1],/class="draft-remove" data-draft-action="0"/);
  assert.match(menus[1][1],/data-draft-action="1"/);
  assert.match(menus[1][1],/class="draft-remove" data-local-remove="1"/);
  assert.equal(html.match(/class="draft-remove"/g).length,2);
});

test('draft metadata distinguishes selection size and only displays a known edit time',()=>{
  const html=inboxMarkup([{draft,updatedAt:'2026-12-22T11:20:00Z'},{draft}],[],String);
  assert.match(html,/已选 2 件/);
  assert.equal(html.match(/class="draft-edited"/g).length,1);
  assert.doesNotMatch(html,/Invalid Date/);
});
