import {t,getLocale} from './i18n.js';
import {avatarMarkup} from './avatars.js';
import {createNotificationState} from './notification-state.js';
import './notifications.messages.js';

const bell='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"/></svg>';
const filterNames={all:'全部',comment:'评论',like:'点赞',follow:'关注'};
// The bell's small window has the three kinds only; 全部 belongs to the full page.
const kinds=['comment','like','follow'];
const kindLabel=key=>getLocale()==='en'?({all:'All',comment:'Comments',like:'Likes',follow:'Follows'})[key]:t(filterNames[key]);
// A kind with something new is lit: full ink and a dot. The kind on screen carries no dot, because its new
// rows are what is listed under it.
const lit=(state,key)=>key!=='all'&&state.filter!==key&&Boolean(state.unread?.[key]);
const dot='<span class="notification-tab-dot" aria-hidden="true"></span>';
export function notificationKindTabs(state,{disabled=false}={}){
  return kinds.map(key=>{
    const on=lit(state,key),label=kindLabel(key);
    return `<button type="button" data-notification-filter="${key}" data-focus-key="filter-${key}" aria-pressed="${state.filter===key}"${on?` class="is-lit" aria-label="${t('{kind}，有新消息',{kind:label})}"`:''}${disabled?' disabled':''}><span class="notification-tab-name">${label}${on?dot:''}</span></button>`;
  }).join('');
}
export function notificationReturnPath(state,from='/notifications'){
  if(!state)return from;
  const params=new URLSearchParams();
  if(state.filter!=='all')params.set('filter',state.filter);
  if(state.work)params.set('work',state.work);
  const origin=new URLSearchParams(from.split('?')[1]).get('from');
  if(origin==='works'||origin==='archive')params.set('from',origin);
  return '/notifications'+(params.size?'?'+params:'');
}
export function notificationHref(item,from='/notifications'){
  if(!item.available)return '';
  if(item.kind==='follow')return item.actor.available?'#/author/'+encodeURIComponent(item.actor.id):'';
  return '#/work/'+encodeURIComponent(item.workId)+'?'+new URLSearchParams({from,...item.commentId?{comment:item.commentId}:{}});
}
export function notificationTitle(item){
  let name=item.actor.name||t('一位用户');
  if(item.actorCount>1){
    // Chinese count includes the named person; English “others” does not.
    name=t('{name}等 {count} 人',{name,count:getLocale()==='en'?item.actorCount-1:item.actorCount});
  }
  const label=item.kind==='work_like'?'{name}赞了你的作品':item.kind==='comment_like'?'{name}赞了你的评论':item.kind==='reply'?'{name}回复了你的评论':item.kind==='follow'?'{name}关注了你':item.isReply?'{name}参与了你作品下的讨论':'{name}评论了你的作品';
  return t(label,{name});
}

// How long ago, the short way: 刚刚, minutes, hours, days, and after a week the date. A clock that runs ahead of
// the server's reads as 刚刚 rather than as the future.
export function notificationAgo(value,now=Date.now()){
  const then=new Date(value).getTime(),seconds=Math.floor((now-then)/1000);
  if(!Number.isFinite(seconds))return '';
  if(seconds<60)return t('刚刚');
  const relative=new Intl.RelativeTimeFormat(getLocale(),{numeric:'always',style:'narrow'});
  if(seconds<3600)return relative.format(-Math.floor(seconds/60),'minute');
  if(seconds<86400)return relative.format(-Math.floor(seconds/3600),'hour');
  if(seconds<7*86400)return relative.format(-Math.floor(seconds/86400),'day');
  return new Intl.DateTimeFormat(getLocale(),{month:'short',day:'numeric'}).format(new Date(then));
}

export function createNotificationCenter({header,api,esc,notify,onSessionChanged}){
  let model=null,owner=null,opened=false,page=null,workName='',from='/notifications',expanded=new Set();
  const date=value=>new Intl.DateTimeFormat(getLocale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  const profileLink=(actor,content,className='')=>actor.available?`<a class="${className}" href="#/author/${encodeURIComponent(actor.id)}" aria-label="${esc(actor.name||t('一位用户'))}">${content}</a>`:`<span class="${className}">${content}</span>`;
  const actorAvatar=actor=>profileLink(actor,actor.name||actor.avatarUrl
    ? avatarMarkup(actor,{className:'notification-avatar'})
    : '<span class="profile-avatar notification-avatar" aria-hidden="true"><svg width="58%" height="58%" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 7 0 0 1 16 0"/></svg></span>',
    'notification-person');
  const returnPath=()=>notificationReturnPath(model?.state,from);
  const titleMarkup=item=>{
    const title=notificationTitle(item),name=item.actor.name;
    if(!name||!title.startsWith(name))return esc(title);
    return `<span class="notification-actor">${esc(name)}</span>${esc(title.slice(name.length))}`;
  };
  function rows(state){return state.items.map(item=>{
    const href=notificationHref(item,returnPath()),isLike=['work_like','comment_like'].includes(item.kind),members=state.members.get(item.id),showMembers=expanded.has(item.id);
    const content=`<span class="notification-title">${titleMarkup(item)}</span>${item.unread?`<span class="notification-unread" aria-label="${t('未读')}"></span>`:''}${item.available?`${item.body?`<span class="notification-body">${esc(item.body)}</span>`:''}<span class="notification-context">${esc(item.workName||'')}${item.archived?' · '+t('已归档'):''}${item.commentId?' · '+(item.version?`<span class="${/^\d/.test(item.version)?'notification-version':''}">${esc(item.version)}</span>`:t('版本未知')):''}</span>`:`<span class="notification-body">${t(item.kind==='follow'?'这位用户已不可用':'这条内容已不可用')}</span>`}<time datetime="${esc(item.createdAt)}">${esc(date(item.createdAt))}</time>`;
    return `<article class="notification-row ${item.unread?'is-unread':''}">${actorAvatar(item.actor)}<div class="notification-main">${href?`<a class="notification-open" href="${esc(href)}" data-notification-open="${item.id}" data-focus-key="item-${item.id}">${content}</a>`:`<button type="button" class="notification-open" data-notification-open="${item.id}" data-focus-key="item-${item.id}">${content}</button>`}${isLike&&item.actorCount>1?`<button type="button" class="notification-members-toggle" data-notification-members="${item.id}" data-focus-key="members-${item.id}" aria-expanded="${showMembers}">${esc(t(showMembers?'收起点赞者':'查看点赞者（{count}）',{count:item.actorCount}))}</button>`:''}${showMembers?`<div class="notification-members">${(members?.actors||[]).map(actor=>profileLink(actor,avatarMarkup({name:actor.name||t('一位用户'),avatarUrl:actor.avatarUrl},{className:'notification-member-avatar'})+esc(actor.name||t('一位用户')))).join('')}${members?.loading?`<p role="status">${t('正在加载…')}</p>`:''}${members?.error?`<p role="alert">${esc(t(members.error))}</p>`:''}${members?.nextCursor||members?.error?`<button type="button" data-members-more="${item.id}" data-focus-key="more-members-${item.id}" ${members.loading?'disabled':''}>${t(members.error?'重试':'更多点赞者')}</button>`:''}</div>`:''}</div></article>`;
  }).join('');}
  const failure=state=>state.error?`<div class="notification-error" role="alert"><p>${esc(t(state.error))}</p><button type="button" data-notification-refresh data-focus-key="retry" ${state.loading||state.pending?'disabled':''}>${t('重试')}</button></div>`:'';
  const further=state=>state.nextCursor?`<button type="button" class="notification-more" data-notification-more data-focus-key="more" ${state.loading||state.pending?'disabled':''}>${t(state.loading?'正在加载…':'查看更多')}</button>`:'';
  function fill(target,markup){
    const focus=target.contains(document.activeElement)?document.activeElement.dataset.focusKey:null;
    target.innerHTML=markup;
    if(focus)target.querySelector(`[data-focus-key="${CSS.escape(focus)}"]`)?.focus({preventScroll:true});
  }
  // A row in the bell's window is compact: the title with how long ago beside it, a line or two of what was said,
  // and the work's name. No unread dot (everything listed is new), no version, no list of who liked: those are on
  // the full page.
  function windowRows(state){return state.items.map(item=>{
    const href=notificationHref(item,returnPath());
    const content=`<span class="notification-line"><span class="notification-title">${titleMarkup(item)}</span><time datetime="${esc(item.createdAt)}">${esc(notificationAgo(item.createdAt))}</time></span>${item.available?`${item.body?`<span class="notification-body">${esc(item.body)}</span>`:''}${item.workName?`<span class="notification-context">${esc(item.workName)}${item.archived?' · '+t('已归档'):''}</span>`:''}`:`<span class="notification-body">${t(item.kind==='follow'?'这位用户已不可用':'这条内容已不可用')}</span>`}`;
    return `<article class="notification-row">${actorAvatar(item.actor)}<div class="notification-main">${href?`<a class="notification-open" href="${esc(href)}" data-notification-open="${item.id}" data-focus-key="item-${item.id}">${content}</a>`:`<button type="button" class="notification-open" data-notification-open="${item.id}" data-focus-key="item-${item.id}">${content}</button>`}</div></article>`;
  }).join('');}
  // The bell's small window: the three kinds, what is new under the one on screen, and the way to everything.
  // It has no heading, no mark-all, no refresh and no close of its own: what it lists is marked read by being listed.
  let resizing,resizeKey;
  function stopResize(){
    resizing?.cancel();
    resizing=null;
  }
  function windowPane(target){
    if(!model||!target)return;const state=model.state,settled=state.loaded&&!state.loading;
    // Keep the previous height while the next kind loads. 'seen' can trigger
    // another draw during the resize, so don't restart an unchanged transition.
    const motion=target.animate&&getComputedStyle(target).getPropertyValue('--notification-motion').trim()==='on';
    const previous=motion&&target.childElementCount?target.offsetHeight:0;
    const none={comment:'没有新的评论',like:'没有新的点赞',follow:'没有新的关注'}[state.filter];
    fill(target,`<nav class="notification-tabs" aria-label="${t('互动类型')}">${notificationKindTabs(state,{disabled:state.pending})}</nav><div class="notification-records" aria-busy="${state.loading}">${windowRows(state)}${!state.items.length&&!state.error&&settled&&none?`<p class="notification-none" role="status">${t(none)}</p>`:''}</div>${failure(state)}${further(state)}<footer class="notification-footer"><a href="#/notifications">${t('查看全部互动')}</a></footer>`);
    if(!previous){stopResize();return;}
    const records=target.querySelector('.notification-records');
    if(state.loading&&!state.items.length){
      stopResize();
      const chrome=target.offsetHeight-records.offsetHeight;
      records.style.minHeight=Math.max(0,previous-chrome)+'px';
      return;
    }
    const key=[state.filter,state.items.length,state.error,state.nextCursor].join(':');
    if(resizing?.playState==='running'&&resizeKey===key)return;
    stopResize();
    const next=target.offsetHeight;
    if(Math.abs(previous-next)>1){
      resizing=target.animate([{height:previous+'px'},{height:next+'px'}],{duration:230,easing:'cubic-bezier(.2,.72,.25,1)'});
      resizeKey=key;
    }
  }
  // The full page (查看全部互动): everything, read or not, with 全部 beside the three kinds.
  function pane(target){
    if(!model||!target)return;const state=model.state,status=!state.work&&state.summaryKnown&&!state.hasUnread?t('没有未读互动'):'';
    const allPath=notificationReturnPath({filter:'all',work:''},from);
    const title=workName||state.items.find(item=>item.workName)?.workName;
    const scope=state.work?`<div class="notification-scope"><strong>${title?esc(title):t('当前作品')}</strong><a href="#${allPath}">${t('查看全部作品的互动')}</a></div>`:'';
    fill(target,`<header class="notification-panel-heading"><h1 tabindex="-1" data-focus-key="heading">${t('互动消息')}</h1>${state.work?'':`<button type="button" class="notification-mark" data-notification-mark data-focus-key="mark" ${!state.loaded||state.pending||!state.hasUnread?'disabled':''}>${t('全部已读')}</button>`}</header>${scope}<nav class="notification-filters" aria-label="${t('互动类型')}">${Object.keys(filterNames).map(key=>`<button type="button" data-notification-filter="${key}" data-focus-key="filter-${key}" aria-pressed="${state.filter===key}" ${state.pending?'disabled':''}><span class="notification-tab-name">${kindLabel(key)}${lit(state,key)?dot:''}</span></button>`).join('')}<button type="button" class="notification-refresh" data-notification-refresh data-focus-key="refresh" aria-label="${t('刷新互动')}" ${state.loading||state.pending?'disabled':''}>${t('刷新')}</button></nav><div class="notification-records" aria-busy="${state.loading}">${rows(state)}${!state.items.length&&!state.error?state.loading?`<p class="notification-empty" role="status">${t('正在加载…')}</p>`:`<div class="notification-empty">${bell}<h3>${t(state.filter==='all'?(state.work?'这件作品还没有互动':'还没有收到互动'):'这个分类暂时没有互动')}</h3>${state.work?'':`<p>${t('有人点赞、评论或关注你时，会出现在这里。')}</p>`}</div>`:''}</div>${failure(state)}${further(state)}${status?`<footer class="notification-footer"><span class="notification-status" role="status">${status}</span></footer>`:''}`);
  }
  function draw(){
    if(!model||!owner)return;
    const state=model.state,button=header.querySelector('.notification-bell');
    button.setAttribute('aria-label',t(state.summaryError?'互动消息，暂时无法检查更新':state.hasUnread?'互动消息，有未读':'互动消息，没有未读'));
    button.setAttribute('aria-expanded',String(opened));
    header.querySelector('.notification-dot').hidden=!state.hasUnread;
    const popover=header.querySelector('.notification-popover');popover.setAttribute('aria-label',t('互动消息'));popover.hidden=!opened;
    if(opened)windowPane(popover);if(page?.isConnected)pane(page);
  }
  function close(returnFocus=false){stopResize();opened=false;draw();if(returnFocus)header.querySelector('.notification-bell')?.focus();}
  async function click(event){
    if(!model||!owner)return;
    const button=event.target.closest('a,button');if(!button)return;
    if(button.matches('.notification-bell')){
      // The full page already lists everything; while it is open the bell has nothing more to show.
      if(page){close();location.hash='/notifications';return;}
      if(opened){close();return;}
      // Open on the first kind that has something new; 评论 when nothing is.
      const current=model,first=kinds.find(key=>current.state.unread[key])||'comment';
      const pressed=()=>event.detail===0&&header.querySelector('.notification-popover [aria-pressed="true"]')?.focus({preventScroll:true});
      opened=true;expanded.clear();draw();
      const loading=current.load({filter:first,work:'',unreadOnly:true,fresh:true});pressed();await loading;
      if(current!==model||!opened)return;
      // The list came with a newer summary than the one the kind was picked from: if this kind has nothing new
      // after all and another has, show that one.
      const next=current.state.loaded&&!current.state.items.length&&!current.state.error?kinds.find(key=>key!==first&&current.state.unread[key]):null;
      if(next){await current.load({filter:next});if(current!==model||!opened)return;pressed();}
      await current.seen();return;
    }
    // In the window, what a kind lists is marked read by being listed; the full page marks only what is asked.
    const shown=async current=>{if(current===model&&opened&&!page)await current.seen();};
    if(button.dataset.notificationFilter){expanded.clear();const current=model;await current.load({filter:button.dataset.notificationFilter});await shown(current);return;}
    if(button.hasAttribute('data-notification-refresh')){expanded.clear();const current=model;await current.load();await shown(current);return;}
    if(button.hasAttribute('data-notification-more')){const current=model;await current.load({more:true});await shown(current);return;}
    if(button.hasAttribute('data-notification-mark')){await model.mark();return;}
    if(button.dataset.notificationMembers){const id=Number(button.dataset.notificationMembers);if(expanded.has(id)){expanded.delete(id);draw();}else{expanded.add(id);await model.loadMembers(id);}return;}
    if(button.dataset.membersMore){const id=Number(button.dataset.membersMore);await model.loadMembers(id,Boolean(model.state.members.get(id)?.nextCursor));return;}
    if(button.dataset.notificationOpen){
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button>0)return;
      event.preventDefault();const current=model,id=Number(button.dataset.notificationOpen),item=current.state.items.find(item=>item.id===id),href=item&&notificationHref(item,returnPath());
      if(!item)return;
      if(await current.mark(id)){if(current!==model)return;if(href){close();location.hash=href.slice(1);}else notify(t(item.kind==='follow'?'这位用户已不可用':'这条内容已不可用'));}
    }
  }
  header.addEventListener('click',click);
  header.addEventListener('keydown',event=>{
    if(!opened||event.altKey||event.ctrlKey||event.metaKey)return;
    const tab=event.target.closest('[data-notification-filter]');
    if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const tabs=[...header.querySelectorAll('[data-notification-filter]')];
    const step=event.key==='ArrowLeft'?-1:1;
    const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:(tabs.indexOf(tab)+step+tabs.length)%tabs.length;
    event.preventDefault();
    tabs[index].focus({preventScroll:true});
    if(tabs[index]!==tab)tabs[index].click();
  });
  const outside=event=>{if(opened&&!header.contains(event.target))close();};
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  document.addEventListener('keydown',event=>{if(opened&&event.key==='Escape'){event.preventDefault();close(true);}});
  window.addEventListener('focus',()=>model?.refreshSummary());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)model?.refreshSummary();});
  return {
    setUser(user){
      if(user?.id===owner){draw();model?.refreshSummary();return;}
      stopResize();model?.dispose();model=null;owner=user?.id||null;opened=false;expanded.clear();header.innerHTML='';header.hidden=!owner;
      if(!owner)return;
      header.innerHTML=`<button type="button" class="notification-bell" aria-label="${t('互动消息')}" aria-expanded="false" aria-controls="notification-popover">${bell}<span class="notification-dot" hidden aria-hidden="true"></span></button><section class="notification-popover" id="notification-popover" aria-label="${t('互动消息')}" hidden></section>`;
      model=createNotificationState({api,owner,onChange:draw,onSessionChanged:()=>{model?.dispose();model=null;owner=null;opened=false;header.innerHTML='';header.hidden=true;if(page?.isConnected)page.innerHTML=`<p role="alert">${t('登录账号已变化，请刷新页面后重试。')}</p>`;onSessionChanged?.();}});
      model.refreshSummary(true);
    },
    mountPage(element,{filter='all',work='',returnTo='/notifications'}={}){
      page=element;workName='';from=returnTo;opened=false;expanded.clear();page.addEventListener('click',click);draw();
      model?.load({filter:Object.hasOwn(filterNames,filter)?filter:'all',work,unreadOnly:false,fresh:true});
      return {setWorkName(name){if(page===element&&owner===model?.state.owner&&model?.state.work===work){workName=name;draw();}},dispose(){element.removeEventListener('click',click);if(page===element)page=null;}};
    },
    onRoute(){close();from='/notifications';model?.refreshSummary();},
  };
}
