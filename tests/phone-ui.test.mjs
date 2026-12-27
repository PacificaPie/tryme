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
