import { pageNumbers } from './discovery.js';
import { t, registerMessages } from './i18n.js';

registerMessages({
  '搜索我的作品': 'Search my works',
  '清空搜索': 'Clear search',
  '找到 {count} 件作品': '{count} matches',
  '找到 1 件作品': '1 match',
  '没有匹配的作品': 'No matching works',
  '作品分页': 'Work pages',
  '上一页': 'Previous page', '下一页': 'Next page',
  '第 {page} 页': 'Page {page}',
});

const pageSize = 10;
const normalize = value => (value || '').normalize('NFKC').toLowerCase().trim();

// readMine has already followed all cursors for the signed-in creator.
// Only render the current slice, including when a publication links to a work.
export function selectWorkPage(works, query, page, focusId) {
  const target = focusId ? works.findIndex(work => work.id === focusId) : -1;
  const term = target < 0 ? normalize(query) : '';
  const matches = term ? works.filter(work => normalize(work.name).includes(term) || normalize(work.desc).includes(term)) : works;
  const pages = Math.ceil(matches.length / pageSize);
  const current = target < 0 ? Math.max(1, Math.min(page, pages)) : Math.floor(target / pageSize) + 1;
  const start = (current - 1) * pageSize;
  return { items: matches.slice(start, start + pageSize), total: matches.length, pages, current, query: target < 0 ? query : '' };
}

function pager({current, pages}) {
  if (pages < 2) return '';
  const arrow = (step, label, path) => `<button type="button" aria-label="${t(label)}" data-page="${current + step}" ${current + step < 1 || current + step > pages ? 'disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${path}"/></svg></button>`;
  const numbers = pageNumbers(current, pages).map(page => page === '…' ? '<span aria-hidden="true">…</span>' :
    `<button type="button" data-page="${page}" aria-label="${t('第 {page} 页',{page})}" ${page === current ? 'aria-current="page"' : ''}>${page}</button>`
  );
  return `<nav class="works-pages" aria-label="${t('作品分页')}">${arrow(-1,'上一页','M12 5l-5 5 5 5')}${numbers.join('')}${arrow(1,'下一页','M8 5l5 5-5 5')}</nav>`;
}

// Keep the list position across in-app returns, never persist private searches.
let lastView;
export function mountWorkList(root, {owner, works, focusId, renderRow, releaseTarget}) {
  const view = lastView?.owner === owner ? lastView : {owner, query:'', page:1};
  lastView = view;
  const label = t(root.closest?.('html[data-phone]')&&works.every(w=>w.category==='game')?'搜索我的游戏':'搜索我的作品');
  root.innerHTML = `<div class="works-filter" role="search" aria-label="${label}">
    <div class="works-field">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
      <input type="search" aria-label="${label}" placeholder="${label}" autocomplete="off" aria-controls="works-results">
      <button type="button" hidden aria-label="${t('清空搜索')}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg></button>
    </div>
    <span role="status"></span>
  </div><div id="works-results"></div>`;
  const input = root.querySelector('input');
  const clear = root.querySelector('button');
  const status = root.querySelector('[role=status]');
  const results = root.querySelector('#works-results');
  input.value = view.query;
  function show(page, target) {
    if (!target && focusId) {
      releaseTarget?.();
      focusId = null;
    }
    const selection = selectWorkPage(works, input.value, page, target);
    view.page = selection.current;
    view.query = selection.query;
    if (input.value !== view.query) input.value = view.query;
    clear.hidden = !view.query;
    status.textContent = !view.query.trim() ? '' : !selection.total ? t('没有匹配的作品') :
      selection.total === 1 ? t('找到 1 件作品') : t('找到 {count} 件作品', {count: selection.total});
    results.innerHTML = selection.items.map(renderRow).join('') + pager(selection);
  }
  show(view.page, focusId);
  input.oninput = event => { if (!event.isComposing) show(1); };
  input.oncompositionend = () => show(1);
  clear.onclick = () => { input.value = ''; show(1); input.focus(); };
  input.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing && input.value) {
      event.preventDefault();
      clear.click();
    }
  };
  results.onclick = event => {
    const button = event.target.closest('.works-pages button[data-page]');
    if (!button || button.disabled || button.hasAttribute('aria-current')) return;
    show(Number(button.dataset.page));
    results.querySelector('.work-row a')?.focus({preventScroll:true});
    root.scrollIntoView({block:'start'});
  };
}
