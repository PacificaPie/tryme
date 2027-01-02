import {t,getLocale,registerMessages} from './i18n.js';
import {avatarMarkup} from './avatars.js';
import {emptyState,loadingMark} from './empty-state.js';
import './creator-social.messages.js';

registerMessages({'取消关注':'Unfollow','在游戏详情页点作者头像，就能关注创作者。':'Tap the creator on a game page to follow them.'});

export function mountCreatorDirectory(root,{api,esc,me,changeFollow}){
  let disposed=false,controller=null,request=0,pending=false,creators=[],nextAfter=null,error='';
  const phone=!!root.closest?.('html[data-phone]');
  const updating=new Set();
  function followAction(person){
    if(!changeFollow||person.id===me.id)return '';
    const busy=updating.has(person.id),following=person.followedByMe;
    const action=t(following?'取消关注':'关注');
    const label=t(busy?(following?'正在取消…':'正在关注…'):following?'已关注':'关注');
    return `<button type="button" class="pc-follow button${following?'':' primary'}" data-follow-id="${esc(person.id)}" aria-label="${esc(action+' '+person.name)}" aria-disabled="${busy}">
      <span>${label}</span>${following&&!busy?`<span class="pc-follow-hover">${action}</span>`:''}
    </button>`;
  }
  root.innerHTML=`<div class="page-head"><h1>${t('关注列表')}</h1><a class="button" href="#/author/${encodeURIComponent(me.id)}?from=%2Ffollowing">${t('我的主页')}</a></div><div data-follow-error role="alert" class="error"></div><div class="creator-directory-results" aria-live="polite"></div><div class="feed-pagination"><button type="button" class="button" data-more hidden>${t('加载更多')}</button></div>`;
  const result=root.querySelector('.creator-directory-results'),more=root.querySelector('[data-more]');
  const alive=()=>!disposed&&root.isConnected;
  function draw(){
    result.setAttribute('aria-busy',String(pending));
    if(!creators.length){
      if(pending)result.innerHTML=`<div class="feed-loading-caption">${loadingMark()}<span>${t('正在加载关注列表…')}</span></div>`;
      else if(error)result.innerHTML=emptyState({kind:'cards',title:t('暂时没能加载关注列表'),description:error,action:`<button type="button" class="button" data-retry>${t('重试')}</button>`});
      else result.innerHTML=emptyState({kind:'cards',title:t('还没有关注创作者'),description:t(phone?'在游戏详情页点作者头像，就能关注创作者。':'遇到喜欢的作品，可以进入作者主页关注。'),action:`<a class="button primary" href="#/feed">${t(phone?'去发现游戏':'去发现作品')}</a>`});
    }else{
      result.innerHTML=`<div class="creator-people-grid">${creators.map(person=>`<article class="creator-person"><a href="#/author/${encodeURIComponent(person.id)}?from=%2Ffollowing" class="creator-person-link">${avatarMarkup(person,{className:'creator-person-avatar'})}<div class="creator-person-copy"><h2>${esc(person.name)}</h2>${person.headline||person.bio?`<p>${esc(person.headline||person.bio)}</p>`:''}<div class="creator-person-meta"><span>${t('{count} 件作品',{count:Number(person.worksCount||0).toLocaleString(getLocale())})}</span>${person.id===me.id?`<span>${t('我的主页')}</span>`:person.followedByMe?`<span>${t('已关注')}</span>`:''}</div></div><span class="creator-person-arrow" aria-hidden="true">↗</span></a>${followAction(person)}</article>`).join('')}</div>${error?`<p class="error" role="alert">${esc(error)}</p>`:''}`;
    }
    more.hidden=!nextAfter;more.disabled=pending;more.textContent=t(pending?'正在加载…':error?'重试加载':'加载更多');
  }
  async function load(append=false){
    if(!alive()||pending||(append&&!nextAfter))return;
    controller?.abort();controller=new AbortController();const version=++request;pending=true;error='';draw();
    const params=new URLSearchParams({following:'1',limit:'48'});if(append)params.set('after',nextAfter);
    try{const data=await api('/api/creators?'+params,{signal:controller.signal});if(!alive()||request!==version)return;
      const seen=new Set(append?creators.map(person=>person.id):[]);creators=[...(append?creators:[]),...data.creators.filter(person=>!seen.has(person.id))];nextAfter=data.nextAfter||null;
    }catch(cause){if(alive()&&request===version)error=t(cause.message);}
    finally{if(alive()&&request===version){pending=false;draw();}}
  }
  const click=async event=>{
    if(event.target.closest('[data-retry]'))return load();
    const button=event.target.closest('[data-follow-id]');
    if(!button||!changeFollow)return;
    const id=button.dataset.followId;
    const person=creators.find(entry=>entry.id===id);
    if(!person||updating.has(id)||id===me.id)return;
    root.querySelector('[data-follow-error]').textContent='';
    updating.add(id);
    const updateRow=()=>{
      const current=Array.from(result.querySelectorAll('[data-follow-id]')).find(el=>el.dataset.followId===id);
      if(!current)return;
      const restore=current.matches(':focus');
      const row=current.closest('.creator-person');
      current.outerHTML=followAction(person);
      if(restore)row.querySelector('[data-follow-id]').focus({preventScroll:true});
    };
    button.setAttribute('aria-disabled','true');
    button.textContent=t(person.followedByMe?'正在取消…':'正在关注…');
    try{
      // Keep the row until the next visit so a mistaken click is reversible.
      const confirmed=await changeFollow(id,!person.followedByMe);
      person.followedByMe=confirmed.following;
      if(alive())button.closest('.creator-person')?.querySelector('.creator-person-meta span+span')?.toggleAttribute('hidden',!confirmed.following);
    }catch(cause){
      if(alive())root.querySelector('[data-follow-error]').textContent=t(cause.message);
    }finally{
      updating.delete(id);
      if(alive())updateRow();
    }
  },loadMore=()=>load(true);
  root.addEventListener('click',click);more.addEventListener('click',loadMore);void load();
  return {dispose(){disposed=true;request++;controller?.abort();root.removeEventListener('click',click);more.removeEventListener('click',loadMore);}};
}
