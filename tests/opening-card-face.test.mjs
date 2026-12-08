import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import jsQR from 'jsqr';
import { OPENING_QR_FILE, openingQR, openingQRSource } from '../scripts/opening-qr.mjs';

const SITE = 'https://trymecard.com';
const source = file => readFile(new URL('../public/opening/' + file, import.meta.url), 'utf8');

// Runs the film's card painter against a canvas that only records what is drawn.
async function paint({ portrait = null, qr = true, compact = false } = {}) {
  const drawn = { text: [], rects: [], discs: 0 };
  const canvas = () => ({ width: 0, height: 0, getContext() {
    return { fillStyle: '', globalAlpha: 1, font: '', beginPath() {}, fill() {}, drawImage() {},
      arc() { drawn.discs++; },
      fillRect(x, y, w, h) { drawn.rects.push({ w, h, style: this.fillStyle }); },
      fillText(text) { drawn.text.push(text); },
      measureText: text => ({ width: text.length * 10 }),
      // A bright disc on black: the kind of picture the portrait is made from.
      getImageData(x, y, w, h) { const data = new Uint8ClampedArray(w * h * 4); for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) if (Math.hypot(col - w / 2, row - h / 2) < w / 3) data.fill(200, (row * w + col) * 4, (row * w + col) * 4 + 3); return { data }; } };
  } });
  const window = {}, context = vm.createContext({ window, document: { createElement: canvas } });
  vm.runInContext(await source('card/qr.js'), context); vm.runInContext(await source('card/back.js'), context);
  const { LC } = window;
  LC.cardBack(compact ? 1280 : 2048, compact ? 800 : 1280, portrait, qr ? LC.QR : null, compact);
  return { LC, drawn, text: drawn.text.join('') };
}
const modules = drawn => drawn.rects.filter(rect => rect.style === '#0E0F12' && rect.w < 1000).length;

test('the last card of the film is the creator face: dot portrait, name, numbers and a QR', async () => {
  for (const compact of [false, true]) {
    const bare = await paint({ compact, qr: false }), face = await paint({ compact, portrait: { naturalWidth: 800, naturalHeight: 800 } });
    const { PROFILE, QR } = face.LC;
    for (const words of ['CREATOR CARD', '作品就是名片', PROFILE.name, PROFILE.latin, PROFILE.role, PROFILE.quote, PROFILE.scan, 'N°' + PROFILE.no]) assert(face.text.includes(words), words);
    for (const [number, label] of PROFILE.stats) { assert(face.drawn.text.includes(number), number); assert(face.text.includes(label), label); }
    // The sample card of the film prints the same three numbers, in the same order, as a real card does.
    assert.equal(PROFILE.stats.map(([, label]) => label).join(' '), '件作品 人看过 次试玩');
    // The two lines of introduction only fit the wide layout; the phone layout leaves them out by design.
    assert.equal(face.text.includes(PROFILE.bio[0]), !compact);
    // One square per dark module, and the portrait adds its own dots on top of the plain card.
    assert.equal(modules(face.drawn), QR.rows.join('').split('1').length - 1);
    assert.equal(modules(bare.drawn), 0); assert(!bare.text.includes(PROFILE.scan));
    assert(face.drawn.rects.length - (await paint({ compact })).drawn.rects.length > 500, 'portrait dots');
    assert.equal(face.drawn.discs, 1); // the single red sun
  }
});

test('the card is one person everywhere in the film, not the site brand', async () => {
  const { LC } = await paint(), [hall, config, main] = await Promise.all(['gallery/hall.js', 'card/config.js', 'main.js'].map(source));
  assert.equal(LC.PROFILE.name, '阿成');
  assert.deepEqual([...hall.matchAll(/hall:'0\d',name:'([^']+)'/g)].map(match => match[1]), ['阿成', '阿成', '阿成']);
  assert.match(config, /OWNER:\{name:'阿成',latin:'A CHENG',/);
  // The gallery label is the single source of the name; the counts come from what actually hangs there.
  assert.match(main, /LC\.PROFILE\.name=LC\.CFG\.OWNER\.name=R\[0\]\.name;LC\.PROFILE\.no=R\[0\]\.no;LC\.CFG\.OWNER\.latin=LC\.PROFILE\.latin;/);
  assert.match(main, /LC\.PROFILE\.stats\[0\]\[0\]=String\(NW\);/);
  assert.match(main, /world\.setBack\(portrait,LC\.QR\|\|null\);/);
  assert.match(await source('index.html'), /<script src="card\/qr\.js"><\/script>\s*<script src="card\/back\.js"><\/script>/);
});

test('the QR on the card opens the site and is the generated file', async () => {
  const { LC } = await paint(), { url, n, rows } = LC.QR;
  assert.equal(url, SITE); assert.equal(n, 29); assert.equal(rows.length, n); assert(rows.every(row => /^[01]{29}$/.test(row)));
  assert.equal(await readFile(new URL('../' + OPENING_QR_FILE, import.meta.url), 'utf8'), openingQRSource(openingQR(SITE)));
  // Read it back the way the card shows it: bone square, ink modules, two modules of margin, on the dark card.
  for (const cell of [4, 7]) {
    const margin = 30, square = (n + 4) * cell, size = square + margin * 2, data = new Uint8ClampedArray(size * size * 4);
    const fill = (x, y, w, h, [r, g, b]) => { for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) data.set([r, g, b, 255], (row * size + col) * 4); };
    fill(0, 0, size, size, [14, 15, 18]); fill(margin, margin, square, square, [236, 233, 226]);
    rows.forEach((row, y) => [...row].forEach((on, x) => { if (on === '1') fill(margin + (x + 2) * cell, margin + (y + 2) * cell, cell, cell, [14, 15, 18]); }));
    assert.equal(jsQR(data, size, size)?.data, SITE, 'cell ' + cell);
  }
  assert.throws(() => openingQR('http://trymecard.com')); assert.throws(() => openingQR('https://user:pass@trymecard.com'));
});
