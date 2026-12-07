// Runs in <head>, before the Feed can paint. No film or auth work happens here.
(() => {
  const root = document.documentElement;
  // Reserve the mobile Feed header before auth and modules finish loading.
  function markFeedRoute(){
    const feed=['/','/feed','/discover'].includes(location.hash.slice(1).split('?')[0]||'/');
    root.classList[feed?'add':'remove']('feed-route');
  }
  markFeedRoute();window.addEventListener?.('hashchange',markFeedRoute);
  let active = false;
  try {
    const path = (location.hash.slice(1).split('?')[0] || '/');
    active = ['/', '/feed', '/discover'].includes(path)
      && localStorage.getItem('tryme.opening.seen.v1') !== '1'
      && sessionStorage.getItem('tryme.opening.seen.v1') !== '1'
      && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { /* Storage denied: show the site normally. */ }
  const boot = window.OpeningBoot = {
    active, expired: false, skipped: false, startedAt: performance.now(),
    release() {
      clearTimeout(timer);
      document.removeEventListener('click', skipClick);
      document.removeEventListener('keydown', skipKey);
      boot.active = false;
      root.classList.remove('opening-pending');
      const shell = document.getElementById('site-shell');
      if (shell) { shell.inert = false; shell.removeAttribute('aria-hidden'); }
    }
  };
  function skip() {
    if (!boot.active) return;
    boot.skipped = true;
    for (const storage of ['localStorage','sessionStorage']) try { window[storage].setItem('tryme.opening.seen.v1','1'); } catch {}
    boot.release();
    document.getElementById('main')?.focus({preventScroll:true});
  }
  function skipClick(event) { if (event.target.closest?.('[data-opening-skip]')) { event.preventDefault(); skip(); } }
  function skipKey(event) { if (event.key === 'Escape') { event.preventDefault(); skip(); } }
  const timer = active ? setTimeout(() => { boot.expired = true; boot.release(); }, 12000) : null;
  if (active) {
    root.classList.add('opening-pending');
    document.addEventListener('click', skipClick);
    document.addEventListener('keydown', skipKey);
  }
})();
