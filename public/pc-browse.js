import {t} from './i18n.js';
import {glyph} from './pc-icons.js';
import {artwork,arrangeArt} from './pc-art.js';
import {colors,genreLabels,genreIcon,icon,library,recent,likesOrder,spotlight,mountGalleryImages,tagsFor,discoverURL,dedupe} from './pc-gallery.js';
import {mountFeedImpressions} from './feed-impressions.js';
import {createFeedMediaRefresh,mergeGeneratedMedia} from './feed-media-refresh.js';
import {HOME_AREAS} from './homepage-rules.js';

export function browseMode(params) {
  // Keep global search, legacy work types, following, numbered pages and deep links.
  if(['q','page','following','source','type'].some(k=>params.has(k)))return '';
  if(params.has('sort')&&!['recommended','likes'].includes(params.get('sort')))return '';
  if(params.get('view')==='recent')return 'recent';
  if(params.get('category')==='game')return 'games';
  if(!params.has('category')&&!params.has('view')&&!params.has('sort'))return 'home';
  return '';
}
export function pickSlides(featured,available) {
  // Operations owns the leading slots. Only fill the rest from eligible results.
  const ordered=available.filter(w=>artwork.get(w.id)?.image).sort((a,b)=>artwork.get(a.id).priority-artwork.get(b.id).priority);
  return dedupe([...featured,...ordered,...available]).slice(0,7);
}
export function segment(items,active){
  return `<div class="pc-segment">${items.map(([key,label])=>`<button type="button" data-order="${key}" aria-pressed="${key===active}">${t(label)}</button>`).join('')}</div>`;
}
function showQuantity(node,count,heading){
  if(!count){node.replaceChildren();return;}
  const category=heading+'，';
  if(node.querySelector('b')?.textContent===String(count)){
    const label=node.querySelector('.srCategory');
    if(label&&label.textContent!==category)label.textContent=category;
    return;
  }
  const label=document.createElement('span');
  label.className='srCategory';
  label.textContent=category;
  const [before,after]=t('共 {count} 款',{count:'|'}).split('|');
  const value=document.createElement('b');
  value.textContent=count;
  node.replaceChildren(label,before,value,after);
}

function mountDice(root,dice,ui,items){
  let dialog;
  function surprise(){
    const available=items();
    if(!available.length)return;
    if(!dialog){
      dialog=document.createElement('dialog');dialog.className='pc-surprise surprise';dialog.setAttribute('aria-label',t('试试这款'));
      root.append(dialog);
      dialog.onclick=e=>{
        if(e.target===dialog||e.target.closest('.round'))dialog.close();
        else if(e.target.closest('.rollActions button'))surprise();
      };
    }
    const options=available.filter(w=>w.id!==dialog.dataset.id);
    const work=options[Math.floor(Math.random()*options.length)]||available[0];
    const {esc}=ui,href=ui.workHref(work);
    dialog.dataset.id=work.id;
    dialog.innerHTML=`<article><div class="dialoghead"><h2>${glyph.DiceFiveFill}${t('试试这款')}</h2><button class="round" aria-label="${t('关闭')}">${icon('close')}</button></div>
      ${ui.artFor(work).replace('class="boxArt','class="pc-cover boxArt')}
      <div class="rollName"><a href="${esc(href)}"><strong>${esc(work.name)}</strong></a>${ui.stats(work)}</div>
      <p>${esc(work.desc||'')}</p>
      <div class="rollActions">${available.length>1?`<button>${glyph.DiceFiveFill}${t('换一款')}</button>`:''}
      <a href="${esc(href+(work.category==='game'?'&play=1':''))}">${glyph.PlayFill}${t('立即玩')}</a></div></article>`;
    if(!dialog.open)dialog.showModal();
  }
  if(dice)dice.onclick=surprise;
  return ()=>dialog?.close();
}

// The existing favorites controller owns access, pagination, archived items,
// removal and retries. Reorder its live nodes without cloning bookmark buttons.
function emptyShelf(saved){
  const art=['featured-21','miner-deep','featured-22'];
  return `<div class="empty">
    <div class="stack" aria-hidden="true">${art.map(name=>`<img alt="" src="/assets/pc/${name}-large.webp">`).join('')}
      <b>${saved?glyph.BookmarkSimpleFill:glyph.ClockCounterClockwiseFill}</b>
    </div>
    <h2>${t(saved?'还没有收藏游戏':'还没玩过游戏')}</h2>
    <p>${t(saved?'点封面上的书签，就能把喜欢的游戏留在这里。':'玩过的游戏会留在这里，方便下次继续。')}</p>
    <a href="#${library}">${t('挑一款游戏')}${glyph.ArrowRight}</a>
  </div>`;
}

function revealSection(root){
  const el=root.querySelector('.discovery');
  if(el&&el.getBoundingClientRect().top<0)el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
export function savedTools(root,ui,user){
  const images=mountGalleryImages(root);
  const saved=history.state?.pcFavorites;
  let order=saved?.user===user&&saved.order==='likes'?'likes':'recent';
  let items=[],stopDice,bar,grid;
  function sort(){
    if(!grid)return;
    const nodes=new Map([...grid.children].map(el=>[el.dataset.workId,el]));
    const rows=order==='likes'?[...items].sort((a,b)=>ui.likesOf(b)-ui.likesOf(a)):items;
    rows.forEach((work,i)=>{
      const node=nodes.get(work.id);
      if(node&&node!==grid.children[i])grid.insertBefore(node,grid.children[i]||null);
    });
  }
  function update(works,list,{total,empty}){
    grid=list;items=works;
    grid?.classList.add('collection');
    if(!bar){
      const header=root.querySelector('.page-head');
      const shelf=document.createElement('div');shelf.className='browseWrap';
      const content=document.createElement('section');content.className='discovery';
      content.append(...root.children);shelf.append(content);root.append(shelf);
      header.classList.add('discoverTop');
      const title=header.querySelector('h1'),quantity=header.querySelector('.favorites-count');
      title.textContent=t('收藏');
      title.insertAdjacentHTML('afterbegin',glyph.BookmarkSimpleFill);
      quantity.classList.add('quantity');
      header.replaceChildren(title,quantity);
      bar=document.createElement('div');bar.className='pc-saved-tools';
      bar.innerHTML=`<button class="pc-dice dice">${glyph.DiceFiveFill}${t('随机挑一款')}</button>
        <label class="sorting">${glyph.SortAscending}<select aria-label="${t('游戏排序')}"><option value="recent">${t('最近收藏')}</option><option value="likes">${t('点赞最多')}</option></select>${glyph.CaretDown}</label>`;
      header.append(bar);
      stopDice=mountDice(root,bar.firstElementChild,ui,()=>items);
      const select=bar.querySelector('select');select.value=order;
      select.onchange=()=>{
        order=select.value;
        history.replaceState({...history.state,pcFavorites:{user,order}},'');
        sort();
        // Favorites owns the grid and its event handlers. Restart just its entrance.
        if(grid){
          grid.classList.remove('collection');
          void grid.offsetWidth;
          grid.classList.add('collection');
        }
        revealSection(root);
      };
    }
    if(empty)root.querySelector('.favorites-results').innerHTML=emptyShelf(true);
    if(items.length&&items.every(w=>w.category==='game'))showQuantity(root.querySelector('.favorites-count'),total,t('收藏'));
    bar.hidden=!items.length;
    if(order==='likes')sort();
  }
  return {update,dispose(){images();stopDice?.();}};
}

// Remember only controls, never API results. The history entry takes priority
// over the last selection for a list revisited via navigation.
export function mountBrowse(root,{r,api,user,ui,syncSocial,mode,creator,onWorks,restore,liked,replaceRoute}){
  const abort=new AbortController(),{signal}=abort,images=mountGalleryImages(root);
  const home=mode==='home',profile=mode==='profile',personal=mode==='recent',own=profile&&creator.id===user;
  let turn=0,likes=own&&r.params.get('tab')==='likes';
  const mood=Number(r.params.get('mood'));
  let genre=Number.isInteger(mood)&&genreLabels[mood]&&!profile&&!personal?mood:0;
  let works=[],total=0,cursor='',shown=home?12:48,loading=false,failed=false,stopHero,exposure,webExposure;
  let order=r.params.get('sort')==='likes'?'likes':profile?'newest':'recommended';
  const base=discoverURL(user);
  const read=(params)=>api(base+new URLSearchParams({type:'works',...params}),{signal});
  const media=createFeedMediaRefresh({api,getWorks:()=>works,onMedia:fresh=>{
    works=works.map(work=>mergeGeneratedMedia(work,fresh.find(w=>w.id===work.id)));draw();
  }});
  document.addEventListener('visibilitychange',()=>media.wake(),{signal});
  const requestedAt=performance.now();
  let key=JSON.stringify([user,r.raw]);
  const saved=history.state?.pcBrowse?.key===key?history.state.pcBrowse:null;
  let spot=saved?.spot;
  function remember(){
    if(signal.aborted||(location.hash.slice(1)||'/')!==r.raw)return;
    if(mode==='games'){
      if(genre)r.params.set('mood',genre);else r.params.delete('mood');
      if(order==='likes')r.params.set('sort','likes');else r.params.delete('sort');
      replaceRoute(r);
      key=JSON.stringify([user,r.raw]);
    }
    const state={key,order,genre,shown,spot,serverOrder};
    history.replaceState({...history.state,pcBrowse:state},'');
  }
  const label=profile?'全部作品':personal?'最近玩过':home?'探索游戏':'游戏库';
  const link=(tab)=>{
    const query=new URLSearchParams(r.params);query.delete('sort');
    if(tab)query.set('tab',tab);else query.delete('tab');
    return ui.esc('#'+r.path+(query.size?'?'+query:''));
  };
  const heading=home?'h2':'h1';
  const options=[[profile?'newest':'recommended',profile?'默认顺序':personal?'最近玩过':'推荐顺序'],['likes','点赞最多']];
  const shelfControl=()=>likes?`<span class="privateShelf">${glyph.LockSimpleRegular}${t('仅自己可见')}</span>`:segment(options,order).replace('pc-segment','pc-segment workOrder');
  root.innerHTML=`${home?'<section class="pc-hero featured" aria-busy="true"><div class="stage"></div></section>':''}
    <div class="${profile?'profileShelf':'browseWrap'}">
    <section class="pc-library ${profile?'':'discovery'}${mode==='games'?' pc-games':''}" id="pc-explore">
      <div class="${profile?'shelfHead':'discoverTop'}">
        ${own?`<div class="shelfTabs pc-tabs" role="tablist" aria-label="${t('我的游戏')}"><a role="tab" tabindex="${likes?-1:0}" href="${link('')}" aria-selected="${!likes}" ${likes?'':'aria-current="page"'}>${t(label)}</a><a role="tab" tabindex="${likes?0:-1}" href="${link('likes')}" aria-selected="${likes}" ${likes?'aria-current="page"':''}>${t('喜欢')}</a></div>`:`<${profile?'h2':heading} class="${profile?'worksTitle':''}">${t(label)}</${profile?'h2':heading}>`}
        ${profile?shelfControl():`<span class="pc-total quantity" role="status"></span>
        <button class="pc-dice dice" hidden>${glyph.DiceFiveFill}${t('随机挑一款')}</button>
        <label class="sorting">${glyph.SortAscending}<select aria-label="${t('游戏排序')}">${options.map(([value,name])=>`<option value="${value}">${t(name)}</option>`).join('')}</select>${glyph.CaretDown}</label>`}
      </div>
      ${profile||personal?'':`<div class="moods"><div class="rail pc-rail" role="group" aria-label="${t('选择玩法')}">${genreLabels.map((name,i)=>`<button style="--mood:${colors[i]}" data-genre="${i}" aria-pressed="${genre===i}">${i?`<i aria-hidden="true" class="prize art${i}"></i>`:glyph.GameControllerFill}${t(name)}</button>`).join('')}</div></div>`}
      <div class="pc-grid collection${profile&&!likes?' ownGames':''}"></div><div class="pc-feedback" role="status">${t('正在加载…')}</div>
      ${home?`<a class="pc-more expandList" href="#${library}">${t('浏览游戏库')} ${glyph.ArrowRight}</a>`:''}
    </section></div>${home?'<section class="pc-websites" hidden></section>':''}`;
  let grid=root.querySelector('.pc-grid'),previousGenre,previousOrder;
  const feedback=root.querySelector('.pc-feedback'),dice=root.querySelector('.pc-dice');
  const rail=root.querySelector('.pc-rail'),select=root.querySelector('.sorting select');
  const tabs=root.querySelector('.shelfTabs');
  if(tabs){
    const anchors=[...tabs.querySelectorAll('a')];
    grid.setAttribute('role','tabpanel');
    grid.id='profileGames';
    anchors.forEach(a=>a.setAttribute('aria-controls',grid.id));
    tabs.addEventListener('keydown',e=>{
      if(e.metaKey||e.ctrlKey||e.altKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      e.preventDefault();
      const index=e.key==='Home'?0:e.key==='End'?1:1-anchors.indexOf(e.target);
      anchors[index].focus({preventScroll:true});
      anchors[index].click();
    },{signal});
    tabs.addEventListener('click',e=>{
      const link=e.target.closest('a');
      if(!link||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
      e.preventDefault();
      if(link.matches('[aria-current]'))return;
      // Keep the mast, tab focus and underline alive, changing only the keyed shelf.
      likes=link===anchors[1];
      if(likes)r.params.set('tab','likes');else r.params.delete('tab');
      replaceRoute(r);
      key=JSON.stringify([user,r.raw]);
      anchors.forEach(a=>{
        const active=a===link;
        a.tabIndex=active?0:-1;
        a.setAttribute('aria-selected',String(active));
        if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
      });
      tabs.nextElementSibling.outerHTML=shelfControl();
      turn++;
      loading=false;works=[];cursor='';shown=48;
      grid.classList.toggle('ownGames',!likes);
      grid.hidden=true;
      remember();
      void next();
      draw();
    },{signal});
  }
  if(rail){
    const el=rail.parentElement,hall=root.closest('.hall'),header=document.querySelector('.site-header');
    let pivot=0;
    const reveal=()=>{hall.classList.remove('reading');pivot=scrollY;};
    function stick(){
      if(home){
        el.classList.toggle('short',el.parentElement.getBoundingClientRect().top< -el.previousElementSibling.offsetHeight-12);
        return;
      }
      const y=scrollY,bottom=el.previousElementSibling.getBoundingClientRect().bottom,compact=bottom<=header.offsetHeight+1;
      el.classList.toggle('short',compact);
      if(!compact||bottom>6||header.matches(':has(.accountLinks:not([hidden]),:focus-visible),.search-open'))return reveal();
      if(hall.classList.contains('reading')){
        pivot=Math.max(pivot,y);
        if(pivot-y>35)reveal();
      }else{
        pivot=Math.min(pivot,y);
        if(y-pivot>=28){hall.classList.add('reading');pivot=y;}
      }
    }
    header.addEventListener('focusin',reveal,{signal});
    window.addEventListener('scroll',stick,{signal,passive:true});
    window.addEventListener('resize',stick,{signal});
    stick();
  }
  let available=[],serverOrder,restored=false;
  function draw(){
    available=works.filter(work=>(!likes||liked(work))&&(!genre||tagsFor(work).includes(genre)));
    if(likes){
      const ranks=new Map(likesOrder(user).map((id,i)=>[id,i]));
      available.sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity));
    }else if(order==='likes')available.sort((a,b)=>ui.likesOf(b)-ui.likesOf(a));
    if(dice){
      dice.hidden=!available.length;
      // Match the distinct keys of the heading, counter and collection in Discovery.
      if(previousGenre!==genre){
        const before=root.querySelector('.pc-library '+heading);
        const title=previousGenre===undefined?before:before.cloneNode(false);
        title.textContent=t(genre?genreLabels[genre]:label);
        if(personal)title.insertAdjacentHTML('afterbegin',glyph.ClockCounterClockwiseFill);
        if(previousGenre!==undefined)before.replaceWith(title);
      }
      if(!grid.hidden&&previousGenre!==undefined&&(previousGenre!==genre||previousOrder!==order)){
        exposure?.dispose();exposure=null;
        const nextGrid=grid.cloneNode(false);
        grid.replaceWith(nextGrid);
        grid=nextGrid;
      }
      previousGenre=genre;
      previousOrder=order;
      select.value=order;select.parentElement.hidden=!available.length;
      const count=cursor?(!genre&&!personal?total:0):available.length;
      showQuantity(root.querySelector('.pc-total'),count,t(genre?genreLabels[genre]:label));
      if(!home)document.title=t(genre?genreLabels[genre]:label)+' · TryMe';
    }
    const workOrder=root.querySelector('.workOrder');
    if(workOrder)workOrder.hidden=available.length<2;
    grid.hidden=!available.length;
    grid.innerHTML=available.slice(0,shown).map(work=>ui.tile(work,{creator:!profile||likes,from:r.raw})).join('');
    if(!profile&&!personal){
      if(!exposure)exposure=mountFeedImpressions(grid,{api,userId:user,sort:order});
      else exposure.refresh();
    }
    const more=available.length>shown||cursor;
    const empty=likes?'还没有喜欢的作品':personal?'还没有玩过游戏':profile?'还没有发布作品':'没有匹配的游戏';
    feedback.innerHTML=loading?t('正在加载…'):failed?`${t('加载失败，请重试。')} <button data-next>${t('重试')}</button>`:
      !available.length&&!cursor&&personal?emptyShelf(false):
      !available.length&&!cursor?`<p>${t(empty)}</p>${likes?`<a href="#${library}">${t('浏览游戏库')}</a>`:''}`:
      more&&(!home||!available.length)?`<button data-next>${t('继续加载')}</button>`:'';
    const moreLink=root.querySelector('.pc-more');
    if(moreLink){
      moreLink.firstChild.textContent=(!more?t('浏览游戏库'):genre?t('查看全部「{genre}」游戏',{genre:t(genreLabels[genre])}):t('查看全部游戏'))+' ';
      moreLink.href='#'+library+(more&&genre?'&mood='+genre:'')+(more&&order==='likes'?'&sort=likes':'');
    }
  }
  function sortBy(value){
    if(order===value)return;
    order=value;
    root.querySelectorAll('[data-order]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.order===order));
    exposure?.dispose();exposure=null;
    if(!personal&&(cursor||serverOrder==='likes')){
      works=[];cursor='';shown=home?12:48;
      void next();
    }
    remember();draw();revealSection(root);
  }
  select?.addEventListener('change',()=>sortBy(select.value),{signal});
  const stopDice=mountDice(root,dice,ui,()=>available);
  root.addEventListener('click',e=>{
    const target=e.target.closest('button');if(!target)return;
    if(target.hasAttribute('data-next')){
      if(loading)return;
      const fetchPage=failed||available.length<=shown;
      if(!failed)shown+=24;
      if(fetchPage)void next();
      remember();draw();
    }
    if(target.hasAttribute('data-genre')){
      revealSection(root);
      if(genre===Number(target.dataset.genre))return;
      genre=Number(target.dataset.genre);shown=home?12:48;
      root.querySelectorAll('[data-genre]').forEach(b=>b.setAttribute('aria-pressed',b===target));
      remember();draw();
    }
    if(target.hasAttribute('data-order'))sortBy(target.dataset.order);
  },{signal});
  if(saved&&genreLabels[saved.genre]){
    genre=saved.genre;order=saved.order;shown=saved.shown;
    if(select)select.value=order;
    root.querySelectorAll('[data-genre]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.genre)===genre));
    root.querySelectorAll('[data-order]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.order===order));
  }
  async function next(){
    if(loading)return;
    const run=turn;
    loading=true;failed=false;
    const first=!works.length;
    root.querySelectorAll('[data-order]').forEach(button=>button.disabled=true);
    // A local likes sort is stable. Restore its original tie order when
    // returning from a game, including the curated order of the home shelf.
    if(first)serverOrder=(!restored&&saved?.order===order?saved.serverOrder:null)||order;
    const ids=personal?recent(user||'guest'):[];
    const params={limit:'48',type:'works',sort:serverOrder,...profile?likes?{}:{author:creator.id}:{category:'game',device:'desktop'}};
    try{
      let pages=0;
      do {
        const url=base+new URLSearchParams({...params,...cursor?{cursor}:{}});
        const data=personal?{works:(await Promise.all(ids.slice(Number(cursor),Number(cursor)+8).map(async id=>{
          try{return (await api((user?'/api/works/':'/api/public/works/')+encodeURIComponent(id),{signal})).work;}
          catch(error){if([403,404,410].includes(error.status))return null;throw error;}
        }))).filter(Boolean),nextCursor:Number(cursor)+8<ids.length?String(Number(cursor)+8):''}:await api(url,{signal});
        if(signal.aborted||run!==turn)return;
        data.works.forEach(work=>syncSocial(work,requestedAt));
        const batch=mode==='games'&&serverOrder==='recommended'?arrangeArt(data.works,'games'):data.works;
        works=dedupe([...works,...batch]);cursor=data.nextCursor||'';total=Number(data.total)||0;
        if(!personal)media.watch(url,data.works);
        pages++;
      }while(cursor&&(likes||personal||genre||works.length<shown)&&pages<5);
      if(first&&home&&!stopHero){
        const [featured,shelf]=await Promise.all([featuredRequest,gamesRequest]);
        if(signal.aborted)return;
        const picks=pickSlides(featured.works||[],works);
        if(picks.length){
          const curated=shelf.works||[];
          curated.forEach(w=>syncSocial(w,requestedAt));
          works=arrangeArt(dedupe([...curated,...works]),'home',curated);
          const promoted=new Set(picks.map(w=>w.id));
          if(works.length>=picks.length+shown)works.sort((a,b)=>Number(promoted.has(a.id))-Number(promoted.has(b.id)));
          picks.forEach(w=>syncSocial(w,requestedAt));
          const hero=root.querySelector('.pc-hero');hero.hidden=false;
          stopHero=spotlight(hero,picks,ui,{api,user,from:r.raw,sort:featured.sort||'likes',title:featured.title,spot,onPick:id=>{spot=id;remember();}});
        }
      }
      if(profile&&!likes)onWorks?.(works);
    }catch(error){if(!signal.aborted&&run===turn)failed=true;}
    finally{
      if(!signal.aborted&&run===turn){
        loading=false;
        if(home){
          const hero=root.querySelector('.pc-hero');
          hero.removeAttribute('aria-busy');
          if(!stopHero&&!hero.hidden){
            hero.hidden=true;
            root.dispatchEvent(new Event('spotlightchange',{bubbles:true}));
          }
        }
        root.querySelectorAll('[data-order]').forEach(button=>button.disabled=false);
        draw();
        if(!restored&&!failed){restored=true;restore?.();}
      }
    }
  }
  const gamesRequest=home&&read({shelf:'game',category:'game',sort:'recommended',device:'desktop',limit:HOME_AREAS.game}).catch(()=>({}));
  const featuredRequest=home&&read({shelf:'featured',sort:'likes',device:'desktop',limit:HOME_AREAS.featured}).catch(()=>({}));
  if(home)read({shelf:'website',category:'website',sort:'recommended',device:'desktop',limit:HOME_AREAS.website}).then(data=>{
    if(signal.aborted||!data.works?.length)return;
    const web=root.querySelector('.pc-websites');web.hidden=false;
    data.works.forEach(w=>syncSocial(w,requestedAt));
    web.innerHTML=`<div class="pc-heading"><h2>${t('网站灵感')}</h2><a href="#/feed?category=website&view=all">${t('查看全部网站')} ${icon('arrow')}</a></div><div class="pc-grid">${data.works.map(w=>ui.tile(w)).join('')}</div>`;
    webExposure=mountFeedImpressions(web.querySelector('.pc-grid'),{api,userId:user,sort:'recommended'});
  }).catch(()=>{});
  grid.hidden=true;
  void next();
  return {dispose(){abort.abort();images();media.dispose();stopHero?.();exposure?.dispose();webExposure?.dispose();stopDice();},refresh:draw};
}
