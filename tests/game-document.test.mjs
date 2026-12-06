import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../lib/funtrack/rules.mjs';
import * as shared from '../public/game-document.js';
import {gameCspMeta} from '../public/game-document.js';

test('the server and the page share one wrapper',()=>{
  assert.equal(rules.gameDocument,shared.gameDocument);
  assert.equal(rules.GAME_CSP,shared.GAME_CSP);
});
test('the meta policy keeps every rule a meta tag can carry',()=>{
  const m=gameCspMeta();
  assert.match(m,/^<meta http-equiv="Content-Security-Policy" content="/);
  assert.match(m,/default-src 'none'/);
  assert.match(m,/connect-src 'none'/);
  assert.match(m,/img-src data: blob:/);
  assert.doesNotMatch(m,/sandbox|frame-ancestors/);
});
