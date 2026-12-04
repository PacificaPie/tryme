import { t, registerMessages } from './i18n.js';
import { WORK_CATEGORIES } from './work-categories.js';
import { mountFeedImpressions } from './feed-impressions.js';

registerMessages({ '本周最受欢迎': 'Popular this week', '看全部': 'See all', '看全部{category}': 'See all {category}', '第 {index} 件，共 {total} 件': 'Item {index} of {total}' });

// The Feed's front page: the most liked works turn one at a time under 本周最受欢迎, then one
// sideways row per category; each row's 看全部 opens that category. Only the default view shows
// this (no category, recommended order, no search, not following, not 看全部).
const ORDER = ['game', 'website', 'other'];
const FEATURED = 5, MIN_HERO = 3, ROW = 8, MIN_ROW = 3, TURN = 6000;
const cache = new Map();
export function clearFeedShelves() { cache.clear(); }

export function isShelfView(query) {
  return query.category === 'all' && !query.q && query.following !== '1' && query.sort === 'recommended' && (query.type || 'works') === 'works' && query.view !== 'all';
}

export function mountFeedShelves(host, { api, guest, userId, workTile, workHero, syncSocial, esc, onCategory, onReady = () => {}, impressions = mountFeedImpressions }) {
  let disposed = false, controller = null, version = 0, stopCarousel = () => {};
  let observers = [];
  const base = guest ? '/api/public/discover?' : '/api/discover?';
  const key = guest ? 'guest' : 'member:' + userId;
  const tile = work => workTile(work, { social: !guest, feed: true });
  const stopImpressions = () => { observers.forEach(observer => observer.dispose()); observers = []; };

  function render(data) {
    if (disposed) return;
    stopImpressions(); stopCarousel();
    const slides = data.featured.slice(0, FEATURED);
    const dots = slides.length > 1 ? `<div class="feed-hero-dots" role="group" aria-label="${esc(t('本周最受欢迎'))}">${slides.map((work, index) => `<button type="button" data-hero-dot="${index}" aria-label="${esc(t('第 {index} 件，共 {total} 件', { index: index + 1, total: slides.length }))}" aria-current="${index === 0}"></button>`).join('')}</div>` : '';
    const featured = slides.length >= MIN_HERO ? `<section class="feed-hero" aria-labelledby="feed-hero-title"><div class="feed-shelf-head"><h2 id="feed-hero-title">${t('本周最受欢迎')}</h2></div><div class="feed-hero-frame">${dots}<div class="feed-hero-track" data-feed-sort="likes">${slides.map(work => workHero(work)).join('')}</div></div></section>` : '';
    const rows = ORDER.map(id => {
      const works = data.rows[id] || [];
      if (works.length < MIN_ROW) return '';
      const label = t(WORK_CATEGORIES.find(category => category.id === id).short);
      return `<section class="feed-shelf" aria-labelledby="shelf-${id}"><div class="feed-shelf-head"><h2 id="shelf-${id}">${esc(label)}</h2><button type="button" class="feed-shelf-more" data-shelf-category="${id}" aria-label="${esc(t('看全部{category}', { category: label }))}">${t('看全部')} →</button></div><div class="feed-grid feed-shelf-row" data-feed-sort="recommended" role="list">${works.map(tile).join('')}</div></section>`;
    }).join('');
    const ready = Boolean(featured || rows);
    host.innerHTML = ready ? `${featured}${rows}` : '';
    host.querySelectorAll('.work-tile').forEach(item => item.setAttribute('role', 'listitem'));
    // Each list uses its actual ranking. The shared per-viewer ledger prevents
    // the same work being counted again in another shelf or the main grid.
    // A slide counts once it is half on screen, like a tile; slides scrolled aside are not.
    if (!guest && userId && !host.hidden) observers = [...host.querySelectorAll('[data-feed-sort]')].map(list => impressions(list, { api, userId, sort: list.dataset.feedSort, host }));
    host.querySelectorAll('.feed-hero-slide').forEach(tint);
    stopCarousel = carousel(host.querySelector?.('.feed-hero'));
    onReady(ready);
  }

  // Each slide takes its colour from its own cover, from the lower left where the words sit: the most
  // colourful pixels count most, then the colour is darkened enough for white words. Covers are same-origin (safeCover), so the canvas can be read.
  function tint(slide) {
    const img = slide.querySelector('.feed-hero-art img');
    if (!img) return;
    const apply = () => {
      try {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 20;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(img, 0, img.naturalHeight * .35, img.naturalWidth * .55, img.naturalHeight * .65, 0, 0, 20, 20);
        const data = context.getImageData(0, 0, 20, 20).data;
        let r = 0, g = 0, b = 0, sum = 0;
        for (let i = 0; i < data.length; i += 4) { const w = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) + 12; r += data[i] * w; g += data[i + 1] * w; b += data[i + 2] * w; sum += w; }
        const [h, sat, light] = hsl(r / sum, g / sum, b / sum);
        slide.style.setProperty('--th', String(Math.round(h)));
        slide.style.setProperty('--ts', `${Math.round(Math.min(sat * 1.15, 72))}%`);
        slide.style.setProperty('--tl', `${Math.round(Math.min(Math.max(light * .55, 13), 26))}%`);
      } catch { /* keep the default tint */ }
    };
    img.addEventListener('load', apply);
    if (img.complete && img.naturalWidth) apply();
  }
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), light = (max + min) / 2, d = max - min;
    if (!d) return [0, 0, light * 100];
    const sat = d / (1 - Math.abs(2 * light - 1));
    const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, sat * 100, light * 100];
  }

  // Turns every few seconds; holds still while the pointer or focus is on it, while the tab is hidden,
  // and for people who ask for reduced motion. Swiping and the dots move it by hand.
  function carousel(section) {
    const track = section?.querySelector('.feed-hero-track'), dots = [...(section?.querySelectorAll('[data-hero-dot]') || [])];
    if (!track || dots.length < 2) return () => {};
    const count = dots.length, still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let index = 0, held = false, timer = null;
    const mark = next => { index = next; dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === next))); };
    const show = next => { mark((next + count) % count); track.scrollTo({ left: index * track.clientWidth, behavior: still ? 'auto' : 'smooth' }); };
    const schedule = () => { clearTimeout(timer); if (!still && !held && !document.hidden) timer = setTimeout(() => { show(index + 1); schedule(); }, TURN); };
    const hold = value => () => { held = value; schedule(); };
    let frame = 0;
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const at = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (at !== index) { mark(Math.min(count - 1, at)); schedule(); } }); };
    const onDot = event => { const dot = event.target.closest('[data-hero-dot]'); if (dot) { show(Number(dot.dataset.heroDot)); schedule(); } };
    const listeners = new AbortController(), { signal } = listeners;
    track.addEventListener('scroll', onScroll, { passive: true, signal });
    section.addEventListener('click', onDot, { signal });
    section.addEventListener('pointerenter', hold(true), { signal });
    section.addEventListener('pointerleave', hold(false), { signal });
    section.addEventListener('focusin', hold(true), { signal });
    section.addEventListener('focusout', event => { if (!section.contains(event.relatedTarget)) hold(false)(); }, { signal });
    document.addEventListener('visibilitychange', schedule, { signal });
    schedule();
    return () => { listeners.abort(); clearTimeout(timer); cancelAnimationFrame(frame); };
  }

  async function load() {
    const requestedAt = performance.now(), current = ++version;
    controller?.abort(); controller = new AbortController();
    const read = params => api(base + new URLSearchParams({ ...params, type: 'works' }), { signal: controller.signal }).then(data => (data.items || data.works || []).filter(work => work.type !== 'card'));
    try {
      const [featured, ...rows] = await Promise.all([read({ sort: 'likes', limit: String(FEATURED) }), ...ORDER.map(category => read({ category, sort: 'recommended', limit: String(ROW) }))]);
      if (disposed || current !== version) return;
      const data = { featured, rows: Object.fromEntries(ORDER.map((id, index) => [id, rows[index]])) };
      if (!guest) [...featured, ...rows.flat()].forEach(work => syncSocial(work, requestedAt));
      // Re-render only when something changed, so a returning visit does not rebuild tiles under the pointer.
      const same = JSON.stringify(cache.get(key)) === JSON.stringify(data);
      cache.set(key, data); if (!same) render(data);
    } catch { if (!disposed && current === version && !cache.has(key)) { stopImpressions(); stopCarousel(); host.innerHTML = ''; onReady(false); } }
  }

  const click = event => {
    const more = event.target.closest('[data-shelf-category]');
    if (more) onCategory(more.dataset.shelfCategory);
  };
  host.addEventListener('click', click);

  return {
    update(query) {
      const show = isShelfView(query);
      host.hidden = !show;
      if (!show) { controller?.abort(); version++; stopImpressions(); stopCarousel(); onReady(false); return; }
      if (cache.has(key)) render(cache.get(key));
      void load();
    },
    dispose() { disposed = true; version++; controller?.abort(); stopImpressions(); stopCarousel(); host.removeEventListener('click', click); },
  };
}
