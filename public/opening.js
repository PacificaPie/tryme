// Keep the original marker so returning visitors don't get a second opening.
const seenKey = 'tryme.opening.seen.v1';
function rememberOpening(window, automatic) {
  const stores = [];
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const store = window[name];
      if (automatic && store.getItem(seenKey) === '1') return false;
      stores.push(store);
    } catch { /* Try the other store in privacy mode. */ }
  }
  // Claim the visit before loading the frame, even if skipped or refreshed.
  let saved = false;
  for (const store of stores) {
    try { store.setItem(seenKey, '1'); saved = true; } catch { /* Read-only storage. */ }
  }
  return saved || !automatic;
}

// The last frame matches the interactive portrait, including on manual replays.
export function createOpening({ document = globalThis.document, window = globalThis.window,
  onReturn = () => {}, english = false } = {}) {
  const shell = document.querySelector('#site-shell');
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let overlay, frame, ready, finished, startup, reveal, cleanupTimer, focus, openedAt;
  function cleanup() {
    clearTimeout(startup); clearTimeout(reveal); clearTimeout(cleanupTimer);
    window.removeEventListener('message', message);
    window.removeEventListener('keydown', key);
    window.removeEventListener('pagehide', hide);
    media.removeEventListener('change', reduce);
    overlay?.remove(); overlay = frame = null;
    document.body.classList.remove('opening-active');
    shell.inert = false; shell.removeAttribute('aria-hidden');
  }
  function finish(reason) {
    if (finished || !overlay) return;
    finished = true;
    clearTimeout(startup); clearTimeout(reveal);
    const done = () => {
      cleanup();
      focus?.focus({preventScroll:true});
      onReturn(reason);
    };
    if (media.matches || reason !== 'complete') { done(); return; }
    overlay.style.opacity = '0';
    cleanupTimer = setTimeout(done, 560);
  }
  function message(event) {
    if (finished || event.origin !== window.location.origin || event.source !== frame?.contentWindow ||
        event.data?.channel !== 'tryme-opening') return;
    if (event.data.type === 'ready' && !ready) {
      ready = true; clearTimeout(startup);
      const wait = Math.max(0, 350 - (window.performance.now() - openedAt));
      reveal = setTimeout(() => {
        overlay.querySelector('.opening-boot').classList.add('opening-boot-ready');
        reveal = setTimeout(() => {
          overlay.querySelector('.opening-boot')?.remove();
          frame.contentWindow.postMessage({channel:'tryme-opening',type:'start'}, window.location.origin);
        }, 320);
      }, wait);
    }
    if (event.data.type === 'complete' || event.data.type === 'failed') finish(event.data.type);
  }
  function key(event) {
    if (event.key === 'Escape') { event.preventDefault(); finish('skipped'); }
    if (event.key === 'Tab') { event.preventDefault(); overlay.querySelector('[data-opening-skip]').focus(); }
  }
  function cancel() { if (overlay) { finished = true; cleanup(); } }
  function hide() { finish('hidden'); }
  function reduce() { if (media.matches) finish('reduced'); }
  function play({automatic = false} = {}) {
    if (overlay || media.matches || !rememberOpening(window, automatic)) return false;
    openedAt = window.performance.now();
    focus = automatic ? document.querySelector('#main') : document.activeElement;
    finished = ready = false;
    overlay = document.createElement('section'); overlay.id = 'site-opening';
    overlay.setAttribute('role','dialog'); overlay.setAttribute('aria-modal','true'); overlay.setAttribute('aria-label','TryMe');
    overlay.innerHTML = '<div class="opening-boot"><span aria-hidden="true">TryMe</span><p role="status">' +
      (english?'Loading film…':'正在准备开场…') + '</p></div><button type="button" class="opening-skip" data-opening-skip>' +
      (english?'Skip film':'跳过开场') + '</button>';
    const skip = overlay.querySelector('[data-opening-skip]');
    overlay.addEventListener('click', () => finish('skipped'));
    frame = document.createElement('iframe'); frame.src = '/opening/index.html'; frame.title = 'TryMe';
    frame.tabIndex = -1; frame.setAttribute('aria-hidden','true'); overlay.append(frame);
    window.addEventListener('message', message); window.addEventListener('keydown', key);
    window.addEventListener('pagehide', hide); media.addEventListener('change', reduce);
    document.body.append(overlay); document.body.classList.add('opening-active');
    shell.inert = true; shell.setAttribute('aria-hidden','true'); skip.focus({preventScroll:true});
    startup = setTimeout(() => finish('timeout'), 12000);
    return true;
  }
  return {play,cancel};
}
