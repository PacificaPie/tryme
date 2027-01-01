import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CARD_TEMPLATES,NEW_CARD_STYLE,earlierTemplateNotice} from '../public/card-templates.js';
import {createRemixDraft,remixStyle} from '../public/card-remix.js';
import {isPinnedPreview,previewReferences} from '../public/versioning-state.js';
import {withCardIdentity,cardPreviewFingerprint} from '../public/card-identity.js';
import {t} from '../public/i18n.js';
import {switchDraft,changedSinceAppend} from '../public/card-update-preview.js';
import '../public/creator-social.messages.js';

// Run production functions with deferred requests. Only browser chrome and
// network transport are fixtures; the draft transitions and guards are real.
const source=ts.createSourceFile('site.js',readFileSync(new URL('../public/site.js',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const functions=['restorePreviousDraft','editProfile','renderBuilder','renderCardRemix','markCardSaved','saveCard','saveCardDraft','cardProfile','syncCardPreview','activateDrafts'].map(name=>{
  const node=source.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);assert(node,name);return node.getText(source);
}).join('\n');
const plain=value=>JSON.parse(JSON.stringify(value));
const cardId='71160f2c-1946-4d96-a85c-bfdaf5940fe8';
const originalPreview={id:'preview',authorId:'mine',name:'My profile',bio:'Profile bio',headline:'Profile role',signature:'Card signature',website:'https://profile.example/',backStyle:'ivory',avatarUrl:'/avatars/sun.svg',template:'wall',workIds:['my-work-one'],works:[{id:'my-work-one',authorId:'mine',authorName:'My profile',authorAvatarUrl:'/avatars/sun.svg',name:'Saved work title',desc:'Saved work description',coverUrl:'/media/saved-cover',versionId:'version-one',metadataId:'metadata-one',revision:1}],payloadSchema:3,saveKey:'original-save'};
originalPreview.fingerprint=cardPreviewFingerprint(originalPreview);
const sourceCard={id:cardId,authorId:'someone-else',name:'Another creator',bio:'Not my bio',headline:'Not my role',template:'filmstrip',backStyle:'cobalt',works:[{id:'foreign-work'}],saveKey:'foreign-key'};
const defer=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
class Button {disabled=false;textContent='';listeners=new Map();addEventListener(type,handler){this.listeners.set(type,handler);}click(){return this.listeners.get('click')?.();}}
function fixture(path='/cards/me/preview'){
  const calls=[],mine=[],writes=[],navigations=[],notices=[],renders=[],html=[],buttons=new Map(['#save-card','#card-error','#apply-card-remix'].map(key=>[key,new Button()]));let editor,uid=0;
  let activeRoute={path,raw:path,params:new URLSearchParams()};
  const context=vm.createContext({changedSinceAppend,cardFaceStep:null,switchDraft,sessionStorage:{getItem:()=>null,setItem:(key,value)=>writes.push({key,value:JSON.parse(value)})},t,CARD_TEMPLATES,NEW_CARD_STYLE,earlierTemplateNotice,createRemixDraft,remixStyle,isPinnedPreview,previewReferences,withCardIdentity,cardPreviewFingerprint,URLSearchParams,JSON,structuredClone,
    me:{id:'mine',name:'My profile',bio:'Profile bio',headline:'Profile role',website:'https://profile.example/',avatarUrl:'/avatars/sun.svg'},draftOwner:'mine',routeNumber:1,
    cardDraft:{ids:['my-work-one'],template:'wall',name:'Draft name',bio:'Draft bio',headline:'Draft role',signature:'Draft signature',backStyle:'ivory'},preview:structuredClone(originalPreview),cardPending:false,cardError:'',onboardingState:{intent:'create',hasCard:false},
    storage:{card:'card:mine',preview:'preview:mine'},write:(key,value)=>writes.push({key,value:structuredClone(value)}),uid:()=>`new-key-${++uid}`,
    api:(url,options)=>{const pending=defer();calls.push({url,options,...pending});return pending.promise;},readMine:()=>{const pending=defer();mine.push(pending);return pending.promise;},
    route:()=>activeRoute,go:value=>navigations.push(value),location:{replace:value=>navigations.push(value)},notify:value=>notices.push(value),renderRoute:()=>renders.push(activeRoute.path),identity(){},clearDiscovery(){},
    phoneHeader:{matches:false},openProfileEditor:options=>{editor=options;},$:selector=>buttons.get(selector)||null,
    applyHTML:(value,number)=>{if(number!==context.routeNumber)return false;html.push(value);return true;},head:value=>`<h1>${value}</h1>`,
    esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    safeExternal:value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return ''; }},
    ApiError:class extends Error{constructor(message,status,code){super(message);this.status=status;this.code=code;}},
  });
  vm.runInContext(functions,context);
  return {context,calls,mine,writes,navigations,notices,renders,html,buttons,get editor(){return editor;},setRoute(value){activeRoute={path:value,raw:value,params:new URLSearchParams()};},remixRoute(){return {path:'/cards/me',raw:'/cards/me?templateFrom='+cardId,params:new URLSearchParams({templateFrom:cardId})};}};
}

test('an obsolete builder response cannot prune another page or account’s draft or redirect to selection',async()=>{
  for(const changed of ['route','account']){
    const f=fixture(),before=plain(f.context.cardDraft),pending=f.context.renderBuilder({path:'/cards/me/template',params:new URLSearchParams()},1);
    if(changed==='route'){f.context.routeNumber=2;f.setRoute('/author/someone');}
    else {f.context.me={id:'another-account'};f.context.draftOwner='another-account';}
    f.mine[0].resolve([{id:'different-work'}]);await pending;
    assert.deepEqual(plain(f.context.cardDraft),before,changed);assert.deepEqual(f.writes,[]);assert.deepEqual(f.navigations,[]);assert.deepEqual(f.html,[]);
  }
});

test('retired same-template links reach the workspace without loading a foreign card or replacing drafts',async()=>{
  const f=fixture(),draft=plain(f.context.cardDraft),preview=plain(f.context.preview);
  await f.context.renderCardRemix(f.remixRoute(),1);
  assert.deepEqual(f.navigations,['#/cards']);assert.deepEqual(f.calls,[]);assert.deepEqual(f.writes,[]);
  assert.deepEqual(plain(f.context.cardDraft),draft);assert.deepEqual(plain(f.context.preview),preview);
  f.navigations.length=0;f.context.routeNumber=2;
  await f.context.renderCardRemix(f.remixRoute(),1);assert.deepEqual(f.navigations,[]);
});

test('restore only on explicit confirmation, never on stale routes, account switches or pending saves',()=>{
  for(const mode of ['accept','route','account','saving','portrait','cancel','unchanged','storage']){
    const f=fixture(),c=f.context,trigger={isConnected:true};
    const old={draft:{ids:['older-work'],signature:'Earlier idea',template:'city',backStyle:'ink'},preview:{saveKey:'earlier-preview'}};
    c.cardDraft.previousDraft=structuredClone(old);
    c.cardDraft.update={works:[{id:'my-work-one'}],initialSignature:'Draft signature'};
    if(mode==='unchanged')c.preview=null;
    let accept;
    c.confirmRestore=(_,action)=>{accept=action;};
    if(mode==='portrait')c.cardFaceStep={canSubmit:()=>false};
    const before=plain(c.cardDraft),view=plain(c.preview);
    c.restorePreviousDraft(trigger);
    if(mode==='portrait'||mode==='unchanged')assert.equal(accept,undefined);
    else{
      assert.equal(typeof accept,'function');assert.deepEqual(f.writes,[]);
      if(mode==='route')c.routeNumber++;
      if(mode==='account')c.draftOwner='other';
      if(mode==='saving')c.cardPending=true;
      if(mode==='storage')c.sessionStorage.setItem=()=>{throw Error('quota');};
      if(mode!=='cancel'){accept();accept();}
    }
    if(['accept','unchanged'].includes(mode)){
      assert.deepEqual(plain(c.cardDraft),old.draft);assert.deepEqual(plain(c.preview),old.preview);
      assert.deepEqual(f.navigations,['/cards/me']);assert.equal(f.writes.length,2);
    }else{
      assert.deepEqual(plain(c.cardDraft),before);assert.deepEqual(plain(c.preview),view);
      assert.deepEqual(f.navigations,[]);assert.deepEqual(f.writes,[]);
    }
  }
});

test('restoring detects changes to selection, order, signature, generated preview and older drafts',()=>{
  const draft={ids:['a','b'],signature:'Hi',update:{initialSignature:'Hi',works:[{id:'a'},{id:'b'}]}};
  assert.equal(changedSinceAppend(draft,null),false);
  for(const edit of [{ids:['b']},{ids:['b','a']},{ids:['a','c']},{signature:''},{update:null}]){
    assert.equal(changedSinceAppend({...draft,...edit},null),true);
  }
  assert.equal(changedSinceAppend(draft,{saveKey:'pending'}),true);
});

test('every live profile field refreshes preview identity without changing selected work versions or card-specific choices',()=>{
  for(const [field,value]of Object.entries({name:'New name',bio:'New bio',headline:'New role',website:'https://new.example/',avatarUrl:'/avatars/moon.svg'})){
    const f=fixture(),draft=plain(f.context.cardDraft);f.context.editProfile();f.editor.onSaved({...plain(f.context.me),[field]:value});
    const next=plain(f.context.preview);assert.equal(next[field],value,field);assert.notEqual(next.saveKey,originalPreview.saveKey);assert.notEqual(next.fingerprint,originalPreview.fingerprint);
    assert.equal(next.signature,originalPreview.signature);assert.equal(next.backStyle,originalPreview.backStyle);assert.equal(next.template,originalPreview.template);assert.equal(next.payloadSchema,3);
    const work=next.works[0];for(const key of ['id','name','desc','coverUrl','versionId','metadataId','revision'])assert.equal(work[key],originalPreview.works[0][key]);
    assert.equal(work.authorName,f.context.me.name);assert.equal(work.authorAvatarUrl,f.context.me.avatarUrl);assert.equal(JSON.parse(next.fingerprint)[field],value);
    assert.deepEqual(plain(f.context.cardDraft),draft);assert.deepEqual(f.renders,['/cards/me/preview']);assert.equal(f.writes.length,1);assert.equal(f.writes[0].key,'preview:mine');
  }
});

test('cleared optional profile fields replace old values, and all card routes redraw after confirmed profile edits',()=>{
  for(const path of ['/cards','/cards/me','/cards/me/template','/cards/me/preview','/cards/templates/fold','/card/'+cardId]){
    const f=fixture(path);f.context.editProfile();f.editor.onSaved({...plain(f.context.me),name:'Current name',bio:'',headline:'',website:'',avatarUrl:''});
    for(const field of ['bio','headline','website','avatarUrl'])assert.equal(f.context.preview[field],'',path+' '+field);
    assert.equal(f.context.preview.name,'Current name');assert.equal(f.context.preview.works[0].authorAvatarUrl,'');assert.deepEqual(f.renders,[path]);
    assert.equal(f.context.preview.signature,originalPreview.signature);
  }
});

test('same-account draft activation refreshes old preview identity, and unchanged profile saves keep the retry key',async()=>{
  const f=fixture();await f.context.activateDrafts({...plain(f.context.me),name:'Loaded current name'});
  assert.equal(f.context.preview.name,'Loaded current name');assert.notEqual(f.context.preview.saveKey,originalPreview.saveKey);assert.equal(f.writes.length,1);
  f.context.me={...plain(f.context.me),name:'Loaded current name'};const key=f.context.preview.saveKey;f.context.editProfile();f.editor.onSaved(plain(f.context.me));
  assert.equal(f.context.preview.saveKey,key);assert.equal(f.writes.length,1,'An unchanged identity must not regenerate an idempotency key');
});

test('saving a draft strips legacy duplicated identity while retaining its design choices',()=>{
  const f=fixture();f.context.cardDraft.website='https://old.example/';f.context.cardDraft.avatarUrl='/avatars/moon.svg';f.context.saveCardDraft();
  assert.deepEqual(plain(f.context.cardDraft),{ids:['my-work-one'],template:'wall',signature:'Draft signature',backStyle:'ivory'});
  assert.equal(f.writes[0].key,'card:mine');assert.deepEqual(f.writes[0].value,plain(f.context.cardDraft));
});

test('an old profile editor cannot write or apply identity to a new account',()=>{
  const f=fixture();f.context.editProfile();
  f.context.me={id:'other',name:'Other'};f.context.draftOwner='other';
  assert.throws(()=>f.editor.api('/api/me/profile',{method:'POST'}),error=>error.code==='AUTH_SESSION_CHANGED');
  f.editor.onSaved({id:'mine',name:'Old response',avatarUrl:'/avatars/moon.svg'});
  assert.equal(f.context.me.name,'Other');assert.equal(f.context.preview.saveKey,originalPreview.saveKey);assert.deepEqual(f.calls,[]);
});

test('saving synchronizes the latest profile before forming its request and retains one operation for repeated clicks',async()=>{
  const f=fixture();f.context.me={...plain(f.context.me),name:'Latest name',bio:'Latest bio',headline:'Latest role',website:'https://latest.example/',avatarUrl:'/avatars/moon.svg'};
  const pending=f.context.saveCard();await f.context.saveCard();assert.equal(f.calls.length,1);
  for(const field of ['name','bio','headline','website','avatarUrl'])assert.equal(f.calls[0].options.body[field],f.context.me[field]);
  assert.notEqual(f.calls[0].options.headers['Idempotency-Key'],originalPreview.saveKey);assert.equal(f.calls[0].options.headers['Idempotency-Key'],f.context.preview.saveKey);
  assert.deepEqual(plain(f.calls[0].options.body.workRefs),[{workId:'my-work-one',versionId:'version-one',metadataId:'metadata-one'}]);assert.equal(f.calls[0].options.body.signature,originalPreview.signature);
  f.calls[0].resolve({card:{id:cardId}});await pending;
  assert.deepEqual(f.navigations,['/card/'+cardId+'?saved=1']);assert.equal(f.context.cardPending,false);assert.equal(f.context.onboardingState.hasCard,true);
});

test('a late old save success or deleted-card error cannot navigate away from or erase a newer preview',async()=>{
  for(const outcome of ['success','deleted']){
    const f=fixture(),pending=f.context.saveCard(),newPreview={...structuredClone(originalPreview),saveKey:'new-preview-key',name:'New preview'};
    f.context.preview=newPreview;
    if(outcome==='success')f.calls[0].resolve({card:{id:cardId}});else f.calls[0].reject(Object.assign(new Error('Old card deleted'),{code:'CARD_DELETED'}));
    await pending;
    assert.equal(f.context.preview,newPreview);assert.deepEqual(f.navigations,[]);assert.deepEqual(f.writes,[]);assert.deepEqual(f.notices,[]);
    assert.equal(f.context.cardPending,false);assert.equal(f.buttons.get('#save-card').disabled,false);assert.equal(f.buttons.get('#save-card').textContent,'保存名片');
  }
});

test('an old account’s save completion cannot clear another account’s in-flight save state',async()=>{
  const f=fixture(),oldSave=f.context.saveCard();
  f.context.me={...plain(f.context.me),id:'other'};f.context.draftOwner='other';f.context.cardPending=false;f.context.storage.preview='preview:other';
  const next={...structuredClone(originalPreview),authorId:'other',saveKey:'other-key'};f.context.preview=next;
  const newSave=f.context.saveCard(),operation=f.context.cardPending;
  f.calls[0].reject(Object.assign(new Error('Old card deleted'),{code:'CARD_DELETED'}));await oldSave;
  assert.equal(f.context.cardPending,operation);assert.equal(f.context.preview,next);assert.equal(f.buttons.get('#save-card').disabled,true);assert.deepEqual(f.writes,[]);assert.deepEqual(f.navigations,[]);
  f.calls[1].resolve({card:{id:'other-card'}});await newSave;
  assert.equal(f.context.cardPending,false);assert.deepEqual(f.navigations,['/card/other-card?saved=1']);
});

test('live numbers refresh an unchanged preview in place without replacing its pending save identity',()=>{
  const f=fixture(),preview=f.context.preview,key=preview.saveKey,fingerprint=preview.fingerprint;
  f.context.syncCardPreview({...f.context.me,stats:{works:2,viewers:1,plays:3}});
  assert.equal(f.context.preview,preview);assert.equal(preview.saveKey,key);assert.equal(preview.fingerprint,fingerprint);
  assert.deepEqual(plain(preview.stats),{works:2,viewers:1,plays:3});assert.equal(f.writes.length,1);
  f.context.syncCardPreview({...f.context.me,stats:{works:2,viewers:1,plays:3}});assert.equal(f.writes.length,1);
  f.context.syncCardPreview({...f.context.me,stats:null});assert.equal(preview.stats,null);assert.equal(preview.saveKey,key);
});

test('a guarded editor save sends the base ID and a 409 preserves the preview and recovery draft',async()=>{
  const f=fixture();
  f.context.preview.expectedCardId=cardId;
  f.context.cardDraft.previousDraft={draft:{signature:'Keep',ids:['old']},preview:{saveKey:'previous'}};
  const before=plain(f.context.cardDraft),pending=f.context.saveCard();
  assert.equal(f.calls[0].options.body.expectedCardId,cardId);
  f.calls[0].reject(Object.assign(Error('Changed'),{code:'CARD_CHANGED',status:409}));
  await pending;
  assert.deepEqual(plain(f.context.cardDraft),before);
  assert.equal(f.context.preview.expectedCardId,cardId);
  assert.equal(f.context.cardError,'Changed');assert.deepEqual(f.navigations,[]);
});
