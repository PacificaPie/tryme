import {HOME_TITLE,HOME_AREAS} from './homepage-rules.js';
import { t, registerMessages, getLocale } from './i18n.js';
import { WORK_CATEGORIES } from './work-categories.js';
import './discovery-messages.js';
import { mountFeedImpressions } from './feed-impressions.js';
import { mountBannerDots } from './feed-dots.js';
import { loadingMark } from './empty-state.js';

registerMessages({ '查看全部网站':'See all websites', '查看全部游戏':'See all games', '看全部': 'See all', '看全部{category}': 'See all {category}', '第 {index} 件，共 {total} 件': 'Item {index} of {total}', '上一组': 'Previous', '下一组': 'Next', '正在加载作品…':'Loading works…', '还在加载，请稍候或重试。':'Still loading. Please wait or retry.', '部分作品暂时无法加载。':'Some works could not load.', '重试':'Retry' });

// The Feed's front page: published picks turn one at a time under the configured title, then one
// sideways row per category; a row's title (with its ↗) opens that category under 看全部. Only the default view shows
// this (no category, recommended order, no search, not following, not 看全部).
const ORDER = ['game', 'website'];
const FEATURED = HOME_AREAS.featured, MIN_HERO = 3, ROW = HOME_AREAS.game, MIN_ROW = 3, TURN = 4000;
const cache = new Map();
export function clearFeedShelves() { cache.clear(); }

export function isShelfView(query) {
  return query.category === 'all' && !query.q && query.following !== '1' && query.sort === 'recommended' && (query.type || 'works') === 'works' && query.view !== 'all';
}

// A row shows a part of the next work at its edge, and moves a little less than its width, so a step never skips one.
const EDGE = 96;
function shelfEnd(id, action) {
  return `<div class="feed-shelf-more" role="listitem"><button type="button" data-shelf-category="${id}" aria-label="${action}">
    <span class="feed-more-stack" aria-hidden="true">
      <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        ${id === 'website' ? '<rect x="6" y="5" width="52" height="38" rx="6"/><path d="M6 16h52M14 11h1m6 0h1m8 11 11 5-5 2-2 5z"/>' : `<path d="M23 10c4 2 14 2 18 0 7-2 11 2 13 9l3 14c1 6-4 9-9 5l-7-7H23l-7 7c-5 4-10 1-9-5l3-14c2-7 6-11 13-9Z"/>
        <path d="M16 21h10m-5-5v10"/><circle cx="40" cy="23" r="2.3" stroke="none" fill="currentColor"/><circle cx="46" cy="18" r="2.3" stroke="none" fill="currentColor"/>`}
      </svg>
    </span>
    <span class="tile-info tile-meta"><span class="tile-title">${action}</span><span class="feed-more-arrow" aria-hidden="true">→</span></span>
  </button></div>`;
}

const outward = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 16.5 16.5 7.5M9 7.5h7.5V15"/></svg>';
const chevron = direction => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${direction < 0 ? 'm14.5 5.5-6.5 6.5 6.5 6.5' : 'm9.5 5.5 6.5 6.5-6.5 6.5'}"/></svg>`;

export function mountFeedShelves(host, { api, guest, userId, workTile, workHero, syncSocial, esc, onCategory, onReady = () => {}, impressions = mountFeedImpressions, dotMatrix = mountBannerDots }) {
  let disposed = false, controller = null, version = 0, stopCarousel = () => {}, stopRows = () => {}, undoDots = () => {};
  const observers=new Map();
  let slowTimer, deadline, slow=false, failures=false, renderQueued=false;
  const sections=new Map();let renderedState=null,availableData=null,reading=new Set();
  // Taken off once: hiding the page and then drawing it again must not undo the same decoration twice.
  const stopDots = () => { const undo = undoDots; undoDots = () => {}; undo(); };
  const base = guest ? '/api/public/discover?' : '/api/discover?';
  const key = guest ? 'guest' : 'member:' + userId;
  const tile = work => workTile(work, { social: !guest, feed: true });
  const stopImpressions = () => { observers.forEach(observer => observer.dispose()); observers.clear(); };
  const still = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  function placeholder(kind){
    return kind==='featured'?'<section class="feed-hero feed-hero-placeholder" aria-hidden="true"><div class="feed-hero-frame"><div class="feed-hero-slide"><div class="feed-hero-copy"><i class="loading-line"></i><i class="loading-line loading-line-title"></i><i class="loading-line"></i></div></div></div></section>':`<section class="feed-shelf feed-shelf--${kind} feed-shelf-placeholder" aria-hidden="true"><div class="feed-shelf-head"><i class="loading-line"></i></div><div class="feed-grid feed-shelf-row">${Array.from({length:5},()=>'<div class="skeleton-work"><div></div><span></span><span></span></div>').join('')}</div></section>`;
  }
  function render(data) {
    if (disposed) return;
    const state=JSON.stringify([data,slow,failures,[...reading]]);if(state===renderedState)return;renderedState=state;
    const slides = (data.featured||[]).slice(0, FEATURED);
    const locale = getLocale()==='en'?'en':'zh';
    const title = esc(data.title?.[locale] || HOME_TITLE[locale]);
    const bannerSort = data.bannerSort==='recommended'?'recommended':'likes';
    const dots = slides.length > 1 ? `<div class="feed-hero-dots" role="group" aria-label="${title}">${slides.map((work, index) => `<button type="button" data-hero-dot="${index}" aria-label="${esc(t('第 {index} 件，共 {total} 件', { index: index + 1, total: slides.length }))}" aria-current="${index === 0}"></button>`).join('')}</div>` : '';
    // The name of the list sits on the banner itself, above the words of whichever work is showing.
    const featured = slides.length >= MIN_HERO ? `<section class="feed-hero" aria-labelledby="feed-hero-title"><div class="feed-hero-frame"><h2 id="feed-hero-title" class="feed-hero-label"><span>${title}</span></h2>${dots}${slides.length > 1 ? `<div class="feed-hero-thumbs" role="group" aria-label="${title}"></div>` : ''}<div class="feed-hero-track" data-feed-sort="${bannerSort}">${slides.map((work, index) => workHero(work, index)).join('')}</div></div></section>` : '';
    const rowHTML = {};
    ORDER.forEach(id => {
      const works = data.rows[id] || [];
      if (works.length < MIN_ROW) return rowHTML[id]=data.rows[id]===null?placeholder(id):'';
      const label = t(WORK_CATEGORIES.find(category => category.id === id).short);
      const steps = `<button type="button" class="feed-shelf-step" data-shelf-step="-1" aria-label="${esc(t('上一组'))}" disabled>${chevron(-1)}</button><button type="button" class="feed-shelf-step" data-shelf-step="1" aria-label="${esc(t('下一组'))}">${chevron(1)}</button>`;
      const game = id === 'game';
      const action = esc(game ? t('查看全部游戏') : t('查看全部网站'));
      const hint = `<span class="feed-shelf-hint" aria-hidden="true">${action}</span>`;
      // Keep navigation outside the work tiles so it never generates impressions.
      const end = shelfEnd(id, action);
      const tracks = ` style="--game-count:${works.length}"`;
      return rowHTML[id]=`<section class="feed-shelf feed-shelf--${id}" aria-labelledby="shelf-${id}"><div class="feed-shelf-head"><h2><button type="button" class="feed-shelf-title" data-shelf-category="${id}" aria-label="${action}"><span id="shelf-${id}">${esc(label)}</span>${outward}${hint}</button></h2><div class="feed-shelf-tools">${steps}</div></div><div class="feed-grid feed-shelf-row is-start" data-feed-sort="recommended" role="list"${tracks}>${works.map(tile).join('')}${end}</div></section>`;
    });
    const ready = Boolean(featured || ORDER.some(id=>(data.rows[id]||[]).length>=MIN_ROW));
    const pending = reading.size>0;
    const next={featured:featured||(data.featured===null?placeholder('featured'):''),...rowHTML};
    const heroChanged=sections.get('featured')!==next.featured;
    const rowsChanged=ORDER.some(id=>sections.get(id)!==next[id]);
    if(heroChanged||rowsChanged)stopDots();
    if(heroChanged)stopCarousel();
    if(rowsChanged)stopRows();
    // Replace only the section that finished. A later row must not restart the
    // banner, move its focus, or interrupt a work already available to open.
    if(host.querySelector?.('[data-feed-slot]')){
      for(const [id,html] of Object.entries(next))if(sections.get(id)!==html)host.querySelector(`[data-feed-slot="${id}"]`).innerHTML=html;
    }else host.innerHTML=(ready||pending)?Object.entries(next).map(([id,html])=>`<div data-feed-slot="${id}">${html}</div>`).join('')+'<div class="feed-home-loading" role="status" aria-live="polite"></div>':'';
    for(const [id,html] of Object.entries(next))sections.set(id,html);
    const status=host.querySelector?.('.feed-home-loading');
    if(status){
      const focused=status.contains?.(globalThis.document?.activeElement);
      status.hidden=!pending&&!failures;status.innerHTML=`${pending?loadingMark():''}<span>${t(failures?'部分作品暂时无法加载。':slow?'还在加载，请稍候或重试。':'正在加载作品…')}</span>${slow||failures?`<button type="button" class="button quiet small" data-shelves-retry>${t('重试')}</button>`:''}`;
      if(focused){const target=status.hidden?host.querySelector('.feed-hero-play,.work-entry'):status.querySelector('button')||status;if(target===status)status.setAttribute('tabindex','-1');target?.focus({preventScroll:true});}
    }
    host.setAttribute?.('aria-busy',String(pending));
    host.querySelectorAll('.work-tile').forEach(item => item.setAttribute('role', 'listitem'));
    // Each list uses its actual ranking. The shared per-viewer ledger prevents
    // the same work being counted again in another shelf or the main grid.
    // A slide counts once it is half on screen, like a tile; slides scrolled aside are not.
    if ((heroChanged||rowsChanged) && !guest && userId && !host.hidden){
      const lists=new Set(host.querySelectorAll('[data-feed-sort]'));
      for(const [list,observer] of observers)if(!lists.has(list)){observer.dispose();observers.delete(list);}
      for(const list of lists)if(!observers.has(list))observers.set(list,impressions(list,{api,userId,sort:list.dataset.feedSort,host}));
    }
    if(heroChanged){thumbs(host.querySelector?.('.feed-hero'));stopCarousel = carousel(host.querySelector?.('.feed-hero'));}
    if(rowsChanged)stopRows = steppers([...(host.querySelectorAll?.('.feed-shelf') || [])]);
    onReady(ready,{pending});
    // The banner's dots (feed-dots.js) last, and never in the way: if they cannot be drawn the page is the same page.
    try { if(heroChanged||rowsChanged)undoDots = ready ? dotMatrix(host) : () => {}; } catch { undoDots = () => {}; }
  }

  // On wide screens the other works wait as small covers in the corner (on phones, dots); either one picks a slide.
  // The line under the cover that is showing fills while its turn lasts.
  function thumbs(section) {
    const box = section?.querySelector('.feed-hero-thumbs'); if (!box) return;
    box.innerHTML = [...section.querySelectorAll('.feed-hero-slide')].map((slide, index, all) => {
      const src = slide.querySelector('.feed-hero-art img')?.getAttribute('src');
      return `<button type="button" data-hero-dot="${index}" aria-label="${esc(t('第 {index} 件，共 {total} 件', { index: index + 1, total: all.length }))}" aria-current="${index === 0}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}<i class="feed-hero-progress" aria-hidden="true"></i></button>`;
    }).join('');
  }

  // A row moves about a screenful at a time with the two arrows; they dim at either end and go away when everything
  // fits. Where there is more to see, the row's edge fades out (is-start / is-end say where it has reached).
  function steppers(shelves) {
    const listeners = new AbortController(), { signal } = listeners;
    for (const shelf of shelves) {
      const row = shelf.querySelector?.('.feed-shelf-row'), [back, forward] = shelf.querySelectorAll?.('[data-shelf-step]') || [];
      if (!row || !back || !forward || typeof row.addEventListener !== 'function') continue;
      let frame = 0;
      const sync = () => {
        const fits = row.scrollWidth <= row.clientWidth + 2;
        back.hidden = forward.hidden = fits;
        back.disabled = row.scrollLeft <= 2;
        forward.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 2;
        row.classList?.toggle('is-start', back.disabled); row.classList?.toggle('is-end', forward.disabled);
      };
      row.addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(sync); }, { passive: true, signal });
      globalThis.addEventListener?.('resize', sync, { passive: true, signal });
      signal.addEventListener('abort', () => cancelAnimationFrame(frame));
      sync();
    }
    return () => listeners.abort();
  }

  // Turns every few seconds; holds still while the pointer or focus is on it, while the tab is hidden,
  // and for people who ask for reduced motion. Swiping and the dots move it by hand.
  // A slide with a video plays it (muted) only while it is the one showing and the banner is on screen,
  // and moves on when the video ends rather than after a fixed time. Reduced motion and data saver keep the cover.
  function carousel(section) {
    const track = section?.querySelector('.feed-hero-track'), dots = [...(section?.querySelectorAll('[data-hero-dot]') || [])];
    const slides = [...(track?.children || [])];
    if (!track || slides.length < 2) return () => {};
    const count = slides.length, calm = still();
    const quiet = calm || navigator.connection?.saveData === true;
    const listeners = new AbortController(), { signal } = listeners;
    let index = 0, held = false, timer = null, inView = true, target = null;
    section.style?.setProperty('--turn', TURN + 'ms');
    const videoAt = i => slides[i]?.querySelector('.feed-hero-video');
    const usable = video => video && !quiet && video.dataset.failed !== '1';
    const failed = (video, i) => {
      if (signal.aborted || video.dataset.failed === '1') return;
      video.dataset.failed = '1'; video.classList.remove('is-playing'); video.pause();
      if (i === index) schedule();
    };
    const play = () => slides.forEach((slide, i) => {
      const video = videoAt(i); if (!video) return;
      if (i === index && usable(video) && inView && !document.hidden) {
        if (!video.getAttribute('src')) video.src = video.dataset.src; video.muted = true;
        video.play()?.catch?.(error => {
          // Pausing on hide or slide changes aborts play normally. A real rejection keeps the cover and timed rotation.
          if (error?.name !== 'AbortError') failed(video, i);
        });
      }
      else video.pause();
    });
    // The line fills only while a turn is being timed: not while held, hidden, or while a video decides when to move on.
    const timing = on => { dots.forEach(dot => dot.classList?.remove('is-timing')); if (!on) return; void section.offsetWidth; dots.filter(dot => Number(dot.dataset.heroDot) === index).forEach(dot => dot.classList?.add('is-timing')); };
    const mark = next => { index = next; dots.forEach(dot => dot.setAttribute('aria-current', String(Number(dot.dataset.heroDot) === next))); play(); };
    // While the banner glides to a slide, the slides it passes are not picked along the way.
    const show = next => { mark((next + count) % count); target = index; track.scrollTo({ left: index * track.clientWidth, behavior: calm ? 'auto' : 'smooth' }); };
    const schedule = () => {
      if (signal.aborted) return;
      clearTimeout(timer); timer = null; play();
      if (!calm && !held && !document.hidden && !usable(videoAt(index))) timer = setTimeout(() => { show(index + 1); schedule(); }, TURN);
      timing(timer !== null);
    };
    slides.forEach((slide, i) => {
      const video = videoAt(i); if (!video) return;
      video.addEventListener('playing', () => video.classList.add('is-playing'), { signal });
      video.addEventListener('ended', () => { if (i !== index) return; if (held || !inView) { video.currentTime = 0; play(); } else { show(index + 1); schedule(); } }, { signal });
      video.addEventListener('error', () => failed(video, i), { signal });
    });
    const seen = globalThis.IntersectionObserver ? new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; play(); }, { threshold: .25 }) : null;
    seen?.observe(section);
    const hold = value => () => { held = value; schedule(); };
    let frame = 0;
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const at = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (target !== null) { if (at === target) target = null; return; } if (at !== index) { mark(Math.min(count - 1, at)); schedule(); } }); };
    const onDot = event => { const dot = event.target.closest('[data-hero-dot]'); if (dot) { show(Number(dot.dataset.heroDot)); schedule(); } };
    track.addEventListener('scroll', onScroll, { passive: true, signal });
    track.addEventListener('pointerdown', () => { target = null; }, { passive: true, signal });
    section.addEventListener('click', onDot, { signal });
    section.addEventListener('pointerenter', hold(true), { signal });
    section.addEventListener('pointerleave', hold(false), { signal });
    section.addEventListener('focusin', hold(true), { signal });
    section.addEventListener('focusout', event => { if (!section.contains(event.relatedTarget)) hold(false)(); }, { signal });
    document.addEventListener('visibilitychange', schedule, { signal });
    schedule();
    return () => { listeners.abort(); clearTimeout(timer); cancelAnimationFrame(frame); seen?.disconnect(); slides.forEach((slide, i) => videoAt(i)?.pause()); };
  }

  async function load() {
    const requestedAt = performance.now(), current = ++version;
    controller?.abort(); controller = new AbortController();
    clearTimeout(slowTimer);clearTimeout(deadline);slow=false;failures=false;
    const prior=availableData||cache.get(key),data={title:prior?.title,bannerSort:prior?.bannerSort,featured:prior?.featured??null,rows:{game:prior?.rows.game??null,website:prior?.rows.website??null}};
    availableData=data;reading=new Set(['featured',...ORDER]);
    const active=()=>!disposed&&current===version;
    const draw=()=>{if(!active()||renderQueued)return;renderQueued=true;queueMicrotask(()=>{renderQueued=false;if(active())render(data);});};
    // Only reveal animation for a sustained wait; layout is reserved immediately.
    render(data);
    slowTimer=setTimeout(()=>{if(active()){slow=true;render(data);}},6500);
    deadline=setTimeout(()=>{if(active())controller.abort();},15000);
    const read=async(id,params)=>{
      let works;
      try{
        const response=await api(base+new URLSearchParams({...params,type:'works',shelf:id,device:'desktop'}),{signal:controller.signal});
        works=(response.items||response.works||[]).filter(work=>work.type!=='card');
        if(id==='featured'){data.title=response.title;data.bannerSort=response.sort;}
      }
      catch{if(!active())return;failures=true;works=id==='featured'?(prior?.featured||[]):(prior?.rows[id]||[]);}
      if(!active())return;
      if(!guest)works.forEach(work=>syncSocial(work,requestedAt));
      if(id==='featured')data.featured=works;else data.rows[id]=works;
      reading.delete(id);draw();
    };
    await Promise.all([read('featured',{sort:'likes',limit:String(FEATURED)}),...ORDER.map(category=>read(category,{category,sort:'recommended',limit:String(ROW)}))]);
    if(!active())return;
    clearTimeout(slowTimer);clearTimeout(deadline);
    if(!failures)cache.set(key,data);
  }

  const click = event => {
    if(event.target.closest('[data-shelves-retry]')){void load();return;}
    const more = event.target.closest('[data-shelf-category]');
    if (more) { onCategory(more.dataset.shelfCategory); return; }
    const step = event.target.closest('[data-shelf-step]');
    const row = step?.closest('.feed-shelf')?.querySelector('.feed-shelf-row');
    if (row) row.scrollBy({ left: Number(step.dataset.shelfStep) * Math.max(row.clientWidth - 2 * EDGE, row.clientWidth / 2), behavior: still() ? 'auto' : 'smooth' });
  };
  host.addEventListener('click', click);

  return {
    update(query) {
      const show = isShelfView(query);
      host.hidden = !show;
      if (!show) { controller?.abort(); version++;clearTimeout(slowTimer);clearTimeout(deadline);renderedState=null;sections.clear(); stopImpressions(); stopCarousel(); stopRows(); stopDots(); onReady(false); return; }
      if (cache.has(key)) render(cache.get(key));
      void load();
    },
    dispose() { disposed = true; version++; controller?.abort();clearTimeout(slowTimer);clearTimeout(deadline);renderedState=null;sections.clear(); stopImpressions(); stopCarousel(); stopRows(); stopDots(); host.removeEventListener('click', click); },
  };
}
