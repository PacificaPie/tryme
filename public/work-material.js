// What a model reads to understand a work, taken from its HTML: the page's title and description, the words on
// the page, and the words inside its code (comments and quoted text). A game drawn on a canvas has almost no words
// on the page; its instructions, labels and messages are in the script, so that is read too.
// Used in the browser for an uploaded file and on the server for a live link (lib/funtrack/ai-service.mjs).
export const MATERIAL_MAX = Object.freeze({ title: 200, description: 300, text: 4000, code: 5500 });

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
  if (code[0] === '#') { const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)); return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : whole; }
  return NAMED[code.toLowerCase()] ?? whole;
});
const squeeze = text => text.replace(/\s+/g, ' ').trim();
const cut = (text, max) => Array.from(text).slice(0, max).join('').trim();
const attribute = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find(value => value !== undefined) ?? '';

function meta(html, keys) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = (attribute(tag, 'name') || attribute(tag, 'property')).toLowerCase();
    if (keys.includes(key)) { const value = squeeze(decode(attribute(tag, 'content'))); if (value) return value; }
  }
  return '';
}

// Quoted text and comments that read like words: they have a letter or a CJK character, and are not an address,
// a path, a colour, an encoded blob or a long run of code without spaces.
const wordy = value => {
  const text = squeeze(value);
  if (text.length < 2 || text.length > 300) return '';
  if (!/[\p{L}]/u.test(text) || /^(?:https?:|data:|blob:|\.{0,2}\/|#[0-9a-f]{3,8}$)/i.test(text)) return '';
  if (!/[\s　-鿿가-힯]/.test(text) && text.length > 24) return '';
  // A single word without CJK is a key, a type or an identifier (`canvas`, `role`, `salt-run`), not something said.
  if (!/\s/.test(text) && !/[　-鿿가-힯]/.test(text)) return '';
  return text;
};
function codeWords(scripts) {
  const seen = new Set(), out = [];
  const keep = value => { const text = wordy(value); if (text && !seen.has(text)) { seen.add(text); out.push(text); } };
  for (const source of scripts) {
    for (const match of source.matchAll(/\/\*([\s\S]*?)\*\/|(?:^|[^:\\'"`])\/\/([^\n]*)/g)) keep((match[1] ?? match[2] ?? '').replace(/^\s*\*+/gm, ' '));
    for (const match of source.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) keep(match[2].replace(/\\n/g, ' ').replace(/\\(.)/g, '$1'));
  }
  return out.join('\n');
}

export function workMaterial(html) {
  const page = String(html ?? '');
  const title = squeeze(decode(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(page)?.[1] || ''));
  const description = meta(page, ['description', 'og:description', 'twitter:description']);
  const scripts = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(match => match[1]);
  const text = squeeze(decode(page.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template|svg|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')));
  return {
    title: cut(title, MATERIAL_MAX.title),
    description: cut(description, MATERIAL_MAX.description),
    text: cut(text, MATERIAL_MAX.text),
    code: cut(codeWords(scripts), MATERIAL_MAX.code),
  };
}
export const materialIsEmpty = material => !['title', 'description', 'text', 'code'].some(key => material?.[key]);

// Too little to describe: once the page's own name and its loading words are taken out, its description, words and
// code have fewer than THIN_LETTERS letters (a CJK character is one letter). A site drawn by an outside script often
// shows only its title and "载入中" before it runs; a sentence written from that only repeats it.
export const THIN_LETTERS = 6;
const LOADING = /(?:载入中|加载中|读取中|正在加载|正在载入|请稍候|loading|please wait)[.。…]*/gi;
export function materialIsThin(material) {
  const title = squeeze(String(material?.title ?? ''));
  let rest = ['description', 'text', 'code'].map(key => String(material?.[key] ?? '')).join(' ');
  for (const name of [title, ...title.split(' ')].filter(part => Array.from(part).length >= 2)) rest = rest.split(name).join(' ');
  return (rest.replace(LOADING, ' ').match(/\p{L}/gu) || []).length < THIN_LETTERS;
}
