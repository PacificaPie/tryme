import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationState} from '../public/notification-state.js';
import {readFileSync} from 'node:fs';
import {notificationReturnPath,notificationHref,notificationTitle,notificationKindTabs,notificationAgo} from '../public/notifications.js';
import {setLocale} from '../public/i18n.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const row=(id=1)=>({id,kind:'work_like',actor:{id:'reader',name:'林夏',available:true},actorCount:3,unread:true,available:true,workId:'work-1'});
const data=(items=[row()],extra={})=>({recipientId:'owner',snapshot:items.at(-1)?.id||0,hasUnread:items.some(item=>item.unread),items,nextCursor:null,...extra});

test('opening and filtering are reads; marking persists only after confirmed success',async()=>{
  const calls=[],response=deferred();let writes=0;
  const model=createNotificationState({owner:'owner',api:(path,options)=>{calls.push({path,options});if(options.method==='POST'){writes++;return response.promise;}return Promise.resolve(data());}});
  await model.load();assert.equal(writes,0);assert.equal(model.state.items[0].unread,true);
  const marking=model.mark();assert.equal(model.state.hasUnread,true);assert.equal(model.state.items[0].unread,true);
  response.resolve(data([],{snapshot:1,hasUnread:false}));assert.equal(await marking,true);
  assert.equal(model.state.hasUnread,false);assert.equal(model.state.items[0].unread,false);
  assert.deepEqual(calls.at(-1).options.body,{expectedRecipientId:'owner',through:1});model.dispose();
});

test('failed read writes retain unread state and can retry idempotently',async()=>{
  let fail=true;
  const model=createNotificationState({owner:'owner',api:async(path,options)=>{if(options.method==='POST'){if(fail)throw Error('offline');return data([],{snapshot:1,hasUnread:false});}return data();}});
  await model.load();assert.equal(await model.mark(1),false);assert(model.state.hasUnread);assert(model.state.items[0].unread);assert.equal(model.state.error,'offline');
  fail=false;assert.equal(await model.mark(1),true);assert.equal(model.state.error,'');model.dispose();
});

test('a late list from the previous filter cannot overwrite the selected filter',async()=>{
  const slow=deferred();let calls=0;
  const model=createNotificationState({owner:'owner',api:()=>++calls===1?slow.promise:Promise.resolve(data([{...row(2),kind:'follow'}]))});
  const old=model.load({filter:'like'});await model.load({filter:'follow'});
  slow.resolve(data());await old;
  assert.equal(model.state.filter,'follow');assert.equal(model.state.items[0].kind,'follow');model.dispose();
});

test('late summary/list responses cannot undo a successful mark-read or consume a new-arrival red dot',async()=>{
  const slowList=deferred(),slowSummary=deferred();let lists=0;
  const model=createNotificationState({owner:'owner',api:async(path,options)=>{
    if(options.method==='POST')return data([],{snapshot:2,hasUnread:true});
    if(path.includes('/summary'))return slowSummary.promise;
    return ++lists===1?data():slowList.promise;
  }});
  await model.load();const oldList=model.load(),oldSummary=model.refreshSummary(true);
  await model.mark();assert(model.state.hasUnread);assert.equal(model.state.items[0].unread,false);
  slowList.resolve(data());slowSummary.resolve(data([],{snapshot:0,hasUnread:false}));await Promise.all([oldList,oldSummary]);
  assert(model.state.hasUnread);assert.equal(model.state.items[0].unread,false);model.dispose();
});

test('account switch or disposal isolates late responses and aborts pending transport',async()=>{
  const slow=deferred();let changes=0,signal;
  const model=createNotificationState({owner:'owner',api:(path,options)=>{signal=options.signal;return slow.promise;},onChange:()=>changes++});
  const loading=model.load();const count=changes;model.dispose();assert(signal.aborted);
  slow.resolve(data());await loading;assert.equal(changes,count);assert.deepEqual(model.state.items,[]);
  let invalidated=0;
  const stale=createNotificationState({owner:'owner',api:async()=>({...data(),recipientId:'other'}),onSessionChanged:()=>invalidated++});
  await stale.load();assert.equal(invalidated,1);assert.deepEqual(stale.state.items,[]);assert.equal(stale.state.hasUnread,false);
});

test('timeout is bounded, distinguishable from empty state and recoverable',async()=>{
  let recover=false;
  const model=createNotificationState({owner:'owner',timeoutMs:10,api:()=>recover?Promise.resolve(data([])):new Promise(()=>{})});
  await model.load();assert.match(model.state.error,/超时/);assert.equal(model.state.loaded,false);assert.equal(model.state.loading,false);
  recover=true;await model.load();assert.equal(model.state.loaded,true);assert.equal(model.state.error,'');assert.deepEqual(model.state.items,[]);model.dispose();
});

test('failed summary refresh keeps an existing unread badge and never invents an empty inbox',async()=>{
  let fail=false;
  const model=createNotificationState({owner:'owner',api:async()=>{if(fail)throw Error('offline');return data();}});
  await model.load();fail=true;await model.refreshSummary(true);
  assert.equal(model.state.summaryError,true);assert.equal(model.state.hasUnread,true);assert.equal(model.state.items.length,1);model.dispose();
});

test('older summary cannot erase a newer list badge or report a stale refresh failure',async()=>{
  for(const fail of [false,true]){
    const slow=deferred();
    const model=createNotificationState({owner:'owner',api:async path=>path.includes('/summary')?slow.promise:data([row(2)])});
    const old=model.refreshSummary(true);await model.load();
    if(fail)slow.reject(Error('offline'));else slow.resolve(data([],{snapshot:1,hasUnread:false}));
    await old;assert.equal(model.state.hasUnread,true);assert.equal(model.state.summaryError,false);assert.equal(model.state.items[0].unread,true);model.dispose();
  }
});

test('older list cannot replace a newer summary, including read changes without a new event sequence',async()=>{
  for(const hasUnread of [false,true]){
    const slow=deferred();
    const model=createNotificationState({owner:'owner',api:async path=>path.includes('/summary')?data([],{snapshot:2,hasUnread}):slow.promise});
    const old=model.load();await model.refreshSummary(true);
    slow.resolve(data([{...row(2),unread:!hasUnread}],{snapshot:2,hasUnread:!hasUnread}));await old;
    assert.equal(model.state.hasUnread,hasUnread);assert.equal(model.state.loaded,true);model.dispose();
  }
});

test('group member pagination is bounded by the API, deduplicated, and reset on refresh',async()=>{
  let members=0;
  const model=createNotificationState({owner:'owner',api:async path=>path.includes('/actors')?{recipientId:'owner',id:1,actors:++members===1?[{id:'a'},{id:'b'}]:[{id:'b'},{id:'c'}],nextCursor:members===1?'2':null}:data()});
  await model.load();await model.loadMembers(1);await model.loadMembers(1,true);
  assert.deepEqual(model.state.members.get(1).actors.map(a=>a.id),['a','b','c']);
  assert(model.state.items[0].unread,'Inspecting group actors does not implicitly mark the row read');
  await model.load();assert.equal(model.state.members.size,0);model.dispose();
});

test('deep links target the actual work/comment or person, never a card; unavailable targets have no link',()=>{
  const item={...row(),commentId:'comment / 1',kind:'reply'};
  const href=notificationHref(item,'/notifications?filter=comment');
  const params=new URLSearchParams(href.split('?')[1]);assert.equal(params.get('comment'),'comment / 1');assert.equal(params.get('from'),'/notifications?filter=comment');
  assert.equal(notificationHref({...item,available:false}),'');
  assert.equal(notificationHref({...row(),kind:'follow'}),'#/author/reader');
  setLocale('zh-CN');assert.equal(notificationTitle(row()),'林夏等 3 人赞了你的作品');
  setLocale('en');assert.equal(notificationTitle(row()),'林夏 and 2 others liked your work');setLocale('zh-CN');
});

// The bell's small window: three kinds, only what is new, and what it has shown counts as read.
const kinds=(comment=false,like=false,follow=false)=>({comment,like,follow});
test('the state knows which kinds are waiting, from a summary or a list, and nothing waiting means none',async()=>{
  let answer=data([row()],{unread:kinds(true,false,true)});
  const model=createNotificationState({owner:'owner',api:async()=>answer});
  assert.deepEqual(model.state.unread,kinds());
  await model.refreshSummary(true);assert.deepEqual(model.state.unread,kinds(true,false,true));
  answer=data([row()],{unread:kinds(false,true,false)});await model.load();assert.deepEqual(model.state.unread,kinds(false,true,false));
  // An answer that does not say which kinds leaves them as they were; one that says nothing is waiting clears them.
  answer=data([row()]);await model.load();assert.deepEqual(model.state.unread,kinds(false,true,false));
  answer=data([row()],{unread:{comment:'yes',like:true,follow:false}});await model.load();assert.deepEqual(model.state.unread,kinds(false,true,false));
  answer=data([],{snapshot:1,hasUnread:false,unread:kinds(true,true,true)});await model.load();assert.deepEqual(model.state.unread,kinds());
  model.dispose();
});

test('the unread list is asked for as such, and changing what is listed never shows the old rows meanwhile',async()=>{
  const paths=[],slow=deferred();let calls=0;
  const model=createNotificationState({owner:'owner',api:path=>{paths.push(path);return ++calls===3?slow.promise:Promise.resolve(data());}});
  await model.load({filter:'comment',unreadOnly:true});
  assert.equal(new URLSearchParams(paths[0].split('?')[1]).get('unread'),'1');assert.equal(model.state.unreadOnly,true);
  await model.load({filter:'like'});assert.equal(new URLSearchParams(paths[1].split('?')[1]).get('unread'),'1','The kind changes, the list stays the unread one');
  // Leaving for the full list drops the rows at once, before the answer is back.
  const full=model.load({filter:'like',unreadOnly:false});
  assert.equal(model.state.unreadOnly,false);assert.deepEqual(model.state.items,[]);assert.equal(model.state.loaded,false);
  slow.resolve(data());await full;assert.equal(new URLSearchParams(paths[2].split('?')[1]).has('unread'),false);assert.equal(model.state.items.length,1);
  // Asking afresh for the same list drops the rows too: a window that reopens does not flash what it showed last time.
  const again=model.load({fresh:true});assert.deepEqual(model.state.items,[]);await again;assert.equal(model.state.items.length,1);
  model.dispose();
});

test('what the unread list showed is marked read for that kind only, without holding the list',async()=>{
  const calls=[],write=deferred();
  const model=createNotificationState({owner:'owner',api:(path,options)=>{calls.push({path,options});return options.method==='POST'?write.promise:Promise.resolve(data([{...row(7),kind:'comment'}],{unread:kinds(true,true,false)}));}});
  // Nothing to do before a list is shown, or for the full list.
  assert.equal(await model.seen(),false);
  await model.load({filter:'comment'});assert.equal(await model.seen(),false);assert.equal(calls.filter(call=>call.options.method==='POST').length,0);
  await model.load({filter:'comment',unreadOnly:true});
  const seeing=model.seen();
  assert.equal(model.state.pending,false,'The tabs stay usable while it is saved');
  assert.deepEqual(calls.at(-1).options.body,{expectedRecipientId:'owner',through:7,filter:'comment'});assert.match(calls.at(-1).path,/\/api\/notifications\/read-all$/);
  write.resolve(data([],{snapshot:7,hasUnread:true,unread:kinds(false,true,false)}));assert.equal(await seeing,true);
  assert.deepEqual(model.state.unread,kinds(false,true,false));assert.equal(model.state.hasUnread,true);
  assert.equal(model.state.items.length,1,'The rows stay on screen');assert.equal(model.state.items[0].unread,false);
  assert.equal(await model.seen(),false,'Nothing unread is left to mark');assert.equal(calls.filter(call=>call.options.method==='POST').length,1);
  model.dispose();
});

test('nothing is marked read that was never shown: a list with more to come, a failed list, a work filter',async()=>{
  let answer=data([{...row(3),kind:'follow'}],{nextCursor:'more',unread:kinds(false,false,true)}),writes=0;
  const model=createNotificationState({owner:'owner',api:async(path,options)=>{if(options.method==='POST'){writes++;return data([],{snapshot:9,hasUnread:false});}if(answer instanceof Error)throw answer;return answer;}});
  await model.load({filter:'follow',unreadOnly:true});assert.equal(await model.seen(),false);
  answer=data([{...row(2),kind:'follow'}]);await model.load({more:true});assert.equal(model.state.items.length,2);
  assert.equal(await model.seen(),true,'Once the last page is on screen');assert.equal(writes,1);
  answer=Error('offline');await model.load({fresh:true});assert.equal(await model.seen(),false);
  answer=data([{...row(4),kind:'follow'}]);await model.load({work:'work-1',fresh:true});assert.equal(await model.seen(),false);assert.equal(writes,1);
  model.dispose();
});

test('a summary asked for before the window marked its kind read cannot bring the dot back; a failed write changes nothing',async()=>{
  const slowSummary=deferred();let fail=false;
  const model=createNotificationState({owner:'owner',api:async(path,options)=>{
    if(options.method==='POST'){if(fail)throw Error('offline');return data([],{snapshot:1,hasUnread:false,unread:kinds()});}
    return path.includes('/summary')?slowSummary.promise:data([{...row(1),kind:'comment'}],{unread:kinds(true)});
  }});
  await model.load({filter:'comment',unreadOnly:true});
  const old=model.refreshSummary(true);
  assert.equal(await model.seen(),true);assert.equal(model.state.hasUnread,false);
  slowSummary.resolve(data([],{snapshot:1,hasUnread:true,unread:kinds(true)}));await old;
  assert.equal(model.state.hasUnread,false);assert.deepEqual(model.state.unread,kinds());
  fail=true;await model.load({fresh:true});assert.equal(model.state.hasUnread,true);
  assert.equal(await model.seen(),false);assert.equal(model.state.hasUnread,true);assert.equal(model.state.items[0].unread,true);assert.equal(model.state.error,'','A missed save is retried the next time the window opens; it is not an error to show');
  model.dispose();
});

test('the window has the three kinds only; one with something new is lit, except the one on screen',()=>{
  setLocale('zh-CN');
  const tab=/<button type="button" data-notification-filter="(\w+)" data-focus-key="filter-(\w+)" aria-pressed="(true|false)"( class="is-lit" aria-label="([^"]+)")?( disabled)?><span class="notification-tab-name">([^<]+)(<span class="notification-tab-dot" aria-hidden="true"><\/span>)?<\/span><\/button>/g;
  const read=html=>[...html.matchAll(tab)].map(m=>({kind:m[1],key:m[2],pressed:m[3]==='true',label:m[5]||'',disabled:Boolean(m[6]),name:m[7],dot:Boolean(m[8])}));
  const html=notificationKindTabs({filter:'comment',unread:{comment:true,like:true,follow:false}}),tabs=read(html);
  assert.equal(tabs.map(tab=>tab.name).join(''),'评论点赞关注');assert.deepEqual(tabs.map(tab=>tab.kind),['comment','like','follow']);
  assert.equal(html.replace(tab,''),'','Nothing but the three tabs');assert.equal(tabs.length,3);
  // 评论 is on screen: its new rows are listed under it, so it carries no dot. 点赞 has something new and is lit. 关注 has nothing.
  assert.deepEqual(tabs.map(tab=>[tab.pressed,tab.dot,tab.label]),[[true,false,''],[false,true,'点赞，有新消息'],[false,false,'']]);
  assert.deepEqual(read(notificationKindTabs({filter:'follow',unread:{comment:true,like:false,follow:true}})).map(tab=>tab.dot),[true,false,false]);
  // Before the first summary there is nothing to light; while a read is being saved the tabs wait.
  assert.deepEqual(read(notificationKindTabs({filter:'comment'})).map(tab=>tab.dot),[false,false,false]);
  assert.deepEqual(read(notificationKindTabs({filter:'like',unread:{comment:true,like:true,follow:true}},{disabled:true})).map(tab=>tab.disabled),[true,true,true]);
  setLocale('en');
  const english=read(notificationKindTabs({filter:'like',unread:{comment:true,like:false,follow:false}}));
  assert.deepEqual(english.map(tab=>[tab.name,tab.label]),[['Comments','Comments, new activity'],['Likes',''],['Follows','']]);
  setLocale('zh-CN');
});

test('the window is tabs, what is new, and the way to everything; the full page keeps the rest and no longer leads to 历史互动',()=>{
  const source=readFileSync(new URL('../public/notifications.js',import.meta.url),'utf8'),styles=readFileSync(new URL('../public/notifications.css',import.meta.url),'utf8');
  const pane=source.slice(source.indexOf('function windowPane('),source.indexOf('function pane('));
  assert.match(pane,/fill\(target,`<nav class="notification-tabs" aria-label="\$\{t\('互动类型'\)\}">\$\{notificationKindTabs\(state,\{disabled:state\.pending\}\)\}<\/nav><div class="notification-records" aria-busy="\$\{state\.loading\}">\$\{windowRows\(state\)\}/);
  assert.match(pane,/<footer class="notification-footer"><a href="#\/notifications">\$\{t\('查看全部互动'\)\}<\/a><\/footer>`\);/);
  assert.doesNotMatch(pane,/notification-panel-heading|notification-mark|notification-refresh"|notification-close|全部已读|<h[1-6]/,'No heading, mark-all, refresh or close in the window');
  for(const text of ['没有新的评论','没有新的点赞','没有新的关注'])assert.match(pane,new RegExp("'"+text+"'"));
  // Opening: on the first kind with something new, asked for afresh as the unread list, then marked as seen.
  assert.match(source,/const current=model,first=kinds\.find\(key=>current\.state\.unread\[key\]\)\|\|'comment';/);
  assert.match(source,/current\.load\(\{filter:first,work:'',unreadOnly:true,fresh:true\}\)/);assert.match(source,/await current\.seen\(\);return;/);
  // A phone opens the same window; nothing sends it to the full page instead.
  assert.doesNotMatch(source,/matchMedia|addEventListener\('resize'/);
  assert.match(styles,/\.notification-popover\{position:absolute;right:0;top:calc\(100% \+ 10px\);z-index:45;width:368px;max-width:calc\(100vw - 32px\);/,'Under the bell, right edges aligned, never wider than the screen');
  assert.match(styles,/@media\(max-width:600px\)\{[^}]*\}\.notifications-page\{padding-inline:14px\}[^@]*\.notifications-page \.notification-row\{padding:18px 0\}/,'The phone rules that drop side padding belong to the full page only');
  // The full page asks for everything, and its footer is the unread status alone.
  assert.match(source,/model\?\.load\(\{filter:Object\.hasOwn\(filterNames,filter\)\?filter:'all',work,unreadOnly:false,fresh:true\}\);/);
  assert.doesNotMatch(source,/studio\/feedback|notification-history|历史记录|全部评论记录|历史私密反馈/);
  assert.match(styles,/\.notification-tabs button\.is-lit\{color:var\(--text\)\}|\.notification-tabs button:hover,\.notification-tabs button\.is-lit\{color:var\(--text\)\}/);
  assert.match(styles,/\.notification-tab-dot\{position:absolute;left:100%;top:-2px;margin-left:3px;width:6px;height:6px;border-radius:50%;background:#e23a2e\}/);
});

// The window is small: a short "how long ago" beside the title, one or two lines of what was said, and the work's name.
test('the window tells time the short way: just now, minutes, hours, days, then the date',()=>{
  const now=Date.parse('2026-12-04T12:00:00Z'),at=seconds=>new Date(now-seconds*1000).toISOString();
  setLocale('zh-CN');
  assert.equal(notificationAgo(at(5),now),'刚刚');assert.equal(notificationAgo(at(59),now),'刚刚');
  assert.equal(notificationAgo(at(60),now),'1分钟前');assert.equal(notificationAgo(at(59*60),now),'59分钟前');
  assert.equal(notificationAgo(at(3600),now),'1小时前');assert.equal(notificationAgo(at(23*3600+59*60),now),'23小时前');
  assert.equal(notificationAgo(at(86400),now),'1天前');assert.equal(notificationAgo(at(6*86400),now),'6天前');
  assert.equal(notificationAgo(at(7*86400),now),'11月27日');
  // A clock that runs ahead of the server's does not produce "in 3 minutes".
  assert.equal(notificationAgo(at(-180),now),'刚刚');
  assert.equal(notificationAgo('not a date',now),'');
  setLocale('en');assert.equal(notificationAgo(at(5),now),'Just now');assert.match(notificationAgo(at(180),now),/^3\s?m.* ago$/);assert.match(notificationAgo(at(7200),now),/^2\s?h.* ago$/);setLocale('zh-CN');
});

test('a row in the window is compact: title and time on one line, no unread dot, no version, no list of likers',()=>{
  const source=readFileSync(new URL('../public/notifications.js',import.meta.url),'utf8'),styles=readFileSync(new URL('../public/notifications.css',import.meta.url),'utf8');
  const rows=source.slice(source.indexOf('function windowRows('),source.indexOf('function windowPane('));
  assert.match(rows,/<span class="notification-line"><span class="notification-title">\$\{esc\(notificationTitle\(item\)\)\}<\/span><time datetime="\$\{esc\(item\.createdAt\)\}">\$\{esc\(notificationAgo\(item\.createdAt\)\)\}<\/time><\/span>/);
  assert.doesNotMatch(rows,/notification-unread|item\.version|版本未知|notification-members/,'What the window lists is new by definition, and it is too small for the rest');
  assert.match(rows,/data-notification-open="\$\{item\.id\}" data-focus-key="item-\$\{item\.id\}"/,'A row still opens what it is about');
  // The window itself: narrower and shorter than it was, with the tabs and the way to everything kept in view.
  assert.match(styles,/\.notification-popover\{position:absolute;right:0;top:calc\(100% \+ 10px\);z-index:45;width:368px;max-width:calc\(100vw - 32px\);max-height:min\(540px,calc\(100dvh - 96px\)\);/);
  assert.match(styles,/\.notification-tabs\{position:sticky;top:0;z-index:1;/);assert.match(styles,/\.notification-popover \.notification-footer\{position:sticky;bottom:0;/);
  assert.match(styles,/\.notification-popover \.notification-row\{grid-template-columns:32px minmax\(0,1fr\);gap:11px;padding:10px;border:0;border-radius:11px/);
  assert.match(styles,/\.notification-popover \.notification-title\{[^}]*font-size:13\.5px/);assert.match(styles,/\.notification-popover \.notification-body\{[^}]*font-size:13px[^}]*-webkit-line-clamp:2/);
});

test('notifications retain the work list origin across filters and detail links only for known origins',()=>{
  const state={filter:'comment',work:'work-1'};
  for(const origin of ['works','archive']){
    const back=notificationReturnPath(state,'/notifications?work=work-1&from='+origin);
    const href=notificationHref(row(),back);
    assert.equal(new URLSearchParams(href.split('?')[1]).get('from'),'/notifications?filter=comment&work=work-1&from='+origin);
  }
  assert.equal(notificationReturnPath(state,'/notifications?from=other'),'/notifications?filter=comment&work=work-1');
  assert.equal(notificationReturnPath({filter:'all',work:''}),'/notifications');
});

test('work activity refuses global reads but permits individual reads and unfiltered mark-all',async()=>{
  const writes=[];
  const model=createNotificationState({owner:'owner',api:async(path,options)=>{
    if(options.method==='POST')writes.push(path);
    return data();
  }});
  await model.load({work:'work-1',filter:'comment'});
  assert.equal(await model.mark(),false);
  assert.deepEqual(writes,[]);
  assert.equal(await model.mark(1),true);
  await model.load({work:'',filter:'all'});
  assert.equal(await model.mark(),true);
  assert.deepEqual(writes,['/api/notifications/1/read','/api/notifications/read-all']);
  model.dispose();
});

test('clearing work scope keeps only known studio origins',()=>{
  for(const origin of ['works','archive','unknown']){
    const path=notificationReturnPath({filter:'all',work:''},'/notifications?work=one&from='+origin);
    assert.equal(path,origin==='unknown'?'/notifications':'/notifications?from='+origin);
  }
});
