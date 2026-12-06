// Packs a folder of static files into ONE self-contained HTML document, in the
// browser, so that a multi-file site can use the existing single-HTML pipeline.
// The result must run under the sandbox and CSP of /game/:versionId
// (lib/funtrack/rules.mjs GAME_CSP): inline scripts and styles only, images,
// fonts and media as data: URLs, and no network, workers or frames. Of the storage APIs only localStorage and
// sessionStorage exist.
// Everything here is pure (path -> bytes in, a result object out) so it runs
// unchanged in Node tests. public/folder-upload.js is the DOM shell around it.
import { scanScript, escapeInlineScript } from './script-scan.js';

// Same idea as scripts/build-toolkit/bundle.mjs: only these types become data: URLs.
export const ASSET_TYPES = Object.freeze({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif', bmp: 'image/bmp',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', vtt: 'text/vtt',
});
const BUILD_DIRECTORIES = ['dist', 'build', 'out', 'public', 'docs'];
const SOURCE_SCRIPT = /\.(?:tsx?|jsx|vue|svelte|coffee)$/i;
const TRANSPILED_TYPE = /babel|jsx|typescript|coffeescript|livescript|pyscript|python/;
const JAVASCRIPT_TYPE = /^(?:(?:text|application)\/(?:x-)?(?:javascript|ecmascript)|text\/(?:javascript1\.[0-5]|jscript|livescript))(?:;.*)?$/;
const DATA_FILE = /\.(?:json|txt|csv|tsv|xml|ya?ml|glb|gltf|bin|dat|obj|mtl|fbx|atlas|fnt|tmx|tsj|ktx2|basis|hdr|exr|midi?|pdf|zip|wasm)$/i;
const FETCH_TYPES = {json: 'application/json', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values'};
// Project and hosting files that a page never loads by itself.
const PROJECT_FILE = /(?:^|\/)(?:package(?:-lock)?\.json|[jt]sconfig(?:\.[\w-]+)?\.json|composer\.json|vercel\.json|firebase\.json|netlify\.toml|manifest\.json|[^/]*\.webmanifest|[^/]*\.map|[^/]*\.md|[^/]*\.lock|robots\.txt|sitemap\.xml|humans\.txt|cname|license(?:\.txt)?|licence(?:\.txt)?|_headers|_redirects|favicon\.ico|[^/]*\.config\.[cm]?[jt]s)$/i;
const FONT_HOST = /^(?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|fonts\.bunny\.net|use\.typekit\.net|fonts\.loli\.net|fonts\.font\.im|fonts\.cdnfonts\.com)\//i;
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
const DROPPED_SCRIPT_ATTRIBUTES = new Set(['src', 'integrity', 'crossorigin', 'defer', 'async', 'fetchpriority', 'referrerpolicy', 'charset', 'nonce']);
const UNBUILT_SIGNS = new Set(['MODULE_IMPORT', 'SOURCE_FILE', 'FILE_MISSING', 'SCRIPT_TRANSPILE', 'IMPORT_MAP']);
// The upload API only accepts documents that begin like this (rules.mjs htmlSource).
const DOCUMENT_START = /^\s*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i;

const extension = path => { const name = path.slice(path.lastIndexOf('/') + 1), dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''; };
const directory = path => { const slash = path.lastIndexOf('/'); return slash < 0 ? '' : path.slice(0, slash); };
const isPage = path => /\.html?$/i.test(path);
const key = path => path.normalize('NFC').toLowerCase();
const byteLength = value => typeof value === 'string' ? new TextEncoder().encode(value).length : value?.tooLarge ? value.size : value.length;

// OS metadata, dot-files and dot-directories such as .git, and node_modules.
export function isIgnoredPath(path) {
  return path.split('/').some(part => !part || part.startsWith('.') || part === 'node_modules' || part === '__MACOSX' || /^(?:thumbs\.db|desktop\.ini)$/i.test(part));
}
export function normalizeFolderPath(path) {
  return String(path).replace(/\\/g, '/').replace(/^(?:\.?\/)+/, '').replace(/\/{2,}/g, '/');
}
// A picked or dropped folder reports paths that begin with its own name.
export function splitFolderRoot(paths) {
  const first = paths[0]?.split('/')[0];
  if (!paths.length || paths.some(path => !path.includes('/') || path.split('/')[0] !== first)) return { name: '', paths };
  return { name: first, paths: paths.map(path => path.slice(first.length + 1)) };
}

function base64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const decodeEntities = value => value.includes('&') ? value.replace(/&(?:#(x[0-9a-f]+|\d+);?|(amp|lt|gt|quot|apos|colon|tab|newline);)/gi, (match, number, name) => {
  if (number) { const point = number[0].toLowerCase() === 'x' ? parseInt(number.slice(1), 16) : Number(number); return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match; }
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n' }[name.toLowerCase()];
}) : value;
const attributeText = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Finds the `</script` that ends script data, following the HTML tokenizer's
// escaped states: after `<!--`, a nested `<script` hides one `</script`.
function scriptClose(html, from) {
  const pattern = /<!--|-->|<\/?script(?=[\s/>])/gi; pattern.lastIndex = from;
  let state = 0;
  for (let match; (match = pattern.exec(html));) {
    const text = match[0].toLowerCase();
    if (text === '<!--') { if (state === 0 && html[match.index + 4] !== '>' && !html.startsWith('->', match.index + 4)) state = 1; }
    else if (text === '-->') state = 0;
    else if (text === '<script') { if (state === 1) state = 2; }
    else if (state === 2) state = 1;
    else return match.index;
  }
  return -1;
}
function rawClose(html, name, from) {
  const pattern = new RegExp('</' + name + '(?=[\\s/>])', 'gi'); pattern.lastIndex = from;
  return pattern.exec(html)?.index ?? -1;
}

// Start tags (with attribute positions), end tags and the text range of raw
// text elements. Comments and the content of raw text elements produce no
// tags, exactly as in a browser. Text is never changed by reading it.
export function tokenizeHTML(html) {
  const tokens = [], length = html.length;
  const space = c => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
  let i = 0;
  while (i < length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const next = html[lt + 1];
    if (next === '!' || next === '?') {
      if (html.startsWith('<!--', lt)) {
        if (html[lt + 4] === '>') { i = lt + 5; continue; }
        if (html.startsWith('->', lt + 4)) { i = lt + 6; continue; }
        const end = html.indexOf('-->', lt + 4), bang = html.indexOf('--!>', lt + 4);
        i = end < 0 && bang < 0 ? length : bang >= 0 && (end < 0 || bang < end) ? bang + 4 : end + 3;
        continue;
      }
      const end = html.indexOf('>', lt + 2);
      i = end < 0 ? length : end + 1; continue;
    }
    if (next === '/') {
      const name = /^[a-zA-Z][^\s/>]*/.exec(html.slice(lt + 2, lt + 66))?.[0], end = html.indexOf('>', lt + 2);
      if (name) tokens.push({ type: 'end', name: name.toLowerCase(), start: lt, end: end < 0 ? length : end + 1 });
      i = end < 0 ? length : end + 1; continue;
    }
    if (!next || !/[a-zA-Z]/.test(next)) { i = lt + 1; continue; }
    let j = lt + 1;
    while (j < length && !space(html[j]) && html[j] !== '/' && html[j] !== '>') j++;
    const token = { type: 'start', name: html.slice(lt + 1, j).toLowerCase(), attributes: [], start: lt, end: length };
    while (j < length) {
      while (j < length && (space(html[j]) || html[j] === '/')) j++;
      if (j >= length) break;
      if (html[j] === '>') { j++; break; }
      const start = j++;
      while (j < length && !space(html[j]) && html[j] !== '/' && html[j] !== '>' && html[j] !== '=') j++;
      const name = html.slice(start, j).toLowerCase();
      let k = j, value = '', quote = '', hasValue = false;
      while (k < length && space(html[k])) k++;
      if (html[k] === '=') {
        k++; hasValue = true;
        while (k < length && space(html[k])) k++;
        if (html[k] === '"' || html[k] === "'") {
          quote = html[k];
          const close = html.indexOf(quote, k + 1);
          value = html.slice(k + 1, close < 0 ? length : close); j = close < 0 ? length : close + 1;
        } else { const from = k; while (k < length && !space(html[k]) && html[k] !== '>') k++; value = html.slice(from, k); j = k; }
      }
      // The first occurrence of a repeated attribute wins, as in a browser.
      if (!token.attributes.some(attribute => attribute.name === name)) token.attributes.push({ name, value: decodeEntities(value), hasValue, start, end: j });
    }
    token.end = j; tokens.push(token);
    if (RAW_TEXT.has(token.name)) {
      const close = token.name === 'plaintext' ? -1 : token.name === 'script' ? scriptClose(html, j) : rawClose(html, token.name, j);
      token.rawStart = j; token.rawEnd = close < 0 ? length : close;
      const end = close < 0 ? -1 : html.indexOf('>', close);
      token.closeEnd = end < 0 ? length : end + 1; i = token.closeEnd; continue;
    }
    i = j;
  }
  return tokens;
}

// The entry page, following the order in docs/publish-folder-and-prompts-2026-12-02.md.
export function findEntry(paths) {
  const lower = new Map(paths.map(path => [path.toLowerCase(), path]));
  const index = prefix => lower.get(prefix + 'index.html') || lower.get(prefix + 'index.htm');
  const root = index(''), built = BUILD_DIRECTORIES.map(name => index(name + '/')).filter(Boolean), pages = paths.filter(isPage).sort();
  if (root) return { entry: root, fallbacks: built };
  if (built.length === 1) return { entry: built[0], fallbacks: [] };
  if (built.length > 1) return { choices: built };
  if (pages.length === 1) return { entry: pages[0], fallbacks: [] };
  if (pages.length > 1) return { choices: pages.slice(0, 50) };
  return {};
}

function parseSrcset(value) {
  const list = [], length = value.length;
  let i = 0;
  while (i < length) {
    while (i < length && /[\s,]/.test(value[i])) i++;
    if (i >= length) break;
    let j = i;
    while (j < length && !/\s/.test(value[j])) j++;
    let url = value.slice(i, j), descriptor = '';
    if (url.endsWith(',')) url = url.replace(/,+$/, '');
    else { let k = j; while (k < length && value[k] !== ',') k++; descriptor = value.slice(j, k).trim(); j = k; }
    list.push({ url, descriptor }); i = j;
  }
  return list;
}
// One picture is embedded per srcset: the sharpest up to 2x, or the first width
// that covers a 1280px desktop frame. Every candidate would multiply the size.
function pickCandidate(candidates) {
  const scored = candidates.map(candidate => { const match = /^([\d.]+)([wx])$/.exec(candidate.descriptor); return { ...candidate, unit: match?.[2] || 'x', amount: match ? Number(match[1]) : 1 }; });
  if (scored.some(candidate => candidate.unit === 'w')) {
    const widths = scored.filter(candidate => candidate.unit === 'w').sort((a, b) => a.amount - b.amount);
    return widths.find(candidate => candidate.amount >= 1280) || widths.at(-1);
  }
  const densities = scored.sort((a, b) => a.amount - b.amount);
  return densities.filter(candidate => candidate.amount <= 2).at(-1) || densities[0];
}

function packEntry(files, entry, maxBytes) {
  let expanded = 0;
  const errors = [], warnings = [], inlined = new Map(), referenced = new Set([entry]), dataURLs = new Map(), seen = new Set(), excerpts = [];
  const root = directory(entry), prefix = root ? root + '/' : '';
  const lookup = new Map([...files.keys()].map(path => [key(path), path]));
  const issue = (list, code, values = {}) => {
    const id = code + '\n' + (values.file || '') + '\n' + (values.detail || '');
    if (!seen.has(id)) { seen.add(id); list.push({ code, ...values }); }
  };
  const error = (code, values) => issue(errors, code, values), warn = (code, values) => issue(warnings, code, values);
  const display = path => path.startsWith(prefix) ? path.slice(prefix.length) : path;
  const count = (path, as, bytes) => { expanded += as === 'data' ? Math.ceil(bytes / 3) * 4 : bytes; if (expanded > 2 * maxBytes) throw {code: 'TOO_LARGE', size: expanded, limit: maxBytes, detail: display(path)}; const item = inlined.get(path) || { path: display(path), bytes, as, count: 0 }; item.count++; inlined.set(path, item); };
  const text = (path, from) => {
    const value = files.get(path);
    if (typeof value === 'string') return value;
    if (value?.unreadable) { error('READ_FAILED', { file: display(path) }); return null; }
    if (value?.tooLarge) { error('FILE_TOO_LARGE', { file: display(path), size: value.size, ...(Number.isFinite(maxBytes)?{limit:maxBytes}:{}) }); return null; }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(value); }
    catch { error('NOT_UTF8', { file: display(path), detail: from ? display(from) : '' }); return null; }
  };
  // What a reference written in `from` points at. `base` replaces the document
  // directory when the entry has a same-site <base href>.
  function resolve(reference, from, base = null) {
    const value = reference.trim();
    if (!value || value.startsWith('#') || /^(?:data|blob|about|javascript|mailto|tel|sms):/i.test(value)) return { kind: 'skip' };
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return { kind: 'external', url: value };
    const cut = value.search(/[?#]/), fragment = value.includes('#') ? value.slice(value.indexOf('#')) : '';
    let path = cut < 0 ? value : value.slice(0, cut);
    try { path = decodeURIComponent(path); } catch { /* Keep the literal spelling. */ }
    path = path.replace(/\\/g, '/');
    const parts = path.startsWith('/') ? (root ? root.split('/') : []) : (base ?? directory(from)).split('/').filter(Boolean);
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { if (!parts.length) return { kind: 'outside', reference: value }; parts.pop(); }
      else parts.push(part);
    }
    const wanted = parts.join('/'), found = files.has(wanted) ? wanted : lookup.get(key(wanted));
    return { kind: 'local', path: found || '', wanted, fragment, reference: value };
  }
  function dataURL(path) {
    if (dataURLs.has(path)) return dataURLs.get(path);
    const value = files.get(path), type = ASSET_TYPES[extension(path)];
    let url = '';
    if (value?.unreadable) error('READ_FAILED', { file: display(path) });
    else if (value?.tooLarge) error('FILE_TOO_LARGE', { file: display(path), size: value.size, ...(Number.isFinite(maxBytes)?{limit:maxBytes}:{}) });
    else if (type) url = 'data:' + type + ';base64,' + base64(typeof value === 'string' ? new TextEncoder().encode(value) : value);
    dataURLs.set(path, url); return url;
  }
  // Returns the data: URL for an image, font or media reference, or '' after
  // reporting why it stays as written.
  function asset(reference, from, base = null) {
    const target = resolve(reference, from, base);
    if (target.kind === 'skip') return '';
    if (target.kind === 'external') { warn('EXTERNAL_ASSET', { file: display(from), detail: target.url.slice(0, 160) }); return ''; }
    if (target.kind === 'outside') { error('OUTSIDE_FOLDER', { file: display(from), detail: target.reference }); return ''; }
    if (!target.path) { warn('ASSET_MISSING', { file: display(from), detail: target.reference }); return ''; }
    referenced.add(target.path);
    if (!ASSET_TYPES[extension(target.path)]) { warn('ASSET_TYPE', { file: display(from), detail: display(target.path) }); return ''; }
    const url = dataURL(target.path);
    if (url) count(target.path, 'data', byteLength(files.get(target.path)));
    return url;
  }
  function external(kind, url, from) {
    if (kind === 'script') error('EXTERNAL_SCRIPT', { file: display(from), detail: url.slice(0, 160) });
    else if (FONT_HOST.test(url)) warn('EXTERNAL_FONT', { file: display(from), detail: url.slice(0, 160) });
    else error('EXTERNAL_STYLE', { file: display(from), detail: url.slice(0, 160) });
  }

  // url(...) and @import inside a stylesheet resolve against that stylesheet.
  // Comments and other strings pass through untouched.
  function css(source, from, stack = [], base = null) {
    const pattern = /\/\*[\s\S]*?\*\/|@import\s*(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')([^;{}]*);?|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s][^)\s]*)?)\s*\)|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/gi;
    return source.replace(/^\s*@charset\s+"[^"]*"\s*;/i, '').replace(pattern, (match, i1, i2, i3, i4, i5, condition, u1, u2, u3) => {
      const lead = match.slice(0, 4).toLowerCase();
      if (lead.startsWith('@imp')) {
        const reference = i1 ?? i2 ?? i3 ?? i4 ?? i5 ?? '', target = resolve(reference, from, base);
        if (target.kind === 'skip') return match;
        if (target.kind === 'external') { external('style', target.url, from); return ''; }
        if (target.kind === 'outside') { error('OUTSIDE_FOLDER', { file: display(from), detail: target.reference }); return ''; }
        if (!target.path) { error('FILE_MISSING', { file: display(from), detail: target.reference }); return ''; }
        referenced.add(target.path);
        if (stack.includes(target.path)) return '';
        const imported = text(target.path, from);
        if (imported === null) return '';
        count(target.path, 'style', byteLength(files.get(target.path)));
        const body = css(imported, target.path, [...stack, target.path]), media = condition.trim();
        if (!media) return body + '\n';
        if (/\b(?:layer|supports)\b/i.test(media)) { warn('CSS_IMPORT_CONDITION', { file: display(from), detail: display(target.path) }); return body + '\n'; }
        return '@media ' + media + '{' + body + '}\n';
      }
      if (lead === 'url(') {
        const url = asset(u1 ?? u2 ?? u3 ?? '', from, base);
        return url ? 'url(' + url + ')' : match;
      }
      return match;
    });
  }

  // Literal paths in scripts resolve against the document, as at run time.
  const siteFile = value => {
    if (!value.includes('.') || value.length > 300 || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return '';
    const target = resolve(value, entry);
    return target.kind === 'local' ? target.path : '';
  };
  const network = new Map();
  const scriptScans = [new Map(), new Map()];
  const inspect = (source, module) => {
    const cache = scriptScans[module ? 1 : 0];
    if (!cache.has(source)) cache.set(source, scanScript(source, { module, mark: /\burl\(/g, wantString: value => !!siteFile(value) }));
    return cache.get(source);
  };
  let fetchBinding = false;
  function script(source, from, module) {
    const scan = inspect(source, module), claimed = new Set(), file = display(from), embeddedCalls = [];
    const literalStarts = new Set(scan.strings.map(item => item.start));
    if (scan.ok && !fetchBinding) for (const call of scan.fetchCalls) {
      const target = resolve(call.literal, entry, base);
      if (target.kind !== 'local' || !target.path || !FETCH_TYPES[extension(target.path)] || PROJECT_FILE.test(target.path)) continue;
      const value = files.get(target.path);
      if (value?.unreadable) { error('READ_FAILED', { file: display(target.path) }); continue; }
      if (value?.tooLarge) { error('FILE_TOO_LARGE', {file: display(target.path), size: value.size, limit: maxBytes}); continue; }
      // Decode only as bytes: Response.json/text perform their normal decoding.
      // A synthetic response performs no fetch, uses no credentials, and grants
      // no new sandbox permissions. Options/Request objects are not rewritten.
      count(target.path, 'data', byteLength(value));
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
      const body = base64(bytes), mime = FETCH_TYPES[extension(target.path)];
      const replacement = '(globalThis.Promise.resolve(new globalThis.Response(globalThis.Uint8Array.from(globalThis.atob("' + body + '"),c=>c.charCodeAt(0)),{headers:{"Content-Type":"' + mime + '"}})))';
      embeddedCalls.push({...call, text: replacement});
      referenced.add(target.path); claimed.add(target.path);
    }
    const embeddedStarts = new Set(embeddedCalls.map(call => call.start));
    const unembeddedFetch = new Set(scan.fetchInvocations.filter(call => !embeddedStarts.has(call.start)).map(call => call.literal));
    const embeddedLiterals = new Set(embeddedCalls.map(call => call.literal));
    if (!scan.ok) warn('SCRIPT_UNREAD', { file });
    // `url(a.png)` is CSS only inside text. In code the same characters are a call.
    const cssURL = new Set(scan.ok ? scan.marks.filter(item => item.context === 'string' || item.context === 'template').map(item => item.index) : []);
    const apis = kind => [...new Set(scan.uses.filter(use => use.kind === kind).map(use => use.api))].join(', ');
    // A few characters around the first use of each sandbox-blocked feature, so an explanation can name what
    // the code was doing there (a model decoder, a physics engine…). Only code already in the work is quoted.
    const quote = (code, index) => {
      if (excerpts.length >= 4 || excerpts.some(item => item.code === code) || !Number.isInteger(index)) return;
      excerpts.push({ code, file, text: source.slice(Math.max(0, index - 120), index + 200).replace(/\s+/g, ' ').slice(0, 320) });
    };
    for (const use of scan.uses) {
      const blocked = use.kind === 'wasm' ? 'WASM' : use.kind === 'worker' ? 'WORKER' : use.kind === 'serviceWorker' ? 'SERVICE_WORKER' : use.kind === 'eval' ? 'EVAL'
        : use.kind === 'import' && use.literal === null ? 'DYNAMIC_IMPORT' : use.kind === 'network' && use.literal === null ? 'NETWORK_CODE'
        : use.kind === 'storage' && !['localStorage', 'sessionStorage'].includes(use.api) ? 'STORAGE' : '';
      if (blocked) quote(blocked, use.index);
      const local = use.literal !== null && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(use.literal);
      const path = use.literal === null ? '' : siteFile(use.literal);
      if (path) { claimed.add(path); referenced.add(path); }
      if (use.kind === 'import') {
        if (use.literal === null) warn('DYNAMIC_IMPORT', { file });
        else error('MODULE_IMPORT', { file, detail: use.literal.slice(0, 160) });
      } else if (use.kind === 'worker') {
        if (use.literal !== null && local) error('WORKER_FILE', { file, detail: use.literal.slice(0, 160) });
        else warn('WORKER', { file });
      } else if (use.kind === 'serviceWorker') warn('SERVICE_WORKER', { file });
      else if (use.kind === 'network') {
        // Uses are deduplicated; require every occurrence of this literal to
        // be an embedded simple fetch before suppressing its diagnostic.
        if (use.api === 'fetch' && embeddedLiterals.has(use.literal) && !unembeddedFetch.has(use.literal)) continue;
        if (use.literal === null) { if (!network.has(use.api)) network.set(use.api, new Set()); network.get(use.api).add(file); }
        else if (/^data:/i.test(use.literal)) error('NETWORK_PATH', { file, detail: 'data:' });
        else if (local) error('NETWORK_PATH', { file, detail: use.literal.slice(0, 160) });
        else warn('NETWORK_URL', { file, detail: use.literal.slice(0, 160) });
      } else if (use.kind === 'wasm') warn('WASM', { file });
    }
    // localStorage and sessionStorage work in the sandbox (TryMe provides them and keeps localStorage with the
    // player's account); IndexedDB and cookies still throw.
    const storage = [...new Set(scan.uses.filter(use => use.kind === 'storage' && !['localStorage', 'sessionStorage'].includes(use.api)).map(use => use.api))].join(', ');
    const evaluated = apis('eval'), dialogs = apis('dialog');
    if (storage) warn('STORAGE', { file, detail: storage });
    if (evaluated) warn('EVAL', { file, detail: evaluated });
    if (dialogs) warn('DIALOG', { file, detail: dialogs });
    // As in bundle.mjs, a quoted string that is exactly the path of a packed
    // asset becomes its data: URL. Any other file named this way would have to
    // be loaded at run time, which the sandbox cannot do.
    // The closing delimiter is only looked at, so that it can open the next string.
    const quoted = /"([^"'`\s()<>\\]{1,300})(?=")|'([^"'`\s()<>\\]{1,300})(?=')|`([^"'`\s()<>\\$]{1,300})(?=`)|\burl\(([^"'`\s()<>\\]{1,300})(?=\))/g;
    const replaceAssets = (part, start) => part.replace(quoted, (match, a, b, c, d, partOffset) => {
      const offset = start + partOffset;
      const value = a ?? b ?? c ?? d, path = d !== undefined && !cssURL.has(offset) ? '' : siteFile(value);
      if (!path) return match;
      referenced.add(path);
      if (ASSET_TYPES[extension(path)]) {
        const url = dataURL(path);
        if (!url) return match;
        count(path, 'data', byteLength(files.get(path)));
        return match.replace(value, () => url);
      }
      if (claimed.has(path) || !scan.ok || !literalStarts.has(offset)) return match;
      const detail = value.slice(0, 160);
      if (isPage(path)) { if (path === entry) warn('SELF_PAGE', { file, detail }); else pages.add(display(path)); }
      else if (/\.(?:m?js|cjs)$/i.test(path)) error('RUNTIME_SCRIPT', { file, detail });
      else if (/\.css$/i.test(path)) warn('RUNTIME_STYLE', { file, detail });
      else if (DATA_FILE.test(path) && !PROJECT_FILE.test(path)) warn('RUNTIME_FILE', { file, detail });
      return match;
    });
    let output = '', last = 0;
    for (const call of embeddedCalls) { output += replaceAssets(source.slice(last, call.start), last) + call.text; last = call.end; }
    return output + replaceAssets(source.slice(last), last);
  }

  const html = text(entry, '');
  if (html === null) return { ok: false, html: '', entry, bytes: 0, inlined: [], warnings, errors, unused: [] };
  const tokens = tokenizeHTML(html), edits = [], deferred = [], pages = new Set(), entryFile = entry;
  let base = null, sawModule = false, externalLinks = 0, reducedSrcset = false, inlineScripts = 0;
  const get = (token, name) => token.attributes.find(attribute => attribute.name === name);
  const value = (token, name) => get(token, name)?.value ?? '';
  const setAttribute = (attribute, next) => edits.push({ start: attribute.start, end: attribute.end, text: attribute.name + '="' + attributeText(next) + '"' });
  const removeAttribute = attribute => edits.push({ start: attribute.start, end: attribute.end, text: '' });
  const removeTag = token => edits.push({ start: token.start, end: token.closeEnd ?? token.end, text: '' });
  const baseToken = tokens.find(token => token.type === 'start' && token.name === 'base');
  if (baseToken) {
    const target = get(baseToken, 'href') ? resolve(value(baseToken, 'href').replace(/[^/]*$/, '') + 'x', entryFile) : null;
    if (target?.kind === 'external') error('EXTERNAL_BASE', { file: display(entryFile), detail: target.url.slice(0, 160) });
    else {
      if (target?.kind === 'local') base = directory(target.wanted);
      warn('BASE_REMOVED', { file: display(entryFile) });
    }
    removeTag(baseToken);
  }
  // A custom fetch binding in any script can affect another classic script.
  // Inspect the whole executable script set before rewriting any calls.
  for (const token of tokens) {
    if (token.type !== 'start' || token.name !== 'script') continue;
    const type = value(token, 'type').trim().toLowerCase();
    if (type && type !== 'module' && !JAVASCRIPT_TYPE.test(type)) continue;
    const source = get(token, 'src'), target = source ? resolve(source.value, entryFile, base) : null;
    const code = source ? (target?.path ? text(target.path, entryFile) : null) : html.slice(token.rawStart, token.rawEnd);
    if (code === null) continue;
    const scan = inspect(code, type === 'module');
    if (!scan.ok || scan.fetchBinding) fetchBinding = true;
  }
  for (const token of tokens) {
    if (token.type !== 'start' || token === baseToken) continue;
    const name = token.name, style = get(token, 'style');
    if (style && /url\(|@import/i.test(style.value)) { const next = css(style.value, entryFile, [], base); if (next !== style.value) setAttribute(style, next); }
    if (name === 'meta') {
      const equivalent = value(token, 'http-equiv').trim().toLowerCase();
      if (equivalent === 'refresh') error('META_REFRESH', { file: display(entryFile) });
      else if (equivalent === 'content-security-policy') { warn('META_CSP', { file: display(entryFile) }); removeTag(token); }
    } else if (name === 'link') {
      const rel = value(token, 'rel').toLowerCase().split(/\s+/), target = resolve(value(token, 'href'), entryFile, base);
      // Two common ways to load a stylesheet late: rel=preload switched to
      // stylesheet on load, and media=print switched to all on load. Inline
      // styles have no load event, so both become a plain stylesheet.
      const late = get(token, 'onload'), preloaded = rel.includes('preload') && value(token, 'as').toLowerCase() === 'style' && /stylesheet/i.test(late?.value || '');
      if ((rel.includes('stylesheet') || preloaded) && !rel.includes('alternate') && !get(token, 'disabled')) {
        if (target.kind === 'external') { external('style', target.url, entryFile); removeTag(token); }
        else if (target.kind === 'outside') { error('OUTSIDE_FOLDER', { file: display(entryFile), detail: target.reference }); }
        else if (target.kind === 'local' && !target.path) error('FILE_MISSING', { file: display(entryFile), detail: target.reference });
        else if (target.kind === 'local') {
          referenced.add(target.path);
          const source = text(target.path, entryFile);
          if (source !== null) {
            count(target.path, 'style', byteLength(files.get(target.path)));
            const media = late ? '' : value(token, 'media').trim();
            edits.push({ start: token.start, end: token.end, text: '<style' + (media && media !== 'all' ? ' media="' + attributeText(media) + '"' : '') + '>' + css(source, target.path, [target.path]).replace(/<\/style/gi, '<\\/style') + '</style>' });
          }
        } else removeTag(token);
      } else if (rel.some(item => item === 'icon' || item === 'apple-touch-icon' || item === 'mask-icon') && target.kind === 'local' && target.path && ASSET_TYPES[extension(target.path)]) {
        referenced.add(target.path);
        const url = dataURL(target.path);
        if (url) { count(target.path, 'data', byteLength(files.get(target.path))); setAttribute(get(token, 'href'), url); } else removeTag(token);
      } else {
        // Hints, manifests and metadata links load nothing a sandboxed page can use.
        if (target.kind === 'local' && target.path) referenced.add(target.path);
        removeTag(token);
      }
    } else if (name === 'script') {
      const type = value(token, 'type').trim().toLowerCase(), module = type === 'module', source = get(token, 'src');
      if (type === 'importmap') { error('IMPORT_MAP', { file: display(entryFile) }); continue; }
      if (type && !module && !JAVASCRIPT_TYPE.test(type)) { if (TRANSPILED_TYPE.test(type)) error('SCRIPT_TRANSPILE', { file: display(entryFile), detail: type }); continue; }
      if (module) sawModule = true;
      if (!source) {
        const code = html.slice(token.rawStart, token.rawEnd), next = script(code, entryFile + ' <script ' + (++inlineScripts) + '>', module);
        if (next !== code) edits.push({ start: token.rawStart, end: token.rawEnd, text: next });
        continue;
      }
      const target = resolve(source.value, entryFile, base);
      if (target.kind === 'skip') continue;
      if (target.kind === 'external') { external('script', target.url, entryFile); continue; }
      if (target.kind === 'outside') { error('OUTSIDE_FOLDER', { file: display(entryFile), detail: target.reference }); continue; }
      if (SOURCE_SCRIPT.test(target.wanted)) { if (target.path) referenced.add(target.path); error('SOURCE_FILE', { file: display(entryFile), detail: target.reference }); continue; }
      if (!target.path) { error('FILE_MISSING', { file: display(entryFile), detail: target.reference }); continue; }
      referenced.add(target.path);
      // Browsers that run modules skip nomodule fallbacks; every supported one does.
      if (get(token, 'nomodule')) { removeTag(token); continue; }
      const code = text(target.path, entryFile);
      if (code === null) continue;
      count(target.path, 'script', byteLength(files.get(target.path)));
      const body = script(code, target.path, module), kept = token.attributes.filter(attribute => !DROPPED_SCRIPT_ATTRIBUTES.has(attribute.name));
      const safe = /<\/script|<!--/i.test(body) ? escapeInlineScript(body, scanScript(body, { module })) : body;
      const element = '<script' + kept.map(attribute => ' ' + attribute.name + (attribute.hasValue ? '="' + attributeText(attribute.value) + '"' : '')).join('') + '>' + safe + '</script>';
      // An inline classic script cannot be deferred. Running it where the
      // document ends keeps the order and the parsed DOM that defer promised.
      if (get(token, 'defer') && !module) { if (sawModule) warn('DEFER_ORDER', { file: display(target.path) }); deferred.push(element); removeTag(token); }
      else edits.push({ start: token.start, end: token.closeEnd, text: element });
    } else if (name === 'style') {
      const source = html.slice(token.rawStart, token.rawEnd);
      if (/url\(|@import/i.test(source)) { const next = css(source, entryFile, [], base).replace(/<\/style/gi, '<\\/style'); if (next !== source) edits.push({ start: token.rawStart, end: token.rawEnd, text: next }); }
    } else if (name === 'img' || name === 'source') {
      const srcset = get(token, 'srcset'), source = get(token, 'src'), sizes = get(token, 'sizes');
      const candidates = srcset ? parseSrcset(srcset.value) : [], picked = candidates.length ? pickCandidate(candidates) : null;
      const chosen = picked ? asset(picked.url, entryFile, base) : '';
      if (candidates.length > 1 && chosen) reducedSrcset = true;
      // The pictures that were not kept are still part of the page, not unused files.
      for (const reference of chosen ? [...candidates.map(candidate => candidate.url), name === 'img' && source ? source.value : ''] : []) {
        const target = resolve(reference, entryFile, base);
        if (target.kind === 'local' && target.path) referenced.add(target.path);
      }
      if (name === 'img') {
        // One embedded picture: the chosen srcset candidate, else the plain src.
        const url = chosen || (source ? asset(source.value, entryFile, base) : '');
        if (!url) continue;
        if (source) setAttribute(source, url); else edits.push({ start: srcset.start, end: srcset.end, text: 'src="' + url + '"' });
        if (source && srcset) removeAttribute(srcset);
        if (sizes) removeAttribute(sizes);
      } else {
        if (chosen) { setAttribute(srcset, chosen); if (sizes) removeAttribute(sizes); }
        if (source) { const url = asset(source.value, entryFile, base); if (url) setAttribute(source, url); }
      }
    } else if (name === 'image' || name === 'feimage' || name === 'use') {
      const attribute = get(token, 'href') || get(token, 'xlink:href');
      if (!attribute) continue;
      if (name === 'use') { const target = resolve(attribute.value, entryFile, base); if (target.kind !== 'skip') { if (target.path) referenced.add(target.path); warn('SVG_USE', { file: display(entryFile), detail: attribute.value.slice(0, 160) }); } continue; }
      const url = asset(attribute.value, entryFile, base);
      if (url) setAttribute(attribute, url);
    } else if (name === 'iframe' || name === 'frame' || name === 'embed' || name === 'object') {
      const reference = value(token, name === 'object' ? 'data' : 'src'), target = resolve(reference, entryFile, base);
      if (target.kind === 'local') { if (target.path) referenced.add(target.path); error('FRAME_PAGE', { file: display(entryFile), detail: target.reference }); }
      else warn('FRAME_EXTERNAL', { file: display(entryFile), detail: (target.url || name).slice(0, 160) });
    } else if (name === 'a' || name === 'area') {
      const attribute = get(token, 'href');
      if (!attribute) continue;
      const target = resolve(attribute.value, entryFile, base);
      if (target.kind === 'external') { if (/^(?:https?:)?\/\//i.test(target.url)) externalLinks++; }
      else if (target.kind === 'local' && target.path === entry) setAttribute(attribute, target.fragment || '#');
      else if (target.kind === 'local' && target.path && isPage(target.path)) { referenced.add(target.path); pages.add(display(target.path)); }
      else if (target.kind === 'local') { if (target.path) referenced.add(target.path); warn('LOCAL_LINK', { file: display(entryFile), detail: target.reference }); }
    } else {
      if (name === 'form') warn('FORM', { file: display(entryFile) });
      // As in the platform's checker, src and poster on any other element
      // (video, audio, track, input…) name a file to embed.
      for (const attribute of [get(token, 'src'), get(token, 'poster')]) {
        const url = attribute ? asset(attribute.value, entryFile, base) : '';
        if (url) setAttribute(attribute, url);
      }
    }
  }
  if (pages.size) error('MULTI_PAGE', { file: display(entryFile), detail: [...pages].slice(0, 5).join(', ') + (pages.size > 5 ? ' …' : '') });
  if (network.size) warn('NETWORK_CODE', { file: [...new Set([...network.values()].flatMap(set => [...set]))].slice(0, 3).join(', '), detail: [...network.keys()].join(', ') });
  if (externalLinks) warn('EXTERNAL_LINK', { file: display(entryFile), detail: String(externalLinks) });
  if (reducedSrcset) warn('SRCSET_REDUCED', { file: display(entryFile) });

  const siteFiles = [...files.keys()].filter(path => path.startsWith(prefix) && !referenced.has(path));
  // A file the browser could not read does not matter unless the work loads it (then READ_FAILED was raised).
  const skipped = [...files.keys()].filter(path => files.get(path)?.unreadable && !referenced.has(path)).map(display).sort();
  if (skipped.length) warn('UNREADABLE_SKIPPED', { detail: skipped.slice(0, 5).join(', ') + (skipped.length > 5 ? ' …' : ''), count: skipped.length });
  const otherPages = siteFiles.filter(isPage).map(display).sort(), unused = siteFiles.filter(path => !files.get(path)?.unreadable && !isPage(path) && !PROJECT_FILE.test(path) && (ASSET_TYPES[extension(path)] || DATA_FILE.test(path) || /\.(?:m?js|css)$/i.test(path))).map(display).sort();
  if (otherPages.length) warn('OTHER_PAGES', { detail: otherPages.slice(0, 5).join(', ') + (otherPages.length > 5 ? ' …' : ''), count: otherPages.length });
  if (unused.length) warn('UNUSED_FILES', { detail: unused.slice(0, 5).join(', ') + (unused.length > 5 ? ' …' : ''), count: unused.length });

  if (deferred.length) {
    const closing = name => tokens.filter(token => token.type === 'end' && token.name === name).at(-1);
    const at = (closing('body') || closing('html'))?.start ?? html.length;
    edits.push({ start: at, end: at, text: deferred.join('\n') + '\n', order: 1 });
  }
  edits.sort((a, b) => a.start - b.start || (a.order || 0) - (b.order || 0));
  let projected = byteLength(html), end = 0;
  for (const edit of edits) { if (edit.start < end) continue; projected += byteLength(edit.text) - byteLength(html.slice(edit.start, edit.end)); end = edit.end; }
  if (projected > maxBytes) throw {code: 'TOO_LARGE', size: projected, limit: maxBytes, detail: [...inlined.values()].sort((a,b) => b.bytes*b.count-a.bytes*a.count).slice(0, 3).map(item => item.path + (item.count > 1 ? ' ×' + item.count : '')).join(', ')};
  let output = '', last = 0;
  for (const edit of edits) { if (edit.start < last) continue; output += html.slice(last, edit.start) + edit.text; last = edit.end; }
  output += html.slice(last);
  if (!DOCUMENT_START.test(output)) output = '<!doctype html>\n' + output;
  // Largest share of the packed file first: embedded files grow by a third as base64.
  const share = item => (item.as === 'data' ? Math.ceil(item.bytes / 3) * 4 : item.bytes) * item.count;
  const list = [...inlined.values()].sort((a, b) => share(b) - share(a));
  if (errors.length) return { ok: false, html: '', entry, bytes: 0, inlined: list, warnings, errors, unused, excerpts };
  return { ok: true, html: output, entry, bytes: byteLength(output), inlined: list, warnings, errors, unused, excerpts };
}

// files: a Map or plain object of relative path -> Uint8Array or string. A
// value of {tooLarge: true, size} stands for a file the caller did not read, and
// {unreadable: true} for one the browser could not read: an error only if the work loads it.
// Returns {ok, html, entry, bytes, inlined, warnings, errors, unused, choices?}.
// Issues are {code, file?, detail?, ...}; folder-pack.messages.js words them.
export function packFolder(input, { entry = '', maxBytes = Infinity } = {}) {
  const files = new Map();
  for (const [name, value] of input instanceof Map ? input : Object.entries(input || {})) {
    const path = normalizeFolderPath(name);
    if (path && !isIgnoredPath(path)) files.set(path, value);
  }
  const failure = (code, values = {}, extra = {}) => ({ ok: false, html: '', entry: '', bytes: 0, inlined: [], warnings: [], errors: [{ code, ...values }], unused: [], ...extra });
  if (!files.size) return failure('EMPTY_FOLDER');
  const source = files.has('package.json');
  let plan;
  if (entry) { const path = normalizeFolderPath(entry); if (!files.has(path)) return failure('ENTRY_MISSING', { file: path }); plan = { entry: path, fallbacks: [] }; }
  else plan = findEntry([...files.keys()]);
  if (plan.choices) return failure('ENTRY_CHOICE', {}, { choices: plan.choices });
  if (!plan.entry) return failure(source ? 'UNBUILT_SOURCE' : 'NO_HTML');
  const attempt = path => { try { return packEntry(files, path, maxBytes); } catch (error) { if (error?.code === 'TOO_LARGE') return failure(error.code, error); throw error; } };
  let result = attempt(plan.entry);
  if (!result.ok && source && !entry && result.errors.some(item => UNBUILT_SIGNS.has(item.code))) {
    for (const candidate of plan.fallbacks) {
      const built = attempt(candidate);
      if (built.ok) { built.warnings.unshift({ code: 'ENTRY_FALLBACK', file: candidate, detail: plan.entry }); result = built; break; }
    }
    if (!result.ok) result.errors.unshift({ code: 'UNBUILT_SOURCE', file: plan.entry });
  }
  if (result.ok && result.bytes > maxBytes) {
    const largest = result.inlined.slice(0, 3).map(item => item.path + (item.count > 1 ? ' ×' + item.count : '')).join(', ');
    return { ...result, ok: false, html: '', errors: [{ code: 'TOO_LARGE', size: result.bytes, limit: maxBytes, detail: largest }] };
  }
  return result;
}
