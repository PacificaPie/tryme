import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mountDiscussion, discussionDraftKey } from '../public/discussion.js';

const camel=name=>name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());
// Only the DOM this module uses. A selector that names an attribute value finds a node only while the
// queried node's own markup carries that attribute, so a redraw really does replace what it held; two
// such selectors that name the same tag find the same node, which knows that tag's id and data attributes
// and, like a real control, cannot be focused while it is written as disabled.
class Node {
  constructor(){this._html='';this.value='';this.style={};this.hidden=false;this.disabled=false;this.isConnected=true;this.scrollHeight=30;this.events=new Map();this.children=new Map();this.classes=new Set();this.removed=[];this.dataset={};this.rect={top:0,bottom:0};
    this.classList={add:value=>this.classes.add(value),remove:value=>{this.classes.delete(value);this.removed.push(value);},toggle:(value,on)=>on?this.classes.add(value):this.classes.delete(value),contains:value=>this.classes.has(value)};}
  get innerHTML(){return this._html;}
  set innerHTML(value){if(this.contains(globalThis.document?.activeElement)&&globalThis.document.activeElement!==this)globalThis.document.activeElement=null;for(const child of this.children.values())child.isConnected=false;this.children.clear();this._html=value;}
  contains(node){return node===this||[...this.children.values()].some(child=>child.contains(node));}
  querySelector(selector){
    const named=selector.match(/^\[([\w-]+)="([^"]+)"\]$/),at=named?this._html.indexOf(`${named[1]}="${named[2]}"`):-1;
    if(named&&at<0)return null;
    const tag=named?this._html.slice(this._html.lastIndexOf('<',at),this._html.indexOf('>',at)+1):'',key=tag||selector;
    if(!this.children.has(key)){
      const child=new Node();this.children.set(key,child);child.disabled=/\sdisabled>$/.test(tag);
      for(const [,name,value] of tag.matchAll(/([\w-]+)="([^"]*)"/g)){if(name==='id')child.id=value;else if(name.startsWith('data-'))child.dataset[camel(name.slice(5))]=value;}
    }
    return this.children.get(key);
  }
  addEventListener(name,handler){const list=this.events.get(name)||[];list.push(handler);this.events.set(name,list);}
  async emit(name,event={}){for(const handler of this.events.get(name)||[])await handler({preventDefault(){},target:{closest:()=>null},...event});}
  focus(){if(this.disabled)return;globalThis.document.activeElement=this;this.focused=true;}
  scrollIntoView(){this.scrolled=true;}
  getBoundingClientRect(){return this.rect;}
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async(turns=8)=>{for(let i=0;i<turns;i++)await tick();};
function environment(t){
  const previous={document:globalThis.document,window:globalThis.window,sessionStorage:globalThis.sessionStorage,CSS:globalThis.CSS,requestAnimationFrame:globalThis.requestAnimationFrame};
  const saved=new Map();saved.scrolls=[];
  // The page itself: what is listening on it, with capture, and a way to let something happen on it.
  const page=new Map();
  globalThis.document={activeElement:null,querySelector:()=>null,listening:page,
    addEventListener(type,handler,capture){assert.equal(capture,true,'Page listeners run before the control that was used');const list=page.get(type)||[];list.push(handler);page.set(type,list);},
    removeEventListener(type,handler,capture){assert.equal(capture,true);page.set(type,(page.get(type)||[]).filter(other=>other!==handler));},
    async happen(type,event={}){for(const handler of [...(page.get(type)||[])])await handler(event);}};globalThis.window={matchMedia:()=>({matches:true}),innerHeight:800,scrollBy:move=>saved.scrolls.push(move)};globalThis.CSS={escape:value=>value};
  // The next frame arrives at once, unless a test holds frames back to look at what was asked for.
  globalThis.requestAnimationFrame=run=>run();
  globalThis.sessionStorage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
  t.after(()=>{for(const [key,value]of Object.entries(previous))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});return saved;
}
function mounted({work,user,api,focusId='',beforeRootSubmit,timers}){
  const element=new Node(),notices=[];const panel=mountDiscussion(element,{work,user,api,esc:escape,focusId,beforeRootSubmit,timers,notify:message=>notices.push(message)});
  const list=element.querySelector('.comment-list'),before=list.querySelector('.comment-before'),after=list.querySelector('.comment-after'),reply=list.querySelector('.reply-box');
  return {panel,element,notices,form:element.querySelector('form'),input:element.querySelector('textarea'),list,before,after,reply,replyInput:reply.querySelector('textarea'),replySend:reply.querySelector('[type=submit]'),replyStatus:reply.querySelector('.comment-status'),more:element.querySelector('.comments-more'),status:element.querySelector('.comment-status'),
    // The list is drawn in two parts around the reply box.
    html:()=>before.innerHTML+after.innerHTML,find:selector=>before.querySelector(selector)||after.querySelector(selector)};
}
const user=(name='Reader')=>({id:randomUUID(),name});
const work=()=>({id:randomUUID(),versionId:'version-v1',version:'v1'});
const comment=(w,u,extra={})=>({id:randomUUID(),workId:w.id,authorId:u.id,authorName:u.name,parentId:null,body:'A comment',versionId:w.versionId,version:w.version,createdAt:'2026-11-17T00:00:00.000Z',likesCount:0,likedByMe:false,...extra});
const eventFor=(selector,data)=>({target:{closest:query=>query===selector?{dataset:data}:null}});
const answer=(view,id)=>view.list.emit('click',eventFor('[data-reply]',{reply:id}));
const write=async(view,text)=>{view.replyInput.value=text;await view.reply.emit('input');};
const count=(text,part)=>text.split(part).length-1;

test('versioned comments keep profile avatars in the composer and the discussion, without version chips',async t=>{
  environment(t);const w=work(),u={...user(),avatarUrl:'/avatars/moon.svg'};
  const root=comment(w,u,{authorName:'Current profile',authorAvatarUrl:'/avatars/sprout.svg'});
  const view=mounted({work:w,user:u,api:async()=>({comments:[{...root,replies:[],repliesNextCursor:null}],commentsCount:1,nextCursor:null})});await tick();
  assert.match(view.element.innerHTML,/src="\/avatars\/moon\.svg"/);
  const markup=view.html();assert.match(markup,/src="\/avatars\/sprout\.svg"/);
  // The public list is plain: no version chip next to a comment.
  assert.doesNotMatch(markup,/comment-version|>v1</);assert(markup.includes('#/author/'+u.id));
});

test('root comment captures the page version, and a lost response retries the same version/key',async t=>{
  environment(t);const w=work(),u=user(),posted=[];let release;const beforeRootSubmit=()=>new Promise(resolve=>{release=resolve;});
  const api=async(path,options)=>{
    if(!options?.method)return {comments:[],commentsCount:0,nextCursor:null};
    posted.push(options);if(posted.length===1)throw Error('response lost');
    return {comment:comment(w,u,{...options.body,version:'v1'}),commentsCount:1};
  };
  const view=mounted({work:w,user:u,api,beforeRootSubmit});await tick();view.input.value='Fixed old version';await view.form.emit('input');
  const first=view.form.emit('submit');await tick();w.versionId='version-v2';w.version='v2';release();await first;
  assert.deepEqual(posted[0].body,{body:'Fixed old version',parentId:null,versionId:'version-v1',expectedAuthorId:u.id});
  assert.equal(view.input.value,'Fixed old version');
  const second=view.form.emit('submit');await tick();release();await second;
  assert.deepEqual(posted[1].body,posted[0].body);assert.equal(posted[1].headers['Idempotency-Key'],posted[0].headers['Idempotency-Key']);
  assert.equal(view.input.value,'');assert.equal(view.status.textContent,'评论已发布');
});

test('draft text and idempotency state are isolated by account, work and version',async t=>{
  const saved=environment(t),u=user(),w=work();
  saved.set(`funtrack.discussion:${u.id}:${w.id}`,JSON.stringify({text:'legacy unsent',key:'legacy-request-key'}));
  const api=async()=>({comments:[],commentsCount:0,nextCursor:null});
  const v1=mounted({work:w,user:u,api});await tick();assert.equal(v1.input.value,'');
  v1.input.value='Draft for v1';await v1.form.emit('input');const stored=JSON.parse(saved.get(discussionDraftKey(u,w)));
  v1.element.isConnected=false;
  const w2={...w,versionId:'version-v2',version:'v2'},v2=mounted({work:w2,user:u,api});await tick();assert.equal(v2.input.value,'');
  v2.input.value='Draft for v2';await v2.form.emit('input');
  assert.notEqual(JSON.parse(saved.get(discussionDraftKey(u,w2))).key,stored.key);
  v2.element.isConnected=false;const restored=mounted({work:w,user:u,api});await tick();assert.equal(restored.input.value,'Draft for v1');
  assert.equal(JSON.parse(saved.get(discussionDraftKey(u,w))).key,stored.key);
  const another=mounted({work:w,user:user(),api});await tick();assert.equal(another.input.value,'');
});

test('a reply is written under the comment it answers; the composer at the top stays a new comment',async t=>{
  environment(t);const u=user(),other=user('Pacifica'),w={...work(),versionId:'version-v2',version:'v2'},root=comment(w,other,{versionId:'version-v1',version:'v1',body:'Root text'}),first=comment(w,u,{parentId:root.id,body:'Earlier reply'}),next=comment(w,other,{body:'Another thread'});const posted=[];
  const api=async(path,options)=>{if(!options?.method)return {comments:[next,{...root,replies:[first],repliesNextCursor:null}],commentsCount:3,nextCursor:null};posted.push(options.body);return {comment:comment(w,u,{...options.body}),commentsCount:4};};
  const view=mounted({work:w,user:u,api});await tick();
  assert.equal(view.reply.hidden,true);assert.doesNotMatch(view.element.innerHTML,/reply-target|取消回复/);
  await answer(view,root.id);
  assert.equal(view.reply.hidden,false);assert.equal(view.replyInput.placeholder,'回复 @Pacifica');assert.equal(document.activeElement,view.replyInput);assert.equal(view.reply.classes.has('to-reply'),false);
  // The box sits directly under the answered comment: that comment ends the first part, its replies start the second.
  assert.match(view.before.innerHTML,/Another thread[\s\S]*comment-thread-open[\s\S]*Root text/);assert.doesNotMatch(view.before.innerHTML,/Earlier reply/);
  assert.match(view.after.innerHTML,/^<div class="comment-thread comment-thread-rest">[\s\S]*Earlier reply/);
  assert.equal(view.input.value,'');assert.equal(view.input.placeholder,undefined,'the top composer is not turned into a reply');
  await write(view,'Reply from v2');
  view.input.value='';await view.form.emit('submit');assert.equal(posted.length,0,'the top composer does not send the reply');
  await view.reply.emit('submit');
  assert.deepEqual(posted,[{body:'Reply from v2',parentId:root.id,replyToId:root.id,versionId:'version-v2',expectedAuthorId:u.id}]);
  assert.equal(view.reply.hidden,true);assert.equal(view.after.innerHTML,'');
  assert.match(view.html(),/Root text[\s\S]*Earlier reply[\s\S]*Reply from v2/);assert.equal(count(view.html(),'Reply from v2'),1);
  assert.equal(document.activeElement.dataset.focusKey,'reply-'+root.id,'focus returns to the answered comment');
  // Versions stay in the data (asserted above) but are not shown to readers.
  assert.doesNotMatch(view.html(),/Comment version|评论版本|>v1<|>v2</);
});

test('answering a reply posts into the same thread and names who is answered',async t=>{
  environment(t);const u=user(),other=user('Steven Lin'),w=work(),root=comment(w,u,{body:'Root text'}),reply=comment(w,other,{parentId:root.id,body:'Their reply'}),later=comment(w,u,{parentId:root.id,body:'Later reply'});let posted;
  const api=async(path,options)=>{if(!options?.method)return {comments:[{...root,replies:[reply,later],repliesNextCursor:null}],commentsCount:3,nextCursor:null};posted=options.body;return {comment:comment(w,u,{...options.body}),commentsCount:4};};
  const view=mounted({work:w,user:u,api});await tick();
  assert.equal(count(view.html(),'data-reply='),3,'every comment and reply can be answered');
  await answer(view,reply.id);
  assert.equal(view.replyInput.placeholder,'回复 @Steven Lin');assert.equal(view.reply.classes.has('to-reply'),true);assert.equal(view.replyInput.maxLength,1000-'@Steven Lin '.length);
  assert.match(view.before.innerHTML,/Their reply/);assert.doesNotMatch(view.before.innerHTML,/Later reply/);assert.match(view.after.innerHTML,/Later reply/);
  await write(view,'  Thanks  ');await view.reply.emit('submit');
  assert.deepEqual(posted,{body:'@Steven Lin Thanks',parentId:root.id,replyToId:reply.id,versionId:w.versionId,expectedAuthorId:u.id});
  assert.match(view.html(),/Their reply[\s\S]*Later reply[\s\S]*@Steven Lin Thanks/);assert.equal(view.reply.hidden,true);
  // Adding to one's own reply needs no name.
  await answer(view,later.id);assert.equal(view.replyInput.maxLength,1000);await write(view,'One more thing');await view.reply.emit('submit');
  assert.deepEqual(posted,{body:'One more thing',parentId:root.id,replyToId:later.id,versionId:w.versionId,expectedAuthorId:u.id});
});

test('one reply box: it moves with its text, Escape and 取消 set it aside, and its own comment gets the text back',async t=>{
  const saved=environment(t),u=user(),w=work(),a=comment(w,u,{body:'First'}),b=comment(w,u,{body:'Second'});
  const view=mounted({work:w,user:u,api:async()=>({comments:[a,b],commentsCount:2,nextCursor:null})});await tick();
  await answer(view,a.id);await write(view,'Half a thought');
  assert.deepEqual(JSON.parse(saved.get(discussionDraftKey(u,w))).reply.targetId,a.id);
  await answer(view,b.id);
  assert.equal(view.replyInput.value,'Half a thought','switching the comment keeps what was typed');assert.match(view.before.innerHTML,/First[\s\S]*Second/);
  assert.equal(view.after.innerHTML,'<div class="comment-thread comment-thread-rest"></div>','nothing of the thread is left below the box, only its spacing');
  await view.reply.emit('keydown',{key:'Escape',isComposing:true});assert.equal(view.reply.hidden,false,'dismissing input-method candidates does not close the box');
  await view.reply.emit('keydown',{key:'Escape',isComposing:false,keyCode:229});assert.equal(view.reply.hidden,false,'nor does the same key as Safari reports it');
  await view.reply.emit('keydown',{key:'Enter'});assert.equal(view.reply.hidden,false);
  await view.reply.emit('keydown',{key:'Escape'});
  assert.equal(view.reply.hidden,true);assert.equal(document.activeElement.dataset.focusKey,'reply-'+b.id);
  assert.equal(JSON.parse(saved.get(discussionDraftKey(u,w))).reply.open,false);
  await answer(view,a.id);assert.equal(view.replyInput.value,'','text set aside under one comment does not follow to another');
  await view.list.emit('click',eventFor('[data-reply-cancel]',{}));assert.equal(view.reply.hidden,true);
  assert.equal(JSON.parse(saved.get(discussionDraftKey(u,w))).reply,null,'an empty box leaves nothing behind');
});

test('a reply being written survives a reload under its comment, and an old reply-mode draft becomes one',async t=>{
  const saved=environment(t),u=user(),w=work(),root=comment(w,u,{body:'Root text'}),api=async()=>({comments:[root],commentsCount:1,nextCursor:null});
  const view=mounted({work:w,user:u,api});await tick();await answer(view,root.id);await write(view,'Unsent reply');
  const stored=JSON.parse(saved.get(discussionDraftKey(u,w)));assert.deepEqual({...stored.reply,key:''},{targetId:root.id,text:'Unsent reply',key:'',routesTarget:true,open:true});
  // The earlier composer kept a reply as {text,parentId,parentName,key}: it reopens as that comment's reply.
  const w2={...w,id:randomUUID()},old=comment(w2,u,{body:'Old root'});
  saved.set(discussionDraftKey(u,w2),JSON.stringify({text:'Typed before the change',parentId:old.id,parentName:'Reader',key:'legacy-reply-key'}));
  const restored=mounted({work:w2,user:u,api:async()=>({comments:[old],commentsCount:1,nextCursor:null})});
  assert.equal(restored.input.value,'');assert.equal(restored.reply.hidden,true,'not before its comment is listed');
  await tick();
  assert.equal(restored.reply.hidden,false);assert.equal(restored.replyInput.value,'Typed before the change');assert.equal(restored.replyInput.placeholder,'回复 @Reader');
  assert.notEqual(document.activeElement,restored.replyInput,'a restored box does not take focus');
});

test('a reply that is not confirmed stays in its box and retries with the same request key',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u),posted=[];
  const api=async(path,options)=>{if(!options?.method)return {comments:[root],commentsCount:1,nextCursor:null};posted.push(options);if(posted.length===1)throw Error('提交太频繁，请稍后重试');return {comment:comment(w,u,{...options.body}),commentsCount:2};};
  const view=mounted({work:w,user:u,api});await tick();await answer(view,root.id);await write(view,'Keep me');
  await view.reply.emit('submit');
  assert.equal(view.reply.hidden,false);assert.equal(view.replyInput.value,'Keep me');assert.equal(view.replyStatus.textContent,'提交太频繁，请稍后重试');assert.equal(document.activeElement,view.replyInput);
  assert.equal(view.status.textContent,'','the failure is reported in the box, not above the list');assert(!view.html().includes('Keep me'));
  await view.reply.emit('submit');
  assert.equal(posted[1].headers['Idempotency-Key'],posted[0].headers['Idempotency-Key']);assert.equal(view.reply.hidden,true);assert.match(view.html(),/Keep me/);
  // While a reply is on its way the reader moves on: focus is not pulled back when it lands.
  let land;const elsewhere={...w,id:randomUUID()};
  const slow=mounted({work:elsewhere,user:u,api:(path,options)=>options?.method?new Promise(resolve=>{land=()=>resolve({comment:comment(elsewhere,u,{...options.body}),commentsCount:2});}):Promise.resolve({comments:[root],commentsCount:1,nextCursor:null})});
  await tick();await answer(slow,root.id);await write(slow,'On its way');const sending=slow.reply.emit('submit');await tick();
  assert.equal(slow.replySend.textContent,'发送中…');assert.equal(slow.replyInput.disabled,true);
  slow.more.focus();land();await sending;
  assert.equal(slow.reply.hidden,true);assert.equal(document.activeElement,slow.more);
});

test('an open reply box is scrolled clear of the header and the on-screen keyboard',async t=>{
  const saved=environment(t),u=user(),w=work(),root=comment(w,u);
  const view=mounted({work:w,user:u,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await tick();
  view.reply.rect={top:900,bottom:1000};await answer(view,root.id);
  assert.deepEqual(saved.scrolls,[{top:212,behavior:'auto'}],'its lower edge is brought 12 px inside the window');
  // The keyboard arrives: only the visible part of the window gets shorter.
  const listeners=[];globalThis.window.visualViewport={offsetTop:0,height:500,addEventListener:(name,handler)=>listeners.push(handler),removeEventListener(){}};
  const again=mounted({work:{...w,id:randomUUID()},user:u,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await tick();
  again.reply.rect={top:560,bottom:660};saved.scrolls.length=0;await answer(again,root.id);
  assert.deepEqual(saved.scrolls,[{top:172,behavior:'auto'}]);
  again.reply.rect={top:300,bottom:400};saved.scrolls.length=0;globalThis.window.visualViewport.height=380;listeners[0]();
  assert.deepEqual(saved.scrolls,[{top:32,behavior:'auto'}]);
  document.activeElement=null;saved.scrolls.length=0;listeners[0]();assert.deepEqual(saved.scrolls,[],'only while the reply is being typed');
});

test('a mismatched version receipt is not shown as saved and preserves the draft/key',async t=>{
  const saved=environment(t),u=user(),w=work();
  const api=async(path,options)=>options?.method?{comment:comment(w,u,{...options.body,versionId:'wrong-version'}),commentsCount:1}:{comments:[],commentsCount:0,nextCursor:null};
  const view=mounted({work:w,user:u,api});await tick();view.input.value='Keep me';await view.form.emit('input');
  const before=saved.get(discussionDraftKey(u,w));await view.form.emit('submit');
  assert.equal(view.input.value,'Keep me');assert.equal(saved.get(discussionDraftKey(u,w)),before);assert.match(view.status.textContent,/重试/);assert(!view.html().includes('Keep me'));
});

test('an account change submits the mounted author guard and preserves their draft for a safe retry',async t=>{
  const saved=environment(t),u=user(),originalAuthor=u.id,w=work(),calls=[];let authenticatedAuthor='another-account';
  const api=async(path,options)=>{
    if(!options?.method)return {comments:[],commentsCount:0,nextCursor:null};
    calls.push(options);
    if(options.body.expectedAuthorId!==authenticatedAuthor)throw Object.assign(new Error('登录状态已变化，请重新登录后重试。'),{status:409,code:'AUTH_SESSION_CHANGED'});
    return {comment:comment(w,{id:originalAuthor,name:u.name},{...options.body}),commentsCount:1};
  };
  const view=mounted({work:w,user:u,api});await tick();view.input.value='Only author A may post this';await view.form.emit('input');
  const draftKey=discussionDraftKey(u,w),before=saved.get(draftKey);u.id='another-account';await view.form.emit('submit');
  assert.equal(calls[0].body.expectedAuthorId,originalAuthor);assert.equal(saved.get(draftKey),before);assert.equal(view.input.value,'Only author A may post this');
  assert.match(view.status.textContent,/登录状态已变化/);assert(!view.html().includes('Only author A may post this'));
  authenticatedAuthor=originalAuthor;await view.form.emit('submit');
  assert.equal(calls[1].body.expectedAuthorId,originalAuthor);assert.equal(calls[1].headers['Idempotency-Key'],calls[0].headers['Idempotency-Key']);assert.equal(view.input.value,'');
});

test('a comment opened from a notification is shown once, in its place in the list, lit and focused',async t=>{
  environment(t);const u=user(),w=work(),newer=comment(w,u,{body:'Newer thread'}),root=comment(w,u,{body:'Notified comment'}),calls=[];
  const api=async path=>{calls.push(path);return {comments:[newer,{...root,replies:[],repliesNextCursor:null}],commentsCount:2,nextCursor:null};};
  const view=mounted({work:w,user:u,api,focusId:root.id});await settle();
  assert.deepEqual(calls,[`/api/works/${w.id}/comments`],'already on the first page: nothing else is fetched');
  const markup=view.html();assert.equal(count(markup,'Notified comment'),1);assert.equal(count(markup,'comment-highlight'),1);
  assert(markup.indexOf('Newer thread')<markup.indexOf('Notified comment'));assert.match(markup,new RegExp(`class="comment comment-highlight" id="comment-${root.id}"`));
  assert.doesNotMatch(view.element.innerHTML+markup,/comment-context|定位评论|查看全部讨论/);
  const node=view.find(`[id="comment-${root.id}"]`);assert(node.scrolled);assert.equal(document.activeElement,node);
});

test('a notified comment beyond the first page is loaded into place rather than repeated above the list',async t=>{
  environment(t);const u=user(),w=work(),recent=[0,1,2].map(i=>comment(w,u,{body:'Recent '+i})),between=comment(w,u,{body:'Between'}),root=comment(w,u,{body:'Old root'}),calls=[];
  const api=async path=>{calls.push(path);
    if(path.endsWith('/context'))return {workId:w.id,targetId:root.id,contextOnly:true,thread:{...root,replies:[],repliesNextCursor:null}};
    if(path.includes('cursor=page-2'))return {comments:[between,root],commentsCount:5,nextCursor:null};
    return {comments:recent,commentsCount:5,nextCursor:'page-2'};};
  const view=mounted({work:w,user:u,api,focusId:root.id});await settle();
  assert.deepEqual(calls,[`/api/works/${w.id}/comments`,`/api/comments/${root.id}/context`,`/api/works/${w.id}/comments?cursor=page-2&limit=50`]);
  const markup=view.html();assert.equal(count(markup,'Old root'),1);assert.match(markup,/Recent 2[\s\S]*Between[\s\S]*Old root/);assert.equal(count(markup,'comment-highlight'),1);
  assert.equal(document.activeElement,view.find(`[id="comment-${root.id}"]`));
  await view.more.emit('click');assert.equal(calls.length,3,'nothing is left to load');
});

test('a list kept from an earlier visit is read again before the notified comment is scrolled to, one frame after the route',async t=>{
  environment(t);const u=user(),w=work(),recent=comment(w,u,{body:'Recent'}),root=comment(w,u,{body:'Old root'}),frames=[];globalThis.requestAnimationFrame=run=>frames.push(run);
  const api=async path=>path.endsWith('/context')?{workId:w.id,targetId:root.id,contextOnly:true,thread:{...root,replies:[],repliesNextCursor:null}}
    :path.includes('cursor=page-2')?{comments:[root],commentsCount:2,nextCursor:null}:{comments:[recent],commentsCount:2,nextCursor:'page-2'};
  const earlier=mounted({work:w,user:u,api});await settle();await earlier.more.emit('click');await settle();assert.match(earlier.html(),/Recent[\s\S]*Old root/);
  earlier.element.isConnected=false;
  const view=mounted({work:w,user:u,api,focusId:root.id});
  assert.match(view.html(),/comment-highlight/,'the kept list is drawn at once, with the comment lit');assert.equal(frames.length,0,'but nothing is scrolled before this view has read the list itself');
  await settle();
  assert.equal(count(view.html(),'Old root'),1);assert.equal(frames.length,1);
  const node=view.find(`[id="comment-${root.id}"]`);assert(!node.scrolled);frames.shift()();assert(node.scrolled);assert.equal(document.activeElement,node);
  await view.list.emit('click',eventFor('[data-reply]',{reply:recent.id}));assert.equal(frames.length,0,'once');
});

test('a notified reply past the first three is loaded into its own thread, in order',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u,{body:'Thread root'}),early=[1,2,3].map(i=>comment(w,u,{parentId:root.id,body:'Reply '+i})),fourth=comment(w,u,{parentId:root.id,body:'Reply 4'}),target=comment(w,u,{parentId:root.id,body:'Deep reply'}),calls=[];
  const api=async path=>{calls.push(path);
    if(path.endsWith('/context'))return {workId:w.id,targetId:target.id,contextOnly:true,thread:{...root,replies:[target],repliesNextCursor:null,replyCount:5}};
    if(path.includes('/replies?'))return {replies:[fourth,target],replyCount:5,nextCursor:null};
    return {comments:[{...root,replies:early,repliesNextCursor:'after-three',replyCount:5}],commentsCount:6,nextCursor:null};};
  const view=mounted({work:w,user:u,api,focusId:target.id});await settle();
  assert.deepEqual(calls,[`/api/works/${w.id}/comments`,`/api/comments/${target.id}/context`,`/api/comments/${root.id}/replies?cursor=after-three&limit=50`]);
  const markup=view.html();assert.match(markup,/Thread root[\s\S]*Reply 3[\s\S]*Reply 4[\s\S]*Deep reply/);assert.equal(count(markup,'Deep reply'),1);
  assert.match(markup,new RegExp(`comment-highlight" id="comment-${target.id}"`));assert.doesNotMatch(markup,/replies-more/);
});

test('a thread deeper than the search reaches is shown first, once, and merges when its page arrives',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u,{body:'Very old root'}),target=comment(w,u,{parentId:root.id,body:'Its reply'}),page=name=>[comment(w,u,{body:name})],calls=[];
  const api=async path=>{calls.push(path);
    if(path.endsWith('/context'))return {workId:w.id,targetId:target.id,contextOnly:true,thread:{...root,replies:[target],repliesNextCursor:null,replyCount:1}};
    const at=Number(/cursor=page-(\d+)/.exec(path)?.[1]||0);
    return at===7?{comments:[{...root,replies:[target],repliesNextCursor:null,replyCount:1}],commentsCount:9,nextCursor:null}:{comments:page('Page '+at),commentsCount:9,nextCursor:'page-'+(at+1)};};
  const view=mounted({work:w,user:u,api,focusId:target.id});await settle(30);
  assert.equal(calls.filter(path=>path.includes('/comments')&&!path.endsWith('/context')).length,7,'the first page and six more');
  let markup=view.html();assert.match(markup,/^<div class="comment-thread[^"]*">[\s\S]*Very old root[\s\S]*Its reply[\s\S]*Page 0/);assert.equal(count(markup,'Its reply'),1);
  await view.more.emit('click');await settle();
  markup=view.html();assert.equal(count(markup,'Very old root'),1);assert.equal(count(markup,'Its reply'),1);
});

test('a comment from another work, or one that no longer exists, is neither lit nor repeated',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u);
  const foreign=mounted({work:w,user:u,focusId:root.id,api:async path=>path.endsWith('/context')?{workId:'another-work',targetId:root.id,contextOnly:true,thread:{...root,replies:[]}}:{comments:[],commentsCount:0,nextCursor:null}});await settle();
  assert.deepEqual(foreign.notices,['暂时无法定位这条评论。']);assert(!foreign.html().includes('A comment'));assert.doesNotMatch(foreign.html(),/comment-highlight/);
  assert.equal((document.listening.get('click')||[]).length,0,'With nothing lit the page is not listened to');
  const gone=mounted({work:{...w,id:randomUUID()},user:u,focusId:root.id,api:async path=>{if(path.endsWith('/context'))throw Object.assign(new Error('评论不存在'),{status:404});return {comments:[],commentsCount:0,nextCursor:null};}});await settle();
  assert.deepEqual(gone.notices,['这条评论不存在。']);assert.doesNotMatch(gone.html(),/comment-highlight/);
  let release;const detached=mounted({work:{...w,id:randomUUID()},user:u,focusId:root.id,api:path=>path.endsWith('/context')?new Promise(resolve=>{release=resolve;}):Promise.resolve({comments:[],commentsCount:0,nextCursor:null})});
  await settle();detached.element.isConnected=false;const before=detached.html();release({workId:detached.id,targetId:root.id,contextOnly:true,thread:root});await settle();
  assert.equal(detached.html(),before);assert.deepEqual(detached.notices,[]);
});

test('anything the reader does on the page ends the highlight and calls off the search',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u,{body:'Notified comment'});
  const view=mounted({work:w,user:u,focusId:root.id,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await settle();
  const node=view.find(`[id="comment-${root.id}"]`);assert.match(view.html(),/comment-highlight/);
  // The page is listened to while a comment is lit: a click or tap, a key, typing, anywhere on it. A scroll is not
  // one of them, so the reader can look at the comment they came for.
  const listening=()=>['click','keydown','input','scroll','wheel','touchmove','pointerdown'].map(type=>(document.listening.get(type)||[]).length);
  assert.deepEqual(listening(),[1,1,1,0,0,0,0]);assert.equal(view.element.events.has('click'),false,'It is the page that is listened to, not only the discussion');
  await document.happen('click');
  assert.deepEqual(node.removed,['comment-highlight'],'the tint fades on the comment itself, without a redraw');
  assert.deepEqual(listening(),[0,0,0,0,0,0,0],'Once it has ended the page is no longer listened to');
  await answer(view,root.id);assert.doesNotMatch(view.html(),/comment-highlight|tabindex/);
  // Still looking for a comment on a later page when the reader presses a key: no further pages are fetched.
  const w2={...w,id:randomUUID()},calls=[];let release;
  const seeking=mounted({work:w2,user:u,focusId:root.id,api:path=>{calls.push(path);
    if(path.endsWith('/context'))return Promise.resolve({workId:w2.id,targetId:root.id,contextOnly:true,thread:{...root,workId:w2.id,replies:[]}});
    if(path.includes('cursor=page-2'))return new Promise(resolve=>{release=resolve;});
    return Promise.resolve({comments:[comment(w2,u)],commentsCount:9,nextCursor:'page-2'});}});
  await settle();assert.equal(calls.length,3);
  await document.happen('keydown',{key:'Tab'});release({comments:[comment(w2,u)],commentsCount:9,nextCursor:'page-3'});await settle();
  assert.equal(calls.length,3);assert.doesNotMatch(seeking.html(),/comment-highlight|Notified comment/);
  // Typing ends it too, and so does leaving the page with the comment still lit: nothing stays listening.
  const typed=mounted({work:{...w,id:randomUUID()},user:u,focusId:root.id,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await settle();
  assert.match(typed.html(),/comment-highlight/);await document.happen('input');assert.deepEqual(listening(),[0,0,0,0,0,0,0]);
  const left=mounted({work:{...w,id:randomUUID()},user:u,focusId:root.id,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await settle();
  assert.deepEqual(listening(),[1,1,1,0,0,0,0]);left.panel.dispose();assert.deepEqual(listening(),[0,0,0,0,0,0,0]);
  // A page opened without a notification's comment listens to nothing.
  mounted({work:{...w,id:randomUUID()},user:u,api:async()=>({comments:[root],commentsCount:1,nextCursor:null})});await settle();assert.deepEqual(listening(),[0,0,0,0,0,0,0]);
});

test('the lit comment keeps keyboard focus through redraws, and never takes it back from the composer',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u),other=comment(w,u,{body:'Other thread'});let liked=false;
  const api=async(path,options)=>path.endsWith('/like')?{commentId:other.id,liked:(liked=!liked),likesCount:Number(liked)}:{comments:[root,other],commentsCount:2,nextCursor:null};
  const view=mounted({work:w,user:u,focusId:root.id,api});await settle();
  const selected=view.find(`[id="comment-${root.id}"]`);assert.equal(document.activeElement,selected);
  await view.list.emit('click',eventFor('[data-comment-like]',{commentLike:other.id}));
  assert.match(view.html(),/class="comment-like liked"/);assert.notEqual(view.find(`[id="comment-${root.id}"]`),selected,'the list was redrawn');
  assert.equal(document.activeElement,view.find(`[id="comment-${root.id}"]`),'focus follows the comment into the new markup');
  view.input.focus();await view.list.emit('click',eventFor('[data-comment-like]',{commentLike:other.id}));
  assert.equal(document.activeElement,view.input,'later redraws must not steal focus back from the composer');
});

test('a control keeps keyboard focus through a redraw, also across the moment it is disabled',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u),key='like-'+root.id;let finish,liked=false;
  const api=(path,options)=>path.endsWith('/like')?new Promise(resolve=>{finish=()=>resolve({commentId:root.id,liked:(liked=!liked),likesCount:Number(liked)});}):Promise.resolve({comments:[root],commentsCount:1,nextCursor:null});
  const view=mounted({work:w,user:u,api});await tick();
  view.find(`[data-focus-key="${key}"]`).focus();
  let liking=view.list.emit('click',eventFor('[data-comment-like]',{commentLike:root.id}));await tick();
  assert.equal(document.activeElement,null,'while its request is pending the control is disabled and cannot hold focus');
  finish();await liking;
  assert.match(view.html(),/class="comment-like liked"/);assert.equal(document.activeElement?.dataset.focusKey,key,'it gets focus back with the result');
  liking=view.list.emit('click',eventFor('[data-comment-like]',{commentLike:root.id}));await tick();view.input.focus();finish();await liking;
  assert.equal(document.activeElement,view.input,'unless the reader has gone somewhere else meanwhile');
});

test('only comments that are new to the view arrive with a fade',async t=>{
  environment(t);const u=user(),w=work(),root=comment(w,u,{body:'Root text'}),reply=comment(w,u,{parentId:root.id,body:'First reply'});
  const api=async(path,options)=>options?.method?{comment:comment(w,u,{...options.body}),commentsCount:3}:{comments:[{...root,replies:[reply],repliesNextCursor:null}],commentsCount:2,nextCursor:null};
  const view=mounted({work:w,user:u,api});await tick();
  assert.equal(count(view.html(),'arriving'),2);
  await answer(view,root.id);assert.equal(count(view.html(),'arriving'),0,'opening the reply box redraws without replaying the entrance');
  await write(view,'Second reply');await view.reply.emit('submit');
  assert.equal(count(view.html(),'arriving'),1);assert.match(view.html(),/comment-reply arriving[^>]*>[\s\S]*Second reply/);
});


test('list deadline aborts a hung read, retries without losing text, and ignores the late response',async t=>{
  environment(t);let fire,release,calls=0,signal;const timers={setTimeout(fn){fire=fn;return 1;},clearTimeout(){}};
  const w=work(),u=user(),old=comment(w,u,{body:'stale'}),fresh=comment(w,u,{body:'fresh'});
  const api=(path,options)=>{signal=options.signal;calls++;return calls===1?new Promise(resolve=>{release=resolve;}):Promise.resolve({comments:[fresh],commentsCount:1,nextCursor:null});};
  const view=mounted({work:w,user:u,api,timers});view.input.value='Keep my draft';await view.form.emit('input');
  fire();await tick();assert.equal(signal.aborted,true);assert.match(view.status.textContent,/超时/);
  await view.list.emit('click',eventFor('.comments-retry',{}));await tick();assert.match(view.html(),/fresh/);
  release({comments:[old],commentsCount:1,nextCursor:null});await tick();assert.doesNotMatch(view.html(),/stale/);assert.equal(view.input.value,'Keep my draft');
});
test('remount aborts the previous list read and an old page cannot replace the new page',async t=>{
  environment(t);const w=work(),u=user();let release,oldSignal;
  const a=mounted({work:w,user:u,api:(path,{signal})=>{oldSignal=signal;return new Promise(resolve=>{release=resolve;});}});
  a.element.isConnected=false;
  const b=mounted({work:w,user:u,api:async()=>({comments:[comment(w,u,{body:'new page'})],commentsCount:1,nextCursor:null})});await tick();
  assert.equal(oldSignal.aborted,true);release({comments:[comment(w,u,{body:'old page'})],commentsCount:1,nextCursor:null});await tick();
  assert.match(b.html(),/new page/);assert.doesNotMatch(b.html(),/old page/);
});

test('route disposal cancels the list request and releases its deadline',async t=>{
  environment(t);let signal,release,cleared=false;const w=work(),u=user();
  const timers={setTimeout(){return 19;},clearTimeout(id){if(id===19)cleared=true;}};
  const view=mounted({work:w,user:u,timers,api:(path,options)=>{signal=options.signal;return new Promise(resolve=>{release=resolve;});}});
  const before=view.html();view.panel.dispose();await tick();assert(signal.aborted);assert(cleared);
  release({comments:[comment(w,u,{body:'Late after exit'})],commentsCount:1,nextCursor:null});await tick();assert.equal(view.html(),before);
});

test('a pre-upgrade pending reply retries the legacy receipt, while an edit opts into real target routing',async t=>{
  const saved=environment(t),u=user(),other=user('B'),w=work(),root=comment(w,u),target=comment(w,other,{parentId:root.id});const posted=[];
  saved.set(discussionDraftKey(u,w),JSON.stringify({text:'',reply:{targetId:target.id,text:'Legacy pending',key:'legacy-pending-key',open:true}}));
  const api=async(path,options)=>{if(!options?.method)return {comments:[{...root,replies:[target]}],commentsCount:2,nextCursor:null};posted.push(options);return {comment:comment(w,u,{...options.body}),commentsCount:3};};
  const view=mounted({work:w,user:u,api});await settle();await view.reply.emit('submit');
  assert.equal(posted[0].headers['Idempotency-Key'],'legacy-pending-key');assert.equal(posted[0].body.replyToId,undefined);assert.equal(view.reply.hidden,true);
  await answer(view,target.id);await write(view,'New target-aware reply');await view.reply.emit('submit');
  assert.equal(posted[1].body.replyToId,target.id);assert.notEqual(posted[1].headers['Idempotency-Key'],'legacy-pending-key');
});

test('wrong target acknowledgement or a deleted target retains the reply draft instead of showing success',async t=>{
  environment(t);const u=user(),other=user('B'),w=work(),root=comment(w,u),target=comment(w,other,{parentId:root.id});let attempt=0;
  const api=async(path,options)=>{
    if(!options?.method)return {comments:[{...root,replies:[target]}],commentsCount:2,nextCursor:null};
    if(++attempt===1)return {comment:comment(w,u,{...options.body,replyToId:root.id}),commentsCount:3};
    throw Error('被回复的评论已变化或不可用，请刷新后重试');
  };
  const view=mounted({work:w,user:u,api});await settle();await answer(view,target.id);await write(view,'Keep this');await view.reply.emit('submit');
  assert.equal(view.reply.hidden,false);assert.equal(view.replyInput.value,'Keep this');assert.match(view.replyStatus.textContent,/保存结果/);
  await view.reply.emit('submit');assert.equal(view.replyInput.value,'Keep this');assert.match(view.replyStatus.textContent,/不可用/);
});
