import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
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
    me,routeNumber:1,visitRecorded:false,updateSnapshot:null,preview:null,draftOwner:me?.id||null,siteFrame:null,discussionPanel:null,sessionQueues:new Set(),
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
    frameableAddress:href=>frameable?href:'',mountSiteFrame:(area,options)=>{framed.push(options.url);return {dispose(){}};},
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
  // Going to sign in leaves this page; nothing is started under the way out.
  const leaving=page(website,{fifth:true,answer:'signin'});await leaving.context.renderWork(leaving.r,1);leaving.release();await leaving.settle();assert.deepEqual(leaving.started,[]);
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
  assert.match(start,/if\(startPending\)\{if\(auto\)queuedStart=\{work,route:routeNumber\};return;\}\n\s*\/\/[^\n]*\n\s*if\(!me&&!auto&&work\.source==='html'&&guestVisits\.beforePlay\(\)\)\{/,'asked before anything is started, and never for a page that opens by itself');
  assert.match(start,/await openGuestPrompt\('play',\{signInHref:signInTo\(withParam\(route\(\)\.raw,'play','1'\)\),category:work\.category\}\)==='signin'/,'signing in comes back to this work and starts it');
  assert.match(start,/const session=me\?await api\('\/api\/sessions',\{method:'POST',body:\{workId:work\.id,versionId:work\.versionId\}\}\):await guestSession\(api,work\),queue=makeQueue\(session,work\.id,ownerId,!me\);/);
  assert.match(start,/if\(!me&&error\.status===401\)void openGuestPrompt\('open',\{signInHref:signInTo\(withParam\(route\(\)\.raw,'play','1'\)\)\}\);else notify\(error\.message\);/);
  const saves=body('mountSaveSync');
  assert.match(saves,/^async function mountSaveSync\(session\)\{\n\s*\/\/[^\n]*\n\s*if\(!me\)return guestSaves\(\$\('\.game-save-state',session\.shell\)\);/,'no save is read or written for a visitor');
});

test('a visitor\'s events go to the public routes, are not retried once the answer is final, and an uncounted play posts nothing',()=>{
  assert.match(body('makeQueue'),/function makeQueue\(session,workId,ownerId,guest=false\)\{const queue=\{id:session\.id,token:session\.token,workId,ownerId,guest,/);
  const flush=body('flushSession');
  assert.match(flush,/if\(!queue\.id\)\{clearTimeout\(queue\.timer\);queue\.pending=\[\];sessionQueues\.delete\(queue\);return Promise\.resolve\(\);\}/);
  assert.match(flush,/await api\(sessionEventsPath\(queue\),\{method:'POST',body:\{token:queue\.token,events:batch\},keepalive:true\}\)/);
  assert.match(flush,/catch\(error\)\{if\(answerIsFinal\(error,queue\.guest,\[410\]\)\)\{queue\.pending=\[\];sessionQueues\.delete\(queue\);\}else queue\.attempts\+\+;\}/);
  const action=body('flushAction');
  assert.match(action,/const guest=!me;try\{const result=await api\(guest\?'\/api\/public\/events':'\/api\/events',\{method:'POST',body:item\.body,keepalive:true\}\);/);
  assert.match(action,/catch\(error\)\{if\(answerIsFinal\(error,guest\)\)\{actionQueue\.delete\(id\);return;\}/);
  // The parts named above are the tested ones.
  for(const part of [guestSession,guestSaves,sessionEventsPath,answerIsFinal])assert.equal(typeof part,'function');
  assert.match(text,/^import \{guestSession,guestSaves,sessionEventsPath,answerIsFinal,guestDiscussionMarkup,withParam\} from '\.\/guest-play\.js';$/m);
  assert.match(text,/^import \{createGuestVisits\} from '\.\/guest-visits\.js';$/m);assert.match(text,/^import \{openGuestPrompt\} from '\.\/guest-prompt\.js';$/m);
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
