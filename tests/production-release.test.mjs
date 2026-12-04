import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readStandaloneConfig } from '../scripts/standalone-config.mjs';
import { validateTarget, requireRemoteSecrets, pendingMigrations, verifyRelease, siteFetch } from '../scripts/production-release.mjs';

const site = () => readStandaloneConfig(fileURLToPath(new URL('../wrangler.standalone.production.jsonc', import.meta.url)));
const builder = () => readStandaloneConfig(fileURLToPath(new URL('../cloud-builder/wrangler.production.jsonc', import.meta.url)));

test('production release refuses staging resources, changed domains and plaintext secrets', () => {
  validateTarget(site(), builder());
  for (const change of [
    config => { config.name = 'funtrack-staging'; },
    config => { config.account_id = 'different-account'; },
    config => { config.vars.APP_ORIGIN = 'https://example.com'; },
    config => { config.d1_databases[0].database_id = '69196d4d-4dac-4cf4-b2b2-a04a7f22f078'; },
    config => { config.r2_buckets[0].bucket_name = 'funtrack-staging'; },
    config => { config.vars.CLERK_SECRET_KEY = 'must-not-be-a-plain-var'; },
    // The AI helpers' provider keys are Worker secrets too; the name alone is refused.
    config => { config.vars.OPENAI_API_KEY = 'must-not-be-a-plain-var'; },
    config => { config.vars.ARK_API_KEY = 'must-not-be-a-plain-var'; },
    config => { config.services[0].service = 'funtrack-builder-staging'; },
    config => { config.vars.CLERK_PUBLISHABLE_KEY = 'pk_test_invalid'; },
  ]) {
    const config = site(); change(config);
    assert.throws(() => validateTarget(config, builder()));
  }
  const config = builder(); config.services[0].service = 'funtrack-staging';
  assert.throws(() => validateTarget(site(), config));
});

test('remote secrets must exist as encrypted bindings before any deployment', () => {
  const names = ['CLERK_SECRET_KEY', 'FUNTRACK_BUILD_RUNNER_TOKEN'];
  requireRemoteSecrets({ bindings: names.map(name => ({ name, type: 'secret_text' })) }, names);
  assert.throws(() => requireRemoteSecrets({ bindings: [] }, names), /Missing encrypted/);
  assert.throws(() => requireRemoteSecrets({ bindings: [{ name: names[0], type: 'plain_text' }] }, names), /Missing encrypted/);
});

test('production release retains the AI kill switch even if provider secrets exist', () => {
  for (const value of [undefined, '', 'portrait', 'polish,cover']) {
    const config = site(); config.vars.FUNTRACK_AI_DISABLED = value;
    assert.throws(() => validateTarget(config, builder()), /Production AI must stay disabled/);
  }
  validateTarget(site(), builder());
});

test('migration preflight preserves the existing ledger and detects missing history', () => {
  assert.deepEqual(pendingMigrations(['0001.sql', '0002.sql'], ['0001.sql']), ['0002.sql']);
  assert.deepEqual(pendingMigrations(['0001.sql'], ['0001.sql']), []);
  assert.throws(() => pendingMigrations(['0002.sql'], ['0001.sql']), /Applied migration is missing/);
});

test('HTTP probes preserve API query contracts and only cache-bust the release marker', async () => {
  const requests = [];
  const transport = async (url, options) => {
    requests.push(new URL(url));
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['Cache-Control'], 'no-cache');
    return new Response('{}');
  };
  for (const resource of ['/api/public/discover?limit=1', '/api/auth/config', '/api/me', '/site', '/deployment.json']) {
    await siteFetch(resource, transport);
  }
  assert.equal(requests[0].href, 'https://trymecard.com/api/public/discover?limit=1');
  for (const request of requests.slice(1, 4)) assert.equal(request.search, '');
  assert.match(requests[4].searchParams.get('release_check'), /^\d+$/);
});

function responses(overrides = {}) {
  const sha = 'a'.repeat(40);
  const values = {
    '/deployment.json': [200, { commit: sha }],
    '/site': [200, '<html>TryMe</html>', 'text/html'],
    '/api/auth/config': [200, { configured: true, environment: 'production' }],
    '/api/public/discover?limit=1': [200, { works: [] }],
    '/api/me': [401, { error: { code: 'AUTH_REQUIRED' } }],
    ...overrides,
  };
  return async resource => {
    assert(resource in values, 'Unexpected smoke-test request');
    const [status, body, type = 'application/json'] = values[resource];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
  };
}

test('online verification requires the tested commit, working feed and protected accounts', async () => {
  const sha = 'a'.repeat(40);
  await verifyRelease(sha, responses());
  for (const overrides of [
    { '/deployment.json': [200, { commit: 'b'.repeat(40) }] },
    { '/site': [500, 'failure'] },
    { '/api/auth/config': [200, { configured: true, environment: 'test' }] },
    { '/api/public/discover?limit=1': [500, {}] },
    { '/api/me': [200, {}] },
  ]) await assert.rejects(verifyRelease(sha, responses(overrides)));
});
