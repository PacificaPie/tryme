import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { THEME, applyTheme } from '../public/theme.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

// The site has one appearance, dark. Before 2026-12-04 it followed the system or a saved choice.
test('the appearance is dark, and applying it reads nothing', async () => {
  assert.equal(THEME, 'dark');
  const root = { dataset: {}, style: {} };
  assert.equal(applyTheme(root), 'dark');
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(root.style.colorScheme, 'dark');
  assert.equal(applyTheme(null), 'dark', 'A page without a document is not an error');
  const source = await read('public/theme.js');
  assert.doesNotMatch(source, /localStorage|matchMedia|prefers-color-scheme|data-theme-control|addEventListener/, 'Nothing saved, nothing from the system, and no control to mount');
});

test('the first-paint script sets dark whatever was saved before and whatever the system prefers', async () => {
  const source = await read('public/theme-init.js');
  for (const [saved, systemDark, denied] of [[null, false, false], ['light', false, false], ['dark', true, false], ['bad', false, false], [null, false, true]]) {
    const root = { dataset: {}, style: {} };
    vm.runInNewContext(source, { document: { documentElement: root }, localStorage: { getItem() { if (denied) throw new Error('Denied'); return saved; } }, matchMedia: () => ({ matches: systemDark }) });
    assert.equal(root.dataset.theme, 'dark');
    assert.equal(root.style.colorScheme, 'dark');
  }
  // It does not even look: a browser that refuses storage and has no matchMedia gets the same page.
  const root = { dataset: {}, style: {} };
  vm.runInNewContext(source, { document: { documentElement: root } });
  assert.equal(root.dataset.theme, 'dark');
});

test('no page offers a way to change the appearance', async () => {
  for (const path of ['public/site.html', 'public/auth/sign-in.html', 'public/auth/sign-out.html', 'lib/funtrack/public-sharing.mjs']) {
    const source = await read(path);
    assert.doesNotMatch(source, /data-theme-control|appearance-menu/, path);
    assert.match(source, /theme-init\.js/, path + ' still sets the appearance before it paints');
  }
  const css = (await read('public/theme.css')) + (await read('public/experience.css'));
  assert.doesNotMatch(css, /appearance-menu|appearance-options|appearance-check/);
});

function luminance(hex) {
  if (hex.length === 4) hex = '#' + [...hex.slice(1)].map(char => char + char).join('');
  const values = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
}
function contrast(a, b) { const one = luminance(a), two = luminance(b); return (Math.max(one, two) + .05) / (Math.min(one, two) + .05); }

test('dark keeps small text and the primary action readable', async () => {
  const css = await read('public/theme.css');
  const selector = ':root[data-theme="dark"]';
  const content = css.slice(css.indexOf(selector + ' {')).split('}')[0];
  const tokens = Object.fromEntries([...content.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{3,6})(?=[;\s])/gi)].map(match => [match[1], match[2]]));
  for (const foreground of ['--text', '--text-secondary', '--text-tertiary']) {
    for (const background of ['--bg', '--surface', '--surface-raised']) {
      assert.ok(contrast(tokens[foreground], tokens[background]) >= 4.5, `${foreground} on ${background}`);
    }
  }
  assert.ok(contrast(tokens['--primary'], tokens['--on-primary']) >= 4.5, 'primary action');
});
