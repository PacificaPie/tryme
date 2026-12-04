import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {packFolder, tokenizeHTML} from '../public/folder-pack.js';
import {scanScript} from '../public/script-scan.js';
import {validateSelfContainedHTML} from '../scripts/build-toolkit/self-contained.mjs';
import {GAME_CSP} from '../lib/funtrack/rules.mjs';

const document = code => '<!doctype html><html><body><script>' + code + '</script></body></html>';
const pack = (code, files = {}, options) => packFolder({'index.html': document(code), ...files}, options);
function context(result) {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  validateSelfContainedHTML(result.html);
  const scope = {Promise, Response, Uint8Array, atob, fetch: () => { throw Error('Unexpected network request'); }};
  for (const token of tokenizeHTML(result.html)) if (token.name === 'script' && token.rawStart) runInNewContext(result.html.slice(token.rawStart, token.rawEnd), scope);
  return scope;
}

test('local JSON/text responses preserve bytes, MIME, clone and normal body methods without a network call', async () => {
  const json = '{"level":2,"text":"雨 </script><script>bad()</script> 🌦"}';
  const result = pack('globalThis.result=Promise.all([fetch("./levels.json?v=2#x"),fetch(`text.txt`),fetch("./levels.json?v=2#x")]);', {'levels.json': json, 'text.txt': '雨\n雪'});
  const [first, text, repeated] = await context(result).result;
  assert.equal(first.ok, true); assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'application/json');
  assert.equal(first.url, '');
  assert.deepEqual(await first.clone().json(), JSON.parse(json));
  assert.equal(Buffer.from(await first.arrayBuffer()).toString(), json);
  assert.equal(await text.text(), '雨\n雪'); assert.equal(await repeated.text(), json);
  assert.equal(result.inlined.find(file => file.path === 'levels.json').count, 2);
  assert.deepEqual(result.errors, []); assert.deepEqual(result.warnings, []);
  assert.equal(tokenizeHTML(result.html).filter(token => token.name === 'script').length, 1);
  assert.match(GAME_CSP, /connect-src 'none'/); assert.doesNotMatch(GAME_CSP, /allow-same-origin/);
});

test('paths resolve from the entry document, including base, build folders, Unicode and escaped literals', async () => {
  const result = packFolder({'dist/index.html': '<!doctype html><html><head><base href="data/"></head><body><script src="../app.js"></script></body></html>', 'dist/app.js': 'globalThis.result=fetch("%E9%9B%A8.csv?version=1");', 'dist/data/雨.csv': 'a,b\n1,2'});
  assert.equal(await (await context(result).result).text(), 'a,b\n1,2');
  const escaped = pack('globalThis.result=fetch("\\x2e/levels.json");', {'levels.json': '[]'});
  assert.deepEqual(await (await context(escaped).result).json(), []);
});

test('extra options, qualified calls, missing files, APIs, WASM and dynamic paths retain diagnostics', () => {
  for (const code of ['fetch("levels.json",{method:"POST"})', 'window.fetch("levels.json")', 'fetch?.("levels.json")', 'fetch("missing.json")', 'fetch("/api/score")', 'fetch("core.wasm")', 'fetch("data:application/json,[]")']) {
    const result = pack(code, {'levels.json': '[]', 'core.wasm': new Uint8Array([0,97,115,109])});
    assert.equal(result.ok, false, code); assert(result.errors.some(issue => issue.code === 'NETWORK_PATH'), code);
  }
  const computed = pack('fetch("level"+n+".json")');
  assert(computed.warnings.some(issue => issue.code === 'NETWORK_CODE'));
  const external = pack('fetch("https://example.invalid/api");new WebSocket("wss://example.invalid/room")');
  assert.equal(external.warnings.filter(issue => issue.code === 'NETWORK_URL').length, 2);
  // A successful GET must not hide a second call with options for the same file.
  assert.equal(pack('fetch("levels.json");fetch("levels.json",{method:"POST"})', {'levels.json': '[]'}).ok, false);
});

test('custom fetch bindings anywhere in the script set prevent automatic rewriting', () => {
  for (const code of ['function fetch(url){return url} fetch("levels.json")', '(fetch=>fetch("levels.json"))(custom)', 'const {fetch}=client;fetch("levels.json")', 'window.fetch=custom;fetch("levels.json")', 'with(client){fetch("levels.json")}', '(globalThis=>fetch("levels.json"))(null)']) {
    assert.equal(pack(code, {'levels.json': '[]'}).ok, false, code);
  }
  const result = packFolder({'index.html': '<!doctype html><html><script src="a.js"></script><script src="b.js"></script></html>', 'a.js': 'fetch("levels.json")', 'b.js': 'function fetch(url){return custom(url)}', 'levels.json': '[]'});
  assert.equal(result.ok, false);
});

test('scanner identifies exact calls without changing comments, strings or composed arguments', () => {
  const code = '/* fetch("a.json") */ const hint="fetch(1)"; fetch("a.json");fetch(`a.json`);fetch("a.json",{});fetch("a.json"+suffix);client.fetch("a.json");';
  assert.deepEqual(scanScript(code).fetchCalls.map(call => code.slice(call.start, call.end)), ['fetch("a.json")','fetch(`a.json`)']);
  const result = pack('const hint="levels.json";globalThis.result=fetch("levels.json");', {'levels.json':'{}'});
  assert(result.html.includes('const hint="levels.json"'));
  const comment = pack('/* load("levels.json") */', {'levels.json':'{}'});
  assert.equal(comment.ok, true); assert(!comment.warnings.some(issue => issue.code === 'RUNTIME_FILE'));
  const label = pack('document.title="levels.json"', {'levels.json':'{}'});
  assert.equal(label.ok, true); assert(label.warnings.some(issue => issue.code === 'RUNTIME_FILE'));
});

test('embedded data counts against output limits and oversized or project files never get embedded', () => {
  assert.equal(pack('fetch("large.json")', {'large.json':'x'.repeat(1000)}, {maxBytes: 400}).ok, false);
  assert(pack('fetch("large.json")', {'large.json':{tooLarge:true,size:2000}}, {maxBytes: 400}).errors.some(issue => issue.code === 'FILE_TOO_LARGE'));
  assert.equal(pack('fetch("package.json")', {'package.json':'{}'}).ok, false);
});
