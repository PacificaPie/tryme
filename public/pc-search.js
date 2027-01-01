import {t,registerMessages} from './i18n.js';
import {artwork,arrangeArt} from './pc-art.js';
import {glyph} from './pc-icons.js';
import {safeCover} from './work-tiles.js';
import {discoverURL,recent,genreLabels,tagsFor,mountGalleryImages,icon} from './pc-gallery.js';

registerMessages({'清空搜索':'Clear search','关闭搜索':'Close search','搜索游戏、作者或玩法':'Search games, creators or genres','查看全部结果':'All results','搜索结果':'Search results','没找到匹配的游戏':'No matching games','输入关键词搜索':'Type to search','选择':'Select','详情':'Details','在全部游戏中搜索':'Search all games','试试「解压」':'Try “Relax”'});
// QuickFind's term matching. Recent games and featured games break equal scores.
const compact=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
export function searchOrder(works,query,played){
  const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean).map(compact);
  const priority=new Map(played.map((id,i)=>[id,i]));
  const weight=w=>{
    if(priority.has(w.id))return priority.get(w.id);
    const slot=artwork.get(w.id)?.priority;
    return slot>=0?played.length+slot:Infinity;
  };
  function rank(work){
    const genres=tagsFor(work).map(i=>t(genreLabels[i]));
    const index=[work.name||'',work.authorName||'',genres.join(' '),(work.desc||'')+' '+(artwork.get(work.id)?.hook||'')].map(compact);
    let score=0;
    for(const term of terms){
      const at=index.findIndex(field=>field.includes(term));
      if(at===-1)return -1;
      score+=at*3+(index[at]===term?0:index[at].startsWith(term)?1:2);
    }
    return score;
  }
  return arrangeArt(works,'related').map(w=>[w,rank(w)]).filter(([,s])=>s>=0)
    .sort(([a,x],[b,y])=>x-y||weight(a)-weight(b)).map(([w])=>w);
}

export function mountQuickSearch(header,{api,currentUser,ui,route,isPhone}){
  const form=header.querySelector('.header-search'),field=form.querySelector('#work-search');
  const panel=document.createElement('div');panel.className='pc-hits finderInner';panel.hidden=true;form.append(panel);
  panel.setAttribute('aria-label',t('搜索结果'));panel.id='pc-hits';
  mountGalleryImages(panel);
  const key=document.createElement('button');
  key.type='button';
  field.after(key);
  function showKey(){
    key.className='pc-find-key'+(field.value?'':' escKey');
    key.setAttribute('aria-label',t(field.value?'清空搜索':'关闭搜索'));
    key.innerHTML=field.value?icon('close'):'Esc';
  }
  key.onclick=()=>{
    if(!field.value){header.querySelector('.studio-find').click();return;}
    field.value='';
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.focus();
  };
  field.addEventListener('focus',()=>{
    if(header.closest('.hall')){
      field.placeholder=t('搜索游戏、作者或玩法');
      showKey();
    }
  });
  showKey();
  let timer,controller,pending,selected=-1,personal=false,items=[];
  function cancel(){
    clearTimeout(timer);
    controller?.abort();
    pending=null;
    panel.removeAttribute('aria-busy');
    panel.inert=false;
  }
  function close(){
    cancel();
    panel.hidden=true;panel.replaceChildren();selected=-1;items=[];
    field.removeAttribute('aria-controls');
  }
  function active(){
    return !isPhone()&&header.classList.contains('search-open')&&!!document.documentElement.dataset.creatorRoute;
  }
  function highlight(index){
    const rows=[...panel.querySelectorAll('.pc-hit')];
    if(!rows.length)return;
    selected=((index%rows.length)+rows.length)%rows.length;
    rows.forEach((row,i)=>row.classList.toggle('currentHit',i===selected));
    rows[selected].scrollIntoView({block:'nearest'});
  }
  panel.addEventListener('pointermove',()=>{
    if(selected<0)return;
    panel.querySelector('.currentHit')?.classList.remove('currentHit');
    selected=-1;
  });
  function draw(){
    const {path,params}=route(),saved=path==='/favorites',history=params.get('view')==='recent';
    const scope=saved||history;
    const played=history&&personal?new Set(recent(currentUser()||'guest')):null;
    const rows=scope&&personal?items.filter(w=>saved?w.favoritedByMe:played.has(w.id)):items;
    const empty=personal&&(saved?document.querySelector('.pc-saved .empty'):played?.size===0);
    const message=empty?(saved?'还没有收藏游戏':'还没玩过游戏'):'没找到匹配的游戏';
    const {esc}=ui;
    selected=-1;
    panel.innerHTML=`${scope?`<div class="findScope"><button type="button" aria-pressed="${!personal}">${t('全部游戏')}</button><button type="button" aria-pressed="${personal}">${t(saved?'收藏':'最近玩过')}</button></div>`:''}
      <div class="findList">
       ${rows.length?`<div class="findLabel" role="status">${t('共 {count} 款',{count:rows.length})}</div>`:''}
       ${rows.map(w=>{
        const href=esc(ui.workHref(w)),play=w.category==='game',cover=safeCover(w.coverUrl);
        const launch=play?href+'&amp;play=1':href;
        const info=esc([w.authorName,...tagsFor(w).slice(0,1).map(i=>t(genreLabels[i]))].join('  ·  '));
        const action=t(play?'立即玩':'详情');
        return `<div class="pc-hit hit"${href.split('?')[0]==='#'+path?' data-current':''}>
          ${cover?`<a href="${launch}" class="hitImage" tabindex="-1" aria-label="${action} ${esc(w.name)}"><img data-ready="false" loading="lazy" src="${esc(cover)}" alt=""></a>`:''}
          <a class="pc-hit-info hitTitle" href="${href}"><strong>${esc(w.name)}</strong><span>${info}</span></a>
          <a class="pc-hit-play hitPlay" aria-label="${action} ${esc(w.name)}" href="${launch}">${play?glyph.PlayFill:glyph.ArrowRight}<span>${action}</span></a>
        </div>`;
      }).join('')||`<div class="noMatch"><strong>${t(message)}</strong><button type="button" data-retry>${t(personal?'在全部游戏中搜索':'试试「解压」')} ${glyph.ArrowRight}</button></div>`}
      </div>
      <div class="findHint">${rows.length?`<span>↑ ↓　${t('选择')}</span><span>Enter　${t('立即玩')}</span><span>Shift + Enter　${t('详情')}</span>`:''}
        <button class="pc-all-results" type="submit" aria-label="${t('查看全部结果')}" title="${t('查看全部结果')}">${glyph.ArrowRight}</button>
      </div>`;
    panel.querySelectorAll('.findScope button').forEach((b,i)=>b.onclick=()=>{personal=!!i;draw();field.focus();});
    const retry=panel.querySelector('[data-retry]');
    if(retry)retry.onclick=()=>{
      if(personal){personal=false;draw();}else{field.value=t('解压');update();}
      field.focus();
    };
    panel.hidden=false;field.setAttribute('aria-controls',panel.id);
  }
  // Restore only the controls for this visit. Results are always fetched again.
  panel.addEventListener('click',event=>{
    const link=event.target.closest('.pc-hit a');
    if(!link||event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    if(link.closest('[data-current]')){
      event.preventDefault();
      header.querySelector('.studio-find').click();
      if(new URLSearchParams(link.hash.split('?')[1]).get('play')==='1'){
        document.querySelector('.pc-detail .curtain.idle .play-launch:not([hidden]),.pc-detail [data-game-retry]')?.click();
      }
      window.scrollTo({top:0,behavior:'instant'});
      return;
    }
    const pcFinder={path:route().raw,user:currentUser(),q:field.value,personal,selected,scroll:panel.querySelector('.findList').scrollTop};
    history.replaceState({...history.state,pcFinder},'');
    header.parentElement.dataset.viaSearch='1';
  });
  function update(previous){
    showKey();
    cancel();
    const q=field.value.trim(),user=currentUser();
    if(!active()||!q||document.querySelector('.pc-search-page'))return close();
    // Keep the panel in place while typing, but never follow a stale hit.
    pending={cursor:previous?.selected>=0?previous.selected:null,enter:null};
    panel.setAttribute('aria-busy','true');
    panel.inert=true;
    controller=new AbortController();
    const {signal}=controller;
    timer=setTimeout(async()=>{
      try{
        const query=new URLSearchParams({q,type:'works',limit:'48'});
        const [result,games]=await Promise.all([
          api(discoverURL(user)+query,{signal}),
          api(discoverURL(user)+'type=works&category=game&device=desktop&limit=48',{signal}).catch(()=>({works:[]}))
        ]);
        if(signal.aborted||!active()||currentUser()!==user)return;
        const pool=new Map([...games.works,...result.works].filter(w=>w.category==='game').map(w=>[w.id,w]));
        items=searchOrder([...pool.values()],q,recent(user||'guest'));
        // Preserve additional matches supplied by the site's full-text search.
        const ids=new Set(items.map(w=>w.id));
        items.push(...result.works.filter(w=>w.category==='game'&&!ids.has(w.id)));
        const {cursor,enter}=pending;
        pending=null;
        panel.inert=false;
        panel.removeAttribute('aria-busy');
        draw();
        if(cursor!==null)highlight(cursor);
        if(previous)panel.querySelector('.findList').scrollTop=previous.scroll;
        if(enter!==null)follow(enter);
      }catch{
        if(signal.aborted||!active())return;
        cancel();
        panel.innerHTML=`<div class="noMatch" role="status"><strong>${t('加载失败，请重试。')}</strong><button type="button">${t('重试')}</button></div>`;
        panel.hidden=false;
        field.setAttribute('aria-controls',panel.id);
        panel.querySelector('button').onclick=()=>{field.focus();update();};
      }
    },160);
  }
  field.addEventListener('input',e=>{if(!e.isComposing)update();});
  field.addEventListener('compositionend',update);
  function follow(detail){
    const row=panel.querySelectorAll('.pc-hit')[Math.max(selected,0)];
    row?.querySelector(detail?'.pc-hit-info':'.pc-hit-play')?.click();
  }
  field.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229||(!pending&&panel.hidden))return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const step=e.key==='ArrowDown'?1:-1;
      if(pending)pending.cursor=(pending.cursor??(step>0?-1:0))+step;
      else highlight(selected<0?(step>0?0:-1):selected+step);
    }else if(e.key==='Enter'){
      e.preventDefault();
      if(pending)pending.enter=e.shiftKey;
      else follow(e.shiftKey);
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='/'||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||isPhone()||!document.documentElement.dataset.creatorRoute||
      e.target.closest('input,textarea,select,[contenteditable]')||document.fullscreenElement||document.querySelector('dialog[open],.game-display-active,.cinema'))return;
    e.preventDefault();if(!active())header.querySelector('.studio-find')?.click();
  });
  let wasOpen=false;
  new MutationObserver(()=>{
    const open=active();
    if(wasOpen&&!open){
      close();
      personal=false;
      const {pcFinder,...other}=history.state||{};
      if(pcFinder?.path===route().raw)history.replaceState(other,'');
      // An ordinary close starts fresh. Only following a result saves a query for Back.
      if(header.closest('.hall')&&!document.querySelector('.pc-search-page')){
        field.value='';
        showKey();
      }
    }
    wasOpen=open;
  }).observe(header,{attributeFilter:['class']});
  return function restoreSearch(){
    const {pcFinder:previous,...other}=history.state||{};
    if(!previous||previous.path!==route().raw)return;
    if(isPhone()||previous.user!==currentUser()||!document.documentElement.dataset.creatorRoute){
      history.replaceState(other,'');
      return;
    }
    if(!active())header.querySelector('.studio-find')?.click();
    personal=previous.personal;
    field.value=previous.q;
    update(previous);
  };
}
