// Position along the diagonal of the ink face, from bottom left to top right.
// Both the WebGL print and the lightweight previews use the same light.
export const REST_LIGHT = .2;

export function portraitLight(surface, pointer) {
  if (!pointer) return REST_LIGHT;
  const box = surface.getBoundingClientRect();
  if (!box.width || !box.height) return REST_LIGHT;
  const clamp = n => Math.max(0, Math.min(1, n));
  const x = clamp((pointer.clientX - box.left) / box.width);
  const y = clamp((box.bottom - pointer.clientY) / box.height);
  return (.92 * x + .38 * y) / 1.30;
}

// Keep the reflection off the printable canvas and out of its QR pixels.
export function mountPortraitLight(canvas) {
  const host = canvas?.parentElement;
  if (!host) return () => {};
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reset = () => host.style.removeProperty('--portrait-light');
  const move = event => {
    if (event.pointerType !== 'mouse' || reduced?.matches) return;
    host.style.setProperty('--portrait-light', portraitLight(host, event) * 100 + '%');
  };
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerleave', reset);
  host.addEventListener('pointercancel', reset);
  reduced?.addEventListener('change', reset);
  return () => {
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerleave', reset);
    host.removeEventListener('pointercancel', reset);
    reduced?.removeEventListener('change', reset);
    reset();
  };
}
