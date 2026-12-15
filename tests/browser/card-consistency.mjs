// Real local router/SQLite/UI. Synthetic creator, no production or model writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = process.env.CARD_CONSISTENCY_EVIDENCE || '.preview/card-consistency';
await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ['diagnostics/feed-card-stats-preview.mjs'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
const results = [], errors = [];
// Read the displayed pixels after perspective, lighting and compositing.
async function displayedQR(page, frame, name, expected) {
  const png = await frame.locator('#stage').screenshot({path: out + '/' + name + '.png', animations:'disabled'});
  await page.addScriptTag({path:'node_modules/jsqr/dist/jsQR.js'});
  const code = await page.evaluate(async data => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, img.width, img.height);
    const result = window.jsQR(image.data, image.width, image.height);
    return result && { url: result.data, ...result.location };
  }, png.toString('base64'));
  assert.equal(code?.url, expected, name + ' displayed QR');
  const {topLeftCorner:tl,topRightCorner:tr,bottomLeftCorner:bl} = code;
  assert(Math.abs(tr.y-tl.y)<3 && Math.abs(bl.x-tl.x)<3, name + ' is square to the screen');
  return {png,tl};
}

async function previewLight(page, selector, name) {
  const face = page.locator(selector);
  const position = () => face.evaluate(el => getComputedStyle(el, '::after').backgroundPosition);
  const rest = await position();
  const box = await face.boundingBox();
  const hover = x => face.hover({position:{x:x*box.width,y:box.height/2}});
  await hover(.8);
  assert.equal(await position(), rest, name + ' honors reduced motion');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const shot = async x => {
    await hover(x);
    return face.screenshot({path:out+'/'+name+'-'+x+'.png',animations:'disabled'});
  };
  const left = await shot(.2), right = await shot(.8);
  assert(!left.equals(right), name + ' reflects the pointer');
  assert.equal(await face.evaluate(el=>getComputedStyle(el).transform), 'none');
  await page.mouse.move(0,0);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await position(), rest, name + ' light resets');
  results.push(name + ' preview reflects the pointer without tilting');
}
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Fixture timeout')), 15000);
    server.once('error', reject);
    server.stdout.on('data', data => { const match = String(data).match(/Owner: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
    server.stderr.on('data', data => process.stderr.write(data));
  });
  browser = process.env.CARD_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', headless: true });
  const owner = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await owner.request.get(base + '/__qa/owner');
  const state = await (await owner.request.get(base + '/__qa/state')).json();
  const post = async (path, data) => {
    const r = await owner.request.post(base + path, { headers: { 'X-Funtrack-CSRF': '1' }, data });
    assert(r.ok(), await r.text()); return r.json();
  };
  await post('/api/me/profile', { name: '林间', latinName: 'LIN JIAN', headline: '独立创作者 · 设计与开发', bio: '把生活里的小想法，做成可以体验的作品。' });
  const portrait = await owner.request.post(base + '/api/me/portrait', { headers: { 'X-Funtrack-CSRF': '1' }, multipart: { portrait: { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: await readFile('public/opening/img/portrait.jpg') } } });
  assert(portrait.ok(), await portrait.text());
  await owner.addInitScript(() => { localStorage.setItem('funtrack.locale', 'zh-CN'); localStorage.setItem('tryme.opening.seen.v1', '1'); });
  await owner.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await owner.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
  // Select the already saved card's exact works through the supported edit flow.
  await page.goto(base + '/site.html#/cards/me?editCard=' + state.cardId);
  await page.waitForURL(/#\/cards\/me\/template$/);
  assert.equal(await page.locator('[data-add-source]').count(), 0);
  await page.locator('[data-face-canvas]').waitFor();
  await page.locator('#card-signature').fill('作品比简历诚实。');
  await page.screenshot({ path: out + '/creation-desktop.png', fullPage: true });
  await previewLight(page,'.card-face-preview','editor');
  await page.locator('#card-profile button[type=submit]').click();
  await page.locator('#gallery-frame[data-gallery-handshake=rendered]').waitFor();
  let frame = page.frameLocator('#gallery-frame');
  assert.match(await frame.locator('#flip').innerText(), /看作品/);
  assert.equal(await frame.locator('#edition').innerText(), '');
  await frame.locator('canvas.portrait-rest').waitFor();
  const previous = (await (await owner.request.get(base + '/api/cards/me')).json()).card;
  await displayedQR(page,frame,'preview-level',base+previous.profileUrl);
  const previewFrame = await page.locator('#gallery-frame').elementHandle();
  await page.locator('#save-card').click();
  await page.waitForURL(/#\/card\/.+saved=1/);
  await page.waitForFunction(previous => !previous.isConnected, previewFrame);
  const current = (await (await owner.request.get(base + '/api/cards/me')).json()).card;
  assert.equal(current.template, 'city'); assert.equal(current.backStyle, 'ink');
  assert.equal(current.signature, '作品比简历诚实。');
  assert.equal(current.portraitUrl, (await portrait.json()).user.portraitUrl);
  results.push('Creation → preview → save retains portrait, signature, one default design and works');
  await page.locator('#gallery-frame[data-gallery-handshake=rendered]').waitFor();
  await frame.locator('canvas.portrait-rest').waitFor();
  await page.screenshot({ path: out + '/saved-desktop.png', fullPage: true });
  assert.equal(await frame.locator('#canvas').evaluate(c=>getComputedStyle(c).animationName), 'none');
  await displayedQR(page,frame,'saved-level',base+current.profileUrl);
  results.push('Level desktop QR decodes with reduced motion and no idle animation');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const stage = frame.locator('#stage');
  const bounds = await stage.boundingBox();
  const move = x => page.mouse.move(bounds.x + x * bounds.width, bounds.y + bounds.height / 2);
  async function hoverShot(x,name) {
    await move(x);
    await stage.evaluate(() => new Promise(resolve => {
      let n = 18;
      function tick(){if(--n)requestAnimationFrame(tick);else resolve();}
      tick();
    }));
    return displayedQR(page,frame,name,base+current.profileUrl);
  }
  const left = await hoverShot(.16,'hover-left'), right = await hoverShot(.84,'hover-right');
  assert(!left.png.equals(right.png), 'hover moves the reflection');
  assert(Math.abs(left.tl.x-right.tl.x)<2 && Math.abs(left.tl.y-right.tl.y)<2, 'hover keeps the QR in place');
  await page.mouse.down();
  await move(.45);
  await page.mouse.up();
  await frame.locator('canvas[data-face=front]').waitFor();
  assert.equal(await page.locator('dialog[open]').count(),0);
  await frame.locator('#flip').click();
  await frame.locator('canvas[data-face=back].portrait-rest').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await displayedQR(page,frame,'return-level',base+current.profileUrl);
  results.push('Hover changes the image, dragging flips without opening a work, the flip button restores the portrait');
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    for (const [name, route] of [['profile', '/author/' + state.user.id], ['workspace', '/cards']]) {
      await page.goto(base + '/site.html#' + route);
      await page.locator('[data-card-face-preview][data-portrait-ready=true]').waitFor();
      assert(!/灯城名片|Lit city/.test(await page.locator('main').innerText()));
      assert.equal(await page.locator('.creator-card-object-art').count(), 0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflow, false, name + ' overflow at ' + width);
      await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
      if(name === 'profile' && width === 1440) await page.locator('.creator-home-card').screenshot({path: out + '/profile-card-desktop.png'});
      if(width === 1440) await previewLight(page,'.creator-card-face',name);
      results.push(`${name} ${width}px: portrait front, no old work-cover miniature, no overflow`);
    }
  }
  // Decode the actual rendered QR, then follow it anonymously through the real redirect.
  await page.addScriptTag({ path: 'node_modules/jsqr/dist/jsQR.js' });
  const qr = await page.evaluate(() => { const c = document.querySelector('[data-card-face-preview]'); const image = c.getContext('2d').getImageData(0, 0, c.width, c.height); return window.jsQR(image.data, c.width, c.height)?.data; });
  assert.equal(qr, base + current.profileUrl);
  const exportedQR = await page.evaluate(async card => {
    const { renderCardPoster } = await import('/card-export.js');
    const c = document.createElement('canvas');
    await renderCardPoster({card, url: location.origin + '/c/' + card.id, canvas: c});
    const image = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    return window.jsQR(image.data, c.width, c.height)?.data;
  }, current);
  assert.equal(exportedQR, qr);
  results.push('Exported PNG QR and miniature QR decode to the same stable account works entry');
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const publicPage = await visitor.newPage(); publicPage.on('pageerror', e => errors.push(e.message));
  await publicPage.goto(qr);
  assert.equal(new URL(publicPage.url()).pathname, '/c/' + current.id);
  assert.equal(new URL(publicPage.url()).searchParams.get('view'), 'works');
  await publicPage.locator('#public-gallery-frame[data-gallery-handshake=rendered]').waitFor();
  frame = publicPage.frameLocator('#public-gallery-frame');
  assert.match(await frame.locator('#flip').innerText(), /回到正面/);
  assert.equal(await frame.locator('#details').isVisible(), true);
  assert.equal(await publicPage.locator('.public-card-remix').count(), 0);
  await publicPage.screenshot({ path: out + '/qr-works-mobile.png', fullPage: true });
  assert.equal(await frame.locator('#details').getAttribute('open'), '');
  await frame.locator('#works button').first().click();
  await publicPage.locator('.public-work-dialog[open]').waitFor();
  assert.match(await publicPage.locator('#public-work-title').innerText(), /像素果园|Orbit Playground/);
  results.push('Actual QR decoded; anonymous scan opens settled works directly and a selected work opens');
  await publicPage.goto(base + '/c/' + current.id);
  await publicPage.locator('#public-gallery-frame[data-gallery-handshake=rendered]').waitFor();
  assert.match(await frame.locator('#flip').innerText(), /看作品/);
  results.push('Ordinary card links still open the portrait front');
  const canvas = frame.locator('#canvas');
  await frame.locator('canvas.portrait-rest').waitFor();
  assert.equal(await canvas.evaluate(c=>getComputedStyle(c).animationName),'portrait-float');
  await displayedQR(publicPage,frame,'public-mobile',qr);
  await canvas.press('Escape');
  await frame.locator('canvas[data-face=back]:not(.portrait-rest)').waitFor();
  await displayedQR(publicPage,frame,'level-mobile',qr);
  await publicPage.emulateMedia({reducedMotion:'reduce'});
  await frame.locator('#flip').click();
  await frame.locator('canvas[data-face=front]').waitFor();
  await frame.locator('#flip').click();
  await frame.locator('canvas[data-face=back].portrait-rest').waitFor();
  assert.equal(await canvas.evaluate(c=>getComputedStyle(c).animationName),'none');
  results.push('Public mobile portrait is square and scannable on open and after Escape, both flip directions honor reduced motion');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + '/site.html#/cards');
  await page.locator('[data-card-face-preview][data-portrait-ready=true]').waitFor();
  const before = await page.locator('[data-card-face-preview]').evaluate(c => c.toDataURL());
  await post('/api/me/profile', { name: '林间的新名字', bio: '' });
  await page.reload();
  await page.locator('[data-card-face-preview][data-portrait-ready=true]').waitFor();
  assert.notEqual(await page.locator('[data-card-face-preview]').evaluate(c => c.toDataURL()), before);
  assert.match(await page.locator('#card-workspace-current-title').innerText(), /新名字/);
  const updated = (await (await owner.request.get(base + '/api/cards/' + current.id)).json()).card;
  assert.deepEqual(updated.works.map(w => [w.id, w.versionId]), current.works.map(w => [w.id, w.versionId]));
  results.push('Profile changes refresh the same saved card face without changing saved work versions');
  await page.locator('#locale-toggle').click();
  await page.waitForFunction(() => document.querySelector('.card-workspace-heading h1')?.textContent === 'Cards');
  await page.locator('[data-card-face-preview][data-portrait-ready=true]').waitFor();
  assert.match(await page.locator('.card-workspace-heading').innerText(), /Cards/);
  assert(!/Lit city/.test(await page.locator('main').innerText()));
  results.push('English workspace uses the same face and neutral card labels');
  // The profile thumbnail should pick up new counters without leaving the page.
  await page.clock.install();
  await page.goto(base + '/site.html#/author/' + state.user.id);
  const miniature = page.locator('[data-card-face-preview][data-portrait-ready=true]');
  await miniature.waitFor();
  const original = await miniature.evaluate(c => c.toDataURL());
  const endpoint = base + '/api/cards/' + current.id;
  await page.route(endpoint, async route => {
    const response = await route.fetch(), json = await response.json();
    json.card.stats.plays += 10;
    await route.fulfill({ response, json });
  });
  await page.clock.fastForward(61000);
  const refreshed = page.waitForResponse(endpoint);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert((await refreshed).ok());
  await page.waitForFunction(old => document.querySelector('[data-card-face-preview]').toDataURL() !== old, original);
  results.push('Returning to the profile refreshes the displayed stats in place with simulated new plays');
  assert.deepEqual(errors, []);
  await writeFile(out + '/report.json', JSON.stringify({ results, errors, localFixture: true, realDevice: false, realAI: false }, null, 2));
  console.log(JSON.stringify({ results, errors }, null, 2));
} finally { await browser?.close(); server.kill('SIGTERM'); }
