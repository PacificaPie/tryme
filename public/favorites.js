import {t,getLocale} from './i18n.js';
import {emptyState,loadingMark} from './empty-state.js';
import {mountFeedLayout} from './feed-layout.js';
import './discovery-messages.js';
import './creator-social.messages.js';
import './favorites.messages.js';

// Favourites are the signed-in viewer's private bookmarks. Nothing here is read
// or written for guests, and no count or creator-facing signal is ever displayed.
// A guest who presses the button is told it needs an account (signedOut).
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bookmark='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 3.5h9A1.5 1.5 0 0 1 18 5v15.5l-6-4.3-6 4.3V5a1.5 1.5 0 0 1 1.5-1.5Z"/></svg>';
// The last list visit, so returning from a work keeps the loaded pages and
// scroll position. Any bookmark click, confirmed state or account switch drops it.
// listener is the 我的收藏 page on screen, told when a change is confirmed.
const VISIT_MS=300000;
let visit=null,listener=null;
export function clearFavorites(){visit=null;}

// One controller per document. owner() is the account this page was loaded
// for; state from another account is discarded before every read or write.
export function createFavoriteControls({api,notify,owner,signedOut,root=globalThis.document}){
  const state=new Map(),pending=new Set();let account=owner();
  const current=()=>{const now=owner();if(now!==account){account=now;state.clear();pending.clear();visit=null;}return now;};
  const label=on=>t(on?'取消收藏':'收藏');
  function sync(work,requestedAt=performance.now()){
    current();
    // A pending click, or a result confirmed after this DTO was requested, is newer than the DTO.
    if(typeof work?.favoritedByMe!=='boolean'||pending.has(work.id)||(state.get(work.id)?.confirmedAt||0)>requestedAt)return;
    state.set(work.id,{favorite:work.favoritedByMe});
  }
  function button(work){
    current();const on=state.get(work.id)?.favorite===true;
    return `<button type="button" class="favorite-toggle${on?' favorited':''}" data-favorite="${escape(work.id)}" data-work-name="${escape(work.name)}" aria-pressed="${on}" aria-label="${escape(label(on))} ${escape(work.name)}" title="${escape(label(on))}">${bookmark}</button>`;
  }
  function refresh(id){
    const on=state.get(id)?.favorite===true;
    for(const node of root?.querySelectorAll?.('[data-favorite]')||[]){
      if(node.dataset.favorite!==id)continue;
      const caption=node.querySelector?.('.pc-favorite-caption');
      if(caption)caption.textContent=t(on?'已收藏':'收藏');
      node.classList.toggle('favorited',on);node.setAttribute('aria-pressed',String(on));
      node.setAttribute('aria-label',label(on)+' '+node.dataset.workName);node.setAttribute('title',label(on));
    }
  }
  function accept(id,response){
    if(response?.workId!==id||typeof response.favorite!=='boolean')throw new Error('Missing favourite result');
    state.set(id,{favorite:response.favorite,confirmedAt:performance.now()});visit=null;listener?.(id,response.favorite);
  }
  async function toggle(id,undo=false){
    const mine=current();if(!mine){if(id)signedOut?.();return;}
    if(!id||pending.has(id))return;
    const previous=state.get(id),favorite=previous?.favorite!==true,path='/api/works/'+encodeURIComponent(id)+'/favorite';
    // Optimistic: the icon answers the click at once; the request then confirms or reverts it.
    // The cached list is dropped now, so opening 我的收藏 before the reply still reads fresh.
    pending.add(id);state.set(id,{favorite});visit=null;refresh(id);
    try{
      const response=await api(path,{method:'POST',body:{favorite}});if(owner()!==mine)return;
      accept(id,response);
      if(undo)notify('已撤销');
      else if(root?.querySelector?.('.hall .pc-nav')){
        notify(favorite?'已加入收藏':'已取消收藏',()=>{
          if(owner()===mine&&state.get(id)?.favorite===favorite)void toggle(id,true);
        });
      }else notify(favorite?(root?.querySelector?.('.pc-nav')?'已收藏':'已收藏，可在头像菜单的“我的收藏”里找到。'):'已取消收藏。');
    }catch(error){
      if(owner()!==mine)return;
      // The write may have committed before its response was lost: read the
      // stored state first, and only revert when that read is unavailable too.
      try{const actual=await api(path);if(owner()!==mine)return;accept(id,actual);}
      catch{if(owner()!==mine)return;if(previous)state.set(id,previous);else state.delete(id);}
      if(state.get(id)?.favorite!==favorite)notify(error?.code==='AUTH_SESSION_CHANGED'?'登录账号已变化，请刷新页面后再收藏。':error?.status===401?'登录已失效，请重新登录后再收藏。':error?.status===429?'收藏太频繁，请稍后重试':'暂时没能保存收藏，请重试。');
    }finally{if(owner()===mine){pending.delete(id);refresh(id);}}
  }
  const click=event=>{const target=event.target?.closest?.('[data-favorite]');if(target)void toggle(target.dataset.favorite);};
  root?.addEventListener?.('click',click);
  return {sync,button,toggle,dispose(){root?.removeEventListener?.('click',click);}};
}

// The 我的收藏 page: existing work tiles, newest favourite first, page by page.
export function mountFavorites(root,{api,workTile,syncSocial=()=>{},userId,layout:mountLayout=mountFeedLayout,now=Date.now,onList}){
  let disposed=false,controller=null,request=0,pending=false,loaded=false,error='',works=[],cursor=null,total=0,unavailable=0,grid=null,gridLayout=null,drawn=0;
  root.innerHTML=`<div class="page-head"><div><h1>${t('我的收藏')}</h1><p class="favorites-count" hidden></p></div></div><div class="favorites-results"></div><p class="feed-status skip-label" role="status" aria-live="polite"></p><div class="feed-pagination"><button type="button" class="button" data-more hidden>${t('加载更多')}</button></div><p class="favorites-note" hidden></p>`;
  const results=root.querySelector('.favorites-results'),status=root.querySelector('.feed-status'),count=root.querySelector('.favorites-count'),note=root.querySelector('.favorites-note'),more=root.querySelector('[data-more]');
  const alive=()=>!disposed&&root.isConnected;
  const number=value=>value.toLocaleString(getLocale());
  function resetGrid(){gridLayout?.dispose();gridLayout=null;grid=null;drawn=0;}
  // A change confirmed while this page is open was still in flight when the
  // list was read. If the list does not show it yet, read the list again.
  const late=new Map();
  function settleLate(){
    const missing=[...late].some(([id,favorite])=>works.some(work=>work.id===id)!==favorite);late.clear();
    if(missing){works=[];cursor=null;total=0;unavailable=0;loaded=false;error='';void load();}
  }
  const confirmed=(id,favorite)=>{if(!alive())return;late.set(id,favorite);if(!pending)settleLate();};
  function draw(){
    if(!alive())return;
    results.setAttribute('aria-busy',String(pending));status.textContent=pending?t('正在加载收藏…'):'';
    // Archived works of other creators are withheld by the server; say so instead of silently shrinking the list.
    const phone=!!root.closest?.('html[data-phone]');
    const withheld=unavailable===1?t('另有 1 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。'):unavailable?t('另有 {count} 件收藏的作品已被作者归档，作者恢复后会重新出现在这里。',{count:number(unavailable)}):'';
    const allGames=phone&&works.length===total&&works.every(w=>w.category==='game');
    count.hidden=!works.length;
    count.textContent=works.length?total===1?t(allGames?'1 款游戏':'1 件作品'):t(allGames?'{count} 款游戏':'{count} 件作品',{count:number(total)}):'';
    note.hidden=!works.length||!withheld;note.textContent=note.hidden?'':withheld;
    if(!works.length){
      resetGrid();
      const feed=`<a class="button primary" href="#/feed">${t('去发现游戏')}</a>`;
      results.innerHTML=error?emptyState({kind:'works',title:t('暂时没能加载收藏'),description:error,action:`<button type="button" class="button" data-retry>${t('重试')}</button>`})
        :!loaded?`<div class="feed-loading-caption">${loadingMark()}<span>${t('正在加载收藏…')}</span></div>`
        :withheld?emptyState({kind:'works',title:t('收藏的作品暂时无法查看'),description:withheld,action:feed})
        :emptyState({kind:'works',title:t(phone?'还没有收藏游戏':'还没有收藏的作品'),description:t(phone?'在游戏详情页点书签，就能在这里找到它。':'在作品页点一下收藏，以后就能在这里找到它。'),action:feed});
    }else{
      if(!grid){results.innerHTML=`<div class="store-grid feed-grid favorites-grid" role="list" aria-label="${escape(t('我的收藏'))}"></div><p class="error favorites-error" role="alert" hidden></p>`;grid=results.querySelector('.favorites-grid');}
      const added=works.length>drawn;
      for(const work of works.slice(drawn)){grid.insertAdjacentHTML('beforeend',workTile(work,{social:true}).trim());const tile=grid.lastElementChild;tile.dataset.workId=work.id;tile.setAttribute('role','listitem');}
      drawn=works.length;
      if(!gridLayout)gridLayout=mountLayout(grid,{host:root});else if(added)gridLayout.refresh();
      const alert=results.querySelector('.favorites-error');alert.hidden=!error;alert.textContent=error;
    }
    onList?.(works,grid,{total,empty:loaded&&!works.length&&!error&&!withheld});
    more.hidden=!cursor;more.disabled=pending;more.textContent=t(pending?'正在加载…':error?'重试加载':'加载更多');
  }
  async function load(append=false){
    if(!alive()||pending||(append&&!cursor))return;
    controller?.abort();controller=new AbortController();
    const version=++request,requestedAt=performance.now();pending=true;error='';draw();
    const params=new URLSearchParams({limit:'12'});if(append)params.set('cursor',cursor);
    try{
      const data=await api('/api/favorites?'+params,{signal:controller.signal});if(!alive()||version!==request)return;
      data.works.forEach(work=>syncSocial(work,requestedAt));
      const seen=new Set(append?works.map(work=>work.id):[]),fresh=data.works.filter(work=>!seen.has(work.id)&&seen.add(work.id));
      works=append?[...works,...fresh]:fresh;cursor=data.nextCursor||null;total=Number(data.total)||0;unavailable=Number(data.unavailableCount)||0;loaded=true;
      visit={userId,works:[...works],cursor,total,unavailable,at:now()};
    }catch(cause){if(alive()&&version===request)error=t(cause.message);}
    finally{if(alive()&&version===request){pending=false;draw();if(late.size)settleLate();}}
  }
  const click=event=>{if(event.target?.closest?.('[data-retry]'))void load();},loadMore=()=>void load(true);
  root.addEventListener('click',click);more.addEventListener('click',loadMore);listener=confirmed;
  if(visit&&visit.userId===userId&&now()-visit.at<VISIT_MS){works=[...visit.works];cursor=visit.cursor;total=visit.total;unavailable=visit.unavailable;loaded=true;draw();}
  else{visit=null;void load();}
  return {dispose(){if(disposed)return;disposed=true;request++;controller?.abort();root.removeEventListener('click',click);more.removeEventListener('click',loadMore);if(listener===confirmed)listener=null;resetGrid();}};
}
