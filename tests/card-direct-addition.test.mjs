import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, OWNER, OTHER, handleAPI } from './helpers/router-fixture.mjs';
import { NEW_CARD_STYLE } from '../public/card-templates.js';

const add = (f, workId, options = {}) => f.api('/api/cards/me/works', { method: 'POST', body: { workId }, ...options });
const current = async f => (await f.api('/api/cards/me')).card;
const save = async (f, ids) => (await f.api('/api/cards', { method: 'POST', body: {
  name: 'Owner', template: 'filmstrip', backStyle: 'ivory', signature: 'My signature', workIds: ids,
} })).card;
const archive = (f, id) => f.api('/api/works/' + id + '/archive', { method: 'POST', body: { action: 'archive', expectedRevision: 1 } });

test('first acceptance creates a usable default card from the signed-in profile and only this work', async t => {
  const f = fixture(t);
  await f.api('/api/me/profile', { method: 'POST', body: { name: 'Creator', bio: 'Hi', avatarPreset: 'moon' } });
  f.seed();
  const { work } = await f.publish({ cover: true });
  assert.equal(f.count('ft_cards'), 0);
  const result = await add(f, work.id), card = await current(f);
  assert.equal(result.status, 201);
  assert.equal(card.id, result.cardId);
  assert.deepEqual(card.workIds, [work.id]);
  assert.equal(card.works[0].coverUrl, work.coverUrl);
  assert.equal(card.name, 'Creator'); assert.equal(card.avatarUrl, '/avatars/moon.svg');
  assert.equal(card.template, NEW_CARD_STYLE.template); assert.equal(card.backStyle, NEW_CARD_STYLE.backStyle);
  assert(card.profileUrl && card.serial);
  assert.equal((await f.api('/api/creators/' + OWNER)).card.id, card.id);
  assert.equal(f.count('ft_card_feed_selections'), 0);
});

test('appending preserves layout, order, signature, selected versions, independent covers and historical URLs', async t => {
  const f = fixture(t), { work } = await f.publish(), other = f.seed(), fresh = f.seed();
  const initial = await save(f, [other.id, work.id]);
  const updated = await f.version(work.id, { cover: true });
  assert.equal(updated.status, 201);
  const path = '/api/cards/' + initial.id + '/cover-updates';
  const { updates } = await f.api(path);
  const { card: before } = await f.api(path, { method: 'POST', body: {
    updates: updates.map(({ workId, metadataId }) => ({ workId, metadataId })),
  } });
  assert(before.works[1].coverMetadataId);
  const read = () => f.database.prepare('SELECT snapshot_json FROM ft_cards WHERE id=?').get(before.id).snapshot_json;
  const stored = read();
  const result = await add(f, fresh.id), after = await current(f);
  assert.equal(result.status, 201); assert.notEqual(after.id, before.id);
  assert.deepEqual(after.workIds, [other.id, work.id, fresh.id]);
  assert.deepEqual(after.works.slice(0, 2), before.works);
  for (const field of ['signature', 'template', 'backStyle']) assert.equal(after[field], before[field]);
  assert.equal(read(), stored);
  for (const card of [before, after]) {
    const response = await handleAPI(new Request('https://site.test/api/public/cards/' + card.id));
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).card.works.map(w => w.id), card.workIds);
  }
});

test('parallel clicks and lost responses never duplicate a work or recreate a deleted card', async t => {
  const f = fixture(t), first = f.seed(), second = f.seed(), key = randomUUID();
  const results = await Promise.all([add(f, first.id, { key }), add(f, first.id, { key }), add(f, first.id)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 201]);
  assert(results.every(r => r.cardId === results[0].cardId));
  assert.equal(f.count('ft_cards'), 1);
  assert((await current(f)).serial);
  const nextKey = randomUUID();
  f.faults.afterCommit = true;
  const committed = await add(f, second.id, { key: nextKey });
  assert.equal(committed.status, 200);
  assert.equal((await add(f, second.id, { key: nextKey })).cardId, committed.cardId);
  assert.equal((await add(f, first.id, { key: nextKey })).error.code, 'IDEMPOTENCY_CONFLICT');
  await f.api('/api/cards/' + committed.cardId + '/delete', { method: 'POST' });
  assert.equal((await add(f, second.id, { key: nextKey })).error.code, 'CARD_DELETED');
  assert.equal(f.count('ft_cards'), 2);
  const fresh = f.seed();
  assert.equal((await add(f, fresh.id)).status, 201);
  assert.deepEqual((await current(f)).workIds, [fresh.id]);
});

test('a concurrent save cannot lose a work, and the rejected request can be retried on the current card', async t => {
  const f = fixture(t), first = f.seed(), concurrent = f.seed(), delayed = f.seed();
  await save(f, [first.id]);
  // Commit another tab's change after the read, immediately before the SQL insert.
  const batch = f.db.batch;
  f.db.batch = async statements => {
    f.db.batch = batch;
    assert.equal((await add(f, concurrent.id)).status, 201);
    return batch(statements);
  };
  const key = randomUUID();
  assert.equal((await add(f, delayed.id, { key })).error.code, 'CARD_CHANGED');
  assert.deepEqual((await current(f)).workIds, [first.id, concurrent.id]);
  assert.equal((await add(f, delayed.id, { key })).status, 201);
  assert.deepEqual((await current(f)).workIds, [first.id, concurrent.id, delayed.id]);
});

test('foreign, archived, stale-account and cross-origin requests cannot change any card', async t => {
  const f = fixture(t), first = f.seed(), next = f.seed();
  const original = await save(f, [first.id]);
  assert.equal((await add(f, next.id, { owner: OTHER })).status, 403);
  assert.equal((await add(f, next.id, { extraHeaders: { 'X-Funtrack-Expected-User': OTHER } })).error.code, 'AUTH_SESSION_CHANGED');
  assert.equal((await add(f, next.id, { extraHeaders: { Origin: 'https://other.test' } })).error.code, 'CSRF_REJECTED');
  assert.equal((await add(f, 'invalid')).status, 422);
  await archive(f, first.id);
  assert.equal((await add(f, first.id)).error.code, 'WORK_ARCHIVED');
  assert.equal((await add(f, next.id)).error.code, 'WORK_ARCHIVED');
  assert.equal((await current(f)).id, original.id);
  assert.equal(f.count('ft_cards'), 1);
});

test('a full card accepts a no-op but never silently displaces an existing work', async t => {
  const f = fixture(t), ids = Array.from({ length: 30 }, () => f.seed().id);
  const card = await save(f, ids);
  assert.equal((await add(f, ids[0])).cardId, card.id);
  assert.equal((await add(f, f.seed().id)).error.code, 'CARD_FULL');
  assert.deepEqual((await current(f)).workIds, ids);
  assert.equal(f.count('ft_cards'), 1);
});
