import {t, registerMessages} from './i18n.js';

registerMessages({
  '创作中心':'Studio', '工作台导航':'Workspace navigation',
  '返回网站灵感':'Back to websites', '返回游戏':'Back to games', '返回搜索结果':'Back to results',
  '返回个人主页':'Back to profile', '返回名片':'Back to card', '返回 Feed':'Back to Feed',
  '返回作品':'Back to work', '返回关注列表':'Back to following', '返回收藏':'Back to favorites',
  '返回消息':'Back to notifications',
  '管理作品':'Manage works', '发布、编辑与版本管理':'Publish, edit and manage versions',
  '管理名片':'Manage cards', '制作、更新与分享':'Create, update and share',
  '查看数据':'View analytics', '访问、试玩与趋势':'Visits, plays and trends',
  '返回作品管理':'Back to works', '返回名片管理':'Back to cards',
});

// Only the signed-in management routes share this frame. Public profiles,
// Feed, other creators' cards and the legacy following route keep their views.
export function workspaceSection({path = '', params} = {}) {
  if (path === '/studio/data') return 'data';
  if (path === '/studio' || path === '/studio/works' || path.startsWith('/studio/works/') || path === '/publish' || path.startsWith('/published/')) return 'works';
  if ((path === '/cards' && params?.get('following') !== '1') || path.startsWith('/cards/me') || path.startsWith('/cards/templates/') || path.startsWith('/cards/covers/')) return 'cards';
  return null;
}

const sections = [
  ['works', '/studio/works', '管理作品', 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z'],
  ['cards', '/cards', '管理名片', 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M10 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M5 16c.5-3 5.5-3 6 0 M14 10h5 M14 14h3'],
  ['data', '/studio/data', '查看数据', 'M4 20h16 M6 16v-5 M12 16V4 M18 16V8'],
];

function returnLabel(raw) {
  if (typeof raw !== 'string') return;
  const [path, query] = raw.split('?');
  if (/^\/author\/[^/]+$/.test(path)) return '返回个人主页';
  if (/^\/card\/[^/]+$/.test(path)) return '返回名片';
  if (/^\/work\/[^/]+$/.test(path)) return '返回作品';
  if (['/', '/feed', '/discover'].includes(path)) {
    const params = new URLSearchParams(query);
    if (params.get('q')) return '返回搜索结果';
    if (params.get('category') === 'website') return '返回网站灵感';
    if (params.get('category') === 'game') return '返回游戏';
    return '返回 Feed';
  }
  if (path === '/favorites') return '返回收藏';
  if (path === '/following') return '返回关注列表';
  if (path === '/notifications') return '返回消息';
}

// A visit spans the three workspace sections and their detail pages. Keep the
// entry on each history item so Back and reload can restore the correct origin.
export function createWorkspaceNavigation() {
  let entry, owner, shelves;
  return {
    beforeRoute(from, next, userId, main) {
      const switched = owner && owner !== userId;
      if (switched) entry = shelves = undefined;
      owner = userId;
      if (!workspaceSection(next)) {
        const workDetail = next.path.startsWith('/work/') && next.params.get('from')?.startsWith('/studio/works');
        const cardDetail = next.path.startsWith('/card/') && from.startsWith('/cards');
        if (!workDetail && !cardDetail) entry = undefined;
        return;
      }
      if (!entry && !switched && returnLabel(from)) entry = from;
      // Capture before the router tears down the Feed. Horizontal offsets are
      // local to the live page, independent of the normal vertical scroll map.
      if (entry !== from) return;
      const offsets = [];
      for (const kind of ['game', 'website']) {
        const selector = '.feed-shelf--' + kind + ' .feed-shelf-row';
        const left = main.querySelector(selector)?.scrollLeft;
        if (left > 0) offsets.push([selector, left]);
      }
      shelves = offsets.length ? {from, offsets} : undefined;
    },
    origin(userId, history) {
      if (owner !== userId) {
        owner = userId;
        entry = shelves = undefined;
      }
      const saved = history.state?.studioReturn;
      if (saved?.owner === userId && returnLabel(saved.path)) entry = saved.path;
      entry ||= '/feed';
      if (saved?.owner !== userId || saved.path !== entry) {
        history.replaceState({...history.state, studioReturn:{owner:userId, path:entry}}, '');
      }
      return entry;
    },
    restoreShelves(main, raw, userId) {
      const prior = shelves;
      shelves = undefined;
      if (!prior || owner !== userId || prior.from !== raw) return;
      for (const [selector, left] of prior.offsets) {
        main.querySelector(selector)?.scrollTo({left, behavior:'instant'});
      }
    },
  };
}

export function creatorWorkspace(content, {route, user, origin = '/feed'} = {}) {
  const active = workspaceSection(route);
  if (!active || !user?.id) return content;
  const links = sections.map(([id, href, label, path]) => {
    const icon = `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
    return `<a href="#${href}"${active===id?' class="active" aria-current="page"':''}>${icon}<span>${t(label)}</span></a>`;
  }).join('');
  const {path, params} = route;
  const root = path === '/studio/data'
    || (path === '/cards' && params?.get('history') !== '1' && params?.get('inbox') !== '1')
    || (['/studio','/studio/works'].includes(path) && params?.get('state') !== 'archived' && params?.get('inbox') !== '1');
  if (!returnLabel(origin)) origin = '/feed';
  const href = '#' + origin.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const back = root ? `<header class="creator-workspace-header"><a class="studio-return" href="${href}"><svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10H4m5-5-5 5 5 5"/></svg>${t(returnLabel(origin))}</a></header>` : '';
  return `<div class="page creator-workspace">${back}<nav class="creator-workspace-nav" aria-label="${t('工作台导航')}">${links}</nav><div class="creator-workspace-body">${content}</div></div>`;
}
