import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneIntroSeen, markPhoneIntroSeen } from '../public/landing/route.js';

test('phone intro recognises previous films and remembers a visit even without autoplay', async () => {
  const session = new Map();
  const win = {
    get localStorage() { throw new Error('restricted'); },
    sessionStorage: { getItem: key => session.get(key), setItem: (k,v) => session.set(k,v) }
  };
  assert.equal(phoneIntroSeen(win), false);
  session.set('tryme.opening.seen.v1','1');
  assert.equal(phoneIntroSeen(win), true);
  session.clear();
  markPhoneIntroSeen(win);
  assert.equal(session.has('tryme.opening.seen.v1'), false);
  const reload = await import('../public/landing/route.js?reload');
  assert.equal(reload.phoneIntroSeen(win), true);
});
