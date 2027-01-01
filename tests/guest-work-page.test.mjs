import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {embedFeedback} from '../public/site-frame.js';
import ts from 'typescript';
import {opensInline,playWording} from '../public/play-wording.js';
import {guestDiscussionMarkup,withParam,guestSession,guestSaves,sessionEventsPath,answerIsFinal} from '../public/guest-play.js';

// The work page as a signed-out visitor meets it (2026-12-23), run from the real site.js with the page
// around it stood in for. What the server lets a visitor open is tests/guest-play.test.mjs.
const text=readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
const source=ts.createSourceFile('site.js',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=name=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name).getText(source);
const game={id:'work-game-1',name:'Rain game',desc:'Catch the rain',source:'html',category:'game',authorName:'林间',authorAvatarUrl:'',coverUrl:'/api/public/works/work-game-1/cover',likesCount:3,commentsCount:12,viewsCount:40,versionId:'version-1234',version:'v2',createdAt:'2026-12-01T00:00:00.000Z'};
const website={...game,id:'work-site-1',name:'Notes',category:'website'};
const link={...game,id:'work-link-1',name:'Garden',source:'url',category:'website',url:'https://external.example/garden'};
const member=work=>({...work,authorId:'author-1',likedByMe:false,favoritedByMe:false,metadataId:'meta-1',revision:1});

function page(work,{me=null,path='/work/'+work.id+'?from=%2Ffeed',fifth=false,answer='stay',frameable=false}={}){
  const calls=[],html=[],posted=[],started=[],prompts=[],synced=[],opened=[],mounted=[],framed=[],nodes=new Map();
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{selector,innerHTML:'',hidden:false,listeners:new Map(),addEventListener(type,handler){this.listeners.set(type,handler);},scrollIntoView(){},focus(){}});return nodes.get(selector);};
  const [route,query='']=path.split('?'),r={path:route,raw:path,params:new URLSearchParams(query)};
  let release;const prompt=new Promise(resolve=>{release=()=>resolve(answer);});
  const context=vm.createContext({
    reach(){},phoneHeader:{matches:false},desktopPage:null,disposeHall:null,mountHall(){},recordPlay(){},mountDetail(){},gameDiscussion:{},browseOptions(){return {};},me,routeNumber:1,visitRecorded:false,updateSnapshot:null,preview:null,draftOwner:me?.id||null,siteFrame:null,discussionPanel:null,sessionQueues:new Set(),
    URLSearchParams,decodeURIComponent,encodeURIComponent,location:{origin:'https://site.test'},matchMedia:()=>({matches:true}),requestAnimationFrame:callback=>callback(),
    ApiError:class extends Error{constructor(message,status,code){super(message);this.status=status;this.code=code;}},
    api:async(target,options)=>{calls.push(target);
      if(target.endsWith('/embed'))return {embed:{allowed:frameable}};
      if(target.startsWith('/api/public/works/'))return {work};
      if(target.startsWith('/api/works/'))return {work:member(work)};
      if(target.startsWith('/api/discover'))return {works:[]};
      throw Object.assign(Error('Unexpected request '+target),{status:500});},
    canonicalPath:value=>value,safeExternal:value=>value||'',syncSocial:value=>synced.push(value),t:value=>value,esc:value=>String(value??''),n:String,date:value=>value,
    playIcon:()=>'',playWording,opensInline,workImage:()=>'<img>',workText:(field,value)=>value,authorHref:id=>'#/author/'+id,avatarMarkup:()=>'',originalWorkMarkup:()=>'',
    socialControls:()=>'<social>',commentIcon:()=>'',workCategoryLabel:value=>value,backLabel:()=>'back',workHref:()=>'#',
    applyHTML:markup=>{html.push(markup);return true;},postAction:(type,fields)=>posted.push({type,...fields}),startGame:(target,options={})=>started.push({id:target.id,...options}),
    $:node,$$:selector=>[node('all:'+selector)],notify(){},waitForPendingPlayStart:async()=>{},flushSession(){},updateDiscoveryWork(){},
    mountDiscussion:(target,options)=>{mounted.push(options);return {dispose(){}};},
    embedFeedback,frameableAddress:href=>frameable?href:'',mountSiteFrame:(area,options)=>{framed.push(options.url);return {dispose(){}};},
    updatePreviewWork:async()=>null,readMine:async()=>[],
    guestVisits:{opened:()=>{opened.push(1);return fifth;}},openGuestPrompt:(kind,options)=>{prompts.push({kind,...options});return prompt;},
    signInTo:target=>'/sign-in?to='+encodeURIComponent(target),guestDiscussionMarkup,withParam,
  });
  vm.runInContext(declaration('renderWork'),context);
  const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  return {context,r,calls,html,posted,started,prompts,synced,opened,mounted,framed,node,release,settle};
}

test('a visitor\'s work page is built from the public read alone and offers the work without any account-only parts',async()=>{
  const f=page(game);await f.context.renderWork(f.r,1);await f.settle();
  assert.deepEqual(f.calls,['/api/public/works/'+game.id],'no private read, no author list, no comments');
  const markup=f.html[0];
  assert.match(markup,/data-action="start-game" data-work="work-game-1"/);assert.match(markup,/开始试玩/);
  assert.match(markup,/<span class="detail-author">/);assert.doesNotMatch(markup,/#\/author\//);assert.doesNotMatch(markup,/undefined/);
  assert.doesNotMatch(markup,/owner-work-actions/,'a visitor is never shown the owner\'s links');assert.doesNotMatch(markup,/work-pinned/);
  assert.deepEqual(f.posted,[{type:'work_view',workId:game.id,versionId:game.versionId}]);assert.equal(f.context.visitRecorded,true);
  assert.equal(f.synced.length,1);assert.equal(f.synced[0].likedByMe,false,'the like count shows; the like itself needs an account');assert.equal(f.synced[0].likesCount,3);
  assert.deepEqual(f.mounted,[]);assert.equal(f.context.discussionPanel,null);
  const discussion=f.node('#discussion').innerHTML;
  assert.match(discussion,/登录后可以查看和参与讨论。/);assert.match(discussion,/<span>12<\/span>/);
  assert.match(discussion,/href="\/sign-in\?to=%2Fwork%2Fwork-game-1%3Ffrom%3D%252Ffeed%26discussion%3D1"/,'signing in from there comes back to the discussion');
  assert.deepEqual(f.opened,[1]);assert.deepEqual(f.prompts,[]);assert.deepEqual(f.started,[],'a game waits for its start button');
});

test('the address of a card or a preview does not send a visitor to private reads; a link asking to play starts the game',async()=>{
  const f=page(game,{path:'/work/'+game.id+'?from=%2Fcard%2Fcard-1&card=card-1&play=1'});await f.context.renderWork(f.r,1);await f.settle();
  assert.deepEqual(f.calls,['/api/public/works/'+game.id]);assert.deepEqual(f.started,[{id:game.id}]);
  const preview=page(game,{path:'/work/'+game.id+'?from=%2Fcards%2Fme%2Fpreview'});await preview.context.renderWork(preview.r,1);await preview.settle();
  assert.deepEqual(preview.calls,['/api/public/works/'+game.id]);
});

test('a hosted website opens by itself for a visitor, and a linked work keeps its way out and is framed when its site allows',async()=>{
  const site=page(website);await site.context.renderWork(site.r,1);await site.settle();
  assert.deepEqual(site.started,[{id:website.id,auto:true}]);assert.match(site.html[0],/<div class="work-launch" hidden>/);
  const out=page(link);await out.context.renderWork(out.r,1);await out.settle();
  assert.match(out.html[0],/<a class="button primary play-launch" href="https:\/\/external\.example\/garden" target="_blank" rel="noopener noreferrer" data-outbound="work-link-1" data-version="version-1234">/);
  assert.deepEqual(out.calls,['/api/public/works/'+link.id]);assert.deepEqual(out.started,[]);
  const framed=page(link,{frameable:true});await framed.context.renderWork(framed.r,1);await framed.settle();
  assert.deepEqual(framed.calls,['/api/public/works/'+link.id,'/api/public/works/'+link.id+'/embed']);assert.deepEqual(framed.framed,['https://external.example/garden']);
});

test('the fifth work a visitor opens suggests signing in before anything opens by itself, and goes on when they decline',async()=>{
  const f=page(website,{fifth:true});await f.context.renderWork(f.r,1);await f.settle();
  assert.equal(f.prompts.length,1);assert.equal(f.prompts[0].kind,'fifth');
  assert.equal(f.prompts[0].signInHref,'/sign-in?to='+encodeURIComponent('/work/'+website.id+'?from=%2Ffeed'));
  assert.deepEqual(f.started,[],'the page behind the suggestion stays still');
  assert.equal(f.html.length,1,'the work page itself is already there');
  f.release();await f.settle();assert.deepEqual(f.started,[{id:website.id,auto:true}]);
  // Going to sign in leaves the page with the suggestion still up: nothing is started under the way out.
  const leaving=page(website,{fifth:true});await leaving.context.renderWork(leaving.r,1);await leaving.settle();assert.deepEqual(leaving.started,[]);
  // The visitor moved on while it was showing: the old page starts nothing.
  const moved=page(website,{fifth:true});await moved.context.renderWork(moved.r,1);moved.context.routeNumber=2;moved.release();await moved.settle();assert.deepEqual(moved.started,[]);
  // A re-render of the same visit (a language switch) is not another open.
  const again=page(game,{fifth:true});await again.context.renderWork(again.r,1,false);await again.settle();assert.deepEqual(again.opened,[]);assert.deepEqual(again.prompts,[]);assert.deepEqual(again.posted,[]);
});

test('a signed-in visit is as it was: the private read, the discussion, the author\'s other works, and no suggestion',async()=>{
  const me={id:'viewer-1',name:'Viewer'},f=page(game,{me,fifth:true});await f.context.renderWork(f.r,1);await f.settle();
  assert.deepEqual(f.calls,['/api/works/'+game.id,'/api/discover?author=author-1&limit=4']);
  assert.match(f.html[0],/<a class="detail-author" href="#\/author\/author-1">/);
  assert.equal(f.mounted.length,1);assert.equal(f.mounted[0].user,me);assert.equal(f.node('#discussion').innerHTML,'');
  assert.deepEqual(f.opened,[]);assert.deepEqual(f.prompts,[]);
  const own=page(game,{me:{id:'author-1',name:'Author'}});await own.context.renderWork(own.r,1);assert.match(own.html[0],/owner-work-actions/);
});

// The rest of the visitor's path is short glue around tested parts (tests/guest-play-client.test.mjs,
// tests/guest-visits.test.mjs, tests/guest-prompt.test.mjs). These pin that the glue is in place.
const body=name=>declaration(name);
test('starting a game as a visitor: the suggestion first, then a play that needs no account and keeps no save',()=>{
  const start=body('startGame');
  assert.match(start,/if\(startPending\)\{\s*if\(auto\|\|\(!phoneHeader\.matches&&startPending\.route!==routeNumber\)\)queuedStart=\{work,route:routeNumber,auto\};\s*return;\s*\}\n\s*\/\/[^\n]*\n\s*if\(!me&&!auto&&work\.source==='html'&&guestVisits\.beforePlay\(\)\)\{/,'asked before anything is started, and never for a page that opens by itself');
  assert.match(start,/await openGuestPrompt\('play',\{signInHref:signInTo\(withParam\(route\(\)\.raw,'play','1'\)\),category:work\.category\}\);\n\s*if\(asked!==routeNumber\|\|startPending\)return;/,'signing in comes back to this work and starts it; a visitor who moved on meanwhile starts nothing');
  assert.match(start,/const session=me\?await api\('\/api\/sessions',\{method:'POST',body:\{workId:work\.id,versionId:work\.versionId\}\}\):await guestSession\(api,work\),queue=makeQueue\(session,work\.id,ownerId,!me\);/);
  assert.match(start,/if\(!me&&error\.status===401\)void guestRefused\(work\);else notify\(error\.message\);/);
  const saves=body('mountSaveSync');
  assert.match(saves,/^async function mountSaveSync\(session\)\{\n\s*\/\/[^\n]*\n\s*if\(!me\)return guestSaves\(\$\('\.game-save-state',session\.shell\)\);/,'no save is read or written for a visitor');
});

// The queues that carry a play's events and a page's actions, run from the real site.js.
function queues({me=null,answers=[]}={}){
  const calls=[],timers=[];let n=0;
  const refusal=status=>Object.assign(new Error('refused'),{status});
  const context=vm.createContext({me,sessionQueues:new Set(),actionQueue:new Map(),activeSession:null,performance:{now:()=>0},Date,Promise,Math,
    uid:()=>'event-'+String(++n).padStart(4,'0'),setTimeout:(callback,delay)=>{timers.push({callback,delay});return timers.length;},clearTimeout(){},
    api:async(path,options)=>{calls.push({path,body:options.body,keepalive:options.keepalive});const answer=answers.shift();
      if(typeof answer==='number')throw refusal(answer);
      return {accepted:(options.body.events||[]).map(event=>({clientEventId:event.id})),duplicates:[],receipt:{clientEventId:options.body.eventId}};},
    frozenAction:(id,type,fields)=>({eventId:id,type,...fields}),sessionEventsPath,answerIsFinal,endSession(){},
  });
  for(const name of ['makeQueue','enqueueSession','flushSession','postAction','flushAction','leavePage'])vm.runInContext(declaration(name),context);
  const settle=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
  const session=id=>({id,token:'t'.repeat(64),expiresAt:new Date(Date.now()+3600000).toISOString()});
  return {context,calls,timers,settle,session};
}
const paths=calls=>calls.map(call=>call.path).join(' ');

test('a visitor\'s play posts its events to the public route, an account\'s to its own, and an uncounted play posts nothing',async()=>{
  const guest=queues(),counted=guest.context.makeQueue(guest.session('s1'),'work-1',null,true);
  guest.context.enqueueSession(counted,'play_start');await guest.settle();
  assert.equal(paths(guest.calls),'/api/public/sessions/s1/events');assert.equal(guest.calls[0].body.token,'t'.repeat(64));
  assert.equal(guest.calls[0].body.events.map(event=>event.type+':'+event.seq).join(),'play_start:1');assert.equal(counted.pending.length,0);
  const uncounted=guest.context.makeQueue({id:null,token:'',expiresAt:guest.session().expiresAt},'work-1',null,true);
  guest.context.enqueueSession(uncounted,'play_start');guest.context.enqueueSession(uncounted,'session_end');await guest.settle();
  assert.equal(guest.calls.length,1,'nothing more was sent');assert.equal(uncounted.pending.length,0);assert.equal(guest.context.sessionQueues.has(uncounted),false);assert.equal(guest.timers.length,0);
  const account=queues({me:{id:'viewer-1'}}),mine=account.context.makeQueue(account.session('s2'),'work-1','viewer-1');
  account.context.enqueueSession(mine,'play_start');await account.settle();assert.equal(paths(account.calls),'/api/sessions/s2/events');
});

test('an answer that will not change is not asked again: "sign in" and "not recorded" for a visitor, never for an account',async()=>{
  for(const status of [401,429,404,410]){
    const f=queues({answers:[status]}),queue=f.context.makeQueue(f.session('s1'),'work-1',null,true);
    f.context.enqueueSession(queue,'play_start');await f.settle();
    assert.equal(queue.pending.length,0,String(status));assert.equal(f.context.sessionQueues.has(queue),false);assert.equal(f.timers.length,0,'no retry after '+status);
  }
  const outage=queues({answers:[503]}),waiting=outage.context.makeQueue(outage.session('s1'),'work-1',null,true);
  outage.context.enqueueSession(waiting,'play_start');await outage.settle();
  assert.equal(waiting.pending.length,1);assert.equal(outage.timers.length,1,'a failure that may pass is tried again');
  // An account's 401 can be a session being refreshed, so its events wait.
  const account=queues({me:{id:'viewer-1'},answers:[401]}),mine=account.context.makeQueue(account.session('s2'),'work-1','viewer-1');
  account.context.enqueueSession(mine,'play_start');await account.settle();assert.equal(mine.pending.length,1);assert.equal(account.timers.length,1);
});

test('a visitor\'s view and outbound click are posted to the public route and dropped when the answer is final',async()=>{
  const guest=queues();guest.context.postAction('work_view',{workId:'work-1',versionId:'version-1'});await guest.settle();
  assert.equal(paths(guest.calls),'/api/public/events');assert.deepEqual({...guest.calls[0].body},{eventId:'event-0001',type:'work_view',workId:'work-1',versionId:'version-1'});
  assert.equal(guest.context.actionQueue.size,0);
  for(const status of [401,429,422]){
    const f=queues({answers:[status]});f.context.postAction('outbound_click',{workId:'work-1'});await f.settle();
    assert.equal(f.context.actionQueue.size,0,String(status));assert.equal(f.timers.length,0,'no retry after '+status);
  }
  const account=queues({me:{id:'viewer-1'},answers:[401]});account.context.postAction('work_view',{workId:'work-1'});await account.settle();
  assert.equal(paths(account.calls),'/api/events');assert.equal(account.context.actionQueue.size,1,'an account\'s is kept and retried');assert.equal(account.timers.length,1);
});

test('leaving the page posts what is still waiting to the route that matches who was playing',async()=>{
  const f=queues(),counted=f.context.makeQueue(f.session('s1'),'work-1',null,true),uncounted=f.context.makeQueue({id:null,token:'',expiresAt:f.session().expiresAt},'work-1',null,true),mine=f.context.makeQueue(f.session('s2'),'work-1','viewer-1');
  // A batch is on its way when the page goes: flushSession will not send again, so the leave-taking does.
  for(const queue of [counted,uncounted,mine]){queue.pending.push({id:'left-'+queue.id,type:'session_end',seq:2});queue.inFlight=Promise.resolve();}
  f.context.leavePage();await f.settle();
  assert.deepEqual(f.calls.map(call=>call.path).sort(),['/api/public/sessions/s1/events','/api/sessions/s2/events']);
  assert(f.calls.every(call=>call.keepalive===true));assert(!paths(f.calls).includes('null'),'an uncounted play has nowhere to post');
});

test('"sign in" for a play the page offered: the page is read again when the work changed, and says so when only an account can start it',async()=>{
  const run=async({fresh,moved=false})=>{
    const calls=[],rendered=[],prompts=[];
    const context=vm.createContext({routeNumber:1,encodeURIComponent,route:()=>({raw:'/work/work-game-1?from=%2Ffeed'}),withParam,signInTo:target=>'/sign-in?to='+encodeURIComponent(target),
      api:async path=>{calls.push(path);if(moved)context.routeNumber=2;if(fresh instanceof Error)throw fresh;return {work:fresh};},
      renderRoute:options=>{rendered.push(options);},openGuestPrompt:(kind,options)=>{prompts.push({kind,...options});return new Promise(()=>{});}});
    vm.runInContext(declaration('guestRefused'),context);await context.guestRefused(game);
    return {calls,rendered,prompts};
  };
  // The author published a new version, or the work left the Feed: the page as it is now (a fresh one, or the sign-in page).
  for(const fresh of [{...game,versionId:'version-newer'},Object.assign(new Error('sign in'),{status:401}),Object.assign(new Error('offline'),{status:0})]){
    const f=await run({fresh});assert.deepEqual(f.calls,['/api/public/works/'+game.id]);assert.equal(f.rendered.length,1);assert.equal(f.rendered[0].localeOnly,true,'not counted as another open');assert.deepEqual(f.prompts,[]);
  }
  // Nothing changed: it is a work only an account can start.
  const same=await run({fresh:game});assert.deepEqual(same.rendered,[]);assert.equal(same.prompts.length,1);assert.equal(same.prompts[0].kind,'open');
  assert.equal(same.prompts[0].signInHref,'/sign-in?to='+encodeURIComponent('/work/work-game-1?from=%2Ffeed&play=1'));
  // The visitor moved on while it was being read: nothing happens on the new page.
  const gone=await run({fresh:game,moved:true});assert.deepEqual(gone.rendered,[]);assert.deepEqual(gone.prompts,[]);
});

test('checking who is signed in also records it for the next outage; a failed check records nothing',async()=>{
  const run=async answer=>{
    const seen=[],context=vm.createContext({me:'unset',authChecked:false,onboardingState:null,identity(){},guestVisits:{signedIn:value=>seen.push(value)},activateDrafts:async()=>{},migrateInbox:async()=>{},notify(){},t:value=>value,
      api:async()=>{if(answer instanceof Error)throw answer;return answer;}});
    vm.runInContext(declaration('loadMe'),context);let thrown=null;try{await context.loadMe();}catch(error){thrown=error;}
    return {seen,thrown,me:context.me,checked:context.authChecked};
  };
  assert.deepEqual((await run({user:{id:'viewer-1'}})).seen,[true]);
  const out=await run(Object.assign(new Error('sign in'),{status:401}));assert.deepEqual(out.seen,[false]);assert.equal(out.me,null);assert.equal(out.checked,true);
  const outage=await run(Object.assign(new Error('unavailable'),{status:503}));assert.deepEqual(outage.seen,[],'unknown stays unknown');assert.equal(outage.thrown.status,503);assert.equal(outage.checked,false);
});

test('the page takes its visitor parts from the tested modules',()=>{
  assert.match(text,/^import \{guestSession,guestSaves,sessionEventsPath,answerIsFinal,guestDiscussionMarkup,withParam\} from '\.\/guest-play\.js';$/m);
  assert.match(text,/^import \{createGuestVisits\} from '\.\/guest-visits\.js';$/m);assert.match(text,/^import \{openGuestPrompt,closeGuestPrompt\} from '\.\/guest-prompt\.js';$/m);
  assert.match(body('makeQueue'),/function makeQueue\(session,workId,ownerId,guest=false\)\{const queue=\{id:session\.id,token:session\.token,workId,ownerId,guest,/);
  for(const part of [guestSession,guestSaves])assert.equal(typeof part,'function');
  assert.match(text,/^window\.addEventListener\('pagehide',leavePage\);$/m);
});

test('liking and favouriting say they need an account instead of failing quietly',()=>{
  assert.match(body('toggleLike'),/^async function toggleLike\(id\)\{\n\s*if\(!me\)\{void openGuestPrompt\('like',\{signInHref:signInTo\(route\(\)\.raw\)\}\);return;\}/);
  assert.match(text,/const favorites=createFavoriteControls\(\{api,notify,owner:\(\)=>draftOwner,signedOut:\(\)=>\{void openGuestPrompt\('favorite',\{signInHref:signInTo\(route\(\)\.raw\)\}\);\}\}\);/);
});

test('signing in from a suggestion works before, and without, the sign-in service\'s settings',()=>{
  const calls=[],context=vm.createContext({encodeURIComponent,getAuthConfig:()=>({provider:context.provider}),authURL:(action,target)=>{calls.push([action,target]);return '/auth/sign-in.html?via=service';},provider:'unknown'});
  vm.runInContext(declaration('signInTo'),context);
  assert.equal(context.signInTo('/work/a?from=%2Ffeed&play=1'),'/auth/sign-in.html?return_to='+encodeURIComponent('/site.html#/work/a?from=%2Ffeed&play=1'));assert.deepEqual(calls,[]);
  context.provider='clerk';assert.equal(context.signInTo('/work/a'),'/auth/sign-in.html?via=service');assert.deepEqual(calls,[['sign-in','/site.html#/work/a']]);
});

test('a tile says what opening the work does, for a visitor as for anyone, and never asks them to sign in first',async()=>{
  const {createWorkTiles}=await import('../public/work-tiles.js');
  const {workTile}=createWorkTiles(),action=markup=>/<span class="cover-action" aria-hidden="true">(.*?)<\/span><\/div>/.exec(markup)[1].replace(/<svg.*?<\/svg>/,'');
  assert.equal(action(workTile(game,{feed:true})),'试玩');assert.equal(action(workTile(website,{feed:true})),'浏览网站');assert.equal(action(workTile({...game,category:'other'},{feed:true})),'开始体验');
  assert.equal(action(workTile(game)),'查看作品 ↗');
  for(const markup of [workTile(game,{feed:true}),workTile(game),workTile(link,{feed:true})])assert.doesNotMatch(markup,/登录后试玩/);
  assert.doesNotMatch(readFileSync(new URL('../public/work-tiles.js',import.meta.url),'utf8'),/登录后试玩|signedIn/);
});

test('mobile taps and desktop auto-open use the same embed decision for guests and members',async()=>{
  for(const phone of [true,false])for(const me of [null,{id:'reader'}]){
    const f=page({...link,category:'game'},{me,frameable:true});
    const notices=[],button=f.node('.work-launch .play-launch'),recent=[];
    f.context.recordPlay=(account,work)=>recent.push([account,work.id]);
    f.context.notify=text=>notices.push(text);
    f.context.document={documentElement:{hasAttribute:()=>phone}};
    Object.assign(button,{setAttribute(){},removeAttribute(){}});
    let embed={allowed:false,reason:'UNREACHABLE'};
    const request=f.context.api;
    const endpoint=(me?'/api/works/':'/api/public/works/')+link.id+'/embed';
    f.context.api=target=>target===endpoint?{embed}:request(target);
    const click=async node=>{node.listeners.get('click')({preventDefault(){},stopPropagation(){}});await f.settle();};
    await f.context.renderWork(f.r,1);await f.settle();
    if(phone)await click(button);
    const feedback=()=>phone?notices.at(-1):f.node('.embed-message').textContent;
    assert.match(feedback(),/重试/);
    assert.deepEqual(recent,[]);
    assert.deepEqual(f.framed,[]);
    embed={allowed:true};
    await click(phone?button:f.node('.embed-retry'));
    assert.deepEqual(f.framed,[link.url]);
    assert.deepEqual(recent,phone?[]:[[me?.id||'guest',link.id]]);
    assert.equal(f.node('all:.work-launch').hidden,true);
  }
});
