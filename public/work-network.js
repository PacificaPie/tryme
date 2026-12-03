// Outside addresses an uploaded work may load from, and the content policy
// built from them. /game/:versionId (lib/funtrack/rules.mjs GAME_CSP) and the
// preview shown before publishing (versioning-state.js) both apply this policy,
// and the folder packer and the prompts for authors read the same lists. The
// cloud browser that takes cover screenshots stays fully offline
// (lib/funtrack/auto-cover-capture.mjs).
//
// A work is anyone's code and runs sealed: it may not contact a server, so what
// a player does or types inside it has nowhere to go. The hosts below are the
// one exception. They serve fixed public files, and whoever published a file
// there is not told who asked for it, so a work can take its libraries, fonts
// and pictures from them and still cannot report to its author. The nearest
// thing to a way out is the public download count some of these hosts publish:
// a number per file per day.
// Add a host only if that stays true of it: no upload, form, redirect or proxy
// service on the host, and no request log that its users can read.
export const LIBRARY_HOSTS = Object.freeze(['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'esm.sh', 'cdn.tailwindcss.com', 'code.jquery.com']);
// Google Fonts: the stylesheet comes from one host and the font files from another.
export const FONT_HOSTS = Object.freeze({ style: 'fonts.googleapis.com', files: 'fonts.gstatic.com' });
// Pictures, sounds and data files: free picture services, and files in a public GitHub repository.
export const ASSET_HOSTS = Object.freeze(['images.unsplash.com', 'picsum.photos', 'fastly.picsum.photos', 'placehold.co', 'raw.githubusercontent.com']);

const OPEN = Object.freeze({
  script: LIBRARY_HOSTS,
  style: Object.freeze([...LIBRARY_HOSTS, FONT_HOSTS.style]),
  font: Object.freeze([...LIBRARY_HOSTS, FONT_HOSTS.files]),
  image: Object.freeze([...LIBRARY_HOSTS, ...ASSET_HOSTS]),
  media: Object.freeze([...LIBRARY_HOSTS, ...ASSET_HOSTS]),
  // fetch() and XMLHttpRequest. No socket address is listed, so WebSocket always fails.
  connect: Object.freeze([...LIBRARY_HOSTS, ...ASSET_HOSTS]),
});
export const OPEN_KINDS = Object.freeze(Object.keys(OPEN));
export const openHosts = kind => OPEN[kind] || [];

// Whether a work can load `value` as that kind of resource. The policy lists
// https origins on the default port, so nothing else counts; `//host/path` is
// https here because every work is served over https.
export function isOpenAddress(value, kind) {
  let url;
  try { url = new URL(String(value ?? '').trim().replace(/^\/\//, 'https://')); } catch { return false; }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && openHosts(kind).includes(url.hostname);
}
// What an address in markup or CSS would be loaded as, judged by its file type.
export function assetKind(value) {
  const path = String(value ?? '').split(/[?#]/)[0].toLowerCase();
  if (/\.(?:woff2?|ttf|otf|eot)$/.test(path)) return 'font';
  if (/\.(?:mp3|ogg|wav|m4a|aac|flac|mp4|webm|vtt)$/.test(path)) return 'media';
  return 'image';
}

const sources = kind => openHosts(kind).map(host => 'https://' + host).join(' ');
// Fetch rules for a document that runs an uploaded work. The frame rules
// (sandbox, frame-ancestors) are added where the document is served.
// 'unsafe-eval' and 'wasm-unsafe-eval' give the work nothing it lacks: every
// script in it is already the author's own. Libraries that compile templates or
// shaders, or ship WebAssembly, need them.
export const WORK_FETCH_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' " + sources('script'),
  "style-src 'unsafe-inline' " + sources('style'),
  'img-src data: blob: ' + sources('image'),
  'font-src data: blob: ' + sources('font'),
  'media-src data: blob: ' + sources('media'),
  'connect-src ' + sources('connect'),
  "child-src 'none'", "form-action 'none'", "base-uri 'none'",
].join('; ');
