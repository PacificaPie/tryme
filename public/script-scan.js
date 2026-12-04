// A small JavaScript scanner for the in-browser folder packer. It separates
// code from strings, templates, regular expressions and comments, so that the
// packer can find explicit file/URL literals and APIs the game sandbox denies.
// It is a compatibility inspection like scripts/build-toolkit/script-dependencies.mjs
// (which uses Acorn in Node), never execution and never a security boundary:
// the sandbox and CSP of /game/:versionId remain the runtime boundary.
// tests/script-scan.test.mjs compares its tokens with Acorn on real bundles.

const REGEX_AFTER = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const OBJECT_AFTER = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'yield', 'await', 'default']);
const CONDITION = new Set(['if', 'while', 'for', 'with']);
const GLOBALS = new Set(['window', 'self', 'globalThis']), NEW = new Set(['new']);
const CALLS = { fetch: ['network', 'fetch'], eval: ['eval', 'eval'], alert: ['dialog', 'alert'], confirm: ['dialog', 'confirm'], prompt: ['dialog', 'prompt'], importScripts: ['worker', 'importScripts'] };
const CONSTRUCTORS = { Worker: ['worker', 'Worker'], SharedWorker: ['worker', 'SharedWorker'], XMLHttpRequest: ['network', 'XMLHttpRequest'], WebSocket: ['network', 'WebSocket'], EventSource: ['network', 'EventSource'], Function: ['eval', 'new Function'] };
const STORAGE = new Set(['localStorage', 'sessionStorage', 'indexedDB']);
const NUMBER = /0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?n?/y;
const HAZARD = /<\/script|<!--/gi;
// Written with character codes so this file stays plain ASCII.
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029), NBSP = String.fromCharCode(0xa0), BOM = String.fromCharCode(0xfeff);
const LINE_BREAK = new RegExp('[\\n\\r' + LS + PS + ']');
const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
const identStart = c => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 || c >= 128;
const identPart = c => identStart(c) || (c >= 48 && c <= 57);

// Decodes the escapes that can spell a path or URL. Any other escaped
// character stands for itself, as it does in JavaScript.
function cook(raw) {
  if (!raw.includes('\\')) return raw;
  return raw.replace(/\\(?:u\{([\da-fA-F]{1,6})\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|\r\n|([\s\S]))/g, (_, braced, unicode, hex, char) => {
    const code = braced || unicode || hex;
    if (code) { const point = parseInt(code, 16); return point <= 0x10ffff ? String.fromCodePoint(point) : ''; }
    if (char === undefined || char === '\n' || char === '\r' || char === LS || char === PS) return '';
    return Object.hasOwn(ESCAPES, char) ? ESCAPES[char] : char;
  });
}

// Returns {ok, strings, uses, hazards, marks}. `strings` holds the literals
// accepted by wantString, `uses` the denied or network APIs found in code (never
// in text or comments), `hazards` every `</script` and `<!--` with the kind of
// token it is in, and `marks` the same for each match of the global pattern
// `mark`. `ok` is false when the text could not be read to its end as JavaScript.
// onToken(type, start, end, value) exists for the comparison with Acorn in tests.
export function scanScript(code, { module = false, wantString = null, onToken = null, mark = null } = {}) {
  const strings = [], uses = new Map(), hazards = [], marks = [], watched = [], frames = [{ type: 'root', ternary: 0 }];
  // Only bare, single-literal fetch calls can be embedded by the folder packer.
  // Any other use of the identifier may bind/replace fetch: fail closed for
  // rewriting (including bindings in another script in the same document).
  const fetchCalls = [], fetchInvocations = [], fetchNames = new Set();
  let dynamicScope = false, globalRoot = false;
  for (const match of code.matchAll(HAZARD)) watched.push({ index: match.index, hazard: true });
  if (mark) { for (const match of code.matchAll(mark)) watched.push({ index: match.index, hazard: false }); watched.sort((a, b) => a.index - b.index); }
  const length = code.length;
  let ok = true, i = 0, pointer = 0, lineStart = true, argument = null, storage = null;
  // p1 is the previous significant token and p4 the fourth before the current one.
  let p1 = null, p2 = null, p3 = null, p4 = null;
  const use = (kind, api, literal, index) => {
    const key = kind + '\n' + api + '\n' + (literal ?? '\0');
    if (!uses.has(key)) uses.set(key, { kind, api, literal, index });
  };
  // Watched positions are visited in order: each one lies in the token just
  // read or in the code and blank space before it.
  const cover = (start, end, context) => {
    while (pointer < watched.length && watched[pointer].index < end) {
      const { index, hazard } = watched[pointer++], inside = index >= start, where = inside ? context : 'code';
      if (hazard) hazards.push({ index, comment: code[index + 1] === '!', context: where, opensComment: inside && context === 'comment' && index === start });
      else marks.push({ index, context: where });
    }
  };
  const member = token => token?.type === 'punct' && (token.value === '.' || token.value === '?.');
  const named = (token, names) => token?.type === 'name' && names.has(token.value);
  // Reads the first argument of fetch(), import() and URL-taking constructors.
  // Only a lone literal is a known location; anything computed stays unknown.
  function advanceArgument(current) {
    const a = argument, punct = current.type === 'punct' ? current.value : '';
    // navigator.serviceWorker is recorded where it is read; only register('file') adds a path.
    const finish = literal => {
      argument = null;
      if (literal !== null || a.kind !== 'serviceWorker') use(a.kind, a.api, literal, a.index);
      if (a.api === 'fetch') fetchInvocations.push({start: a.calleeStart, literal});
      if (a.bareFetch && literal !== null && punct === ')') fetchCalls.push({start: a.calleeStart, end: current.end, literal});
    };
    if (a.stage === 'member') { if (punct === '.') a.stage = 'register'; else argument = null; }
    else if (a.stage === 'register') { if (current.type === 'name' && current.value === 'register') a.stage = 'open'; else argument = null; }
    else if (a.stage === 'open') { if (punct === '(') a.stage = 'first'; else finish(null); }
    else if (a.stage === 'first') {
      if (current.type === 'string') { a.stage = 'literal'; a.value = current.value; }
      else if (current.type === 'name' && a.api === 'fetch') a.stage = 'name';
      else finish(null);
    }
    else if (a.stage === 'literal') finish(punct === ')' || punct === ',' ? a.value : null);
    else if (a.stage === 'name') { if (punct === '.') a.stage = 'dot'; else finish(null); }
    else if (a.stage === 'dot') { if (current.type === 'name' && current.value === 'href') a.stage = 'href'; else finish(null); }
    // Vite's modulepreload polyfill calls fetch(link.href, options) only for
    // <link rel="modulepreload"> tags, which a packed document no longer has.
    else if (punct === ')' || punct === ',') argument = null;
    else finish(null);
  }
  function token(type, value, start, end) {
    cover(start, end, type === 'name' || type === 'num' || type === 'punct' ? 'code' : type);
    const current = { type, value, start, end };
    // Generated response expressions use globalThis. If it is passed around
    // or bound locally, leave fetch untouched rather than assume its meaning.
    if (globalRoot && !(type === 'punct' && (value === '.' || value === '?.'))) dynamicScope = true;
    globalRoot = type === 'name' && value === 'globalThis' && !member(p1);
    if (type === 'name' && value === 'fetch') fetchNames.add(start);
    if (type === 'name' && value === 'with') dynamicScope = true;
    onToken?.(type, start, end, value);
    if (storage) {
      // `{localStorage: value}` names a property; it does not read the API.
      if (!(type === 'punct' && value === ':')) use('storage', storage.api, null, storage.index);
      storage = null;
    }
    if (argument) advanceArgument(current);
    if (type === 'string') {
      if (p1?.type === 'name' && (p1.value === 'import' || p1.value === 'from') && !member(p2)) use('import', 'static', value, start);
      if (wantString?.(value)) strings.push({ start, end, value });
    } else if (type === 'name') {
      const property = member(p1);
      if (Object.hasOwn(CONSTRUCTORS, value) && (named(p1, NEW) || (property && named(p2, GLOBALS) && named(p3, NEW)))) {
        const [kind, api] = CONSTRUCTORS[value];
        // The argument of new Function is code, not a location.
        if (kind === 'eval') use(kind, api, null, start); else argument = { kind, api, index: start, stage: 'open' };
      } else if (value === 'serviceWorker' && property && p2?.type === 'name' && p2.value === 'navigator') { use('serviceWorker', 'serviceWorker', null, start); argument = { kind: 'serviceWorker', api: 'serviceWorker', index: start, stage: 'member' }; }
      else if (value === 'cookie' && property && p2?.type === 'name' && p2.value === 'document') use('storage', 'document.cookie', null, start);
      else if (STORAGE.has(value) && (!property || named(p2, GLOBALS))) storage = { api: value, index: start };
      else if (value === 'WebAssembly' && !property) use('wasm', 'WebAssembly', null, start);
    } else if (type === 'punct' && value === '(') {
      // `fetch(x)` and the optional call `fetch?.(x)` name the same function.
      const optional = p1?.type === 'punct' && p1.value === '?.', callee = optional ? p2 : p1, before = optional ? [p3, p4, null] : [p2, p3, p4];
      const global = !member(before[0]) || (named(before[1], GLOBALS) && !member(before[2]));
      if (callee?.type !== 'name') { /* A parenthesised expression or a computed call. */ }
      else if (callee.value === 'import' && !member(before[0])) argument = { kind: 'import', api: 'dynamic', index: start, stage: 'first' };
      else if (Object.hasOwn(CALLS, callee.value) && global && !(before[0]?.type === 'name' && before[0].value === 'function')) {
        const [kind, api] = CALLS[callee.value];
        if (api === 'fetch') {
          fetchNames.delete(callee.start);
          argument = { kind, api, index: start, stage: 'first', bareFetch: !optional && !member(before[0]) && !named(before[0], NEW), calleeStart: callee.start };
        }
        else use(kind, api, null, start);
      }
    }
    p4 = p3; p3 = p2; p2 = p1; p1 = current;
    return current;
  }
  function regexAllowed() {
    if (!p1) return true;
    if (p1.type === 'name') return REGEX_AFTER.has(p1.value) && !member(p2);
    if (p1.type !== 'punct') return p1.open === true;
    if (p1.value === ')') return p1.regexAfter === true;
    if (p1.value === '}') return p1.block === true;
    if (p1.value === ']') return false;
    if (p1.value === '++' || p1.value === '--') return p1.prefix === true;
    return true;
  }
  const endOfLine = from => { const end = code.indexOf('\n', from); return end < 0 ? length : end; };
  function comment(start, end) { cover(start, end, 'comment'); i = end; }
  function fail() { ok = false; i = length; }
  // Reads template text from just after a backtick or after the `}` that closes
  // a ${...} part, up to the next ${ or the closing backtick.
  function template(start, whole) {
    for (let j = i; j < length; j++) {
      const c = code[j];
      if (c === '\\') { j++; continue; }
      if (c === '`') { i = j + 1; if (whole) token('string', cook(code.slice(start + 1, j)), start, i); else token('template', '', start, i); return; }
      if (c === '$' && code[j + 1] === '{') { i = j + 2; token('template', '', start, i).open = true; frames.push({ type: '${', ternary: 0 }); return; }
    }
    fail();
  }
  if (code.startsWith('#!')) comment(0, endOfLine(0));
  while (i < length) {
    const c = code[i], start = i, next = code[i + 1];
    if (c === '\n' || c === '\r' || c === LS || c === PS) { lineStart = true; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\v' || c === '\f' || c === NBSP || c === BOM) { i++; continue; }
    if (c === '/' && next === '/') { comment(start, endOfLine(i)); continue; }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end < 0) { fail(); break; }
      if (LINE_BREAK.test(code.slice(i, end))) lineStart = true;
      comment(start, end + 2); continue;
    }
    // Annex B: classic scripts read <!-- and a line-leading --> as comments.
    if (!module && ((c === '<' && code.startsWith('!--', i + 1)) || (lineStart && c === '-' && code.startsWith('->', i + 1)))) { comment(start, endOfLine(i)); continue; }
    lineStart = false;
    if (c === '"' || c === "'") {
      let j = i + 1;
      for (; j < length; j++) {
        const d = code[j];
        if (d === '\\') { if (code[j + 1] === '\r' && code[j + 2] === '\n') j++; j++; continue; }
        if (d === c || d === '\n' || d === '\r') break;
      }
      if (code[j] !== c) { fail(); break; }
      i = j + 1; token('string', cook(code.slice(start + 1, j)), start, i); continue;
    }
    if (c === '`') { i++; template(start, true); continue; }
    if (c === '/') {
      if (regexAllowed()) {
        let j = i + 1, inClass = false, closed = false;
        for (; j < length; j++) {
          const d = code[j];
          if (d === '\n' || d === '\r') break;
          if (d === '\\') j++;
          else if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) { closed = true; break; }
        }
        if (closed) { j++; while (j < length && identPart(code.charCodeAt(j))) j++; i = j; token('regex', '', start, i); continue; }
      }
      i += next === '=' ? 2 : 1; token('punct', '/', start, i); continue;
    }
    const point = code.charCodeAt(i);
    if (identStart(point) || c === '\\' || c === '#') {
      let j = i + 1;
      while (j < length && (identPart(code.charCodeAt(j)) || code[j] === '\\')) j++;
      i = j; token('name', code.slice(start, i), start, i); continue;
    }
    if ((point >= 48 && point <= 57) || (c === '.' && next >= '0' && next <= '9')) {
      NUMBER.lastIndex = i;
      i = NUMBER.exec(code) ? NUMBER.lastIndex : i + 1;
      token('num', '', start, i); continue;
    }
    i++;
    if (c === '(') {
      const regexAfter = named(p1, CONDITION) && !member(p2);
      token('punct', c, start, i); frames.push({ type: c, regexAfter, ternary: 0 });
    } else if (c === ')') {
      const frame = frames.at(-1).type === '(' ? frames.pop() : null;
      token('punct', c, start, i).regexAfter = frame?.regexAfter === true;
    } else if (c === '[') { token('punct', c, start, i); frames.push({ type: c, ternary: 0 }); }
    else if (c === ']') { if (frames.at(-1).type === '[') frames.pop(); token('punct', c, start, i); }
    else if (c === '{') {
      // Only decides whether a `/` after the matching `}` may start a regex.
      const parent = frames.at(-1);
      let block = true;
      if (p1?.type === 'name') block = !OBJECT_AFTER.has(p1.value) || member(p2);
      else if (p1 && p1.type !== 'punct') block = false;
      else if (p1?.value === ':') block = !(p1.ternary || (parent.type === '{' && !parent.block));
      else if (p1) block = [')', ';', '{', '}', '=>'].includes(p1.value);
      token('punct', c, start, i); frames.push({ type: c, block, ternary: 0 });
    } else if (c === '}') {
      const frame = frames.at(-1);
      if (frame.type === '${') { frames.pop(); template(start, false); continue; }
      if (frame.type === '{') frames.pop();
      token('punct', c, start, i).block = frame.type === '{' ? frame.block : true;
    } else if (c === '?' && next === '.' && !(code[i + 1] >= '0' && code[i + 1] <= '9')) { i++; token('punct', '?.', start, i); }
    else if (c === '?' && next === '?') { i++; token('punct', '??', start, i); }
    else if (c === '=' && next === '>') { i++; token('punct', '=>', start, i); }
    else if ((c === '+' || c === '-') && next === c) {
      const value = p1 && (p1.type === 'name' ? !REGEX_AFTER.has(p1.value) : p1.type !== 'punct' || [')', ']', '}'].includes(p1.value));
      i++; token('punct', c + c, start, i).prefix = !value;
    } else if (c === '?') { frames.at(-1).ternary++; token('punct', c, start, i); }
    else if (c === ':') {
      const frame = frames.at(-1), ternary = frame.ternary > 0;
      if (ternary) frame.ternary--;
      token('punct', c, start, i).ternary = ternary;
    } else token('punct', c, start, i);
  }
  cover(length, length + 1, 'code');
  if (argument && argument.kind !== 'serviceWorker') use(argument.kind, argument.api, null, argument.index);
  if (storage) use('storage', storage.api, null, storage.index);
  if (frames.some(frame => frame.type === '${')) ok = false;
  return { ok, strings, uses: [...uses.values()], hazards, marks, fetchCalls, fetchInvocations, fetchBinding: dynamicScope || fetchNames.size > 0 };
}

// Text placed inside <script> must not contain the two sequences that change
// how the HTML tokenizer reads a script: `</script` ends it, and `<!--` can
// later stop `</script>` from ending it. `\x3C` is the same character inside
// strings, templates, regular expressions and comments. Outside them `<!--`
// is a comment in a classic script and two operators in a module.
export function escapeInlineScript(code, scan) {
  if (!scan?.ok) return code.replace(/<(\/script|!--)/gi, '\\x3C$1');
  let result = '', last = 0;
  for (const { index, comment, context, opensComment } of scan.hazards) {
    result += code.slice(last, index);
    if (opensComment) { result += '//'; last = index + 4; }
    else { result += comment && context === 'code' ? '< ' : '\\x3C'; last = index + 1; }
  }
  return result + code.slice(last);
}
