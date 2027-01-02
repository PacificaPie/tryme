import {getLocale,registerMessages,t} from './i18n.js';
import {glyph} from './pc-icons.js';
import {genreIcon,genreLabels,library,picture,recent,tagsFor,discoverURL,dedupe} from './pc-gallery.js';
import {artwork} from './pc-art.js';
import {safeCover} from './work-tiles.js';
import {workText} from './work-localization.js';
import {mountFeedImpressions} from './feed-impressions.js';
import {createFeedMediaRefresh,mergeGeneratedMedia} from './feed-media-refresh.js';

registerMessages({
  '选择 HTML 文件':'Choose HTML file','草稿箱':'Drafts','已公开':'Public','件已发布作品':'published works','搜索我的游戏':'Search my games',
  '适合手机的游戏':'Games for mobile','暂无适合手机的游戏':'No mobile games yet',
  '清除搜索':'Clear search','看全部':'See all','没有找到适合手机的游戏':'No matching mobile games',
  '游戏推荐':'Featured games','编辑游戏信息':'Edit game details',
  '游戏已发布':'Game published',
});

// Search and likes are global server lists. Apply the same device guard to
// every page, including curated slots and stale, unmarked legacy records.
export const phoneGame = work => work?.category==='game' && ['mobile','both'].includes(work.devices);
export function phoneQuery(params){
  const q=(params.get('q')||'').trim().slice(0,100);
  const mode=q?'search':params.get('view')==='recent'?'recent':
    params.get('category')==='game'||params.get('view')==='all'?'games':'home';
  const mood=Number(params.get('mood'));
  return {mode,q,mood:mode==='games'&&Number.isInteger(mood)&&genreLabels[mood]?mood:0,
    order:mode==='games'&&params.get('sort')==='likes'?'likes':'recommended'};
}

// Store only short-lived list visits, never history or search results on disk.
const visits=new Map();
export function clearPhoneVisits(){visits.clear();}

function poster(work,esc,hero,first){
  let src=hero?picture(work):safeCover(work.coverUrl);
  if(src&&!hero){
    const url=new URL(src);
    url.searchParams.set('aspect','portrait');
    src=url.href;
  }
  return `<span class="mh-art">
    <span aria-hidden="true">${workText('name',work.name,esc)}</span>
    ${src?`<img src="${esc(src)}" alt="" decoding="async" ${first?'fetchpriority="high"':'loading="lazy"'}>`:''}
  </span>`;
}

function slide(work,ui,index){
  const {esc}=ui,href=ui.workHref(work);
  const line=getLocale()==='en'?work.desc:artwork.get(work.id)?.line||work.desc;
  const play=work.source==='html';
  return `<article data-work-id="${esc(work.id)}" class="mh-slide">
    <a class="mh-poster${artwork.get(work.id)?.image?' mh-wide':''}" href="${esc(href)}" aria-label="${esc(t('游戏详情')+' · '+work.name)}">${poster(work,esc,true,index===0)}</a>
    <div class="mh-caption">
      <div><h2><a href="${esc(href)}">${workText('name',work.name,esc)}</a></h2>
      ${line?`<p>${workText('desc',line,esc)}</p>`:work.authorId?ui.author(work):''}</div>
      <a class="mh-play" href="${esc(href+(play?'&play=1':''))}">${play?glyph.PlayFill:''}${t(play?'立即玩':'详情')}</a>
    </div>
  </article>`;
}

function tile(work,ui){
  const {esc}=ui,href=esc(ui.workHref(work));
  return `<article class="mh-game" data-work-id="${esc(work.id)}" role="listitem">
    <a class="work-entry" href="${href}" aria-label="${esc(t('游戏详情')+' · '+work.name)}">${poster(work,esc)}</a>
    <div class="mh-name"><a href="${href}">${workText('name',work.name,esc)}</a>${ui.favorite(work)}</div>
    <div class="mh-by">${work.authorId?ui.author(work):`<span class="byline"><span>${esc(work.authorName||t("创作者"))}</span></span>`}${ui.stats(work)}</div>
  </article>`;
}

function mountSlides(section,list,{api,user,ui,sort,visit}){
  section.innerHTML=`<div class="mh-track feed-hero" role="group" aria-label="${t('游戏推荐')}">${list.map((work,i)=>slide(work,ui,i)).join('')}</div>
    ${list.length>1?`<div class="mh-picks">${list.map((w,i)=>`<button type="button" aria-label="${ui.esc(w.name)}" data-slide="${i}"></button>`).join('')}</div>`:''}`;
  const track=section.querySelector('.mh-track'),picks=[...section.querySelectorAll('button')];
  function update(){
    const step=list.length>1?track.children[1].offsetLeft-track.children[0].offsetLeft:track.clientWidth;
    const index=Math.round(track.scrollLeft/step);
    if(!list[index])return;
    visit.spot=index;
    picks.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
  }
  function show(index,instant=false){
    const target=track.children[index];
    if(!target)return;
    track.scrollTo({left:target.offsetLeft-track.firstElementChild.offsetLeft,
      behavior:instant||matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  }
  track.onscroll=update;
  picks.forEach((b,i)=>b.onclick=()=>show(i));
  show(visit.spot,true);
  update();
  return mountFeedImpressions(track,{api,userId:user,sort,host:section});
}

export function mountPhoneHall(root,{r,user,ui:gallery,api,syncSocial,restore,search}){
  const ui={...gallery,author:work=>gallery.author(work,r.raw)};
  const {esc}=ui,base=discoverURL(user),owner=user||'guest';
  const lifetime=new AbortController(),{signal}=lifetime;
  const html=document.documentElement;
  const {mode,q,order,mood}=phoneQuery(r.params);
  const home=mode==='home',games=mode==='games',personal=mode==='recent';
  const label=t(home?'探索游戏':games?'游戏库':personal?'最近玩过':'搜索结果');
  const ids=personal?recent(owner):[];
  const key=JSON.stringify([owner,mode,q,order,mood]);
  let visit=personal?null:visits.get(key);
  if(!visit||Date.now()-visit.at>180000)visit={at:Date.now(),works:[],pages:[],spot:0};
  let timer,composing=false,restored=false,slides,exposure,loading=false,failed=false;
  const media=createFeedMediaRefresh({api,getWorks:()=>visit.works,onMedia:fresh=>{
    if(signal.aborted)return;
    const byId=new Map(fresh.map(w=>[w.id,w]));
    visit.works=visit.works.map(w=>mergeGeneratedMedia(w,byId.get(w.id)));
    visit.picks=visit.picks?.map((work,i)=>{
      const next=mergeGeneratedMedia(work,byId.get(work.id));
      if(next!==work&&!artwork.get(work.id)?.image){
        feature.querySelectorAll('.mh-poster')[i].innerHTML=poster(next,esc,true,i===visit.spot);
      }
      return next;
    });
    draw();
  }});
  document.addEventListener('visibilitychange',()=>media.wake(),{signal});
  if(search.value.trim()!==q)search.value=q;
  const searching=r.params.has('q');
  html.classList.toggle('finding',searching);
  document.querySelector('#phone-find')?.setAttribute('aria-expanded',String(searching));
  document.title=label+' · TryMe';
  root.classList.add('mh');
  root.dataset.mode=mode;
  root.innerHTML=`
    <section class="mh-feature" hidden></section>
    <div class="mh-heading"><h1>${home?glyph.GameControllerFill:''}${label}</h1>
      ${home?`<a href="#${library}">${t('看全部')}${glyph.CaretRight}</a>`:''}
      ${games?`<label>${glyph.SortAscending}<select aria-label="${t('游戏排序')}">
        <option value="recommended">${t('推荐顺序')}</option>
        <option value="likes">${t('点赞最多')}</option></select>${glyph.CaretDown}</label>`:''}
    </div>
    ${games?`<nav class="mh-moods" aria-label="${t('选择玩法')}">${genreLabels.map((name,i)=>
      `<a data-genre="${i}" ${mood===i?'aria-current="page"':''} href="#${library}${i?'&mood='+i:''}${order==='likes'?'&sort=likes':''}">${genreIcon(i)}${t(name)}</a>`).join('')}</nav>`:''}
    <div class="mh-list" role="list" aria-label="${t('适合手机的游戏')}"></div>
    <div class="mh-status" role="status"></div>
    <button id="load-works" class="button" hidden></button>`;
  const feature=root.querySelector('.mh-feature'),grid=root.querySelector('.mh-list');
  const status=root.querySelector('.mh-status'),more=root.querySelector('#load-works');
  const select=root.querySelector('select'),rail=root.querySelector('.mh-moods');
  if(select){
    select.value=order;
    select.onchange=()=>{location.hash=library+(mood?'&mood='+mood:'')+(select.value==='likes'?'&sort=likes':'');};
    const current=rail.querySelector('[aria-current]');
    rail.scrollLeft=current.offsetLeft-(rail.clientWidth-current.offsetWidth)/2;
  }
  function searchNow(){
    clearTimeout(timer);
    if(composing||signal.aborted)return;
    const value=search.value.trim();
    if(value===q)return;
    const hash='#/feed?q='+encodeURIComponent(value);
    if(searching)location.replace(hash);
    else location.hash=hash;
  }
  function schedule(){
    clearTimeout(timer);
    if(!composing)timer=setTimeout(searchNow,280);
  }
  search.addEventListener('input',schedule,{signal});
  search.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);},{signal});
  search.addEventListener('compositionend',()=>{composing=false;schedule();},{signal});
  search.form.addEventListener('submit',event=>{
    event.preventDefault();
    if(!composing){searchNow();search.blur();}
  },{signal});
  root.addEventListener('load',event=>{
    const image=event.target;
    if(!image.matches?.('.mh-art img'))return;
    const ratio=image.naturalWidth/image.naturalHeight;
    if(ratio>=1.5&&ratio<=1.8)image.classList.add('mh-fit');
    if(ratio<1){
      image.parentElement.classList.add('mh-portrait');
      image.parentElement.style.setProperty('--poster','url('+JSON.stringify(image.src)+')');
    }
  },{capture:true,signal});
  root.addEventListener('error',event=>{
    const image=event.target;
    if(!image.matches?.('.mh-art img'))return;
    const url=new URL(image.src);
    if(url.searchParams.has('aspect')){
      url.searchParams.delete('aspect');
      image.src=url.href;
    }else image.remove();
  },{capture:true,signal});

  function matches(work){return !mood||tagsFor(work).includes(mood);}
  function draw(){
    if(signal.aborted)return;
    const picks=visit.picks||[];
    if(!slides&&picks.length){
      feature.hidden=false;
      slides=mountSlides(feature,picks,{api,user,ui,sort:visit.sort,visit});
    }
    const promoted=new Set(picks.map(w=>w.id));
    const list=visit.works.filter(w=>!promoted.has(w.id)&&matches(w));
    root.querySelector('.mh-heading').hidden=home&&!!picks.length&&!list.length;
    // Keep focused buttons, decoded images and active impression timers on append.
    for(const [i,work] of list.entries()){
      const el=grid.children[i];
      if(el?.dataset.workId===work.id&&el.dataset.cover===(work.coverUrl||''))continue;
      if(el)el.outerHTML=tile(work,ui);
      else grid.insertAdjacentHTML('beforeend',tile(work,ui));
      grid.children[i].dataset.cover=work.coverUrl||'';
    }
    if(list.length&&!personal){
      if(!exposure)exposure=mountFeedImpressions(grid,{api,userId:user,sort:order,host:root});
      else exposure.refresh();
    }
    grid.setAttribute('aria-busy',String(loading));
    more.hidden=!failed&&!visit.cursor;
    more.disabled=loading;
    more.textContent=t(loading?'正在加载…':failed?'重试':'加载更多');
    status.textContent=failed?t('游戏加载失败'):loading?t('正在加载游戏…'):'';
    if(!failed&&!loading&&!visit.cursor&&!list.length&&!picks.length){
      const empty=personal?'还没玩过游戏':q||mood?'没有找到适合手机的游戏':'暂无适合手机的游戏';
      status.innerHTML=`<div class="mh-empty">${personal?glyph.ClockCounterClockwiseFill:glyph.GameControllerFill}
        <h2>${t(empty)}</h2>${personal?`<p>${t('玩过的游戏会留在这里，方便下次继续。')}</p>`:''}
        <a class="mh-play" href="#${home?'/publish':library}">${t(home?'发布游戏':q?'清除搜索':mood?'全部玩法':'挑一款游戏')}</a></div>`;
    }
    if(!restored&&!failed&&!loading){restored=true;restore();}
  }
  async function readRecent(start){
    // Resolve IDs against current visibility. A removed game must not blank the list.
    const list=await Promise.all(ids.slice(start,start+8).map(async id=>{
      try{return (await api((user?'/api/works/':'/api/public/works/')+encodeURIComponent(id),{signal})).work;}
      catch(error){if([403,404,410].includes(error.status))return null;throw error;}
    }));
    return {works:list,nextCursor:start+8<ids.length?String(start+8):''};
  }
  async function load(){
    if(loading||signal.aborted)return;
    loading=true;failed=false;
    more.disabled=true;
    grid.setAttribute('aria-busy','true');
    status.textContent=t('正在加载游戏…');
    const requestedAt=performance.now();
    try{
      const featured=home&&!visit.ready?api(base+'shelf=featured&device=mobile',{signal,timeoutMs:1800}).catch(()=>null):null;
      let pages=0;
      do{
        const params=new URLSearchParams({type:'works',category:'game',device:'mobile',sort:order,limit:q||mood?'48':'24'});
        if(q)params.set('q',q);
        if(visit.cursor)params.set('cursor',visit.cursor);
        const url=base+params;
        const data=personal?await readRecent(Number(visit.cursor||0)):await api(url,{signal});
        if(signal.aborted)return;
        const batch=data.works.filter(phoneGame);
        for(const work of batch)syncSocial(user?work:{...work,likedByMe:false},requestedAt);
        visit.works=dedupe([...visit.works,...batch]);
        if(!personal){media.watch(url,batch);visit.pages.push({url,ids:batch.map(w=>w.id)});}
        visit.cursor=data.nextCursor||'';
        pages++;
        if(batch.some(matches))break;
      }while(visit.cursor&&pages<4);
      if(home&&!visit.ready){
        const shelf=await featured;
        if(signal.aborted)return;
        const featuredWorks=(shelf?.works||[]).filter(phoneGame);
        const choices=featuredWorks.length?featuredWorks:visit.works;
        const count=Math.min(5,Math.max(1,visit.works.length-2));
        visit.picks=dedupe(choices).slice(0,count);
        visit.sort=featuredWorks.length?shelf.sort:'recommended';
      }
      visit.ready=true;
      if(!personal){
        visits.delete(key);visits.set(key,visit);
        while(visits.size>6)visits.delete(visits.keys().next().value);
      }
    }catch{failed=true;}
    finally{loading=false;draw();}
  }
  more.onclick=load;
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    if(!failed&&visit.cursor&&entries.some(e=>e.isIntersecting))void load();
  },{rootMargin:'240px'}):null;
  observer?.observe(more);
  if(visit.ready){
    for(const page of visit.pages)media.watch(page.url,visit.works.filter(w=>page.ids.includes(w.id)));
    draw();
  }else void load();
  return {dispose(){
    lifetime.abort();clearTimeout(timer);media.dispose();observer?.disconnect();slides?.dispose();exposure?.dispose();
  }};
}
