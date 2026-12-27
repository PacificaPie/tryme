import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {installState, installSteps} from '../public/phone-install.js';

test('install prompt is invoked within the tap, never twice or after installation', async () => {
  const state = installState();
  let calls = 0, resolve;
  const choice = new Promise(done => { resolve = done; });
  const event = {preventDefault(){}, prompt(){calls++;}, userChoice:choice};
  assert.equal(state.ready, false);
  state.offer(event);
  const first = state.request();
  assert.equal(calls, 1);
  assert.equal(state.busy, true);
  assert.equal(await state.request(), undefined);
  resolve({outcome:'dismissed'});
  assert.equal(await first, 'dismissed');
  assert.equal(state.ready, false);
  state.offer({...event, prompt:async () => ({outcome:'accepted'})});
  assert.equal(await state.request(), 'accepted');
  state.complete();
  state.offer(event);
  assert.equal(state.ready, false);
  assert.equal(calls, 1);
});

test('a failed prompt is discarded and does not lock the manual path', async () => {
  const state = installState();
  state.offer({preventDefault(){},prompt(){throw new Error('unavailable');}});
  await assert.rejects(state.request(), /unavailable/);
  assert.equal(state.busy, false);
  assert.equal(state.ready, false);
});

test('manual steps distinguish iPhone, Chrome on Android, and in-app browsers', () => {
  const zh = a => a, en = (_,b) => b;
  assert.match(installSteps('iPhone',zh).join(''), /Safari.*添加到主屏幕.*网页 App/);
  assert.match(installSteps('Android',en).join(''), /Chrome.*Home screen/);
  assert.match(installSteps('iPhone MicroMessenger',zh).join(''), /在浏览器中打开/);
  assert.doesNotMatch(installSteps('Desktop',en).join(''), /iPhone/);
});

test('standalone launch starts on the feed and declares real square PNGs', async () => {
  const asset = path => readFile(new URL('../public/'+path, import.meta.url));
  const manifest = JSON.parse(await asset('tryme.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/site#/feed');
  assert.equal(manifest.orientation, undefined);
  for (const size of [180,192,512]) {
    const src = '/assets/tryme-'+size+'.png';
    if (size === 180) assert.ok((await asset('site.html')).toString().includes(src));
    else assert.ok(manifest.icons.some(icon => icon.src===src && icon.sizes===size+'x'+size && icon.type==='image/png'));
    const png = await asset(src.slice(1));
    assert.equal(png.toString('ascii',1,4),'PNG');
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
  }
});

test('the exit reminder resumes the session count across reloads and snoozes for later sessions', async t => {
  const storage = () => { const items = new Map(); return {getItem:key=>items.get(key),setItem:(k,v)=>items.set(k,v)}; };
  const previous = {};
  const page = {isConnected:true,querySelector:()=>null,append(){this.shown++;},shown:0};
  const element = () => ({querySelector:()=>({}),insertBefore(){},remove(){},dataset:{}});
  const mocks = {localStorage:storage(),sessionStorage:storage(),matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>fn(),document:{querySelector:()=>null,createElement:element}};
  for (const [k,v] of Object.entries(mocks)) { previous[k] = globalThis[k]; globalThis[k]=v; }
  const life = new AbortController();
  t.after(()=>{life.abort();for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v;});
  for (const n of [1,2,3]) {
    const {notePlayExit} = await import('../public/phone-install.js?reload='+n);
    notePlayExit(a=>a,page,life.signal);
    assert.equal(page.shown,n===1?0:1);
  }
});

test('leaving the phone layout removes its manifest and releases the install event', async t => {
  const {enableInstall} = await import('../public/phone-install.js?lifecycle');
  const links = new Set();
  const mocks = {
    window: new EventTarget(),
    matchMedia: () => new EventTarget(),
    document: {
      documentElement: {hasAttribute: () => true},
      head: {append: link => links.add(link)},
      createElement: () => ({remove() { links.delete(this); }}),
      querySelectorAll: () => []
    }
  };
  for (const [key, value] of Object.entries(mocks)) {
    const previous = globalThis[key];
    globalThis[key] = value;
    t.after(() => { if (previous === undefined) delete globalThis[key]; else globalThis[key] = previous; });
  }
  for (let i = 0; i < 2; i++) {
    const life = new AbortController();
    enableInstall(life.signal);
    assert.equal(links.size, 1);
    assert.equal([...links][0].href, '/tryme.webmanifest');
    life.abort();
    assert.equal(links.size, 0);
    const event = new Event('beforeinstallprompt', {cancelable:true});
    event.prompt = () => {};
    assert.ok(window.dispatchEvent(event));
  }
});
