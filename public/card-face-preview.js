import { getLocale } from './i18n.js';
import { mountPortraitLight } from './lit-city/portrait-light.js';

// A still of the actual face, without starting a WebGL scene on the profile page.
export const hasPortraitFace = card => card?.template === 'city' && !['ivory', 'cobalt'].includes(card.backStyle);

export function mountCardFacePreview(root, card) {
  const canvas = root.querySelector('[data-card-face-preview]');
  if (!canvas || !hasPortraitFace(card)) return { dispose() {} };
  const removeLight = mountPortraitLight(canvas);
  let disposed = false, observer = null, frame = 0, pendingImage = null, restate = null;
  const alive = () => !disposed && canvas.isConnected;
  const ready = import('./lit-city/portrait-face.js').then(async ({ drawPortraitFace, faceProfile, initialPortrait, qrRows }) => {
    const { cleanCardFace, localMedia } = await import('./lit-city/data.js');
    if (!alive()) return;
    const origin = location.origin;
    let author = { ...card, ...cleanCardFace(card, origin) };
    let portrait = initialPortrait(card.name);
    const desktop = canvas.dataset.fullFace !== undefined;
    const face = desktop ? document.createElement('canvas') : canvas;
    const layout = desktop ? (await import('./card-export.js')).FACE_POSTER : null;
    if (!alive()) return;
    if (desktop) {
      face.width = layout.width - layout.margin * 2;
      face.height = layout.height - layout.margin * 2;
    }
    const paint = () => {
      frame = 0;
      if (!alive()) return;
      drawPortraitFace(face, faceProfile(author, getLocale() === 'en'), {
        portrait, qr: qrRows(author.profileUrl), compact: canvas.dataset.fullFace===undefined && canvas.getBoundingClientRect().width < 480,
      });
      if (desktop) {
        // Match the desktop export's margin. Prefilter the dot matrix before
        // downscaling to a small hover preview to avoid moiré bands.
        const width = Math.round(canvas.clientWidth * window.devicePixelRatio);
        if (!width) return;
        let source = document.createElement('canvas');
        source.width = layout.width; source.height = layout.height;
        const ctx = source.getContext('2d');
        ctx.fillStyle = '#0e0f12'; ctx.fillRect(0, 0, source.width, source.height);
        ctx.drawImage(face, layout.margin, layout.margin);
        canvas.width = width; canvas.height = Math.round(width * source.height / source.width);
        while (source.width > width * 2) {
          const next = document.createElement('canvas');
          next.width = Math.round(source.width/2); next.height = Math.round(source.height/2);
          next.getContext('2d').drawImage(source, 0, 0, next.width, next.height);
          source = next;
        }
        canvas.getContext('2d').drawImage(source, 0, 0, width, canvas.height);
      }
      canvas.dataset.ready = 'true';
    };
    const repaint = () => { if (!frame && alive()) frame = requestAnimationFrame(paint); };
    restate = () => { author = { ...card, ...cleanCardFace(card, origin) }; repaint(); };
    paint();
    observer = typeof ResizeObserver === 'function' ? new ResizeObserver(repaint) : null;
    observer?.observe(canvas);
    const sources = [...new Set([author.portraitUrl, card.avatarUrl && localMedia(card.avatarUrl, origin)].filter(Boolean))];
    const next = () => {
      if (!alive()) return;
      const source = sources.shift();
      if (!source) { canvas.dataset.portraitReady = 'true'; return; }
      const image = pendingImage = new Image();
      image.onload = () => { if (alive()) { portrait = image; paint(); canvas.dataset.portraitReady = 'true'; } };
      image.onerror = next;
      image.src = source;
    };
    next();
  }).catch(() => { if (alive()) canvas.dataset.ready = 'error'; });
  return { ready,
    // New numbers under a face that stays on screen. Only they are redrawn: the picture already loaded is kept.
    setStats(stats) { card = { ...card, stats: stats ?? null }; restate?.(); },
    dispose() {
      disposed = true; removeLight(); observer?.disconnect(); if (frame) cancelAnimationFrame(frame);
      if (pendingImage) { pendingImage.onload = null; pendingImage.onerror = null; pendingImage.src = ''; }
    } };
}

// The same still, kept current while its page stays open. The numbers on the face are the creator's live
// totals; a page left open would otherwise go on showing the ones it loaded with. They are read again when
// the page comes back into view (at most once a minute) and once an hour while it stays in view, and the
// face is redrawn only if they changed. `read` resolves to the card as the server has it now, or null.
export function mountLiveCardFace(root, card, { read, interval = 3600000, gap = 60000, events = globalThis, visibility = globalThis.document, timers = globalThis, now = Date.now, mount = mountCardFacePreview } = {}) {
  const preview = mount(root, card);
  // No face is drawn (no card yet, or a card that keeps its text back): there are no numbers to keep current.
  if (typeof preview.setStats !== 'function' || typeof read !== 'function') return preview;
  let shown = JSON.stringify(card?.stats ?? null), last = now(), disposed = false, pending = false, timer = null;
  const alive = () => !disposed && root.isConnected !== false;
  const rest = () => { timers.clearTimeout(timer); timer = null; };
  const schedule = () => { rest(); if (alive() && !visibility?.hidden) timer = timers.setTimeout(() => { if (!visibility?.hidden) void refresh(); }, Math.max(0, interval - (now() - last))); };
  async function refresh() {
    if (!alive() || pending) return;
    rest(); pending = true;
    try {
      const next = await read(), numbers = JSON.stringify(next?.stats ?? null);
      // A reading that carries no numbers (the server could not count just now) leaves the ones shown.
      if (alive() && next?.stats && numbers !== shown) { shown = numbers; preview.setStats(next.stats); }
    } catch { /* What is shown stays; the next reading tries again. */ }
    finally { pending = false; last = now(); schedule(); }
  }
  const wake = () => { if (!alive() || visibility?.hidden) return rest(); if (now() - last >= gap) void refresh(); else schedule(); };
  events?.addEventListener?.('focus', wake); visibility?.addEventListener?.('visibilitychange', wake);
  schedule();
  return {
    get ready() { return preview.ready; },
    refresh,
    dispose() { disposed = true; rest(); events?.removeEventListener?.('focus', wake); visibility?.removeEventListener?.('visibilitychange', wake); preview.dispose(); },
  };
}
