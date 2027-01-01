import { getLocale, registerMessages, t } from './i18n.js';

registerMessages({
  '全站搜索': 'Search TryMe',
  '关闭全站搜索': 'Close search',
  '全站搜索作品或创作者': 'Search all works and creators',
});

// Reuse the site form so a submitted query follows the normal Feed search path.
export function mountStudioSearch(topBar) {
  const topSearch = topBar.querySelector('.header-search');
  const globalField = topSearch.querySelector('input');
  topSearch.id = 'search-site';
  const searchToggle = document.createElement('button');
  searchToggle.className = 'studio-find';
  searchToggle.type = 'button';
  searchToggle.setAttribute('aria-controls','search-site');
  const lens = topSearch.querySelector('svg').cloneNode(true);
  searchToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  searchToggle.prepend(lens);
  topBar.querySelector('.header-actions').prepend(searchToggle);
  const submitSearch = document.createElement('button');
  submitSearch.className = 'studio-submit-search';
  submitSearch.type = 'submit';
  submitSearch.append(lens.cloneNode(true));
  topSearch.prepend(submitSearch);

  function showSearch(open, restoreFocus = false) {
    const inStudio = topBar.classList.contains('in-studio');
    if (inStudio && (open || topBar.classList.contains('search-open'))) {
      // On narrow screens the field drops below the header. Dock it at the actual icon.
      const button = searchToggle.getBoundingClientRect();
      topSearch.style.setProperty('--search-x', (button.left + button.width/2) + 'px');
    }
    topBar.classList.toggle('search-open', open);
    topSearch.inert = inStudio && !open;
    searchToggle.setAttribute('aria-expanded', String(open));
    const label = t(open ? '关闭全站搜索' : '全站搜索');
    searchToggle.setAttribute('aria-label', label);
    searchToggle.title = label;
    if (open) globalField.focus({preventScroll:true});
    else if (restoreFocus) searchToggle.focus({preventScroll:true});
  }
  searchToggle.addEventListener('click', () => {
    const closing = topBar.classList.contains('search-open');
    showSearch(!closing, closing);
  });
  topBar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && topBar.classList.contains('search-open')) {
      event.preventDefault();
      showSearch(false, true);
    }
  });
  // A blur with no relatedTarget can precede a click on the toggle. Only dismiss
  // after identifying an actual outside target, never on a transient focus loss.
  function leaveSearch({target}) {
    // A play confirmation pauses the result click. Keep its link and focus
    // available until the player decides whether to navigate.
    if (target.closest?.('.pc-game-confirm[open]')) return;
    if (topBar.classList.contains('search-open') && !topSearch.contains(target) && !searchToggle.contains(target)) {
      showSearch(false);
    }
  }
  // Wait until the tap lands before collapsing the mobile row under the pointer.
  let searchPointer = false;
  document.addEventListener('pointerdown', () => { searchPointer = topBar.classList.contains('search-open'); }, true);
  for (const type of ['pointerup','pointercancel']) {
    document.addEventListener(type, () => { searchPointer = false; }, true);
  }
  window.addEventListener('blur', () => {
    if (topBar.classList.contains('search-open') && document.activeElement?.id === 'game-frame') showSearch(false);
  });
  document.addEventListener('click', leaveSearch, true);
  document.addEventListener('focusin', event => { if (!searchPointer) leaveSearch(event); });

  topSearch.addEventListener('submit', event => {
    if (topBar.classList.contains('in-studio') && !globalField.value.trim()) {
      event.preventDefault();
      showSearch(false, true);
    }
  });

  return function updateStudioSearch(inside) {
    topBar.classList.toggle('in-studio', inside);
    showSearch(false);
    submitSearch.setAttribute('aria-label', t('全站搜索'));
    const label = t(inside ? '全站搜索作品或创作者' : '搜索作品或创作者');
    globalField.placeholder = inside && getLocale() === 'en' ? t('全站搜索') : label;
    globalField.setAttribute('aria-label', label);
    topSearch.setAttribute('aria-label', label);
  };
}
