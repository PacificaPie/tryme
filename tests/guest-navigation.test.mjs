import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {pcSurface} from '../public/pc-gallery.js';
import {creatorRoute} from '../public/pc-creator.js';
import {workspaceSection} from '../public/creator-workspace.js';
import {isIntroRoute} from '../public/landing/route.js';
import {safeAuthReturnTo} from '../public/auth-client.js';
import {createPublishedCardPrompt} from '../public/published-card-prompt.js';

const source=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=name=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name).getText(source);
test('public Feed fetch is independent of Clerk availability and sends neither session credentials nor Bearer tokens',async()=>{
  const calls=[];let authCalls=0;
  const context=vm.createContext({FormData,draftOwner:null,assertAuthAccount(){},ApiError:Error,authHeaders:async()=>{authCalls++;throw Error('Clerk unavailable');},fetch:async(path,options)=>{calls.push({path,options});return Response.json({works:[]});}});
  vm.runInContext(declaration('api'),context);
  assert.deepEqual(JSON.parse(JSON.stringify(await context.api('/api/public/discover?q=rain'))),{works:[]});
  assert.equal(authCalls,0);assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.headers.Authorization,undefined);
  await assert.rejects(context.api('/api/works'),/Clerk unavailable/);assert.equal(authCalls,1);assert.equal(calls.length,1);
  // Since 2026-12-23 a visitor's play and view are posted the same anonymous way, under the id their browser keeps.
  context.guestVisits={id:()=>'0f8fad5b-d9cb-469f-a165-70867728950e'};
  await context.api('/api/public/sessions',{method:'POST',body:{workId:'work-1234'}});
  assert.equal(authCalls,1,'posting a play does not wait for the sign-in service either');
  const posted=calls.at(-1);assert.equal(posted.path,'/api/public/sessions');assert.equal(posted.options.credentials,'omit');
  assert.equal(posted.options.headers['X-Funtrack-Guest'],'0f8fad5b-d9cb-469f-a165-70867728950e');assert.equal(posted.options.headers['X-Funtrack-CSRF'],'1');
  assert.equal(posted.options.headers.Authorization,undefined);assert.equal(posted.options.body,JSON.stringify({workId:'work-1234'}));
  assert.equal(calls[0].options.headers['X-Funtrack-Guest'],undefined,'a read names no one, not even a guest');
  // Nothing else under that prefix is anonymous: an unexpected method goes through sign-in like any private call.
  for(const method of ['PATCH','PUT','DELETE'])await assert.rejects(context.api('/api/public/works/work-1234',{method}),/Clerk unavailable/);
  assert.equal(calls.length,2);
});

function routeFixture(path,{authFailure=false,wasSignedIn=false}={}){
  const rendered=[],discovered=[],worked=[],closed=[],r={path:path.split('?')[0],raw:path,params:new URLSearchParams(path.split('?')[1]||'')};
  const context=vm.createContext({
    me:null,authChecked:false,routeNumber:0,location:{hash:'#'+path,replace(){throw Error('Unexpected redirect');}},legacyPublicCardPath:()=>null,visitRecorded:false,
    route:()=>r,siteFrame:null,discussionPanel:null,publishUploadDraft:null,publishWizard:null,publishDesc:null,publishedExternalCover:null,publishedAutoCover:null,publishedAutoPreview:null,publishedVideos:null,publishAvailability:null,analyticsPanel:null,discoveryPanel:null,creatorPanel:null,templateExperiencePanel:null,
    notificationPage:null,notificationCenter:{onRoute(){}},onboardingPanel:null,onboardingState:null,cardStatsPanel:null,cardFaceStep:null,cardFacePreview:null,cardActionMenus:null,intro:null,isIntroRoute,document:{documentElement:{dataset:{},classList:{remove(){},add(){}}}},
    desktopPage:null,disposeHall:null,pcSurface,creatorRoute,workspaceSection,syncHeaderFade(){},syncCreatorBack(){},publishedCardPrompt:createPublishedCardPrompt(),
    currentRoute:'',currentGallery:null,activeVisit:null,visitScroll:new Map(),scrolls:new Map(),finishRouteLoading:null,main:{},
    stopBuildPolling(){},disposeVersioning(){},disposeWorkEdit(){},disposePublicationControls(){},endSession(){},$$:()=>[],syncNavigation(){},identity(){},
    beginRouteLoading:()=>()=>{},pageSkeleton:()=>'',t:x=>x,ApiError:class extends Error{constructor(message,status){super(message);this.status=status;}},
    loadMe:async()=>{if(authFailure)throw Object.assign(Error('Auth service unavailable'),{status:503});context.authChecked=true;},
    applyHTML:html=>rendered.push(html),pageError:error=>'error:'+error.status,
    loadRouteTools:async()=>{},renderDiscover:async()=>discovered.push(r),
    guestVisits:{wasSignedIn:()=>wasSignedIn},closeGuestPrompt:()=>closed.push(1),
    renderWork:async(...args)=>{worked.push(args);},renderPublish:()=>{throw Error('Publishing must stay gated');},renderCards:()=>{throw Error('Card workspace must stay gated');},
  });
  vm.runInContext(declaration('renderRoute'),context);return {context,rendered,discovered,worked,closed};
}
test('signed-out Feed and work pages render while publishing, cards and followed Feed keep their login gate and return context',async()=>{
  const feed=routeFixture('/feed?q=rain&sort=newest');await feed.context.renderRoute();assert.equal(feed.discovered.length,1);assert.deepEqual(feed.rendered,[]);
  // 2026-12-23: opening a work no longer needs an account. Which works a visitor may open is the server's answer (tests/guest-play.test.mjs).
  for(const path of ['/work/game-1234?from=%2Ffeed%3Fq%3Drain','/work/game-1234','/work/game-1234?from=%2Fcard%2Fabc&card=abc&play=1']){
    const page=routeFixture(path);await page.context.renderRoute();
    assert.equal(page.worked.length,1,path);assert.deepEqual(page.rendered,[],path);assert.deepEqual(page.discovered,[]);
    assert.equal(page.worked[0][0].raw,path);
  }
  for(const path of ['/publish','/cards','/cards/me','/feed?following=1','/studio/works','/studio/data','/notifications','/studio/feedback','/favorites','/following','/author/someone','/works/game-1234','/workshop']){
    const f=routeFixture(path);await f.context.renderRoute();assert.deepEqual(f.rendered,['error:401'],path);assert.deepEqual(f.discovered,[]);assert.deepEqual(f.worked,[],path);
    const target='/site.html#'+path;assert.equal(safeAuthReturnTo(target,'https://site.test'),target);
  }
});
test('an auth outage does not block public Feed or a visitor\'s work page, and does not open private pages',async()=>{
  const feed=routeFixture('/feed',{authFailure:true});await feed.context.renderRoute();assert.equal(feed.discovered.length,1);
  const privatePage=routeFixture('/publish',{authFailure:true});await privatePage.context.renderRoute();assert.deepEqual(privatePage.rendered,['error:503']);
  const work=routeFixture('/work/game-1234?from=%2Ffeed',{authFailure:true});await work.context.renderRoute();assert.equal(work.worked.length,1);assert.deepEqual(work.rendered,[]);
  assert.equal(work.context.authChecked,false,'the next page asks the sign-in service again');
  // A browser last seen signed in is not treated as a visitor because the sign-in service could not answer:
  // its player would start from nothing, and this sitting's progress would go nowhere. It gets the retry it always had.
  const account=routeFixture('/work/game-1234?from=%2Ffeed',{authFailure:true,wasSignedIn:true});await account.context.renderRoute();
  assert.deepEqual(account.worked,[]);assert.deepEqual(account.rendered,['error:503']);
  // Every change of page takes down a sign-in suggestion left open on the one before.
  assert.deepEqual(feed.closed,[1]);assert.deepEqual(work.closed,[1]);assert.deepEqual(privatePage.closed,[1]);
});

test('leaving while route resources load prevents the departed page from mounting',async()=>{
  const f=routeFixture('/feed');let release;
  f.context.loadRouteTools=()=>new Promise(resolve=>{release=resolve;});
  const pending=f.context.renderRoute();
  for(let i=0;i<4;i++)await Promise.resolve();
  assert.equal(typeof release,'function');
  f.context.routeNumber++;release();await pending;
  assert.deepEqual(f.discovered,[]);assert.deepEqual(f.rendered,[]);
});
