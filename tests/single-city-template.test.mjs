import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {CARD_TEMPLATES,NEW_CARD_TEMPLATE,NEW_CARD_STYLE,earlierTemplateNotice,renderPortfolioCard} from '../public/card-templates.js';
import {createRemixDraft,remixStyle,remixActionLabel} from '../public/card-remix.js';
import {planCardAddition,hasCardDraft} from '../public/card-addition.js';
import {normalizePublishDraft} from '../public/publish-wizard.js';
import {renderCardDraftStart} from '../public/card-draft-flow.js';
import {renderCardWorkspace} from '../public/card-workspace.js';
import {createTemplateSample,renderTemplateSample} from '../public/card-template-experience.js';
import {creatorHomeMarkup} from '../public/creator-home.js';
import {renderPublicCard} from '../public/public-card.js';
import {withCardIdentity,cardPreviewFingerprint} from '../public/card-identity.js';
import {cardFaceStepMarkup} from '../public/card-face-step.js';
import {prepareCardPreview,previewReferences,isPinnedPreview} from '../public/versioning-state.js';
import {avatarMarkup} from '../public/avatars.js';
import {cardShareText} from '../public/sharing.js';
import {publicCardPath} from '../public/public-card-links.js';
import {cardTemplate} from '../lib/funtrack/rules.mjs';
import {t,getLocale,setLocale,registerMessages} from '../public/i18n.js';
import '../public/site.messages.js';
import '../public/creator-social.messages.js';
import '../public/creator-workspace.js';
import {fixture,OWNER,handleAPI} from './helpers/router-fixture.mjs';

// One layout is offered for new cards; the other five only name and draw cards
// that were saved with them. These checks run the production modules and the
// real site.js functions with a fixture for browser chrome and transport.
const OLD=['wall','fold','collection','editorial','filmstrip'];
const names=Object.fromEntries(CARD_TEMPLATES.map(template=>[template.id,template.name]));
const cardId='71160f2c-1946-4d96-a85c-bfdaf5940fe8';
const plain=value=>JSON.parse(JSON.stringify(value));
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const site=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=name=>{const node=site.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);assert(node,'Missing site.js function '+name);return node.getText(site);};
const constant=name=>{const node=site.statements.find(item=>ts.isVariableStatement(item)&&item.declarationList.declarations.some(entry=>entry.name.getText(site)===name));assert(node,'Missing site.js constant '+name);return node.getText(site);};
// site.js registers a few of its own strings at the top level; load them as the page does.
vm.runInNewContext(site.statements.filter(item=>ts.isExpressionStatement(item)&&ts.isCallExpression(item.expression)&&item.expression.expression.getText(site)==='registerMessages').map(item=>item.getText(site)).join('\n'),{registerMessages});
class ApiError extends Error {constructor(message,status,code){super(message);this.status=status;this.code=code;}}
const savedCard=(template,extra={})=>({id:cardId,authorId:'someone-else',name:'Saved creator',bio:'Saved bio',headline:'Maker',signature:'Their line',website:'',backStyle:'ink',avatarUrl:'/avatars/moon.svg',template,workIds:['work-0001','work-0002'],works:[{id:'work-0001',name:'First work',desc:'About one',coverUrl:'/media/cover-one',source:'html',version:'v1',versionId:'version-one'},{id:'work-0002',name:'Second work',desc:'About two',coverUrl:'',source:'html',version:'v1',versionId:'version-two'}],...extra});

test('new cards are offered one layout while the registry still names all six saved layouts',()=>{
  assert.equal(NEW_CARD_TEMPLATE.id,'city');assert.equal(NEW_CARD_TEMPLATE,CARD_TEMPLATES.find(template=>template.id==='city'));
  assert.deepEqual({...NEW_CARD_STYLE},{template:'city',backStyle:'ink'});assert(Object.isFrozen(NEW_CARD_STYLE));
  assert.deepEqual(CARD_TEMPLATES.map(template=>template.id).sort(),[...OLD,'city'].sort());
  assert.equal(CARD_TEMPLATES[0].id,'wall','Unknown saved layouts are drawn and named by the plain wall');
  // Old clients and idempotent replays still post earlier ids; rejecting them is a later decision.
  for(const id of [...OLD,'city'])assert.equal(cardTemplate(id),id);
});

function draftFixture(stored={}){
  const store=new Map(Object.entries(stored)),saves=[];
  const context=vm.createContext({NEW_CARD_STYLE,normalizePublishDraft,structuredClone,
    draftOwner:null,cardPending:true,cardError:'old',githubJob:0,githubPending:true,fileScope:'',publishDraft:null,cardDraft:null,preview:null,publishFile:null,coverFile:null,
    storage:{publish:'publish',card:'card',preview:'preview',feedback:'feedback',views:'views'},storageBase:{publish:'publish',card:'card',preview:'preview',feedback:'feedback',views:'views'},
    socialState:new Map(),likePending:new Set(),likeRetry:new Map(),galleryViews:new Map(),feedbackDrafts:{},
    read:(key,fallback)=>store.has(key)?structuredClone(store.get(key)):fallback,write:(key,value)=>store.set(key,structuredClone(value)),uid:()=> 'new-key',
    stopBuildPolling(){},clearDiscovery(){},syncCardPreview(){},refreshCoverPreview(){},savePublish(){},saveFeedback(){},fileStore:async()=>null,
    saveCardDraft(){saves.push(plain(context.cardDraft));},
  });
  vm.runInContext(declaration('activateDrafts'),context);
  return {context,saves};
}

test('a draft starts as a city card with the ink back, and one kept from before is moved to them when it loads',async()=>{
  const fresh=draftFixture();await fresh.context.activateDrafts({id:'new-user'});
  assert.deepEqual(plain(fresh.context.cardDraft),{ids:[],signature:'',template:'city',backStyle:'ink'});
  for(const template of OLD)for(const backStyle of ['ink','ivory','cobalt']){
    const kept=draftFixture({'card:returning':{ids:['work-a','work-b'],template,signature:'Kept line',backStyle}});await kept.context.activateDrafts({id:'returning'});
    assert.deepEqual(plain(kept.context.cardDraft),{ids:['work-a','work-b'],signature:'Kept line',template:'city',backStyle:'ink'},template+' '+backStyle);
    assert.deepEqual(kept.saves.at(-1),plain(kept.context.cardDraft),'The stored draft is rewritten with what will be saved');
  }
  const source=site.getFullText();
  assert.doesNotMatch(source,/template:\s*['"]wall['"]/,'No draft default or reset may fall back to the wall layout');
  assert.match(constant('cardDraft'),/NEW_CARD_STYLE/);
});

function builderFixture({path,draft,preview=null,works=['work-a','work-b']}){
  const html=[],navigations=[],writes=[],mounts=[],element=()=>({disabled:false,textContent:'',innerHTML:'',listeners:{},addEventListener(type,handler){this.listeners[type]=handler;},querySelector:()=>null});
  const form=Object.assign(element(),{elements:{signature:{value:draft.signature||''}}}),nodes=new Map([['#card-profile',form]]);
  const me={id:'mine',name:'My profile',bio:'Profile bio',headline:'Profile role',website:'',avatarUrl:'/avatars/sun.svg'};let uid=0;
  const context=vm.createContext({t,NEW_CARD_STYLE,CARD_TEMPLATES,avatarMarkup,esc,withCardIdentity,cardPreviewFingerprint,prepareCardPreview,isPinnedPreview,structuredClone,URLSearchParams,
    me,draftOwner:'mine',routeNumber:1,cardDraft:draft,preview,cardPending:false,cardError:'',cardKey:'old-key',storage:{card:'card:mine',preview:'preview:mine'},
    write:(key,value)=>writes.push({key,value:plain(value)}),uid:()=>`key-${++uid}`,go:value=>navigations.push(value),
    readMine:async()=>works.map(id=>({id,name:'Work '+id,version:'v1',versionId:'version-'+id,metadataId:'metadata-'+id,revision:1,coverUrl:'',authorId:'mine'})),
    api:async()=>{throw Object.assign(new Error('No saved card'),{status:404});},
    applyHTML:(value,number)=>{if(number!==context.routeNumber)return false;html.push(value);return true;},safeCover:()=>'',
    $:selector=>{if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector);},$$:()=>[],
    syncCardPreview(){},cardMarkup:card=>`<div data-preview-template="${card.template}" data-preview-back="${card.backStyle}"></div>`,mountCard(){},saveCard(){},
    cardStatsPanel:null,cardStatsMarkup:()=>'',mountCardStats:()=>({dispose(){}}),mountLiveCardStats(){},cardFaceStep:null,cardFaceStepMarkup,mountCardFaceStep:options=>{mounts.push(options);return {canSubmit:()=>true,dispose(){}};},getLocale,ApiError,identity(){},notify(){},
  });
  vm.runInContext([constant('steps'),...['renderBuilder','cardsPage','cardBuilderTop','head','invalidatePreview','saveCardDraft'].map(declaration)].join('\n'),context);
  return {context,html,navigations,writes,form,nodes,mounts,render:()=>context.renderBuilder({path,raw:path,params:new URLSearchParams()},1)};
}

test('the builder has no layout or back choice: step two is profile and portrait and always previews a city card',async()=>{
  for(const template of [...OLD,'city'])for(const locale of ['zh-CN','en']){
    setLocale(locale);
    try{
      const f=builderFixture({path:'/cards/me/template',draft:{ids:['work-a','work-b'],template,signature:'A line',backStyle:'cobalt'}});await f.render();
      const page=f.html.at(-1);
      assert.doesNotMatch(page,/data-template=|template-grid|name="backStyle"|data-fold-options/,'No picker for a layout or a card back');
      assert.match(page,/id="card-profile"/);assert.match(page,/id="card-signature" name="signature"/);assert.match(page,/data-edit-profile/);
      // The step shows the portrait face being made: a preview, the picture, the one line. Portrait tone controls do not reintroduce layout or paper choices.
      assert.match(page,/<canvas data-face-canvas /);assert.match(page,/data-portrait-upload/);assert.doesNotMatch(page,/<details class="personalization">|type="color"/);
      assert.equal(f.mounts.length,1);assert.equal(f.mounts[0].user.id,'mine');assert.equal(f.mounts[0].english,locale==='en');
      assert.match(page,new RegExp('<h1>'+t('资料与形象').replace('&','&amp;')+'</h1>'));assert.equal((page.match(/aria-current="step"/g)||[]).length,1);
      for(const label of ['选作品','资料与形象','生成名片'])assert(page.includes(t(label)),label);
      assert.doesNotMatch(page,/选模板|Choose a layout|Choose template/);
      if(locale==='en')assert.doesNotMatch(page,/[\u3400-\u9fff]/);
      assert.deepEqual(plain(f.context.cardDraft),{ids:['work-a','work-b'],template:'city',signature:'A line',backStyle:'ink'});
      f.form.elements.signature.value='  New line ';f.form.listeners.submit({preventDefault(){}});
      assert.equal(f.context.preview.template,'city');assert.equal(f.context.preview.backStyle,'ink');assert.equal(f.context.preview.signature,'New line');
      assert.deepEqual(plain(f.context.preview.workIds),['work-a','work-b']);assert.equal(f.context.preview.payloadSchema,3);assert.deepEqual(f.navigations,['/cards/me/preview']);
    }finally{setLocale('zh-CN');}
  }
});

test('a preview generated with an earlier layout or back is made again and can never be shown for saving',async()=>{
  const preview=(template,backStyle)=>({id:'preview',authorId:'mine',template,backStyle,signature:'',workIds:['work-a'],works:[{id:'work-a',versionId:'version-work-a',metadataId:'metadata-work-a'}],payloadSchema:3,saveKey:'old-save',fingerprint:'old'});
  for(const [template,backStyle] of [...OLD.map(id=>[id,'ink']),['city','cobalt'],['city','ivory'],['city',undefined]]){
    const f=builderFixture({path:'/cards/me/preview',draft:{ids:['work-a'],template,signature:'',backStyle},preview:preview(template,backStyle)});await f.render();
    assert.equal(f.context.preview,null,template+' '+backStyle);assert.deepEqual(f.navigations,['/cards/me/template']);assert.deepEqual(f.html,[]);
    assert(f.writes.some(write=>write.key==='preview:mine'&&write.value===null));
  }
  const current=builderFixture({path:'/cards/me/preview',draft:{ids:['work-a'],template:'city',signature:'',backStyle:'ink'},preview:preview('city','ink')});await current.render();
  assert.equal(current.context.preview.saveKey,'old-save');assert.deepEqual(current.navigations,[]);assert.match(current.html.at(-1),/data-preview-template="city" data-preview-back="ink"/);
  assert(current.html.at(-1).includes(t('← 返回资料与形象')));assert.doesNotMatch(current.html.at(-1),/返回选模板/);
});

test('the first step leads to profile and portrait, not to a layout choice',async()=>{
  const f=builderFixture({path:'/cards/me',draft:{ids:['work-a'],template:'city',signature:'',backStyle:'ink'}});await f.render();
  assert.match(f.html.at(-1),/id="to-template"[^>]*>下一步 →<\/button>/);assert.doesNotMatch(f.html.at(-1),/选择模板|选模板/);
  for(const label of ['选作品','资料与形象','生成名片'])assert(f.html.at(-1).includes(label),label);
  f.nodes.get('#to-template').listeners.click();assert.deepEqual(f.navigations,['/cards/me/template']);
});

function remixFixture(card,{draft={ids:['my-work'],template:'city',signature:'Mine',backStyle:'ink'},preview=null}={}){
  const html=[],navigations=[],notices=[],writes=[],button={listeners:{},addEventListener(type,handler){this.listeners[type]=handler;}};let saves=0;
  const context=vm.createContext({t,CARD_TEMPLATES,createRemixDraft,remixStyle,earlierTemplateNotice,ApiError,esc,encodeURIComponent,
    me:{id:'mine',name:'My profile',signature:'My own line'},draftOwner:'mine',routeNumber:1,cardDraft:draft,preview,cardError:'old',storage:{preview:'preview:mine'},
    api:async url=>{assert.equal(url,'/api/cards/'+card.id);return {card:structuredClone(card)};},
    applyHTML:(value,number)=>{if(number!==context.routeNumber)return false;html.push(value);return true;},head:value=>`<h1>${value}</h1>`,
    $:selector=>selector==='#apply-card-remix'?button:null,saveCardDraft:()=>saves++,write:(key,value)=>writes.push({key,value}),notify:value=>notices.push(value),go:value=>navigations.push(value),
  });
  vm.runInContext(declaration('renderCardRemix'),context);
  const route={path:'/cards/me',raw:'/cards/me?templateFrom='+card.id,params:new URLSearchParams({templateFrom:card.id})};
  return {context,html,navigations,notices,writes,button,render:()=>context.renderCardRemix(route,1),get saves(){return saves;}};
}

test('same-style creation from any saved card confirms a city card, says so for earlier layouts, and never throws',async()=>{
  for(const template of [...OLD,'city','no-such-layout',undefined])for(const backStyle of ['ink','ivory','cobalt']){
    const source=savedCard(template,{backStyle}),before=structuredClone(source);
    assert.deepEqual(remixStyle(source),{template:'city',backStyle:'ink'});
    assert.deepEqual(createRemixDraft(source,{signature:'My own line'}),{ids:[],template:'city',backStyle:'ink',signature:'My own line'});
    const f=remixFixture(source);await f.render();const page=f.html.at(-1);
    assert.match(page,/<h2>灯城名片<\/h2>/);assert.match(page,/作品点亮一座城，翻面认识你/);assert.match(page,/id="apply-card-remix">使用这个模板</);
    if(template==='city'){
      assert.match(page,/<h1>用同款制作<\/h1>/);assert.match(page,/沿用这张名片的模板，选择你自己的作品。/);assert.doesNotMatch(page,/早期模板/);
    }else{
      assert.match(page,/<h1>制作我的名片<\/h1>/);assert.doesNotMatch(page,/同款|沿用/);assert.match(page,/选择你自己的作品即可开始。/);
      assert(page.includes(`原名片使用早期模板「${names[template]||names.wall}」，新名片统一使用灯城名片。`),String(template));
    }
    assert.doesNotMatch(page,/墨黑|象牙白|钴蓝|卡背/,'The source card’s back is not carried into a new card');
    assert.match(page,/继续原草稿/);assert.match(page,/已保存的名片不受影响/);assert.equal(f.saves,0);
    f.button.listeners.click();
    assert.deepEqual(plain(f.context.cardDraft),{ids:[],template:'city',backStyle:'ink',signature:'My own line'});
    assert.equal(f.context.preview,null);assert.deepEqual(f.navigations,['/cards/me']);assert.equal(f.notices.length,1);assert.equal(f.saves,1);assert.deepEqual(source,before);
  }
  for(const template of OLD)assert.equal(remixActionLabel({template}),'制作我的名片');
  assert.equal(remixActionLabel({template:'city'}),'用同款制作');assert.equal(remixActionLabel(null),'制作我的名片');
});

test('updating an earlier-layout card keeps its works and signature, becomes a city card, and leaves the saved card alone',async()=>{
  const works=['work-0001','work-0002','work-0003'].map(id=>({id,authorId:'mine',name:'Work '+id}));
  for(const template of [...OLD,'city'])for(const backStyle of ['ink','ivory','cobalt']){
    const card=savedCard(template,{authorId:'mine',backStyle}),before=structuredClone(card);
    const plan=planCardAddition({works,ownerId:'mine',card,source:'card'});
    assert.deepEqual(plan.draft,{ids:['work-0001','work-0002'],template:'city',signature:'Their line',backStyle:'ink'});assert.equal(plan.removedCount,0);
    assert.deepEqual(planCardAddition({workId:'work-0003',works,ownerId:'mine',draft:{ids:['work-0001'],template,signature:'Draft line',backStyle},source:'draft'}).draft,{ids:['work-0001','work-0003'],template:'city',signature:'Draft line',backStyle:'ink'});
    assert.deepEqual(card,before);
    // The start page is read-only until a starting point is confirmed.
    const previous=globalThis.document;let html='',handler,committed=null,destination=null;
    globalThis.document={querySelectorAll:()=>[{dataset:{addSource:'card'},addEventListener:(_,callback)=>{handler=callback;}}],querySelector:()=>({textContent:''})};
    try{
      await renderCardDraftStart({params:new URLSearchParams({editCard:cardId})},{api:async()=>({card:structuredClone(card)}),readMine:async()=>works,owner:'mine',current:()=>true,
        getDraft:()=>({ids:[],template:'city',signature:'',backStyle:'ink'}),getPreview:()=>null,commit:value=>committed=value,render:value=>{html=value;return true;},esc,notify(){},go:value=>destination=value});
      assert.equal(committed,null);assert.match(html,/从这张名片继续制作/);
      const notice=`原名片使用早期模板「${names[template]}」，新名片统一使用灯城名片。`;
      assert.equal(html.includes(notice),template!=='city',template);assert.equal(earlierTemplateNotice(card),template==='city'?'':notice);
      handler();
      assert.deepEqual(committed,{ids:['work-0001','work-0002'],template:'city',signature:'Their line',backStyle:'ink'});assert.equal(destination,'/cards/me');
    }finally{globalThis.document=previous;}
  }
  assert.equal(earlierTemplateNotice(null),'');assert.match(earlierTemplateNotice({template:'no-such-layout'}),new RegExp(names.wall));
});

test('through the real API, an old client’s earlier-layout card is updated into a new city card and its own snapshot is unchanged',async t=>{
  const f=fixture(t),{work}=await f.publish({cover:true}),user=(await f.api('/api/me')).user;
  for(const template of OLD){
    const old=await f.api('/api/cards',{method:'POST',body:{name:'Creator',template,workIds:[work.id],signature:'Old line',backStyle:'cobalt'}});assert.equal(old.status,201,JSON.stringify(old));
    const stored=f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(old.card.id).snapshot_json;
    const {draft}=planCardAddition({works:[work],ownerId:OWNER,card:old.card,source:'card'});
    const next=withCardIdentity({authorId:OWNER,...draft,workIds:draft.ids,works:[work]},user),key=randomUUID();
    const preview=prepareCardPreview(null,{...next,fingerprint:cardPreviewFingerprint(next)},key);
    const saved=await f.api('/api/cards',{method:'POST',key,body:{...preview,workRefs:previewReferences(preview)}});
    assert.equal(saved.status,201,JSON.stringify(saved));assert.notEqual(saved.card.id,old.card.id);
    assert.equal(saved.card.template,'city');assert.equal(saved.card.backStyle,'ink');assert.equal(saved.card.signature,'Old line');assert.deepEqual(saved.card.workIds,[work.id]);
    assert.equal(f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(old.card.id).snapshot_json,stored);
    const kept=(await f.api('/api/cards/'+old.card.id)).card;assert.equal(kept.template,template);assert.equal(kept.backStyle,'cobalt');
    assert.equal((await (await handleAPI(new Request('https://site.test/api/public/cards/'+old.card.id))).json()).card.template,template);
  }
});

// Links to the five earlier layout pages: see tests/card-template-route.test.mjs.

function cardPageFixture(card,viewer='visitor'){
  const html=[],mounted=[];
  const context=vm.createContext({FEED_CARDS_ENABLED:false,cardStatsMarkup:()=>'',mountLiveCardStats(){},t,esc,CARD_TEMPLATES,remixActionLabel,renderPortfolioCard,avatarMarkup,cardShareText,publicCardPath,getLocale,encodeURIComponent,decodeURIComponent,URL,
    me:{id:viewer},location:{origin:'https://tryme.test'},visitRecorded:false,discoveryPanel:null,
    api:async()=>({card:structuredClone(card)}),applyHTML:value=>{html.push(value);return true;},
    safeCover:value=>value||'',safeExternal:()=>'',workHref:work=>'#/work/'+work.id,workTile:work=>`<article data-wall-tile="${work.id}"></article>`,
    mountCard:value=>mounted.push(value.template),mountCardDiscovery:()=>({dispose(){}}),$:()=>({}),clearDiscovery(){},postAction(){},
  });
  vm.runInContext(['renderCard','cardMarkup','cardProfile'].map(declaration).join('\n'),context);
  return {html,mounted,render:()=>context.renderCard({path:'/card/'+card.id,raw:'/card/'+card.id,params:new URLSearchParams()},1,false)};
}
const ownRenderer={wall:/class="white-card"/,fold:/src="\/gallery\/\?lang=/,collection:/src="\/collection\/\?lang=/,editorial:/portfolio-editorial/,filmstrip:/portfolio-filmstrip/,city:/src="\/lit-city\/\?lang=/};

test('a saved card of every layout is still drawn by its own renderer and named by its own layout in the app',async()=>{
  for(const template of [...OLD,'city']){
    const f=cardPageFixture(savedCard(template));await f.render();const page=f.html.at(-1);
    assert.match(page,ownRenderer[template],template);
    for(const other of Object.keys(ownRenderer))if(other!==template)assert.doesNotMatch(page,ownRenderer[other],template+' must not use '+other);
    assert(page.includes(`<section class="card-template-reuse"><div><h2>${names[template]}</h2>`),template);
    if(template!=='city')assert.doesNotMatch(page,/灯城名片|lit-city/,template);
    assert(page.includes(`href="#/cards/me?templateFrom=${cardId}">${template==='city'?'用同款制作':'制作我的名片'} ↗</a>`),template);
    assert.equal((page.match(/用同款制作/g)||[]).length,template==='city'?1:0);
    assert.deepEqual(f.mounted,[template]);
  }
});

test('the public page, profile and workspace keep each saved layout’s own renderer, miniature and name',()=>{
  const origin='https://tryme.test';
  for(const template of [...OLD,'city']){
    const card=savedCard(template,{authorId:'author'}),shared=renderPublicCard({...card,works:card.works.map(work=>({...work,coverUrl:''}))},origin);
    assert.match(shared,ownRenderer[template],template);
    for(const other of Object.keys(ownRenderer))if(other!==template)assert.doesNotMatch(shared,ownRenderer[other],template+' must not use '+other);
    const creator={id:'author',name:'A creator',worksCount:2,followersCount:0,followingCount:0},home=creatorHomeMarkup({creator,card,me:{id:'visitor'}});
    assert(home.includes(`data-card-template="${template}"`));assert(home.includes(`<p>${names[template]} · `),template);
    assert(home.includes(`>${template==='city'?'用同款制作':'制作我的名片'}</a>`),template);
    const workspace=renderCardWorkspace({card,user:{id:'author'}});
    assert(workspace.includes(`data-card-template="${template}"`));assert(workspace.includes(`<p class="card-workspace-card-meta">${names[template]} · `),template);
    assert(workspace.includes(`href="#/cards/me?editCard=${cardId}">更新名片</a>`));assert(workspace.includes(`href="#/cards/covers/${cardId}">更新名片封面</a>`));
  }
});

test('the workspace lists no layouts and no sample: its one entry makes the card',()=>{
  for(const options of [{user:{id:'author'}},{user:{id:'author'},card:savedCard('fold',{authorId:'author'})},{user:{id:'author'},card:savedCard('city',{authorId:'author'}),hasDraft:true}]){
    const html=renderCardWorkspace(options);
    assert.deepEqual([...html.matchAll(/href="#\/cards\/templates\/([^"]*)"/g)].map(match=>match[1]),[]);
    assert.doesNotMatch(html,/看看名片长什么样|探索模板|体验模板|card-workspace-template-grid|card-workspace-sample/);
    for(const template of OLD)assert.doesNotMatch(html,new RegExp('card-workspace-schematic-'+template+'|card-workspace-sketch-(?:paper|room|stack|reel)'),template);
  }
  assert.doesNotMatch(renderCardWorkspace({user:{id:'author'}}),/喜欢的模板/);
});

test('an unfinished draft is selected works, a signature or a preview — never the fixed layout or back',()=>{
  for(const empty of [{},{ids:[]},{template:'city'},{ids:[],template:'city',signature:'',backStyle:'ink'},{template:'fold',backStyle:'cobalt'},{ids:[],template:'wall',signature:'',backStyle:'ivory'}])assert.equal(hasCardDraft(empty,null),false,JSON.stringify(empty));
  assert.equal(hasCardDraft({ids:['work-one']},null),true);assert.equal(hasCardDraft({signature:'A line'},null),true);assert.equal(hasCardDraft({},{works:[]}),true);
  const works=[{id:'work-one',versionId:'v1',metadataId:'m1'}],draft={ids:['work-one'],template:'city',signature:'',backStyle:'ink'};
  assert.equal(hasCardDraft(draft,null,{workIds:['work-one'],template:'city',signature:'',backStyle:'ink',works}),false,'A copy of the saved city card is nothing new');
  // The same works taken from an earlier-layout or coloured-back card would be saved as a different card.
  for(const saved of [{template:'fold',backStyle:'ink'},{template:'city',backStyle:'cobalt'},{backStyle:'ink'}])assert.equal(hasCardDraft(draft,null,{workIds:['work-one'],signature:'',works,...saved}),true,JSON.stringify(saved));
  assert.equal(hasCardDraft({ids:[],template:'city'},null,{workIds:['work-one'],template:'fold',works}),false,'An untouched draft does not become unfinished because the saved card is an earlier layout');
});

const city=name=>readFileSync(new URL('../public/lit-city/'+name,import.meta.url),'utf8');
function luminance(hex){const values=hex.slice(1).match(/../g).map(value=>parseInt(value,16)/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*values[0]+.7152*values[1]+.0722*values[2];}
const contrast=(a,b)=>{const one=luminance(a),two=luminance(b);return (Math.max(one,two)+.05)/(Math.min(one,two)+.05);};

test('the city document has one dark look and no longer reads or follows the site theme',async()=>{
  const html=city('index.html'),controller=city('controller.js'),css=city('style.css'),back=city('back.js'),player=city('player.js');
  assert.doesNotMatch(html,/theme-init|data-theme/);assert.match(html,/<meta name="color-scheme" content="dark">/);
  assert.doesNotMatch(controller,/\.\.\/theme\.js|THEME_CHANGE_EVENT|dataset\.theme|themechange|'light'|"light"/);
  assert.doesNotMatch(css,/data-theme|color-scheme:\s*light|prefers-color-scheme/);assert.match(css,/:root\s*\{[^}]*color-scheme:\s*dark/);
  assert.doesNotMatch(back+player,/theme|'light'|"light"/i);
  const signature=/export function createCardBack\(([^)]*)\)/.exec(back);assert(signature);assert.deepEqual(signature[1].split(',').map(name=>name.trim()),['core','group','author','wake']);
  // Saved cards with an ivory or cobalt back keep their paper; ink is the one dark paper.
  for(const paper of ["ivory:['#ebe6dc'","cobalt:['#15264b'","ink:['#10151b'"])assert(back.includes(paper),paper);
  assert.match(css,/\.back\.ivory\s*\{/);assert.match(css,/\.back\.cobalt\s*\{/);
  // The WebGL stage is the same colour as the HTML around it, and nothing else of the dark design is patched.
  const {CITY_STAGE,applyCityStage}=await import('../public/lit-city/theme.js');
  const load=()=>{const context=vm.createContext({window:{}});vm.runInContext(city('config.js'),context);return context.window.SP;};
  const pristine=plain(load().CFG),scene=load();applyCityStage(scene);const applied=plain(scene.CFG);
  assert.match(css,new RegExp('--bg:\\s*'+CITY_STAGE+';'));
  assert.deepEqual(applied.COL.bg.map(value=>Math.round(value*255)),[1,3,5].map(at=>parseInt(CITY_STAGE.slice(at,at+2),16)));
  assert.deepEqual({...applied,COL:{...applied.COL,bg:pristine.COL.bg}},pristine);
  assert.doesNotMatch(city('theme.js'),/GLSL|LINE|LIGHT|POST|floorF|modelF/,'No material, light or shader patch remains');
  // Text drawn in the document stays readable on that stage and on the dark back.
  const tokens=Object.fromEntries([...css.slice(css.indexOf(':root')).split('}')[0].matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})(?=[;\s])/gi)].map(match=>[match[1],match[2]]));
  for(const foreground of ['--ink','--muted','--accent','--bio'])for(const background of ['--bg','--back'])assert.ok(contrast(tokens[foreground],tokens[background])>=4.5,foreground+' on '+background);
});

test('the pages that hold the city card give it a dark stage in either site theme',()=>{
  const css=readFileSync(new URL('../public/theme.css',import.meta.url),'utf8');
  const stage=/\n\.card-preview:has\(>\.gallery-frame\[src\*="\/lit-city\/"\]\) \{([^}]*)\}/.exec(css);assert(stage,'The stage rule is keyed on the frame every city renderer emits, not on the site theme');
  assert.match(stage[1],/background:var\(--bg\)/);assert.match(stage[1],/color:var\(--text\)/);assert.match(stage[1],/color-scheme:dark/);
  // The stage re-declares the dark theme's own values; they may not drift apart.
  const tokens=block=>Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(match=>[match[1],match[2].trim()]));
  const dark=tokens(css.slice(css.indexOf(':root[data-theme="dark"] {')).split('}')[0]),island=tokens(stage[1]);
  for(const name of ['--bg','--surface','--surface-raised','--surface-hover','--text','--text-secondary','--text-tertiary','--border','--line','--soft','--primary','--on-primary','--primary-hover','--accent','--focus','--focus-ring','--shadow-popover'])assert.equal(island[name],dark[name],name);
  assert.equal(island['--bg'],'#15191e');assert.match(city('theme.js'),/CITY_STAGE = '#15191e'/);
  // The frame is dark before its document paints, with or without :has(). Its element keeps the light scheme of
  // the blank document it first holds; with the stage's dark scheme Chrome paints that blank opaque white.
  assert.match(css,/\n\.gallery-frame\[src\*="\/lit-city\/"\]\{background:#15191e;color-scheme:light\}/);
  // Every renderer of a city card emits that frame inside a .card-preview.
  const frame=/class="card-preview[^"]*">(?:<div class="gallery-load-status"[^>]*>(?:<span[^>]*><\/span><span>[^<]*<\/span>)?<\/div>)?<iframe[^>]*class="gallery-frame"[^>]*src="\/lit-city\/\?lang=/;
  assert.match(renderPublicCard(savedCard('city'),'https://tryme.test'),frame);assert.match(renderTemplateSample(createTemplateSample('city',{})),frame);
  assert.match(declaration('cardMarkup'),/<div class="card-preview"><iframe id="gallery-frame" class="gallery-frame" src="\/\$\{card\.template==='city'\?'lit-city'/);
});

test('every new visible string has an English entry',()=>{
  const keys=['资料与形象','这些资料会印在你的灯城名片上。','下一步 →','← 返回资料与形象','制作我的名片','沿用这张名片的模板，选择你自己的作品。','选择你自己的作品即可开始。',
    '你有一份未完成的名片草稿。使用这个模板会开始新的草稿，已保存的名片不受影响。','模板已选好，先选择自己的作品。','选几件自己的作品，点亮一张灯城名片。保存后，你的名片就会出现在这里。'];
  const previous=getLocale();setLocale('en');
  try{
    for(const key of keys){assert.notEqual(t(key),key,key);assert.doesNotMatch(t(key),/[\u3400-\u9fff]/,key);}
    assert.equal(earlierTemplateNotice({template:'fold'}),'The original card uses an earlier template, “Gallery card”. New cards use Lit city.');
    assert.match(t(remixActionLabel({template:'fold'})),/^(?:Create|Make) my card$/);assert.equal(t(remixActionLabel({template:'city'})),'Use this template');
    assert.doesNotMatch(renderCardWorkspace({user:{id:'author'}}),/[\u3400-\u9fff]/);
  }finally{setLocale(previous);}
});
