import test from 'node:test';
import assert from 'node:assert/strict';
import {mountFeedShelves, clearFeedShelves} from '../public/feed-shelves.js';

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function fixture(t, play) {
  clearFeedShelves();
  const timers = new Map(), moved = [], props = new Map();
  let nextTimer = 0;
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => { timers.set(++nextTimer, {callback, delay}); return nextTimer; });
  t.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
  const document = Object.assign(new EventTarget(), {hidden: false});
  const saved = new Map(['document', 'cancelAnimationFrame'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.defineProperty(globalThis, 'document', {configurable: true, value: document});
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {configurable: true, value: () => {}});
  const classes = new Set(['is-playing']);
  const video = Object.assign(new EventTarget(), {
    dataset: {src: '/preview.mp4'}, src: '', muted: false,
    classList: {add: value => classes.add(value), remove: value => classes.delete(value)},
    getAttribute(name) { return this[name]; }, play, pause() {},
  });
  const track = Object.assign(new EventTarget(), {
    children: [video, null, null].map(media => ({querySelector: () => media})),
    clientWidth: 800, scrollTo: options => moved.push(options.left),
  });
  const section = Object.assign(new EventTarget(), {
    querySelector: selector => selector === '.feed-hero-track' ? track : null,
    querySelectorAll: () => [], contains: () => false,
    style: {setProperty: (name, value) => props.set(name, value)},
  });
  const host = Object.assign(new EventTarget(), {
    hidden: false, innerHTML: '', querySelector: () => section, querySelectorAll: () => [],
  });
  const panel = mountFeedShelves(host, {
    api: async () => ({works: [{id: 'a'}, {id: 'b'}, {id: 'c'}]}), guest: true,
    workTile: () => '', workHero: () => '', esc: String, syncSocial() {}, onCategory() {}, dotMatrix: () => () => {},
  });
  t.after(() => {
    panel.dispose();
    for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  panel.update({category: 'all', sort: 'recommended'});
  return {panel, video, track, section, document, timers, moved, classes, props};
}

test('rejected autoplay retains the cover and rotates to the next work after four seconds', async t => {
  const f = fixture(t, () => Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError')));
  await settle();
  assert.equal(f.classes.has('is-playing'), false);
  assert.equal(f.timers.size, 1);
  const [id, timer] = [...f.timers][0];
  assert.equal(timer.delay, 4000);
  assert.equal(f.props.get('--turn'), '4000ms', 'The line under the small cover fills in the same four seconds');
  f.timers.delete(id); timer.callback();
  assert.deepEqual(f.moved, [800]);
});

test('autoplay fallback respects pointer hold and hidden tabs', async t => {
  let reject;
  const pending = new Promise((_, fail) => { reject = fail; });
  const f = fixture(t, () => pending);
  await settle();
  f.section.dispatchEvent(new Event('pointerenter'));
  reject(new DOMException('Autoplay blocked', 'NotAllowedError')); await settle();
  assert.equal(f.timers.size, 0);
  f.section.dispatchEvent(new Event('pointerleave'));
  assert.equal(f.timers.size, 1);
  f.document.hidden = true; f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.timers.size, 0);
  f.document.hidden = false; f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.timers.size, 1);
});

test('a pause interruption does not permanently disable a playable video', async t => {
  let attempts = 0;
  const f = fixture(t, () => ++attempts === 1 ? Promise.reject(new DOMException('Paused', 'AbortError')) : Promise.resolve());
  await settle();
  assert.notEqual(f.video.dataset.failed, '1');
  f.document.dispatchEvent(new Event('visibilitychange')); await settle();
  assert(attempts > 1);
  f.video.dispatchEvent(new Event('ended'));
  assert.deepEqual(f.moved, [800]);
});

test('a late rejection or media event cannot restart a disposed carousel', async t => {
  let reject;
  const pending = new Promise((_, fail) => { reject = fail; });
  const f = fixture(t, () => pending);
  await settle(); f.panel.dispose();
  reject(new DOMException('Autoplay blocked', 'NotAllowedError')); await settle();
  f.video.dispatchEvent(new Event('error'));
  f.video.dispatchEvent(new Event('ended'));
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.moved, []);
});
