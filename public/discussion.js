import {t,getLocale} from './i18n.js';
import {avatarMarkup,avatarContent} from './avatars.js';
import './creator-module.messages.js';
const drafts=new Map(),discussions=new Map();
export const discussionVersionId=work=>typeof work?.versionId==='string'&&work.versionId?work.versionId:null;
export const discussionDraftKey=(user,work)=>`funtrack.discussion.v2:${encodeURIComponent(user.id)}:${encodeURIComponent(work.id)}:${encodeURIComponent(discussionVersionId(work)||'unknown')}`;
const requestKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(value)?value:crypto.randomUUID();
// One draft per account, work and version: the new comment at the top, and the one reply being written under a comment.
function draftFor(key){
  if(drafts.has(key))return drafts.get(key);
  let value;try{value=JSON.parse(sessionStorage.getItem(key));}catch{}
  const text=typeof value?.text==='string'?value.text.slice(0,1000):'',saved=value?.reply,answered=typeof value?.parentId==='string'&&value.parentId;
  // A draft stored as {text,parentId,…} is a reply that was written in the top composer: it becomes that comment's reply and keeps its request key.
  // An unedited pre-upgrade draft may be retrying a committed legacy request.
  // Keep its old wire shape/key until the reader edits it or selects a new target.
  const reply=typeof saved?.targetId==='string'&&typeof saved.text==='string'?{targetId:saved.targetId,text:saved.text.slice(0,1000),key:requestKey(saved.key),routesTarget:saved.routesTarget===true,open:saved.open===true}
    :answered&&text?{targetId:answered,text,key:requestKey(value.key),routesTarget:false,open:true}:null;
  const draft={text:answered?'':text,key:answered?crypto.randomUUID():requestKey(value?.key),reply};
  drafts.set(key,draft);return draft;
}
function persist(key,draft){try{sessionStorage.setItem(key,JSON.stringify(draft));}catch{}}
function discussionFor(key){
  if(!discussions.has(key))discussions.set(key,{roots:[],rootCache:new Map(),total:0,cursor:null,loaded:false,loading:false,pending:false,status:'',replyStatus:'',error:'',likes:new Set(),retryLikes:new Map(),social:new Map(),replies:new Set(),localRoots:new Map(),view:null});
  return discussions.get(key);
}
const when=value=>{const d=new Date(typeof value==='number'&&value<1e12?value*1000:value);return Number.isNaN(d.valueOf())?'':d.toLocaleDateString(getLocale(),{month:'short',day:'numeric'});};
const heart='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 4.9a5.3 5.3 0 0 0-7.5 0L12 6l-1.1-1.1a5.3 5.3 0 0 0-7.5 7.5L12 21l8.5-8.6a5.3 5.3 0 0 0 0-7.5Z"/></svg>';
const scrollBehavior=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
const repliesFor=root=>[...(root.replies||[]),...(root.localReplies||[])];
// Replies stay in one flat thread. The name is presentation; replyToId routes notifications.
const mention=({root,comment},authorId)=>comment.id===root.id||comment.authorId===authorId?'':'@'+comment.authorName+' ';
// How far a notification's comment is looked for: this many further requests of 50, for threads and again for replies.
const SEEK_PAGES=6,SEEK_SIZE=50;
function appendReplies(root,replies){
  root.replies ||= [];
  const seen=new Set(root.replies.map(reply=>reply.id));
  for(const reply of replies)if(!seen.has(reply.id)){root.replies.push(reply);seen.add(reply.id);}
  // Newly acknowledged replies stay after the server's chronological prefix.
  // A later page moves them into that prefix at their authoritative position.
  root.localReplies=(root.localReplies||[]).filter(reply=>!seen.has(reply.id));
}

export function mountDiscussion(element,{work,user,api,esc,compact,onCount=()=>{},notify=()=>{},beforeRootSubmit=()=>{},focusId='',timers=globalThis}){
  // Capture the page's version once. A later publication cannot relabel a
  // pending submission, a saved-card view, or an idempotent retry.
  const expectedAuthorId=user.id,versionId=discussionVersionId(work),key=discussionDraftKey(user,work),draft=draftFor(key),state=discussionFor(key);
  // The comment a notification points at. It is found in the list and lit in its place until the reader does anything here.
  const focus={id:focusId,rootId:'',thread:null,reply:null,seeking:false,ready:false,queued:false,shown:false};
  // Comments this view has already drawn: only new ones arrive with a fade, so a redraw does not blink the list.
  const drawnIds=new Set(),drawn=['',''];
  let inflight=null,replying=false,held='';
  element.innerHTML=`<div class="discussion-head"><h2>${t('讨论')} <span id="discussion-count"></span></h2></div><form class="comment-composer">${avatarMarkup(user,{className:'comment-avatar'})}<div class="composer-main"><label class="skip-label" for="comment-input">${t('写评论')}</label><textarea id="comment-input" rows="1" maxlength="1000" placeholder="${t(compact?'说说你的玩法…':'说点什么…')}" required>${esc(draft.text)}</textarea></div><button type="submit" class="button primary small composer-send">${t('发布')}</button></form><p class="comment-status" role="status" aria-live="polite"></p><div class="comment-list"><div class="comment-before"></div><form class="reply-box" hidden><div class="composer-main"><label class="skip-label" for="reply-input"></label><textarea id="reply-input" rows="1" maxlength="1000"></textarea></div><div class="reply-actions"><p class="comment-status" role="status" aria-live="polite"></p><button type="button" class="button quiet small" data-reply-cancel>${t('取消')}</button><button type="submit" class="button primary small">${t('发送')}</button></div></form><div class="comment-after"></div></div><button type="button" class="comments-more" hidden>${t('查看更多评论')}</button>`;
  const form=element.querySelector('form'),input=element.querySelector('textarea'),submit=form.querySelector('[type=submit]'),list=element.querySelector('.comment-list'),more=element.querySelector('.comments-more'),status=element.querySelector('.comment-status');
  // The list is drawn in two parts around one reply box that stays in the page, so a redraw never takes the keyboard away from it.
  const before=list.querySelector('.comment-before'),after=list.querySelector('.comment-after'),replyForm=list.querySelector('.reply-box'),replyInput=replyForm.querySelector('textarea'),replyLabel=replyForm.querySelector('label'),replySend=replyForm.querySelector('[type=submit]'),replyCancel=replyForm.querySelector('[data-reply-cancel]'),replyStatus=replyForm.querySelector('.comment-status');
  state.cancelLoad?.();state.loading=false;
  if(compact){
    element.classList.add('talk');
    submit.innerHTML=compact.send;
    input.addEventListener('keydown',event=>{
      if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
      event.preventDefault();
      if(!submit.disabled)form.requestSubmit();
    });
  }
  const view={alive:()=>state.view===view&&element.isConnected,refresh:()=>{render();composer();replyBox();reveal();},notify};state.view=view;
  const alive=view.alive;
  const refresh=()=>{if(state.view?.alive())state.view.refresh();};
  const notice=message=>{if(state.view?.alive())state.view.notify(t(message));};
  const all=()=>state.roots.flatMap(root=>[root,...repliesFor(root)]);
  const find=id=>{for(const root of state.roots){const comment=root.id===id?root:repliesFor(root).find(c=>c.id===id);if(comment)return {root,comment};}return null;};
  const within=selector=>before.querySelector(selector)||after.querySelector(selector);
  // The reply being written, once the comment it answers is in the list.
  const answering=()=>draft.reply?.open&&find(draft.reply.targetId)?draft.reply:null;
  function composer(){
    if(!alive())return;
    if(input.value!==draft.text)input.value=draft.text;
    input.disabled=state.pending;submit.disabled=state.pending||!state.loaded||!input.value.trim();
    const label=t(state.pending&&!replying?'发布中…':'发布');
    if(compact)submit.setAttribute('aria-label',label);
    else submit.textContent=label;
    input.style.height='auto';input.style.height=Math.min(180,input.scrollHeight)+'px';form.classList.toggle('expanded',!!input.value||document.activeElement===input);
  }
  function replyBox(){
    if(!alive())return;
    const reply=answering(),at=reply&&find(reply.targetId);
    replyForm.hidden=!reply;if(!reply)return;
    replyForm.classList.toggle('to-reply',at.comment.id!==at.root.id);
    if(replyInput.value!==reply.text)replyInput.value=reply.text;
    replyLabel.textContent=replyInput.placeholder=t('回复 @{name}',{name:at.comment.authorName});replyInput.maxLength=1000-mention(at,expectedAuthorId).length;
    replyInput.disabled=replyCancel.disabled=state.pending;replySend.disabled=state.pending||!reply.text.trim();replySend.textContent=t(state.pending&&replying?'发送中…':'发送');
    replyStatus.textContent=t(state.replyStatus);
    replyInput.style.height='auto';replyInput.style.height=Math.min(180,replyInput.scrollHeight)+'px';
  }
  // Keeps the open reply box below the site header and above the on-screen keyboard.
  function showReply(){
    if(!alive()||replyForm.hidden)return;
    const visible=window.visualViewport,box=replyForm.getBoundingClientRect(),bar=document.querySelector('.site-header')?.getBoundingClientRect().bottom||0;
    const top=Math.max(bar,visible?.offsetTop||0)+12,bottom=(visible?visible.offsetTop+visible.height:window.innerHeight)-12;
    const by=box.bottom>bottom?Math.min(box.bottom-bottom,box.top-top):box.top<top?box.top-top:0;
    if(Math.abs(by)>1)window.scrollBy({top:by,behavior:scrollBehavior()});
  }
  const keyboardMoved=()=>{if(document.activeElement===replyInput)showReply();};
  function closeReply(){
    const reply=draft.reply;if(!alive()||!reply||state.pending)return;
    // Text set aside this way comes back when the same comment is answered again.
    if(reply.text.trim())reply.open=false;else draft.reply=null;
    state.replyStatus='';persist(key,draft);refresh();
    within('[data-focus-key="reply-'+CSS.escape(reply.targetId)+'"]')?.focus({preventScroll:true});
  }
  function syncSocial(c,requestedAt){
    if(state.likes.has(c.id)||(state.social.get(c.id)?.confirmedAt||0)>requestedAt)return;
    state.social.set(c.id,{liked:c.likedByMe===true,count:Number(c.likesCount)||0,confirmedAt:requestedAt});
  }
  function item(c,root=null){
    const pending=state.likes.has(c.id),retry=state.retryLikes.has(c.id),social=state.social.get(c.id),liked=social?social.liked:c.likedByMe,count=social?social.count:c.likesCount,lit=c.id===focus.id;
    return `<article class="comment${root?' comment-reply':''}${root&&!drawnIds.has(c.id)?' arriving':''}${lit?' comment-highlight':''}" id="comment-${esc(c.id)}" data-comment="${esc(c.id)}"${lit?` tabindex="-1" data-focus-key="comment-${esc(c.id)}"`:''}><a class="comment-avatar" href="#/author/${encodeURIComponent(c.authorId)}" aria-label="${esc(c.authorName)}">${avatarContent({name:c.authorName,avatarUrl:c.authorAvatarUrl})}</a><div class="comment-main"><div class="comment-byline"><a href="#/author/${encodeURIComponent(c.authorId)}">${esc(c.authorName)}</a>${c.isCreator?`<span class="author-badge">${t('作者')}</span>`:''}</div><p class="comment-body">${esc(c.body)}</p><div class="comment-meta"><time>${when(c.createdAt)}</time><button type="button" data-reply="${esc(c.id)}" data-focus-key="reply-${esc(c.id)}" ${state.pending?'disabled':''}>${t('回复')}</button></div></div><button type="button" class="comment-like ${liked?'liked':''}" data-comment-like="${esc(c.id)}" data-focus-key="like-${esc(c.id)}" aria-label="${esc(t(retry?'重试点赞 {name} 的评论':liked?'取消点赞 {name} 的评论':'点赞 {name} 的评论',{name:c.authorName}))}" aria-pressed="${!!liked}" ${pending?'disabled':''}>${heart}<span>${retry?t('重试'):count||''}</span></button></article>`;
  }
  // One thread; `target` is the comment whose reply box is open, and splits the thread in two around that box.
  function thread(root,target=''){
    const replies=repliesFor(root),arriving=drawnIds.has(root.id)?'':' arriving';
    const block=items=>items.length?`<div class="comment-replies">${items.map(reply=>item(reply,root)).join('')}</div>`:'';
    const expand=root.repliesNextCursor?`<button type="button" class="replies-more" data-more-replies="${esc(root.id)}" data-focus-key="more-${esc(root.id)}" ${state.replies.has(root.id)?'disabled':''}>${t(state.replies.has(root.id)?'加载中…':'展开更多回复')}${root.replyCount?' · '+root.replyCount:''}</button>`:'';
    if(!target)return [`<div class="comment-thread${arriving}">${item(root)}${block(replies)}${expand}</div>`,''];
    const at=target===root.id?0:replies.findIndex(reply=>reply.id===target)+1;
    return [`<div class="comment-thread comment-thread-open${arriving}">${item(root)}${block(replies.slice(0,at))}</div>`,`<div class="comment-thread comment-thread-rest">${block(replies.slice(at))}${expand}</div>`];
  }
  function draw(head,tail){
    // A control that had focus keeps it when its part of the list is redrawn, if need be once it is enabled again.
    // Focus the reader has moved elsewhere is never taken back.
    const active=document.activeElement,drawnPart=node=>before.contains(node)||after.contains(node);
    if(drawnPart(active))held=active.dataset?.focusKey||'';else if(active&&active!==document.body)held='';
    if(drawn[0]!==head){drawn[0]=head;before.innerHTML=head;}
    if(drawn[1]!==tail){drawn[1]=tail;after.innerHTML=tail;}
    if(held&&!drawnPart(document.activeElement))within('[data-focus-key="'+CSS.escape(held)+'"]')?.focus({preventScroll:true});
  }
  function render(){
    if(!alive())return;
    element.querySelector('#discussion-count').textContent=state.loaded?state.total:'';status.textContent=t(state.status);
    if(state.loaded)onCount(state.total);
    if(!state.loaded){draw(state.error?`<button type="button" class="comments-retry">${t('重新加载评论')}</button>`:`<div class="comment-loading" role="status">${t('加载讨论…')}</div>`,'');more.hidden=true;return;}
    const reply=answering(),open=reply?state.roots.indexOf(find(reply.targetId).root):-1;let head='',tail='';
    state.roots.forEach((root,index)=>{const [first,rest]=thread(root,index===open?reply.targetId:'');if(open<0||index<=open)head+=first;else tail+=first;tail+=rest;});
    draw(state.roots.length?head:compact?`<div class="noTalk">${compact.empty}${t('还没有留言，来聊聊吧')}</div>`:`<p class="discussion-empty">${t(work.category==='game'?'还没有留言，来聊聊吧':'还没有评论，来聊聊这件作品。')}</p>`,tail);
    for(const c of all())drawnIds.add(c.id);
    more.hidden=!state.cursor;more.disabled=state.loading;more.textContent=t(state.loading?'加载中…':'查看更多评论');
  }
  const litComment=()=>focus.id?within('[id="comment-'+CSS.escape(focus.id)+'"]'):null;
  // Scrolls to the lit comment once: only after this view's own first read (a list kept from an earlier visit is not
  // where it will stay), and a frame later, after the page's scroll for the new route.
  function reveal(){
    if(!alive()||!focus.ready||focus.shown||focus.queued||!litComment())return;
    focus.queued=true;
    requestAnimationFrame(()=>{
      focus.queued=false;const found=alive()&&!focus.shown&&litComment();if(!found)return;
      focus.shown=true;found.scrollIntoView({block:'center',behavior:scrollBehavior()});found.focus({preventScroll:true});
    });
  }
  // The highlight ends at the first click or tap, key press or typing anywhere on the page, not only in the discussion.
  // A scroll does not end it: the reader has to be able to look at the comment they came for.
  const ending=['click','keydown','input'];
  const unwatch=()=>{for(const type of ending)document.removeEventListener(type,unlight,true);};
  function unlight(){
    litComment()?.classList.remove('comment-highlight');focus.id='';unwatch();
  }
  function mergeRoot(incoming,requestedAt){
    syncSocial(incoming,requestedAt);(incoming.replies||[]).forEach(reply=>syncSocial(reply,requestedAt));
    const existing=state.rootCache.get(incoming.id);
    if(!existing){const root={...incoming,replies:[...(incoming.replies||[])],localReplies:[]};state.rootCache.set(root.id,root);return root;}
    const replies=existing.replies,localReplies=existing.localReplies,replyCount=existing.replyCount,cursor=existing.repliesNextCursor;
    Object.assign(existing,incoming,{replies,localReplies,replyCount:Math.max(replyCount||0,incoming.replyCount||0)});
    appendReplies(existing,incoming.replies||[]);
    if(state.replies.has(existing.id)||cursor)existing.repliesNextCursor=cursor;
    return existing;
  }
  // One list request at a time; a second caller waits for the one in flight.
  function load(append=false,size=0){
    if(state.loading)return inflight;
    if(append&&!state.cursor)return null;
    return inflight=read(append,size);
  }
  async function read(append,size){
    const requestedAt=performance.now(),cursor=state.cursor,controller=new AbortController(),request={};let timer,rejectWait;
    state.listRequest=request;
    const cancel=()=>{controller.abort();rejectWait?.(new Error('Discussion view replaced'));};state.cancelLoad=cancel;
    if(state.status===state.error)state.status='';state.loading=true;state.error='';refresh();
    try{
      const timeout=new Promise((_,reject)=>{rejectWait=reject;timer=timers.setTimeout(()=>{controller.abort();reject(new Error(t('评论加载超时，请重试。')));},12000);});
      const result=await Promise.race([api('/api/works/'+encodeURIComponent(work.id)+'/comments'+(append?'?cursor='+encodeURIComponent(cursor)+(size?'&limit='+size:''):''),{signal:controller.signal}),timeout]);
      if(!alive()||state.listRequest!==request)return;
      const incoming=result.comments.map(root=>mergeRoot(root,requestedAt)),ids=new Set(incoming.map(root=>root.id));
      if(append){const existing=new Set(state.roots.map(root=>root.id));state.roots.push(...incoming.filter(root=>!existing.has(root.id)));}
      else{
        // A POST may finish after this GET started. Keep that new root ahead of
        // the older response; otherwise use the server's newest-first order.
        const pending=state.roots.filter(root=>!ids.has(root.id)&&(state.localRoots.get(root.id)||0)>requestedAt);
        state.roots=[...pending,...incoming];
      }
      ids.forEach(id=>state.localRoots.delete(id));
      state.total=Math.max(state.total,result.commentsCount);state.cursor=result.nextCursor;state.loaded=true;state.error='';
    }catch(error){if(alive()&&state.listRequest===request){state.error=error.message;state.status=error.message;}}
    finally{timers.clearTimeout(timer);if(state.listRequest===request){state.loading=false;state.cancelLoad=null;refresh();}}
  }
  async function moreReplies(root,size=0){
    if(!root.repliesNextCursor||state.replies.has(root.id))return false;
    const requestedAt=performance.now(),cursor=root.repliesNextCursor;state.replies.add(root.id);refresh();
    try{
      const result=await api('/api/comments/'+encodeURIComponent(root.id)+'/replies?cursor='+encodeURIComponent(cursor)+(size?'&limit='+size:''));
      result.replies.forEach(c=>syncSocial(c,requestedAt));appendReplies(root,result.replies);
      root.replyCount=Math.max(root.replyCount||0,result.replyCount);root.repliesNextCursor=result.nextCursor;return true;
    }catch(error){notice(error.message);return false;}
    finally{state.replies.delete(root.id);refresh();}
  }
  // Brings a notification's comment into the list where it belongs: further pages of threads until its thread is
  // listed, then further replies of that thread until the reply is. Anything the reader does here calls it off.
  async function locate(){
    const id=focus.id,wanted=()=>alive()&&focus.id===id&&!state.error;
    if(!id||focus.seeking||!state.loaded||find(id))return;
    focus.seeking=true;
    try{
      if(!focus.rootId){
        const controller=new AbortController();let timer,result;
        try{result=await Promise.race([api('/api/comments/'+encodeURIComponent(id)+'/context',{signal:controller.signal}),new Promise((_,reject)=>{timer=timers.setTimeout(()=>{controller.abort();reject(new Error('Comment lookup timed out'));},12000);})]);}
        finally{timers.clearTimeout(timer);}
        const root=result.thread,replies=root?.replies;
        if(result.workId!==work.id||result.targetId!==id||!root||root.workId!==work.id||root.parentId!==null||!Array.isArray(replies)||replies.length>1||replies.some(c=>c.workId!==work.id||c.parentId!==root.id)||!(root.id===id||replies.some(c=>c.id===id)))throw new Error('Comment lookup mismatch');
        focus.rootId=root.id;focus.thread={...root,replies:[],repliesNextCursor:null};focus.reply=replies[0]||null;
      }
      const listed=()=>state.roots.find(root=>root.id===focus.rootId);
      for(let page=0;wanted()&&!listed()&&state.cursor&&page<SEEK_PAGES;page++)await load(true,SEEK_SIZE);
      if(!wanted())return;
      // Deeper than this view looks: its thread is shown first instead of not at all.
      if(!listed())state.roots.unshift(mergeRoot(focus.thread,performance.now()));
      const root=listed();
      for(let page=0;wanted()&&!find(id)&&root.repliesNextCursor&&page<SEEK_PAGES;page++)if(!await moreReplies(root,SEEK_SIZE))break;
      if(wanted()&&!find(id)&&focus.reply)(root.localReplies ||= []).push(focus.reply);
    }catch(error){if(alive()&&focus.id===id){focus.id='';unwatch();notice(error.status===404?'这条评论不存在。':'暂时无法定位这条评论。');}}
    finally{focus.seeking=false;refresh();}
  }
  const arrive=()=>{focus.ready=true;reveal();return locate();};
  // The stored comment has to be exactly what was sent; anything else is not shown as saved.
  async function post(body,parentId,requestId,replyToId=null){
    const result=await api('/api/works/'+encodeURIComponent(work.id)+'/comments',{method:'POST',headers:{'Idempotency-Key':requestId},body:{body,parentId,...replyToId?{replyToId}:{},versionId,expectedAuthorId}}),c=result.comment;
    if(!c||typeof c.id!=='string'||c.workId!==work.id||c.authorId!==expectedAuthorId||c.parentId!==parentId||(c.replyToId??null)!==replyToId||c.body!==body||c.versionId!==versionId||!Number.isInteger(result.commentsCount)||result.commentsCount<0)throw new Error('暂时没有收到评论保存结果，请重试。');
    syncSocial(c,performance.now());state.total=Math.max(state.total,result.commentsCount);return c;
  }
  form.addEventListener('input',()=>{if(!alive()||state.pending)return;draft.text=input.value;draft.key=crypto.randomUUID();persist(key,draft);state.status='';composer();status.textContent='';});
  input.addEventListener('focus',composer);input.addEventListener('blur',composer);
  // The composer at the top only starts a new comment.
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!alive()||state.pending||!state.loaded||!input.value.trim())return;
    const body=input.value.trim(),submittedKey=draft.key;state.pending=true;replying=false;state.status='';persist(key,draft);refresh();
    try{
      await beforeRootSubmit();if(!alive())return;
      const c=await post(body,null,submittedKey);
      if(!state.roots.some(root=>root.id===c.id)){const root={...c,replies:[],localReplies:[],repliesNextCursor:null};state.roots.unshift(root);state.rootCache.set(c.id,root);state.localRoots.set(c.id,performance.now());}
      if(draft.key===submittedKey){draft.text='';draft.key=crypto.randomUUID();persist(key,draft);}
      state.status='评论已发布';
    }catch(error){state.status=error.message;}
    finally{state.pending=false;refresh();}
  });
  replyForm.addEventListener('input',()=>{const reply=draft.reply;if(!alive()||state.pending||!reply)return;reply.text=replyInput.value;reply.key=crypto.randomUUID();reply.routesTarget=true;persist(key,draft);state.replyStatus='';replyBox();showReply();});
  // Escape that only dismisses an input method's candidates does not close the box (Safari reports that key as 229).
  replyForm.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();closeReply();}});
  replyForm.addEventListener('submit',async event=>{
    event.preventDefault();const reply=answering(),at=reply&&find(reply.targetId);
    if(!alive()||state.pending||!at||!reply.text.trim())return;
    const body=mention(at,expectedAuthorId)+reply.text.trim(),submittedKey=reply.key;state.pending=true;replying=true;state.replyStatus='';persist(key,draft);refresh();
    try{
      const c=await post(body,at.root.id,submittedKey,reply.routesTarget?at.comment.id:null);
      if(!repliesFor(at.root).some(other=>other.id===c.id)){(at.root.localReplies ||= []).push(c);at.root.replyCount=(at.root.replyCount||0)+1;}
      if(draft.reply?.key===submittedKey){draft.reply=null;persist(key,draft);}
      state.status='评论已发布';
    }catch(error){state.replyStatus=error.message;}
    finally{
      state.pending=false;replying=false;refresh();
      // Sent: back to the comment that was answered. Not sent: back into the box, with the text still there.
      // Focus the reader has meanwhile put somewhere else stays there.
      const active=document.activeElement,free=!active||active===document.body||replyForm.contains(active);
      if(alive()&&free)(answering()?replyInput:within('[data-focus-key="reply-'+CSS.escape(at.comment.id)+'"]'))?.focus({preventScroll:true});
    }
  });
  function acceptLike(id,result){
    if(result.commentId!==id||typeof result.liked!=='boolean'||!Number.isInteger(result.likesCount)||result.likesCount<0)throw new Error('暂时没有收到点赞结果。');
    state.social.set(id,{liked:result.liked,count:result.likesCount,confirmedAt:performance.now()});
  }
  async function handleCommentClick(event){
    if(!alive())return;
    const reply=event.target.closest('[data-reply]'),like=event.target.closest('[data-comment-like]'),expand=event.target.closest('[data-more-replies]');
    if(event.target.closest('.comments-retry')){load()?.then(arrive);return;}
    if(event.target.closest('[data-reply-cancel]')){closeReply();return;}
    if(reply){
      if(state.pending)return;const at=find(reply.dataset.reply),current=draft.reply;if(!at)return;
      // An open box moves to the new comment with its text; text set aside is picked up again only under its own comment.
      if(current?.targetId===at.comment.id)current.open=true;
      else draft.reply={targetId:at.comment.id,text:current?.open?current.text:'',key:crypto.randomUUID(),routesTarget:true,open:true};
      state.replyStatus='';persist(key,draft);refresh();replyInput.focus({preventScroll:true});showReply();return;
    }
    if(expand){const root=state.roots.find(c=>c.id===expand.dataset.moreReplies);if(root)await moreReplies(root);return;}
    if(like){
      const c=all().find(c=>c.id===like.dataset.commentLike);if(!c||state.likes.has(c.id))return;
      const desired=state.retryLikes.has(c.id)?state.retryLikes.get(c.id):!(state.social.get(c.id)?.liked??c.likedByMe);
      state.likes.add(c.id);refresh();
      try{const result=await api('/api/comments/'+encodeURIComponent(c.id)+'/like',{method:'POST',body:{liked:desired}});acceptLike(c.id,result);state.retryLikes.delete(c.id);}
      catch(error){
        let confirmed=false;
        try{const actual=await api('/api/comments/'+encodeURIComponent(c.id)+'/like');acceptLike(c.id,actual);confirmed=actual.liked===desired;}catch{}
        if(confirmed)state.retryLikes.delete(c.id);else{state.retryLikes.set(c.id,desired);notice('点赞暂未确认，点击爱心重试。');}
      }finally{state.likes.delete(c.id);refresh();}
    }
  }
  // Listened for on the way down, so the highlight is gone before the control that was used acts.
  if(focus.id)for(const type of ending)document.addEventListener(type,unlight,true);
  list.addEventListener('click',handleCommentClick);
  more.addEventListener('click',()=>load(true));
  window.visualViewport?.addEventListener('resize',keyboardMoved);
  refresh();load()?.then(arrive);
  return {dispose(){window.visualViewport?.removeEventListener('resize',keyboardMoved);unwatch();if(state.view!==view)return;state.view=null;state.cancelLoad?.();state.loading=false;}};
}
