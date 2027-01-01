import {registerMessages,t,getLocale} from './i18n.js';
import {artwork} from './pc-art.js';
import {isCardId} from './public-card-links.js';
import {playIcon,safeCover,authorHref} from './work-tiles.js';
import {glyph} from './pc-icons.js';
import {avatarContent} from './avatars.js';
import {workText} from './work-localization.js';
import {mountFeedImpressions} from './feed-impressions.js';
import {safePreviewURL} from './video-preview.js';

registerMessages({
  '支持电脑和手机':'Desktop & mobile','仅电脑':'Desktop','仅手机':'Mobile','设备未标注':'Devices unspecified','在站内玩':'Hosted game','外链游戏':'External game',
  '重新加载封面':'Reload cover','我的主页':'My profile','{name} 的主页':"{name}'s profile",
  '收藏游戏':'Save game','仅自己可见':'Only you','我的游戏':'My games','公开游戏':'Public games','获赞':'Likes received','更多操作':'More actions','游戏详情':'Game details','查看原封面':'Original cover','查看精选横幅':'Featured artwork','最近玩过':'Recently played','游戏库':'Games','探索游戏':'Explore games','全部玩法':'All games',
  '轻松解压':'Relax','挑战手速':'Reflexes','动动脑筋':'Puzzles','和朋友玩':'Multiplayer','模拟经营':'Simulation','沉浸剧情':'Story',
  '猜你喜欢':'For you','立即玩':'Play now','试试这款':'Try this game','换一款':'Try another','随机挑一款':'Surprise me',
  '最近收藏':'Recently saved','推荐顺序':'Recommended','默认顺序':'Default','点赞最多':'Most liked','最新发布':'Newest','喜欢':'Likes',
  '筛选与搜索':'Browse all','还没有玩过游戏':'No recently played games','还没有喜欢的游戏':'No likes yet',
  '上一款':'Previous game','下一款':'Next game','没有匹配的游戏':'No matching games','游戏排序':'Game order',
  '查看全部游戏':'View all games','查看全部「{genre}」游戏':'View all {genre} games','浏览游戏库':'Browse games','选择玩法':'Genre','上一组':'Previous','下一组':'Next','浏览更多作品':'Explore more',
  '更多筛选':'More filters','清空记录':'Clear history','移除记录':'Remove from history','撤销':'Undo','共 {count} 款':'{count} games',
  '挑一款游戏':'Pick a game','还没玩过游戏':'No games played yet','还没有收藏游戏':'No games saved yet',
  '玩过的游戏会留在这里，方便下次继续。':'Your recent games will appear here.',
  '点封面上的书签，就能把喜欢的游戏留在这里。':'Use the bookmark on a cover to save a game here.',
  '继续加载':'Load more','加载失败，请重试。':'Unable to load. Please retry.','发现更多':'Discover more'
});

export const pcSurface = path => path==='/feed'?'discover':path==='/favorites'?'favorites':
  path.startsWith('/author/')?'profile':path.startsWith('/work/')?'detail':
  path.startsWith('/card/')||path.startsWith('/cards/')&&isCardId(path.slice(7))?'card':'';
import {gameplayLabels,isGameplay} from './gameplay.js';
export const genreLabels=['全部玩法',...Object.values(gameplayLabels)];
export const colors=['#3b88ff','#06b48f','#ed5036','#0c93eb','#de4276','#f49816','#885bf7'];
const genres=[/休闲|解压|放松|casual|relax/i,/动作|射击|弹幕|竞速|手速|shooter|action/i,/益智|策略|解谜|塔防|puzzle|strategy/i,/联机|多人|双人|multiplayer/i,/经营|模拟|养成|simulation/i,/剧情|故事|冒险|story|adventure/i];
export function tagsFor(work){
  if(work.category&&work.category!=='game')return [];
  if(work.category==='game'&&isGameplay(work.gameplay))return [Object.keys(gameplayLabels).indexOf(work.gameplay)+1];
  return artwork.get(work.id)?.tags ?? genres.flatMap((re,i)=>re.test([work.name,work.desc,work.playDescription].join(' '))?[i+1]:[]);
}
const paths={
  left:'m14.5 5-7 7 7 7',right:'m9.5 5 7 7-7 7',down:'m5 9 7 7 7-7',close:'M5 5l14 14M5 19 19 5',
  heart:'M12 21S2.5 15.2 2.5 8.7C2.5 3 9 1.7 12 6c3-4.3 9.5-3 9.5 2.7C21.5 15.2 12 21 12 21Z',pad:'M8 5h8c4 0 5 4 6 12 0 3-3 3-5 0l-2-2H9l-2 2c-2 3-5 3-5 0C3 9 4 5 8 5ZM6 10h4m-2-2v4m7-1h.2m2.3-2h.2',
  dice:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM7.7 8H8m8 0h.3m-4.4 4h.2m-4.4 4H8m8 0h.3',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',arrow:'M4 12h16m-7-7 7 7-7 7',refresh:'M20 4v6h-6m6 0a8.3 8.3 0 1 0-2 8',wide:'M3 5h18v14H3z',
  card:'M3 5h18v14H3zM7 9h3v3H7zM7 15h3m4-5h4m-4 4h3',exit:'M11 3H4v18h7M9 12h12m-5-5 5 5-5 5'
};
export const icon=name=>`<svg class="pc-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const genreIcon=i=>i?`<i aria-hidden="true" class="pc-genre-art" style="background-position:${(i-1)%3*50}% ${i>3?100:0}%"></i>`:icon('pad');
export const library='/feed?category=game&view=all';
export function artworkMark(work){
  const art=artwork.get(work.id);
  if(!art?.image||getLocale()==='en')return '';
  const i=art.mark;
  return `background-image:url('/assets/pc/${i<0?'mark-deep':'featured-logos'}-large.webp');`+
    (i<0?'':`background-size:200% 300%;background-position:${i%2*100}% ${Math.floor(i/2)*50}%;aspect-ratio:1.5`);
}
export const picture=work=>artwork.get(work.id)?.image?'/assets/pc/'+artwork.get(work.id).image:safeCover(work.coverUrl);
export const discoverURL=user=>(user?'/api/discover?':'/api/public/discover?');
export const dedupe=list=>[...new Map(list.map(item=>[item.id,item])).values()];
export const historyKey=owner=>'tryme:pc:recent:v1:'+owner;
// Only the ordering hint is local. Membership comes from the current account.
const likesKey=owner=>'tryme:pc:likes:v1:'+owner;
export function likesOrder(owner){
  try{
    const ids=JSON.parse(localStorage.getItem(likesKey(owner)));
    return Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[];
  }catch{return [];}
}
export function recordLike(owner,id,liked){
  if(!owner)return;
  const ids=likesOrder(owner).filter(key=>key!==id);
  if(liked)ids.unshift(id);
  try{localStorage.setItem(likesKey(owner),JSON.stringify(ids.slice(0,240)));}catch{}
}
export function recent(owner) {
  try {const list=JSON.parse(localStorage.getItem(historyKey(owner)));return Array.isArray(list)?list.filter(id=>typeof id==='string').slice(0,60):[];}catch{return [];}
}
export function recordPlay(owner,work) {
  if(!owner||work.category!=='game')return;
  try {localStorage.setItem(historyKey(owner),JSON.stringify([work.id,...recent(owner).filter(id=>id!==work.id)].slice(0,60)));}catch{}
}

// A single rendering path for the library, profile, recommendations and saved items.
// Mutations are still handled by the site's like and favorite controllers.
export function galleryUI({esc,socialControls,favorite,workHref,route,likesOf}) {
  const author=(work,from)=>`<a class="pc-by byline" href="${esc(authorHref(work.authorId,from))}">${avatarContent({name:work.authorName,avatarUrl:work.authorAvatarUrl})}<span>${esc(work.authorName||t('创作者'))}</span></a>`;
  const stats=work=>`<div class="numbers">${socialControls(work,{likeOnly:true}).replace(/<svg[\s\S]*?<\/svg>/,glyph.Heart+glyph.HeartFill).replace('<span class="">0</span>','<span class="zero">0</span>')}</div>`;
  function artFor(work){
    const art=artwork.get(work.id),cover=safeCover(work.coverUrl);
    const fitted=art?.aspect<1.4?' fitted':'';
    const style='--edge:'+(art?.artEdge??'center')+(cover?';--art:url("'+encodeURI(cover)+'")':'');
    return `<span class="boxArt${fitted}" style="${esc(style)}">${cover?`<img data-ready="false" src="${esc(cover)}" loading="lazy" decoding="async" alt="">`:`<span>${workText('name',work.name,esc)}</span>`}</span>`;
  }
  function tile(work,{creator=true,from=route().raw}={}){
    const href=workHref(work,from),art=artwork.get(work.id);
    const line=getLocale()==='en'?work.desc:art?.hook||work.desc;
    const play=work.category==='game';
    const stash=favorite(work).replace('favorite-toggle','stash favorite-toggle').replace(/<svg[\s\S]*?<\/svg>/,glyph.BookmarkSimple+glyph.BookmarkSimpleFill);
    return `<article class="pc-tile entry" data-work-id="${esc(work.id)}" style="--lit:${art?.lit??221};--shine:${art?.hue??221}">
      <a class="pc-cover playArt" href="${esc(href+(play?'&play=1':''))}" aria-label="${esc(t(play?'立即玩':'查看')+' '+work.name)}">
        ${artFor(work)}
        <span class="pitch"><span>${workText('desc',line||'',esc)}</span><b>${play?glyph.PlayFill:glyph.ArrowRight}<span class="playLabel">${t(play?'立即玩':'查看作品')}</span></b></span>
      </a>
      ${stash}
      <div class="info">
        <a class="pc-title gameName" title="${esc(work.name)}" href="${esc(href)}">${workText('name',work.name,esc)}</a>
        ${creator&&work.authorId?author(work,from):''}${stats(work)}
      </div>
    </article>`;
  }
  return {tile,artFor,author,stats,workHref,esc,socialControls,favorite,likesOf};
}

export function paintTone(img,target) {
  if(!img.naturalWidth || !target.isConnected)return;
  try{
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=20;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,32,20);
    const p=ctx.getImageData(0,0,32,20).data,buckets=new Map();
    for(let i=0;i<p.length;i+=4){
      const [r,g,b]=[p[i],p[i+1],p[i+2]],max=Math.max(r,g,b),sat=max-Math.min(r,g,b);
      if(p[i+3]<128||sat<16||max<52)continue;
      const key=[r,g,b].map(v=>v>>6).join('');
      const a=buckets.get(key)||[0,0,0,0,0];
      a[0]+=sat*sat;a[1]+=r;a[2]+=g;a[3]+=b;a[4]++;buckets.set(key,a);
    }
    const best=[...buckets.values()].sort((a,b)=>b[0]-a[0])[0];
    if(best)target.style.setProperty('--tone','rgb('+best.slice(1,4).map(c=>Math.round(c/best[4])).join(' ')+')');
  }catch{/* Keep the brand blue if artwork cannot be sampled. */}
}
export function mountGalleryImages(root) {
  const apply=e=>{
    const img=e.target;
    if(img.matches?.('img[data-ready]'))img.dataset.ready='true';
    const parent=img.closest?.('.pc-tile,.pc-stage,.pc-landscape,.surprise');
    if(!parent||!img.matches('.boxArt img,.pc-landscape img,.pc-scene'))return;
    if(e.type==='error'){img.hidden=true;parent.classList.add('pc-missing');}
    else if(img.parentElement.matches('.boxArt')&&img.naturalWidth/img.naturalHeight<1.4){
      img.parentElement.classList.add('fitted');
      img.parentElement.style.setProperty('--art',`url("${encodeURI(img.src)}")`);
    }else if(!parent.closest('.hall'))paintTone(img,parent);
  };
  root.addEventListener('load',apply,true);root.addEventListener('error',apply,true);
  return ()=>{root.removeEventListener('load',apply,true);root.removeEventListener('error',apply,true);};
}

export function spotlight(root,list,ui,context){
  const {esc,author,favorite,workHref}=ui;
  const {api,user,from,sort,title,spot,onPick}=context;
  let index=Math.max(0,list.findIndex(w=>w.id===spot)),hover;
  const controller=new AbortController(),signal=controller.signal;
  root.innerHTML=`<div class="pc-slides"></div><div class="selector pc-picks" role="group" aria-label="${esc(title||t('发现'))}">${list.map((w,i)=>`<button class="pick" type="button" data-pick="${i}" aria-label="${esc(w.name)}"><span class="iconCrop newCrop"><img data-ready="false" src="${esc(artwork.get(w.id)?.image?picture(w).replace('-large.webp','-mini.webp'):picture(w)||'/assets/tryme-logo.svg')}" alt=""></span><span class="pickTitle">${esc(w.name)}</span></button>`).join('')}</div>
    ${list.length>1?`<div class="turn pc-arrows"><button data-dir="-1" aria-label="${t('上一款')}">${glyph.CaretLeft}</button><button data-dir="1" aria-label="${t('下一款')}">${glyph.CaretRight}</button></div>`:''}
    <button class="explore pc-explore">${t('探索游戏')}${glyph.CaretDown}</button>`;
  const slides=root.querySelector('.pc-slides'),picks=[...root.querySelectorAll('[data-pick]')];
  const impressions=mountFeedImpressions(slides,{api,userId:user,sort});
  let lastArt,settle;
  function show(next,original=false,unavailable=false){
    clearTimeout(settle);
    clearTimeout(hover);index=(next+list.length)%list.length;
    const work=list[index],art=artwork.get(work.id),src=original?safeCover(work.coverUrl):picture(work),href=workHref(work,from);
    const custom=!original&&art?.image,video=safePreviewURL(work.preview?.url);
    const line=getLocale()==='en'||unavailable?work.desc:art?.line||work.desc;
    const game=work.category==='game';
    const mark=custom&&artworkMark(work);
    const split=unavailable||(!mark&&art?.titleTop==null);
    document.title=work.name+' · TryMe';
    picks.forEach((p,i)=>p.setAttribute('aria-pressed',i===index));
    const hall=root.closest('.hall');
    const [sky,earth]=art?.tones??[225,225];
    for(const [key,value] of Object.entries({'--sky':sky,'--earth':earth,'--tone':art?.hue??225,'--artRatio':art?.aspect||1.6,'--titleTop':art?.titleTop??0,'--titleEnd':art?.titleEnd??1,'--glint':'','--bridge':'','--veil':'',...art?.aura}))hall?.style.setProperty(key,value);
    slides.innerHTML=`<article class="pc-stage stage ${mark?'bleed keyArt':split?'split':'bleed'}" data-work-id="${esc(work.id)}">
      <div class="scenery${unavailable?' unavailable':''}" aria-hidden="true">
      ${unavailable?glyph.GameControllerDuotone:`<div class="ambient"></div><div class="artWait"><span class="beam"></span></div>`}
      ${!unavailable&&src?`<img class="poster liveArt pc-scene" data-ready="false" fetchpriority="high" alt="" src="${esc(src)}">`:''}
      ${!unavailable&&video?`<video class="pc-preview poster" muted playsinline loop poster="${esc(src)}" src="${esc(video)}" aria-label="${esc(work.name)}"></video>`:''}</div>
      <div class="pc-caption caption">
        <div class="identity" aria-live="polite">
          ${mark?`<a class="brandArt" title="${t('游戏详情')}" href="${esc(href)}" aria-label="${esc(work.name)}"><div class="gameLogo${art.mark===-1?' minerMark':''}" style="${mark}"></div></a>`:''}
          <h1 class="${work.name.length>10?'long':''}"><a href="${esc(href)}" tabindex="${split?0:-1}">${workText('name',work.name,esc)}</a></h1>
          <p>${workText('desc',line||'',esc)}</p>
          <div class="spot-facts">${[isGameplay(work.gameplay)?gameplayLabels[work.gameplay]:genreLabels[art?.tags?.[0]],
            work.devices==='both'?'支持电脑和手机':work.devices==='mobile'?'仅手机':work.devices==='desktop'?'仅电脑':'设备未标注',
            work.source==='html'?'在站内玩':'外链游戏'].filter(Boolean).map(item=>'<span>'+esc(t(item))+'</span>').join('')}</div>
        </div>
        <div class="actions"><a class="play pc-play" href="${esc(href+(game?'&play=1':''))}">${glyph.PlayFill}${t(game?'立即玩':'查看作品')}</a>
          <div class="heroMeta">${author(work,from)}${ui.stats(work)}</div>
          <div class="featureOptions pc-spot-options"><button type="button" class="optionKey" aria-expanded="false" aria-label="${t('更多操作')}">${glyph.DotsThree}</button>
          <div class="spotMenu" hidden><a href="${esc(href)}">${glyph.InfoRegular}${t(game?'游戏详情':'查看作品')}</a>
          ${favorite(work).replace(/<svg[\s\S]*?<\/svg>/,glyph.BookmarkSimpleRegular+glyph.BookmarkSimpleFill)}
          </div></div></div>
        ${unavailable?`<button type="button" class="retryCover">${glyph.ArrowClockwise}${t('重新加载封面')}</button>`:''}
      </div>
    </article>`;
    const live=slides.querySelector('.liveArt');
    if(live){
      slides.querySelector('.ambient').style.background=`center / cover url("${encodeURI(custom?live.src.replace("-large.webp","-mini.webp"):live.src)}")`;
      // Keep the last settled image through rapid changes, even when the
      // intermediate image never loads. Detached slides cannot change the new one.
      if(custom&&lastArt&&lastArt.src!==live.src)live.before(lastArt);
      const loaded=()=>{
        if(signal.aborted||!slides.contains(live))return;
        slides.querySelector('.artWait')?.remove();
        settle=setTimeout(()=>{
          slides.querySelector('.previousArt')?.remove();
          lastArt=live.cloneNode();
          lastArt.className='poster previousArt';
        },matchMedia('(prefers-reduced-motion:reduce)').matches?0:460);
      };
      if(live.complete&&live.naturalWidth)loaded();
      else live.addEventListener('load',loaded,{once:true});
      live.onerror=()=>{
        if(signal.aborted||!slides.contains(live))return;
        show(index,true,!custom||!safeCover(work.coverUrl));
      };
    }else if(unavailable){
      lastArt=null;
      slides.querySelector('.retryCover').onclick=()=>show(index);
    }else slides.querySelector('.artWait')?.remove();
    root.dispatchEvent(new Event('spotlightchange',{bubbles:true}));
    const options=slides.querySelector('.pc-spot-options');
    const trigger=options.querySelector('.optionKey'),menu=options.querySelector('.spotMenu');
    const save=menu.querySelector('[data-favorite]');
    const label=document.createElement('span');save.append(label);
    const close=()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');trigger.focus({preventScroll:true});};
    trigger.onclick=()=>{
      label.textContent=t(save.getAttribute('aria-pressed')==='true'?'取消收藏':'收藏游戏');
      menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));
    };
    save.addEventListener('click',close);
    if(art?.image&&work.coverUrl&&new URLSearchParams(location.search).get('review')==='1'){
      const swap=document.createElement('button');swap.textContent=t(original?'查看精选横幅':'查看原封面');
      swap.onclick=()=>{show(index,!original);window.scrollTo({top:0,behavior:'instant'});};
      menu.append(swap);
    }
    const clip=slides.querySelector('video');
    if(clip){
      clip.addEventListener('error',()=>clip.remove());
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)clip.play().catch(()=>clip.remove());
      else clip.controls=true;
    }
    impressions.refresh();
    onPick(work.id);
  }
  window.addEventListener('scroll',()=>clearTimeout(hover),{passive:true,signal});
  document.querySelector('#work-search')?.addEventListener('focus',()=>clearTimeout(hover),{signal});
  show(index);
  picks.forEach((button,i)=>{
    button.onclick=()=>{clearTimeout(hover);if(i!==index)show(i);};
    button.onpointerenter=e=>{if(e.pointerType==='mouse'&&i!==index&&!document.querySelector('dialog[open],.site-header.search-open'))hover=setTimeout(()=>show(i),280);};
    button.onpointerleave=()=>clearTimeout(hover);
  });
  root.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>show(index+Number(b.dataset.dir)));
  root.querySelector('.pc-explore').onclick=e=>{
    e.preventDefault();
    root.nextElementSibling.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
  };
  function dismiss(e){
    const menu=root.querySelector('.pc-spot-options');
    if(!menu||menu.contains(e.target))return;
    menu.querySelector('.spotMenu').hidden=true;
    menu.querySelector('.optionKey').setAttribute('aria-expanded','false');
  }
  document.addEventListener('pointerdown',dismiss,{signal});
  document.addEventListener('focusin',dismiss,{signal});
  let touch;
  root.addEventListener('touchstart',e=>{touch=e.touches[0];},{passive:true,signal});
  root.addEventListener('touchend',e=>{
    const end=e.changedTouches[0];
    if(touch&&Math.abs(end.clientX-touch.clientX)>55&&Math.abs(end.clientY-touch.clientY)<40)show(index+(touch.clientX>end.clientX?1:-1));
    touch=null;
  },{signal});
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open],.site-header.search-open,.accountLinks:not([hidden])')||e.defaultPrevented)return;
    if(e.key==='Escape'){
      const trigger=root.querySelector('.optionKey[aria-expanded=true]');
      trigger?.click();
      trigger?.focus({preventScroll:true});
    }
    if(e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.target.closest('input,select,textarea,[contenteditable],dialog,.account-options,.notification-panel')||root.getBoundingClientRect().bottom<innerHeight*.5)return;
    if(e.key==='ArrowDown'&&!scrollY){e.preventDefault();root.querySelector('.pc-explore').click();}
    if(e.key==='Enter'&&(e.target===document.body||e.target===picks[index])){e.preventDefault();root.querySelector('.pc-play').click();}
    if(['ArrowRight','ArrowLeft'].includes(e.key)){
      e.preventDefault();show(index+(e.key==='ArrowRight'?1:-1));if(picks.includes(e.target))picks[index].focus({preventScroll:true});
    }
  },{signal});
  return ()=>{clearTimeout(hover);clearTimeout(settle);controller.abort();impressions.dispose();};
}

export function mountHall(mode,from) {
  const root=document.querySelector('#site-shell'),bar=root?.querySelector('.site-header');
  if(!bar)return;
  root.dataset.mounting='';
  root.classList.add('A','hall',mode);
  if(from==='home'&&mode==='games')root.dataset.arrive='library';
  if(from==='games'&&mode==='home')root.dataset.arrive='home';
  const ctl=new AbortController(),{signal}=ctl,home=mode==='home';
  const back=bar.querySelector('.pc-return'),backMarkup=back?.innerHTML;
  const currentPage=e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
    e.preventDefault();window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
  const brand=bar.querySelector('.brand'),brandHref=brand.getAttribute('href');
  brand.setAttribute('href','#/feed');
  if(home)brand.addEventListener('click',currentPage,{signal});
  if(['home','games','recent','saved'].includes(mode))bar.querySelector('.pc-nav a.active')?.addEventListener('click',currentPage,{signal});
  if(back&&['me','artist','player'].includes(mode)){
    back.classList.add('returnTo','backLink');
    const name=history.state?.pcReturn||root.dataset.previousTitle||t('发现');
    if(!history.state?.pcReturn)history.replaceState({...history.state,pcReturn:name},'');
    back.innerHTML=glyph.ArrowLeft+'<span class="returnText"></span>';
    back.querySelector('.returnText').textContent=t('返回')+name;
    back.setAttribute('aria-label',t('返回')+name);
  }
  delete root.dataset.previousTitle;
  const originalTitle=document.title;
  if(mode==='saved'||mode==='recent')document.title=t(mode==='saved'?'收藏':'最近玩过')+' · TryMe';
  const smooth=x=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};
  function pin(){
    const height=bar.offsetHeight;
    const shelf=root.querySelector('.browseWrap');
    const remaining=home?shelf?.getBoundingClientRect().top??innerHeight:0;
    const strength=home?smooth((innerHeight*.36-remaining)/(innerHeight*.26)):smooth(scrollY/Math.max(64,innerWidth*.053));
    bar.classList.toggle('raised',!home&&strength>.5);
    bar.classList.toggle('pinned',!home||strength>.5);
    bar.style.setProperty('--coverFade',strength);
    const selector=root.querySelector('.featured .selector');
    if(!selector)return;
    const top=selector.getBoundingClientRect().top;
    const visibility=smooth((top-height+3)/Math.max(1,Math.min(34,top+scrollY-height+3)));
    selector.style.opacity=visibility;
    selector.inert=visibility===0;
    for(const item of root.querySelector('.featured .caption')?.children||[]){
      const r=item.getBoundingClientRect();
      const alpha=smooth((r.top-height+12)/Math.max(25,Math.min(r.height*.5,76)));
      item.style.setProperty('--away',alpha);
      item.inert=alpha===0;
    }
    bar.style.setProperty('--scrim',smooth(scrollY/height)*(1-strength));
  }
  pin();
  // A persistent header must not interpolate from the previous route's layout.
  // Only later scroll/spotlight changes should animate the chrome.
  function ready(){
    void bar.offsetHeight;
    delete root.dataset.mounting;
  }
  if(home)root.addEventListener('spotlightchange',ready,{signal,once:true});
  else ready();
  root.addEventListener('spotlightchange',pin,{signal});
  window.addEventListener('scroll',pin,{signal,passive:true});
  window.addEventListener('resize',pin,{signal});
  return ()=>{
    ctl.abort();
    brand.setAttribute('href',brandHref);
    if(back?.classList.contains('returnTo')){
      back.classList.remove('returnTo','backLink');
      back.innerHTML=backMarkup;
      back.setAttribute('aria-label',t('返回'));
    }
    document.title=originalTitle;
    delete root.dataset.mounting;
    delete root.dataset.arrive;
    root.classList.remove('A','hall','reading',mode);
    bar.classList.remove('pinned','raised');
    for(const key of ['--coverFade','--scrim'])bar.style.removeProperty(key);
    for(const key of ['--tone','--sky','--earth','--glint','--bridge','--veil','--artRatio','--titleTop','--titleEnd'])root.style.removeProperty(key);
  };
}
