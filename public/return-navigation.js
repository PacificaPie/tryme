import {getLocale} from './i18n.js';
import {destination, workID, paint} from './return-link.js';

const browse = raw => typeof raw === 'string' && raw.length < 1600 &&
  /^\/(?:feed|following|favorites|notifications|author\/[^?#/]+|work\/[\w-]+)(?:\?[^#]*)?$/.test(raw);
const listings = ['feed','game','website','search'];
const query = raw => new URLSearchParams(raw.split('?')[1]);

// Only the three entry points we own can override the normal analytics drill-up.
// Preserve an actual detail URL (including its own parent), never a URL supplied by via.
export function analyticsSource(params, previous, saved) {
  const via = params.get('via'), work = params.get('work');
  if (!work || params.getAll('via').length !== 1 || !['works','archive','detail'].includes(via)) return null;
  const id = saved?.via === via ? saved.id : work;
  const detail = saved?.via === via ? saved.path : previous;
  const base = '/work/' + encodeURIComponent(id);
  const path = via === 'works' ? '/studio/works' : via === 'archive' ? '/studio/works?state=archived'
    : browse(detail) && detail.split('?')[0] === base ? detail : base + '?from=%2Fstudio%2Fworks';
  return {id, via, path};
}

function covers(root) {
  const items = [];
  for (const row of root.querySelectorAll('[data-work-row-id],.work-tile[data-work-id],.feed-hero-slide[data-work-id]')) {
    const src = row.querySelector('.cover img,.feed-hero-art img')?.getAttribute('src');
    if (src) items.push({id:row.dataset.workRowId || row.dataset.workId, src});
  }
  return items;
}

// This context belongs to a single account and a single browser history entry.
// Keep artwork in memory only; render a compact link on cold loads.
export function createReturnNavigation() {
  let owner, last, profile, source, focus, editor, parent;
  const artwork = new Map();
  function account(id) {
    if (id === owner) return;
    owner = id;
    last = profile = source = focus = editor = parent = undefined;
    artwork.clear();
  }
  function beforeRoute(from, to, userId, root, history) {
    const switched = owner && owner !== userId;
    account(userId);
    if (switched) from = '';
    const old = from.split('?')[0], key = destination(from);
    const {path, raw, params} = to;
    const saved = history.state?.returnSource;
    const prior = saved?.owner === owner ? saved : null;
    if (from && from !== raw) {
      if (key === 'works' || listings.includes(key)) artwork.set(key, covers(root));
      if (key === 'published' || key === 'detail') {
        const src = root.querySelector('.detail-cover img,.published-result .cover img')?.getAttribute('src');
        if (src) last = {id:workID(from),src};
      }
      if (key === 'user') profile = {path:old,avatarUrl:root.querySelector('.creator-home-avatar img')?.getAttribute('src'),name:root.querySelector('h1')?.textContent};
    }
    const id = (key === 'stats' && source?.id) || workID(from);
    focus = path === '/studio/works' && !params.has('inbox') && from !== raw ? id : '';
    source = path === '/studio/data' ? analyticsSource(params, from, prior?.analytics) : null;

    if (path.startsWith('/cards/me')) {
      if (['cardHistory','cardInbox'].includes(key)) editor = from;
      else if (!old.startsWith('/cards/me') && !old.startsWith('/work/')) editor = '';
      if (['cardHistory','cardInbox'].includes(destination(prior?.editor || ''))) editor = prior.editor;
    } else if (!(key === 'preview' && path.startsWith('/work/'))) editor = '';

    const secondary = ['/favorites','/following','/notifications'].includes(path) || path.startsWith('/author/');
    const returning = parent === raw;
    parent = '';
    if (secondary && !params.has('work') && !['archive','works'].includes(params.get('from'))) {
      const explicit = params.get('from');
      const candidate = browse(explicit) ? explicit : browse(prior?.parent) ? prior.parent : returning ? '' : from;
      if (browse(candidate) && candidate.split('?')[0] !== path && query(candidate).get('from')?.split('?')[0] !== path) parent = candidate;
    }
    if (source || editor || parent || prior) {
      history.replaceState({...history.state,returnSource:{owner,analytics:source,editor,parent}},'');
    }
  }

  function decorate(root, route, user) {
    account(user?.id);
    const {path, raw, params} = route;
    const en = getLocale() === 'en';
    const extra = root.querySelector('.favorites-page,.creator-directory-page');
    if (extra?.firstElementChild && !extra.querySelector('a.back')) {
      const back = document.createElement('a');
      back.className = 'back';
      back.href = '#/feed';
      extra.prepend(back);
    }
    for (const node of root.querySelectorAll('a.back,.studio-return,.feed-back,.work-browse-back a')) {
      let href = node.getAttribute('href') || '/feed';
      if (editor && path.startsWith('/cards/me') && node.closest('.card-builder-top') && href === '#/cards') {
        href = '#' + editor;
        node.setAttribute('href', href);
      }
      if (parent && node.matches('a.back') && href === '#/feed') {
        href = '#' + parent;
        node.setAttribute('href', href);
      }
      const target = href.replace(/^#/,'');
      const key = destination(target);
      const compact = node.matches('.work-browse-back a') || ['welcome','unknown'].includes(key);
      const context = path.endsWith('/edit') ? (en?'Edit':'编辑')
        : path.includes('/versions/') ? (en?'Preview':'版本试玩')
        : path === '/cards/me/preview' && params.has('append') ? (en?'Preview':'更新预览')
        : path.startsWith('/work/') && key !== 'detail' ? (en?'Details':'作品详情') : '';
      const id = key === 'detail' ? workID(target) : workID(raw) || workID(target);
      const identity = key === 'user' ? (profile?.path === target.split('?')[0] ? profile : undefined)
        : key === 'card' ? undefined : user;
      const pool = ['history','detail','published'].includes(key) ? 'works' : key;
      const visible = artwork.get(pool) || [];
      const src = root.querySelector('.detail-cover img,.published-result .cover img')?.getAttribute('src');
      const front = src ? {id:workID(raw),src} : last;
      const list = front && front.id === id ? [front,...visible] : visible;
      paint(node,{key,id,visible:list,user:identity,en,style:compact?'b':'mix',context:compact?'':context,
        query:key === 'search' ? query(target).get('q') : ''});
    }
    for (const node of root.querySelectorAll('[data-return-step]:not(.rt)')) {
      node.classList.add('rt-prev');
      const title = node.textContent.trim().replace(/^←\s*/,'').replace(/^返回|^Back to /,'');
      paint(node,{key:node.dataset.returnStep,title,style:'b',en});
    }
  }

  function restoreRow(root) {
    if (!focus) return;
    const row = root.querySelector('[data-work-row-id="'+CSS.escape(focus)+'"]');
    focus = '';
    if (!row) return;
    requestAnimationFrame(()=>{
      if (!row.isConnected) return;
      const box = row.getBoundingClientRect();
      if (box.top < 82 || box.bottom > innerHeight - 20) row.scrollIntoView({block:'center',behavior:'instant'});
      row.querySelector('summary')?.focus({preventScroll:true});
    });
  }

  function analytics(works, go, history) {
    const items = works.map(work=>({id:work.id,src:work.coverUrl,archived:!!work.archivedAt}));
    const en = getLocale() === 'en';
    let entry = source;
    return {
      render(button) {
        const key = entry ? destination(entry.path) : 'stats';
        const visible = artwork.get(key) || (key === 'works' ? items.filter(row=>!row.archived) : items);
        paint(button,{key,id:entry?.id,visible,en,context:en?'Work analytics':'作品数据'});
      },
      exit() {
        if (!entry) return false;
        go(entry.path);
        return true;
      },
      sync(params) {
        // Once the user explicitly switches to all works, further drilling
        // belongs to the overview again, even after a reload.
        if (!entry) return;
        if (params.has('work')) params.set('via',entry.via);
        else {
          entry = source = null;
          history.replaceState({...history.state,returnSource:{owner}},'');
        }
      }
    };
  }
  return {beforeRoute, decorate, restoreRow, analytics};
}
