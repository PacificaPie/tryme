import {inbox,inboxMarkup} from '../public/card-inbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {avatarMarkup} from '../public/avatars.js';
import {emptyState} from '../public/empty-state.js';
import {cardShareText} from '../public/sharing.js';
import {publicCardPath} from '../public/public-card-links.js';
import {hasCardDraft} from '../public/card-addition.js';
import {renderCardWorkspace} from '../public/card-workspace.js';
import {t,setLocale} from '../public/i18n.js';
import '../public/site.messages.js';
import '../public/creator-social.messages.js';

const source=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const tileSource=ts.createSourceFile('work-tiles.js',readFileSync(new URL('../public/work-tiles.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const functions=['identity','renderCards','renderFollowing','cardsPage','head','empty','safeCover'].map(name=>{
  const module=name==='safeCover'?tileSource:source;
  const node=module.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);assert(node,name);return node.getText(module).replace(/^export /,'');
}).join('\n');
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const deferred=()=>{let resolve,reject;const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});return {promise,resolve,reject};};
const ownCard={id:'71160f2c-1946-4d96-a85c-bfdaf5940fe8',authorId:'my/id',name:'My saved card',bio:'Snapshot bio',works:[{coverUrl:'/media/own-work'}]};
const otherCard={id:'81160f2c-1946-4d96-a85c-bfdaf5940fe8',authorId:'someone-else',name:'Other saved card',headline:'Creator',works:[{coverUrl:'https://foreign.test/track'},...Array.from({length:4},(_,i)=>({coverUrl:'/media/work-'+i}))]};

function siteFixture(){
  const requests=[],renders=[],mounts=[],workspaces=[],identity={innerHTML:''},directory={isConnected:true},context=vm.createContext({
    inbox,inboxMarkup,readAccountDrafts:async()=>[],mountDraftFaces(){return {dispose(){}};},draftOwner:'my/id',localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null},readMine:async()=>[], $$:()=>[],
    main:{querySelector:()=>null},cardActionMenus:null,bindDraftMenus(){},cardFacePreview:null,mountLiveCardFace(){return {dispose(){}};},notificationCenter:{setUser(){}},hasCardDraft,cardDraft:{ids:[],template:'wall'},preview:null,t,esc,avatarMarkup,emptyState,cardShareText,publicCardPath,URL,
    me:{id:'my/id',name:'Profile <name>',avatarUrl:'/avatars/moon.svg'},onboardingState:null,routeNumber:1,creatorPanel:null,
    route:()=>({path:'/cards'}),location:{origin:'https://funtrack.test'},
    api:url=>{const pending=deferred();requests.push({url,...pending});return pending.promise;},
    applyHTML:(html,number)=>{renders.push({html,number});return number===context.routeNumber;},
    $:selector=>selector==='#identity'?identity:selector==='.creator-directory-page'?directory:null,
    mountCreatorDirectory:(root,options)=>{const panel={dispose(){}};mounts.push({root,options,panel});return panel;},
    renderCardWorkspace:options=>{workspaces.push(options);return '<section data-card-workspace></section>';},
    authURL:(action,target)=>'/auth/'+action+'?return_to='+encodeURIComponent(target),
    getAuthConfig:()=>({provider:'clerk'}),signinURL:()=>'/auth/sign-in',
  });
  vm.runInContext(functions,context);
  return {context,requests,renders,mounts,workspaces,identity,directory};
}

test('header uses the brand to return home and keeps creation in its dedicated menu',()=>{
  const shell=readFileSync(new URL('../public/site.html',import.meta.url),'utf8');
  assert.doesNotMatch(shell,/<nav aria-label="主导航">/);
  assert.match(shell,/<a class="brand" href="#\/"/);
  assert.match(shell,/id="creation-menu"/);
});

test('the notification entry comes after the account control, last in the header',()=>{
  const shell=readFileSync(new URL('../public/site.html',import.meta.url),'utf8');
  const actions=/<div class="header-actions">(.*?)<\/div><\/header>/.exec(shell)[1];
  assert.deepEqual([...actions.matchAll(/<div id="([\w-]+)"/g)].map(match=>match[1]),['creation-menu','identity','notification-entry']);
});

test('the creation menu leads to the publish flow and to the card workspace, not into the middle of the card builder',async()=>{
  const {creationMenuMarkup}=await import('../public/creation-menu.js');
  const markup=creationMenuMarkup();
  assert.deepEqual([...markup.matchAll(/<a href="([^"]+)"/g)].map(match=>match[1]),['#/publish','#/cards']);
  assert.doesNotMatch(markup,/<a [^>]*\bhidden\b/);
  assert.doesNotMatch(markup,/#\/cards\/me/);
});

test('the card tab loads only the current owner card and passes sharing details into its workspace',async()=>{
  const f=siteFixture(),pending=f.context.renderCards(1);
  assert.deepEqual(f.requests.map(request=>request.url),['/api/cards/me']);
  f.requests[0].resolve({card:ownCard});await pending;
  assert.equal(f.renders.length,1);assert.equal(f.workspaces.length,1);
  const options=f.workspaces[0];assert.equal(options.card,ownCard);assert.equal(options.user,f.context.me);
  assert.equal(options.shareURL,'https://funtrack.test/c/'+ownCard.id);assert.equal(options.shareText,cardShareText(ownCard,true));
  assert.equal(options.esc('<name>'),'&lt;name&gt;');assert.equal(options.safeCover('https://foreign.test/track'),'');
  assert.match(f.renders[0].html,/class="page card-workspace-page"/);assert.match(f.renders[0].html,/data-card-workspace/);
  assert.deepEqual(f.requests.map(request=>request.url),['/api/cards/me'],'The workspace does not query the global saved-card listing');
});

test('a missing current card opens the empty workspace while service or authorization failures propagate',async()=>{
  const f=siteFixture(),pending=f.context.renderCards(1);
  f.requests[0].reject(Object.assign(new Error('No saved card'),{status:404}));await pending;
  assert.equal(f.workspaces.length,1);assert.equal(f.workspaces[0].card,null);
  assert.equal(f.workspaces[0].shareURL,'');assert.equal(f.workspaces[0].shareText,'');assert.equal(f.renders.length,1);
  for(const status of [401,403,503]){
    const failed=siteFixture(),loading=failed.context.renderCards(1),error=Object.assign(new Error('Cannot load card'),{status});
    failed.requests[0].reject(error);await assert.rejects(loading,cause=>cause===error);
    assert.equal(failed.renders.length,0);assert.equal(failed.workspaces.length,0);
  }
});

test('the real workspace exposes management only for the owner and never renders a foreign card returned as current',async()=>{
  setLocale('zh-CN');
  for(const card of [ownCard,otherCard]){
    const f=siteFixture();f.context.renderCardWorkspace=renderCardWorkspace;
    const pending=f.context.renderCards(1);f.requests[0].resolve({card});await pending;
    const html=f.renders[0].html;
    if(card===ownCard){
      assert(html.includes('data-delete-card="'+ownCard.id+'"'));assert(html.includes('href="#/card/'+ownCard.id+'"'));
      assert(html.includes('data-share-url="https://funtrack.test/c/'+ownCard.id+'"'));assert(html.includes(ownCard.name));
    }else{
      assert.doesNotMatch(html,/data-delete-card|data-share-url|Other saved card|someone-else|foreign\.test/);
      assert(!html.includes(otherCard.id));assert.match(html,/制作你的第一张名片/);
    }
    // One entry, making the card: no template is listed and no sample is linked.
    assert.doesNotMatch(html,/看看名片长什么样|#\/cards\/templates\/|card-workspace-sample/);
    assert.deepEqual(f.requests.map(request=>request.url),['/api/cards/me']);
  }
});

test('late cards responses cannot replace a newer route or another account’s page',async()=>{
  for(const change of ['route','account','signed-out']){
    const f=siteFixture(),pending=f.context.renderCards(1);
    if(change==='route')f.context.routeNumber=2;
    else if(change==='account')f.context.me={id:'someone-else'};
    else f.context.me=null;
    f.requests[0].resolve({card:ownCard});await pending;
    assert.equal(f.renders.length,0,change);assert.equal(f.workspaces.length,0,change);
  }
});

test('the avatar menu exposes personal profile and following separately from card browsing',()=>{
  setLocale('zh-CN');const f=siteFixture();f.context.identity();const html=f.identity.innerHTML;
  assert.match(html,/<a href="#\/author\/my%2Fid">个人主页<\/a>/);
  assert.match(html,/<a href="#\/following">关注列表<\/a>/);
  assert.match(html,/<a href="#\/following">关注列表<\/a>\s*<a href="#\/favorites">我的收藏<\/a>\s*<\/div>/,'Favourites sit with the personal entries, not under creation');
  // Fewer entries (PM meeting 4): profile editing lives on the profile page, cards under the creator centre and the + menu.
  assert.doesNotMatch(html,/data-edit-profile|编辑个人资料/);assert.doesNotMatch(html,/href="#\/cards"|我的名片/);
  assert.match(html,/href="#\/studio\/works"/);
  assert.match(html,/\/avatars\/moon\.svg/);assert.match(html,/Profile &lt;name&gt;/);
  assert.doesNotMatch(html,/#\/cards\?following|#\/creators/);
  assert.match(html,/aria-label="账号菜单：Profile &lt;name&gt;"/);
  assert.match(html,/>创作入门<\/a>/);assert.doesNotMatch(html,/>开始创作<\/a>/);
  f.context.onboardingState={creatorReady:true};f.context.identity();
  assert.doesNotMatch(f.identity.innerHTML,/#\/welcome/);
  assert.match(f.identity.innerHTML,/#\/studio\/works/);assert.doesNotMatch(f.identity.innerHTML,/#\/cards/);
  f.context.onboardingState={creatorReady:false,needsCreatorProfile:true};f.context.identity();
  assert.match(f.identity.innerHTML,/#\/welcome/,'New creators retain the optional introduction');
  f.context.me=null;f.context.identity();assert.doesNotMatch(f.identity.innerHTML,/account-menu|#\/following|#\/favorites|#\/author\//);
});

test('the following route mounts its own directory without replacing the card renderer',async()=>{
  const f=siteFixture();await f.context.renderFollowing({path:'/following'},1);
  assert.equal(f.mounts.length,1);assert.equal(f.mounts[0].root,f.directory);
  assert.equal(f.mounts[0].options.me.id,'my/id');assert.equal(f.context.creatorPanel,f.mounts[0].panel);
  assert.deepEqual(f.requests,[],'The following module, not the saved-card endpoint, owns this page');
  const stale=siteFixture();stale.context.routeNumber=2;await stale.context.renderFollowing({path:'/following'},1);
  assert.equal(stale.mounts.length,0);
});

function navigationFixture(){
  const frames=[],listeners=new Map();
  class Node {
    hidden=false;isConnected=true;attributes=new Map();
    style={removeProperty(key){delete this[key];}};
    constructor(rect){this.rect=rect;}
    getBoundingClientRect(){return this.rect;}
    setAttribute(key,value){this.attributes.set(key,value);}
    removeAttribute(key){this.attributes.delete(key);}
  }
  const links=[0,1,2].map(index=>new Node({left:10+index*100,top:5,width:70,height:30}));
  const nav=new Node({left:10,top:0,width:300,height:55});nav.active=links[0];nav.indicator=null;
  nav.querySelector=selector=>selector==='a.active'?nav.active:selector==='.nav-indicator'?nav.indicator:null;
  nav.querySelectorAll=selector=>selector==='a'?links:[];nav.append=node=>{nav.indicator=node;};
  const document={querySelector:selector=>selector==='.site-header nav'?nav:null,createElement:()=>new Node({})};
  const context=vm.createContext({document,window:{addEventListener:(event,handler)=>listeners.set(event,handler)},requestAnimationFrame:callback=>frames.push(callback)});
  vm.runInContext(readFileSync(new URL('../public/navigation.js',import.meta.url),'utf8').replace(/^export /gm,''),context);
  return {context,nav,links,frames,listeners,flush(){while(frames.length)frames.shift()();}};
}

test('personal and following pages hide the old primary indicator and clear aria-current even with a queued transition',()=>{
  const f=navigationFixture();f.context.syncNavigation();const indicator=f.nav.indicator;
  assert.equal(indicator.hidden,false);assert.equal(f.links[0].attributes.get('aria-current'),'page');
  f.nav.active=null;f.context.syncNavigation();
  assert.equal(indicator.hidden,true);assert(f.links.every(link=>!link.attributes.has('aria-current')));
  f.flush();assert.equal(indicator.hidden,true,'A previous animation must not expose a stale underline');
  f.listeners.get('resize')();assert.equal(indicator.hidden,true);
  f.nav.active=f.links[2];f.context.syncNavigation();f.flush();
  assert.equal(f.nav.indicator,indicator);assert.equal(indicator.hidden,false);
  assert.equal(f.links[2].attributes.get('aria-current'),'page');assert(!f.links[0].attributes.has('aria-current'));
  assert.equal(indicator.style.transform,'translate(200px,41px)');
});

test('a direct arrival at a personal page does not create a phantom primary indicator',()=>{
  const f=navigationFixture();f.nav.active=null;f.links[0].setAttribute('aria-current','page');
  f.context.syncNavigation();f.flush();
  assert.equal(f.nav.indicator,null);assert(f.links.every(link=>!link.attributes.has('aria-current')));
});


test('the real card route exposes an unfinished draft without writing or replacing the saved card',async()=>{
  const f=siteFixture();f.context.cardDraft={ids:['draft-work'],template:'editorial',signature:'Keep this'};
  f.context.route=()=>({path:'/cards',params:{get:key=>key==='inbox'?'1':null}});
  const before=structuredClone(ownCard),pending=f.context.renderCards(1);
  f.requests[0].resolve({card:ownCard});await pending;
  assert.match(f.renders[0].html,/class="card-inbox"/);assert.match(f.renders[0].html,/Keep this/);
  assert.deepEqual(ownCard,before);assert.equal(f.context.cardDraft.signature,'Keep this');
  assert.deepEqual(f.requests.map(request=>request.url),['/api/cards/me']);
});

test('operations entry is rendered only for a server-authorized account capability',()=>{
  const f=siteFixture();f.context.me={id:'admin-fixture',name:'Admin',canOperate:true};f.context.identity();assert.match(f.identity.innerHTML,/href="\/operations.html"/);
  f.context.me.canOperate=false;f.context.identity();assert.doesNotMatch(f.identity.innerHTML,/operations.html/);
});
