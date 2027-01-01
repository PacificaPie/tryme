import {registerMessages,t} from './i18n.js';
import {artwork,arrangeArt} from './pc-art.js';
import {glyph} from './pc-icons.js';
import {artworkMark,picture,discoverURL,genreLabels,genreIcon,tagsFor,library,icon,mountGalleryImages} from './pc-gallery.js';
import {openShareDialog} from './sharing.js';
import {viewCount} from './work-tiles.js';

registerMessages({'分享《{name}》':'Share “{name}”','本地预览链接，仅限本机打开':'Local preview link, only available on this device','已复制本地预览链接':'Local preview link copied','大屏模式':'Theater mode','介绍':'About','大屏':'Theater mode','退出大屏':'Exit theater mode','重新加载':'Reload','全部游戏':'All games'});
registerMessages({
  '退出试玩？':'Exit the game?', '离开当前游戏？':'Leave this game?', '重新加载游戏？':'Reload the game?',
  '未保存的进度可能会丢失。':'Unsaved progress may be lost.', '继续玩':'Keep playing',
  '还没有留言，来聊聊吧':'No comments yet. Start the conversation.', '说说你的玩法…':'Share how you play…',
  '退出并前往':'Exit and continue','访客试玩进度不会保存。':'Guest progress is not saved.', '次浏览':'views', '播放设置':'Display settings'
});

function setWide(page,wide){
  page.classList.toggle('pc-wide',wide);
  const consoleArea=page.querySelector('.console');
  consoleArea?.classList.toggle('cinema',wide);
  const button=page.querySelector('.pc-widen');
  if(button){
    const label=t(wide?'退出大屏':'大屏');
    button.setAttribute('aria-pressed',wide);
    button.title=label;
    button.setAttribute('aria-label',label);
    button.dataset.tip=wide?label:t('大屏模式');
    button.innerHTML=(wide?glyph.SidebarSimple:glyph.Rectangle)+(wide||button.closest('.game-shell')?label:'');
    const dock=button.closest('.pc-poster-tools');
    if(dock){
      dock.classList.toggle('preview',!wide);
      dock.querySelector('.pc-poster-full').innerHTML=glyph.CornersOut+(wide?t('全屏'):'');
    }
  }
  if(!consoleArea)page.querySelector('.work-media').scrollIntoView({block:'start'});
}

// Restoring the saved cover can also restore the toolbar as it was before play.
export function restorePoster(area){
  const page=area.closest?.('.pc-detail');
  if(!page||!area.querySelector('.pc-poster-tools'))return;
  setWide(page,false);
  const button=area.querySelector('.play-launch');
  if(button)button.innerHTML=glyph.PlayFill+t('立即玩');
}

function confirmPlay(page,title,action,proceed,guest){
  if(page.querySelector('dialog.pc-game-confirm'))return;
  const dialog=document.createElement('dialog');
  dialog.className='pc-game-confirm';
  dialog.setAttribute('aria-labelledby','game-confirm-title');
  dialog.innerHTML=`<h2 id="game-confirm-title">${t(title)}</h2><p>${t(guest?'访客试玩进度不会保存。':'未保存的进度可能会丢失。')}</p>
    <form method="dialog"><button class="button" autofocus>${t('继续玩')}</button><button class="button primary" value="yes">${t(action)}</button></form>`;
  (document.fullscreenElement||page).append(dialog);
  dialog.onclose=()=>{dialog.remove();if(page.isConnected&&dialog.returnValue==='yes')proceed();else page.querySelector('#game-frame')?.focus({preventScroll:true});};
  dialog.showModal();
}

// Keep the same play area in fullscreen, even when its cover becomes an iframe.
function mountPoster(page,work,signal,guest){
  const area=page.querySelector('#play-area'),cover=area.querySelector('.detail-cover');
  const img=cover.querySelector('img'),mark=artworkMark(work);
  const screen=document.createElement('div');screen.className='screen';area.prepend(screen);screen.append(cover);
  cover.classList.add('curtain','idle');
  if(img){img.classList.add('previewPoster');img.style.objectFit=mark?'cover':'contain';}
  if(img&&mark){
    img.dataset.backup=img.getAttribute('src');
    cover.classList.add('pc-illustrated');
    cover.insertAdjacentHTML('beforeend',`<div class="gameLogo${artwork.get(work.id).mark===-1?' minerMark':''}" aria-hidden="true" style="${mark}"></div>`);
    img.src=picture(work);
  }
  const start=cover.querySelector('.play-launch');
  if(start){
    start.classList.add('play');
    start.innerHTML=glyph.PlayFill+t('立即玩');
  }
  area.insertAdjacentHTML('beforeend',`<div class="pc-poster-tools dock preview"><div class="viewControls" role="group" aria-label="${t('播放设置')}">
    <button class="instrument pc-widen" type="button" aria-pressed="false" aria-label="${t('大屏')}" data-tip="${t('大屏模式')}">${glyph.Rectangle}</button>
    <button class="instrument pc-poster-full" type="button" aria-label="${t('全屏')}" data-tip="${t('全屏')}">${glyph.CornersOut}</button></div></div>`);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!document.fullscreenElement&&!document.querySelector('dialog[open]')&&page.classList.contains('pc-wide'))setWide(page,false);
  },{signal});
  area.addEventListener('error',event=>{
    const target=event.target;
    if(!target.dataset?.backup)return;
    target.closest('.detail-cover')?.classList.remove('pc-illustrated');
    target.closest('.detail-cover')?.querySelector('.gameLogo')?.remove();
    target.style.objectFit='contain';
    target.src=target.dataset.backup;
    delete target.dataset.backup;
  },{capture:true,signal});
  area.addEventListener('click',event=>{
    if(event.target.closest('.pc-widen'))setWide(page,!page.classList.contains('pc-wide'));
    if(event.target.closest('.pc-poster-full')){
      if(document.fullscreenElement===area)void document.exitFullscreen();
      else if(area.requestFullscreen)area.requestFullscreen().catch(()=>setWide(page,true));
      else setWide(page,true);
    }
  },{signal});
  // Capture route clicks before the site router can dispose a live iframe.
  document.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const shell=area.querySelector('.game-shell[data-game-status=ready]');
    if(!shell?.querySelector('#exit-game'))return;
    const target=event.target.closest('a[href^="#/"],.pc-return,#exit-game,.pc-reload');
    if(!target||target.target==='_blank'||target.dataset.confirmed||target.closest('.pc-hit[data-current]'))return;
    event.preventDefault();event.stopImmediatePropagation();
    const reload=target.matches('.pc-reload'),exit=target.id==='exit-game';
    confirmPlay(page,reload?'重新加载游戏？':exit?'退出试玩？':'离开当前游戏？',reload?'重新加载':exit?'退出试玩':'退出并前往',()=>{
      target.dataset.confirmed='yes';
      try{target.click();}finally{delete target.dataset.confirmed;}
    },guest);
  },{capture:true,signal});
  document.addEventListener('fullscreenchange',()=>{
    const btn=area.querySelector('.pc-poster-full');
    if(btn)btn.title=btn.ariaLabel=t(document.fullscreenElement===area?'退出全屏':'全屏');
  },{signal});
}


export function playTools(shell,reload){
  const area=shell.closest('#play-area');
  if(document.fullscreenElement===area){
    const button=shell.querySelector('#expand-game');
    button.addEventListener('click',event=>{
      if(document.fullscreenElement===area){event.stopImmediatePropagation();void document.exitFullscreen();}
    });
    queueMicrotask(()=>{if(document.fullscreenElement===area)button.textContent=t('退出全屏');});
    document.addEventListener('fullscreenchange',()=>{button.textContent=t('全屏');},{once:true});
  }
  const tools=shell.querySelector('.game-tool-actions'),exit=tools.querySelector('#exit-game');
  if(!exit)return;
  const wide=document.createElement('button'),retry=document.createElement('button');
  wide.type=retry.type='button';wide.className=retry.className='button quiet small';
  shell.querySelector('.game-tools').classList.add('dock');
  retry.innerHTML=glyph.ArrowClockwise+t('重新加载');
  retry.onclick=()=>{if(!shell.classList.contains('game-display-active'))reload();};
  retry.classList.add('pc-reload');wide.classList.add('pc-widen');
  const active=shell.closest('.pc-detail').classList.contains('pc-wide');
  wide.setAttribute('aria-pressed',active);wide.innerHTML=glyph.Rectangle+t(active?'退出大屏':'大屏');
  tools.querySelector('#expand-game').before(retry,wide);
  exit.insertAdjacentHTML('afterbegin',glyph.SignOut);
}
// Keep the poster nodes (including keyboard and click handlers) across a link game.
export function linkGameTools(area,poster,dispose,reload){
  const shell=area.querySelector('.game-shell');
  const tools=shell.querySelector('.game-tool-actions');
  const exit=document.createElement('button');
  exit.type='button';exit.id='exit-game';exit.className='button quiet small';exit.textContent=t('退出试玩');
  exit.onclick=()=>{
    dispose();
    area.replaceChildren(...poster);
    restorePoster(area);
  };
  tools.prepend(exit);
  playTools(shell,reload);
}
export const gameDiscussion={send:glyph.PaperPlaneRight,empty:glyph.ChatCircleDots};

export function mountDetail(root,{r,work,inline,ui,api,syncSocial,user,restore}){
  const find=s=>root.querySelector(s);
  const abort=new AbortController(),{signal}=abort;
  const cleanImages=mountGalleryImages(root);
  root.classList.add('pc-detail');
  const summary=find('.work-summary'),launch=find('.work-launch'),discussion=find('#discussion');
  const game=work.category==='game';
  if(game){
    root.classList.add('room');
    document.title=work.name+' · TryMe';
    find('.work-detail').classList.add('theater');
    find('#play-area').classList.add('console');
    summary.classList.add('brief');
    if(work.name.length>9)find('h1').classList.add('multiline');
    if(!inline){
      find('.detail-cover').append(launch);
      mountPoster(root,work,signal,!user);
    }
  }
  const author=find('.detail-author');
  if(game){
    const byline=document.createElement('div');byline.className='creator';
    author.replaceWith(byline);
    byline.innerHTML=work.authorId?ui.author(work,r.raw):'';
    if(!work.authorId)byline.append(author);
    byline.firstElementChild.classList.add('detail-author');
    byline.insertAdjacentHTML('beforeend',viewCount(work));
    const views=byline.querySelector('.work-view-count');
    views?.classList.add('workViews');
    if(views?.querySelector('svg'))views.querySelector('svg').outerHTML=glyph.Eye;
  }else author.insertAdjacentHTML('afterend',viewCount(work));
  const count=find('.work-view-count [aria-hidden=true]:not(svg)');
  if(count)count.append(' '+t('次浏览'));
  const actions=find('.detail-social'),jump=find('.discussion-jump');
  if(game){
    const controls=actions.querySelector('.work-actions');
    controls.classList.add('reactions');
    controls.querySelector('[data-like]').outerHTML=ui.stats(work);
    controls.querySelector('[data-favorite] svg').outerHTML=glyph.BookmarkSimple+glyph.BookmarkSimpleFill;
    controls.querySelector('[data-share-url] svg').outerHTML=glyph.ShareFat;
    jump.querySelector('svg').outerHTML=glyph.ChatCircleDotsFill;
  }
  for(const [key,label] of [['favorite','收藏'],['share-url','分享']]){
    const button=actions.querySelector('[data-'+key+']');
    if(button){
      const caption=document.createElement('span');
      if(key==='favorite')caption.className='pc-favorite-caption';
      caption.textContent=t(key==='favorite'&&button.classList.contains('favorited')?'已收藏':label);
      button.append(caption);
    }
  }
  const tabs=document.createElement('div');tabs.className=game?'pc-tabs noteTabs':'pc-tabs';
  tabs.innerHTML=`<button>${game?glyph.GameControllerFill:icon('pad')}${t('介绍')}</button>`;
  const info=tabs.firstElementChild;
  tabs.append(jump);
  const intro=document.createElement('div');intro.className=game?'pc-intro how':'pc-intro';
  const desc=find('.work-description');if(desc)intro.append(desc);
  const tags=tagsFor(work);
  if(tags.length&&work.category==='game'){
    intro.insertAdjacentHTML('beforeend',`<div class="pc-tags relatedGenres">${tags.map(id=>`<a href="#${library}&mood=${id}"><i class="prize art${id}" aria-hidden="true"></i><span>${t(genreLabels[id])}</span></a>`).join('')}</div>`);
  }
  find('.work-lower').append(find('.work-metadata'));
  summary.append(actions,tabs,intro,discussion);
  const toggle=comments=>{
    intro.hidden=comments;discussion.hidden=!comments;
    info.setAttribute('aria-pressed',!comments);jump.setAttribute('aria-pressed',comments);
  };
  info.onclick=()=>toggle(false);
  jump.addEventListener('click',()=>toggle(true),true);
  toggle(r.params.get('discussion')==='1'||r.params.has('comment'));
  const time=performance.now();
  api(discoverURL(user)+'type=works&device=desktop&category=game&sort=recommended&limit=48',{signal}).then(({works})=>{
    if(signal.aborted)return;
    const rows=suggestionsFor(work,works.filter(w=>w.category==='game'));
    if(!rows.length)return;
    const section=document.createElement('section');section.className='pc-recommend suggest';
    section.innerHTML=`<div class="cue"><h2><svg class="pickHeart" aria-hidden="true" viewBox="0 0 28 26" fill="currentColor">
      <path d="M11.9 24C10.7 23.3 1 16.4 1 10.2 1 4.1 8 2 12 7c1-1.2 2.3-2 3.6-2.4C17 10.2 18.3 11 23 12.2 21.6 16.7 13.4 23.1 11.9 24Z"/>
      <path d="M22 0c.7 3.5 1.6 4.4 5.3 5.3-3.7.9-4.6 1.8-5.3 5.3-.9-3.5-1.8-4.4-5.3-5.3C20.2 4.4 21.1 3.5 22 0Z" fill="#fff5c2"/>
      </svg>${t('猜你喜欢')}</h2>
      <button class="railPrev" aria-label="${t('上一组')}">${glyph.CaretLeft}</button><span class="shelfPage" aria-live="polite"></span>
      <button class="railNext" aria-label="${t('下一组')}">${glyph.CaretRight}</button></div>
      <div class="railFrame"><div class="nextGames"></div></div>`;
    const atEnd=scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    root.querySelector('.work-lower').before(section);
    rows.forEach(w=>syncSocial(w,time));
    const grid=section.querySelector('.nextGames');
    grid.innerHTML=rows.map(w=>ui.tile(w,{from:'/work/'+encodeURIComponent(work.id)})).join('');
    const pageSize=()=>grid.children[4]?.offsetLeft-grid.children[0].offsetLeft||grid.clientWidth;
    const pages=Math.ceil(rows.length/4);
    let current=Math.min(history.state?.rail?.group||0,pages-1);
    function update(){
      grid.dataset.group=current+1;
      section.querySelector('.shelfPage').innerHTML=`<b>${current+1}</b> / ${pages}`;
    }
    function go(index){
      grid.scrollTo({left:index*pageSize(),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
    }
    section.querySelector('.railPrev').onclick=()=>go((current+pages-1)%pages);
    section.querySelector('.railNext').onclick=()=>go((current+1)%pages);
    section.onkeydown=e=>{
      if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const card=e.target.closest('.entry'),delta=e.key==='ArrowLeft'?-1:1;
      if(!card)return go(Math.max(0,Math.min(pages-1,current+delta)));
      const next=Array.from(grid.children).indexOf(card)+delta;
      if(next<0||next>=rows.length)return;
      grid.children[next].querySelector('.playArt').focus({preventScroll:true});
      go(Math.floor(next/4));
    };
    grid.onscroll=()=>{
      const next=Math.min(pages-1,Math.round(grid.scrollLeft/pageSize()));
      if(next===current||signal.aborted)return;
      current=next;update();
      history.replaceState({...history.state,rail:{group:current}},'');
    };
    if(current)grid.scrollLeft=current*pageSize();
    update();
    if(atEnd)restore?.();
  }).catch(()=>{});
  function share(button,notify){
    const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname);
    const dialog=openShareDialog({url:button.dataset.shareUrl,title:work.name,returnFocus:button,
      onCopied:()=>notify(t(local?'已复制本地预览链接':'链接已复制。'))});
    dialog.classList.add('sharePanel');
    const visual=dialog.querySelector('.share-dialog-head');
    visual.className='shareVisual';
    const src=picture(work),mark=artworkMark(work);
    if(src)visual.style.backgroundImage=`url("${encodeURI(src)}")`;
    if(mark)visual.insertAdjacentHTML('beforeend',`<div class="gameLogo${artwork.get(work.id).mark===-1?' minerMark':''}" aria-hidden="true" style="${mark}"></div>`);
    visual.querySelector('.share-close').innerHTML=glyph.X;
    const title=visual.querySelector('h2');
    title.textContent=t('分享《{name}》',{name:work.name});
    visual.after(title);
    const label=dialog.querySelector('.share-item-title');
    label.textContent=t(local?'本地预览链接，仅限本机打开':'可分享的链接');
    const field=dialog.querySelector('textarea');
    field.rows=1;field.onclick=()=>field.select();
    dialog.querySelector('.share-copy').insertAdjacentHTML('afterbegin',glyph.Copy);
    const native=dialog.querySelector('.share-native');
    // Loopback links only work on this device. Keep system sharing for public links.
    if(local)native.hidden=true;
    native.innerHTML=glyph.ShareFat;
    native.setAttribute('aria-label',t('更多分享方式'));
    signal.addEventListener('abort',()=>dialog.close(),{once:true});
  }
  return {share,dispose(){abort.abort();cleanImages();}};
}

// Prefer related genres, alternating authors when scores are tied.
function suggestionsFor(work,works){
  const tags=tagsFor(work);
  const score=item=>tagsFor(item).filter(id=>tags.includes(id)).length;
  const promoted=item=>Number(!!artwork.get(item.id)?.image);
  const pool=arrangeArt(works,'related').filter(item=>item.id!==work.id).sort((a,b)=>score(b)-score(a)||promoted(b)-promoted(a));
  const ordered=[];
  while(pool.length&&ordered.length<12){
    const previous=ordered.at(-1);
    const other=pool.findIndex(item=>score(item)===score(pool[0])&&item.authorId!==previous?.authorId);
    ordered.push(pool.splice(Math.max(other,0),1)[0]);
  }
  return ordered;
}
