import { getLocale } from './i18n.js';

// A still of the actual face, without starting a WebGL scene on the profile page.
export const hasPortraitFace = card => card?.template === 'city' && !['ivory', 'cobalt'].includes(card.backStyle);

export function mountCardFacePreview(root, card) {
  const canvas = root.querySelector('[data-card-face-preview]');
  if (!canvas || !hasPortraitFace(card)) return { dispose() {} };
  let disposed = false, observer = null, frame = 0, pendingImage = null;
  const alive = () => !disposed && canvas.isConnected;
  const ready = import('./lit-city/portrait-face.js').then(async ({ drawPortraitFace, faceProfile, initialPortrait, qrRows }) => {
    const { cleanCardFace, localMedia } = await import('./lit-city/data.js');
    if (!alive()) return;
    const origin = location.origin;
    const author = { ...card, ...cleanCardFace(card, origin) };
    let portrait = initialPortrait(card.name);
    const paint = () => {
      frame = 0;
      if (!alive()) return;
      drawPortraitFace(canvas, faceProfile(author, getLocale() === 'en'), {
        portrait, qr: qrRows(author.profileUrl), compact: canvas.getBoundingClientRect().width < 480,
      });
      canvas.dataset.ready = 'true';
    };
    const repaint = () => { if (!frame && alive()) frame = requestAnimationFrame(paint); };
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
  return { ready, dispose() {
    disposed = true; observer?.disconnect(); if (frame) cancelAnimationFrame(frame);
    if (pendingImage) { pendingImage.onload = null; pendingImage.onerror = null; pendingImage.src = ''; }
  } };
}
