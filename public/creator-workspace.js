import {t, registerMessages} from './i18n.js';

registerMessages({
  '创作工作台':'Creator workspace', '工作台导航':'Workspace navigation',
  '浏览 Feed':'Browse Feed', '前往个人主页':'Go to profile',
  '访客看到的个人资料与公开作品':'Your profile and public works, as visitors see them',
  '管理作品':'Manage works', '发布、编辑与版本管理':'Publish, edit and manage versions',
  '管理名片':'Manage cards', '制作、更新与分享':'Create, update and share',
  '查看数据':'View analytics', '访问、试玩与趋势':'Visits, plays and trends',
  '继续发布草稿':'Continue publishing draft', '继续草稿':'Continue draft',
  '已保留上次填写的内容':'Your previous progress is saved.',
  '返回作品管理':'Back to works', '返回名片管理':'Back to cards',
  '编辑个人资料':'Edit profile',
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

export function creatorWorkspace(content, {route, user} = {}) {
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
  const shortcuts = root ? `<div class="creator-workspace-links"><a href="#/feed">← ${t('浏览 Feed')}</a><a href="#/author/${encodeURIComponent(user.id)}" title="${t('访客看到的个人资料与公开作品')}">${t('前往个人主页')} ↗</a><button type="button" data-edit-profile>${t('编辑个人资料')}</button></div>` : '';
  return `<div class="page creator-workspace"><header class="creator-workspace-header"><p class="creator-workspace-title">${t('创作工作台')}</p>${shortcuts}</header><nav class="creator-workspace-nav" aria-label="${t('工作台导航')}">${links}</nav><div class="creator-workspace-body">${content}</div></div>`;
}

export function publishResumeMarkup(draft = {}, file = null) {
  if (!file && !['name','desc','url','githubURL','html'].some(key => typeof draft[key] === 'string' && draft[key].trim())) return '';
  return `<aside class="workspace-resume"><div><strong>${t('继续发布草稿')}</strong><p>${t('已保留上次填写的内容')}</p></div><a class="button quiet" href="#/publish">${t('继续草稿')} →</a></aside>`;
}
