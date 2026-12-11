import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import { exportCardTarget, qrMatrix, drawQR } from '../public/card-export.js';

const id = 'f9c6cf26-9a1f-40c2-bf79-0acf94c6e821';
test('poster accepts only this origin and a saved public card, stripping transient URL state', () => {
  assert.deepEqual(exportCardTarget(`https://trymecard.com/c/${id}?from=share#work=x`, 'https://trymecard.com'), { id, url: `https://trymecard.com/c/${id}` });
  for (const url of [`https://evil.test/c/${id}`, `https://user:pass@trymecard.com/c/${id}`, '/c/preview', '/site#/cards', 'javascript:alert(1)']) assert.equal(exportCardTarget(url, 'https://trymecard.com'), null);
});
test('independent decoder reads exported QR modules at both preview and poster size', () => {
  for (const url of [`https://trymecard.com/c/${id}`, `http://127.0.0.1:8881/c/${id}`, 'https://example.com/作品']) {
    for (const size of [130, 220, 290]) {
      const data = new Uint8ClampedArray(size * size * 4); data.fill(255);
      const ctx = { fillStyle: '', fillRect(x, y, w, h) { const value = this.fillStyle === '#ffffff' ? 255 : 24;
        for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) { const offset = (row * size + col) * 4; data[offset] = data[offset + 1] = data[offset + 2] = value; }
      } };
      drawQR(ctx, qrMatrix(url), 0, 0, size);
      assert.equal(jsQR(data, size, size)?.data, url);
    }
  }
});
test('browser QR vendor is identical to the pinned, licensed dependency', async () => {
  assert.deepEqual(await readFile('public/vendor/qrcode-generator.mjs'), await readFile('node_modules/qrcode-generator/dist/qrcode.mjs'));
});

test('uppercase card links normalize to the canonical card id', () => {
  assert.equal(exportCardTarget('/c/' + id.toUpperCase(), 'https://trymecard.com').id, id);
});

test('a card saved with an earlier layout keeps the flat poster: only public snapshot covers, image failure tolerated, decoded images closed', async t => {
  const { renderCardPoster } = await import('../public/card-export.js');
  const original = { fetch: globalThis.fetch, location: globalThis.location, createImageBitmap: globalThis.createImageBitmap };
  t.after(() => Object.assign(globalThis, original));
  globalThis.location = { origin: 'https://trymecard.com' };
  let closed = 0, drawn = 0; const requests = [], texts = [];
  globalThis.createImageBitmap = async () => ({ width: 100, height: 80, close() { closed++; } });
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } });
  };
  const context = { fillRect() {}, fillText: text => texts.push(text), measureText: text => ({ width: text.length * 15 }), save() {}, beginPath() {}, rect() {}, clip() {}, drawImage() { drawn++; }, restore() {} };
  const canvas = { getContext: () => context };
  const card = { id, name: 'Live identity', headline: 'A maker', template: 'editorial', works: [
    { id: 'work-one', name: 'Pinned title', coverUrl: `/api/public/cards/${id}/works/work-one/cover` },
    { id: 'work-two', name: 'Private forbidden', coverUrl: '/api/media/private-key' },
    { id: 'work-three', name: 'External forbidden', coverUrl: 'https://external.test/image.png' },
  ] };
  await renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas });
  assert.equal(canvas.width, 1200); assert.equal(canvas.height, 1440);
  assert.equal(requests.length, 1); assert.equal(requests[0].options.credentials, 'omit'); assert.equal(requests[0].options.redirect, 'error');
  assert.equal(drawn, 1); assert.equal(closed, 1); assert(texts.includes('Live identity')); assert(texts.includes('Pinned title'));
  globalThis.fetch = async () => { throw Error('Unavailable'); };
  await renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas });
  const task = new AbortController(); task.abort();
  await assert.rejects(renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas, signal: task.signal }), { name: 'AbortError' });
});

test('the default card shares its own front: the portrait face with the account code, on an ink sheet', async t => {
  const { renderCardPoster, isPortraitFaceCard, FACE_POSTER } = await import('../public/card-export.js');
  const original = { fetch: globalThis.fetch, location: globalThis.location, createImageBitmap: globalThis.createImageBitmap };
  t.after(() => Object.assign(globalThis, original));
  globalThis.location = { origin: 'https://trymecard.com' };
  let closed = 0; const requests = [], texts = [], rects = [], images = [];
  globalThis.createImageBitmap = async () => ({ width: 768, height: 768, close() { closed++; } });
  globalThis.fetch = async (url, options) => { requests.push({ url, options }); return new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } }); };
  const context = () => ({ fillStyle: '', globalAlpha: 1, font: '', setTransform() {}, beginPath() {}, arc() {}, fill() {}, save() {}, restore() {}, translate() {}, scale() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {}, stroke() {},
    fillRect(x, y, w, h) { rects.push({ w, h, style: this.fillStyle }); }, fillText: text => texts.push(text), measureText: text => ({ width: Array.from(text).length * 12 }),
    drawImage(source, x, y) { images.push({ source, x, y }); }, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(180) }) });
  const make = () => { const c = context(); return { width: 0, height: 0, getContext: () => c }; };
  const canvas = make(), faces = [];
  const card = { id, name: '林间', headline: '设计师', bio: '简介', signature: '一句话', template: 'city', backStyle: 'ink', avatarUrl: '/avatars/sun.svg',
    latin: 'LIN JIAN', serial: 37, since: '2026.11', stats: { works: 3, viewers: 12, plays: 45 }, portraitUrl: '/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11', profileUrl: '/u/7f3a09c2be',
    works: [{ id: 'work-one', name: 'Not printed on the front', coverUrl: `/api/public/cards/${id}/works/work-one/cover` }] };
  await renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas, createCanvas: () => { const c = make(); faces.push(c); return c; } });
  assert.deepEqual([canvas.width, canvas.height], [FACE_POSTER.width, FACE_POSTER.height]);
  assert.deepEqual([faces[0].width, faces[0].height], [2048, 1297], 'The face is drawn at the card\u2019s own proportion');
  // One request: the portrait, read as anyone could. No work cover is fetched for a face.
  assert.deepEqual(requests.map(request => request.url), ['https://trymecard.com/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11']);
  assert.equal(requests[0].options.credentials, 'omit'); assert.equal(requests[0].options.redirect, 'error'); assert.equal(closed, 1);
  const text = texts.join('');
  for (const words of ['林间', 'LIN JIAN', 'N°0037', '设计师', '“一句话”', '扫码看作品']) assert(text.includes(words), words);
  // Works, people who have looked at them, times one was opened to play: in that order, each under its own words.
  for (const number of ['3', '12', '45']) assert(texts.includes(number), number);
  assert(texts.indexOf('3') < texts.indexOf('12') && texts.indexOf('12') < texts.indexOf('45'), 'The three numbers are printed in the card\u2019s order');
  for (const words of ['件作品', '人看过', '次试玩']) assert(text.replace(/\s/g, '').includes(words), words); assert(!text.replace(/\s/g, '').includes('人收藏'));
  assert(!text.includes('Not printed on the front'));
  assert(images.some(image => image.source === faces[0] && image.x === FACE_POSTER.margin && image.y === FACE_POSTER.margin), 'The face sits inside an ink margin');
  // The code is the account address, which outlives this card. Without one it falls back to the card link.
  const modules = () => rects.filter(rect => rect.style === '#0E0F12' && rect.w < 1000).length, withAccount = modules();
  const { qrRows } = await import('../public/lit-city/portrait-face.js');
  assert.equal(withAccount, qrRows('https://trymecard.com/u/7f3a09c2be').rows.join('').split('1').length - 1);
  rects.length = 0; await renderCardPoster({ card: { ...card, profileUrl: '' }, url: 'https://trymecard.com/c/' + id, canvas, createCanvas: make });
  assert.equal(modules(), qrRows('https://trymecard.com/c/' + id + '?view=works').rows.join('').split('1').length - 1);
  // A portrait that cannot be read falls back to the avatar, then to the first character of the name.
  requests.length = 0; texts.length = 0; globalThis.fetch = async (url, options) => { requests.push({ url, options }); throw Error('Unavailable'); };
  await renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas, createCanvas: make });
  assert.deepEqual(requests.map(request => new URL(request.url).pathname), ['/api/public/avatars/0b0c3a0e-6f0b-4d6e-9d0e-0e5b0a8c7d11', '/avatars/sun.svg']); assert(texts.includes('林'));
  const task = new AbortController(); task.abort();
  await assert.rejects(renderCardPoster({ card, url: 'https://trymecard.com/c/' + id, canvas, signal: task.signal, createCanvas: make }), { name: 'AbortError' });
  assert.equal(isPortraitFaceCard({ template: 'city' }), true); assert.equal(isPortraitFaceCard({ template: 'city', backStyle: 'cobalt' }), false); assert.equal(isPortraitFaceCard({ template: 'fold', backStyle: 'ink' }), false);
});
