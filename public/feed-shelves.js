import { t, registerMessages } from './i18n.js';
import { WORK_CATEGORIES } from './work-categories.js';
import { mountFeedImpressions } from './feed-impressions.js';

registerMessages({ '最受欢迎': 'Popular', '看全部': 'See all', '看全部{category}': 'See all {category}' });

// Starting points above the Feed grid: the most liked works as one large and four small tiles,
// then one sideways row per category. Only the default view shows them (all categories,
// recommended order, no search, not following). They read the same discover API as the grid.
const ORDER = ['game', 'website', 'other'];
const FEATURED = 5, ROW = 8, MIN_ROW = 3;
const cache = new Map();
export function clearFeedShelves() { cache.clear(); }

export function isShelfView(query) {
  return query.category === 'all' && !query.q && query.following !== '1' && query.sort === 'recommended' && (query.type || 'works') === 'works';
}

export function mountFeedShelves(host, { api, guest, userId, workTile, syncSocial, esc, onCategory, impressions = mountFeedImpressions }) {
  let disposed = false, controller = null, version = 0;
  let observers = [];
  const base = guest ? '/api/public/discover?' : '/api/discover?';
  const key = guest ? 'guest' : 'member:' + userId;
  const tile = work => workTile(work, { social: !guest, feed: true });
  const stopImpressions = () => { observers.forEach(observer => observer.dispose()); observers = []; };

  function render(data) {
    if (disposed) return;
    stopImpressions();
    const featured = data.featured.length >= FEATURED ? `<section class="feed-shelf" aria-labelledby="shelf-featured"><div class="feed-shelf-head"><h2 id="shelf-featured">${t('最受欢迎')}</h2></div><div class="feed-grid feed-featured" data-feed-sort="likes" role="list">${data.featured.slice(0, FEATURED).map(tile).join('')}</div></section>` : '';
    const rows = ORDER.map(id => {
      const works = data.rows[id] || [];
      if (works.length < MIN_ROW) return '';
      const label = t(WORK_CATEGORIES.find(category => category.id === id).short);
      return `<section class="feed-shelf" aria-labelledby="shelf-${id}"><div class="feed-shelf-head"><h2 id="shelf-${id}">${esc(label)}</h2><button type="button" class="feed-shelf-more" data-shelf-category="${id}" aria-label="${esc(t('看全部{category}', { category: label }))}">${t('看全部')} →</button></div><div class="feed-grid feed-shelf-row" data-feed-sort="recommended" role="list">${works.map(tile).join('')}</div></section>`;
    }).join('');
    host.innerHTML = featured || rows ? `${featured}${rows}<h2 class="feed-shelf-all">${t('全部作品')}</h2>` : '';
    host.querySelectorAll('.work-tile').forEach(item => item.setAttribute('role', 'listitem'));
    // Each list uses its actual ranking. The shared per-viewer ledger prevents
    // the same work being counted again in another shelf or the main grid.
    if (!guest && userId && !host.hidden) observers = [...host.querySelectorAll('.feed-grid')].map(grid => impressions(grid, { api, userId, sort: grid.dataset.feedSort, host }));
    // The large tile shows the whole cover; a blurred copy of the same image fills the edges instead of cropping.
    const big = host.querySelector?.('.feed-featured .cover'), src = big?.querySelector('img')?.getAttribute('src');
    if (src) big.style.setProperty('--cover-src', `url("${src.replace(/["\\\n]/g, encodeURIComponent)}")`);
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
    } catch { if (!disposed && current === version && !cache.has(key)) { stopImpressions(); host.innerHTML = ''; } }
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
      if (!show) { controller?.abort(); version++; stopImpressions(); return; }
      if (cache.has(key)) render(cache.get(key));
      void load();
    },
    dispose() { disposed = true; version++; controller?.abort(); stopImpressions(); host.removeEventListener('click', click); },
  };
}
