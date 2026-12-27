import {phoneViewport} from './phone-viewport.js';
import {workText} from './work-localization.js';
import {t, getLocale} from './i18n.js';
import {avatarMarkup} from './avatars.js';
import {playWording} from './play-wording.js';
import {safePreviewURL} from './video-preview.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function n(value){return typeof value==='number'&&Number.isFinite(value)?value.toLocaleString(getLocale()):'—';}
export function safeCover(value){try{const u=new URL(value,location.origin);return value&&u.origin===location.origin?u.href:'';}catch{return '';}}
export function playIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7Z"/></svg>';}
export function heartIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 4.9a5.3 5.3 0 0 0-7.5 0L12 6l-1.1-1.1a5.3 5.3 0 0 0-7.5 7.5L12 21l8.5-8.6a5.3 5.3 0 0 0 0-7.5Z"/></svg>';}
function eyeIcon(){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2.2a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z"/></svg>';}
export function viewCount(work){const label=esc(t('浏览 {count} 次',{count:n(work.viewsCount||0)}));return `<span class="work-view-count" title="${label}" aria-label="${label}">${eyeIcon()}<span aria-hidden="true">${n(work.viewsCount||0)}</span></span>`;}
function feedStats(work){const label=esc(t('{count} 个赞',{count:n(work.likesCount||0)}));return `<div class="work-actions"><span class="work-like-count" title="${label}" aria-label="${label}">${heartIcon()}<span aria-hidden="true">${n(work.likesCount||0)}</span></span>${viewCount(work)}</div>`;}

// Keep the browsing context when opening a creator in another tab. Do not
// propagate private editor URLs or build nested author / work return cycles.
export function authorHref(id, from='') {
  const path='/author/'+encodeURIComponent(id);
  if(typeof from!=='string'||from.length>=1600||from.includes('#'))return '#'+path;
  const [parent, query]=from.split('?');
  const origin=new URLSearchParams(query).get('from') || '';
  const valid=/^\/(?:feed|favorites|following|notifications|work\/[\w-]+)$/.test(parent);
  const remember=valid && origin.split('?')[0]!==path && !origin.startsWith('/cards/me');
  return '#'+path+(remember?'?from='+encodeURIComponent(from):'');
}

// The operations preview renders the same guest tiles, without mounting the site or recording impressions.
export function createWorkTiles({route=()=>({raw:'/feed'}),socialControls}={}) {
  function workHref(work, from=route().raw, cardId=''){return '#/work/'+encodeURIComponent(work.id)+'?from='+encodeURIComponent(from)+(cardId?'&card='+encodeURIComponent(cardId):'');}
  function workTile(work,{from=route().raw,creator=true,cardId='',social=false,feed=false,published=false,publishedActions=''}={}){
    const href=workHref(work,from,cardId);
    let src=safeCover(work.coverUrl);
    if(src&&feed&&['game','website'].includes(work.category)&&phoneViewport()?.matches){
      const url=new URL(src);url.searchParams.set('aspect','portrait');src=url.href;
    }
    const author=avatarMarkup({name:work.authorName,avatarUrl:work.authorAvatarUrl},{className:'feed-author-avatar'})+`<span class="creator-name">${esc(work.authorName||t('创作者'))}</span>`;
    const creatorMarkup=work.authorId?`<a class="creator-link" href="${authorHref(work.authorId,from)}">${author}</a>`:`<span class="creator-link">${author}</span>`;
    if(published){
      const game=work.category==='game';
      const action=t(game?'试玩':work.category==='website'?'浏览网站':'查看作品');
      const description=work.desc?.trim();
      const showDescription=description && description!==work.name.trim() && !/^(?:点击体验游戏|click to explore the game)[。！!.]?$/i.test(description);
      return `<article class="work-tile" data-work-id="${esc(work.id)}">
        <div class="work-tile-media"><a class="work-entry" href="${esc(href)}" aria-label="${esc(action)} ${esc(work.name)}">
          <div class="cover${src?'':' empty-cover'}">${src?`<img src="${esc(src)}" alt="">`:''}
            <span class="result-open" aria-hidden="true">${game?playIcon():'↗'}${esc(action)}</span>
          </div>
        </a></div>
        ${showDescription?`<p class="tile-desc">${esc(description)}</p>`:''}
        <div class="tile-bottom">${creatorMarkup}${publishedActions}</div>
      </article>`;
    }
    // Feed meta: avatar across two lines; the title with ♡ and views on the first, the author under it.
    const authorLink=(cls,inner,extra='')=>work.authorId?`<a class="${cls}" href="${authorHref(work.authorId,from)}"${extra}>${inner}</a>`:`<span class="${cls}">${inner}</span>`;
    const feedMeta=feed?`<div class="tile-info tile-meta">${creator?authorLink('tile-avatar',avatarMarkup({name:work.authorName,avatarUrl:work.authorAvatarUrl},{className:'feed-author-avatar'}),' tabindex="-1" aria-hidden="true"'):''}<div class="tile-copy"><div class="tile-head"><h3 class="tile-title"><a href="${esc(href)}">${workText('name',work.name,esc)}</a></h3>${social?socialControls(work,{share:false,views:true}):feedStats(work)}</div>${creator?authorLink('creator-link',`<span class="creator-name">${esc(work.authorName||t('创作者'))}</span>`):''}</div></div>`:'';
    return `<article class="work-tile" data-work-id="${esc(work.id)}" data-screen="${esc(work.devices||'')}" data-kind="${esc(work.category)}"><div class="work-tile-media"><a class="work-entry" href="${esc(href)}" aria-label="${t("查看")} ${esc(work.name)}"><div class="cover${src?'':' empty-cover'}">${src?`<img src="${esc(src)}" alt="" loading="lazy">`:`<span>${workText('name',work.name,esc)}</span>`}<span class="cover-action" aria-hidden="true">${feed?`${playIcon()}${t(work.category==='website'?"浏览网站":work.category==='game'?"试玩":"开始体验")}`:`${t("查看作品")} ↗`}</span></div></a></div>${feed?feedMeta:`<div class="tile-info"><div class="tile-copy"><h3 class="tile-title"><a href="${esc(href)}">${workText('name',work.name,esc)}</a></h3><p class="tile-desc">${workText('desc',work.desc,esc)}</p></div></div><div class="tile-bottom">${creator?creatorMarkup:''}${social?socialControls(work,{share:false,comments:true}):''}</div>`}</article>`;
  }
  // One slide of 本周精选 on the Feed: the cover (or its preview video) on a gradient in its own colour;
  // over it, who made it, the work's name and line, then a button that says what opening it does (开始试玩, 浏览网站, 开始体验) and its counts.
  // A work with a ready preview video plays it over the cover; feed-shelves.js loads it only when its slide is showing.
  function workHero(work,index=0){
    const href=workHref(work,route().raw),src=safeCover(work.coverUrl),video=safePreviewURL(work.preview?.url);
    const who=`${avatarMarkup({name:work.authorName,avatarUrl:work.authorAvatarUrl},{className:'feed-hero-avatar'})}<span>${esc(work.authorName||t('创作者'))}</span>`;
    // The cover is shown whole (feed-hero-cover); feed-dots.js fills the rest of the banner with dots made from it.
    // The first slide is what the page opens on, so its cover is not left to lazy loading.
    const art=`<a class="feed-hero-art" href="${esc(href)}" tabindex="-1" aria-hidden="true">${src?`<img class="feed-hero-cover" src="${esc(src)}" alt="" ${index?'loading="lazy"':'fetchpriority="high"'}>`:''}${video?`<video class="feed-hero-video" data-src="${esc(video)}" muted playsinline preload="none" tabindex="-1"></video>`:''}</a>`;
    return `<article class="feed-hero-slide" data-work-id="${esc(work.id)}">${art}<div class="feed-hero-copy">${work.authorId?`<a class="feed-hero-author" href="${authorHref(work.authorId,route().raw)}">${who}</a>`:`<span class="feed-hero-author">${who}</span>`}<h3 class="feed-hero-name"><a href="${esc(href)}">${workText('name',work.name,esc)}</a></h3>${work.desc?`<p class="feed-hero-desc">${workText('desc',work.desc,esc)}</p>`:''}<div class="feed-hero-foot"><a class="feed-hero-play" href="${esc(href)}">${t(playWording(work.category).start)} <span aria-hidden="true">→</span></a>${feedStats(work)}</div></div></article>`;
  }
  return {workTile,workHero,workHref};
}
