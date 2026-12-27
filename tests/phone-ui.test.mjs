import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPhone} from '../public/phone-ui.js';

test('desktop never mounts phone chrome or writes to the document, including locale changes', t=>{
  const screen=new EventTarget(), events=new EventTarget();
  screen.matches=false;
  globalThis.window=events;
  globalThis.matchMedia=query=>{assert.equal(query,'(max-width:720px), (orientation:landscape) and (pointer:coarse) and (max-height:540px) and (max-width:1024px)');return screen;};
  t.after(()=>{delete globalThis.window;delete globalThis.matchMedia;});
  mountPhone({mountSaved:assert.fail,refreshReadOnly:assert.fail});
  events.dispatchEvent(new Event('funtrack:localechange'));
});

test('the phone stylesheet and intro guard remain active across touch rotation', async () => {
  const {readFile} = await import('node:fs/promises');
  const {PHONE_VIEWPORT} = await import('../public/phone-viewport.js');
  const source = file => readFile(new URL('../public/' + file, import.meta.url), 'utf8');
  const html = await source('site.html');
  const link = html.match(/<link[^>]+href="\/phone-ui\.css"[^>]*>/)[0];
  assert.equal(link.match(/media="([^"]+)"/)[1], PHONE_VIEWPORT);
  const css = await source('phone-ui.css');
  assert.ok(css.includes('@media' + PHONE_VIEWPORT + '{\n html.intro-route'));
});

test('phone game menu starts on the left and only shields the iframe while pressed',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=file=>readFile(new URL('../public/'+file,import.meta.url),'utf8');
  const tools=await source('phone-game-tools.js');
  const css=await source('phone-ui.css');
  assert.match(tools,/capsule\.className = 'play-capsule on-left'/);
  assert.match(tools,/capsule\.classList\.toggle\('on-left'/);
  assert.match(css,/&:has\(\.play-capsule:active\) iframe\{pointer-events:none\}/);
});
