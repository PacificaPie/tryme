import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  standaloneRoot, readStandaloneConfig, placeholderDatabaseId,
  productionDatabaseIds, validateStandaloneProduction, validateStandaloneStaging,
} from '../scripts/standalone-config.mjs';

const testSecret = 'sk_test_synthetic_offline_config_test';
const liveSecret = 'sk_live_synthetic_offline_config_test';
const publishable = (mode, value = 'example.clerk.accounts.dev$') => `pk_${mode}_${Buffer.from(value).toString('base64')}`;
const staging = () => ({
  name: 'funtrack-staging', main: './worker/standalone.ts',
  workers_dev: true, preview_urls: false,
  vars: { APP_ORIGIN: 'https://funtrack-staging.test-account.workers.dev', CLERK_TEST_MODE: '1', CLERK_PUBLISHABLE_KEY: publishable('test') },
  secrets: { required: ['CLERK_SECRET_KEY'] },
  d1_databases: [{ binding: 'DB', database_name: 'funtrack-staging', database_id: '69196d4d-4dac-4cf4-b2b2-a04a7f22f078' }],
  r2_buckets: [{ binding: 'BUCKET', bucket_name: 'funtrack-staging' }],
});
const production = () => {
  const config = staging();
  Object.assign(config, { name: 'funtrack-production', workers_dev: false, routes: [{ pattern: 'play.funtrack.app', custom_domain: true }] });
  config.vars = { APP_ORIGIN: 'https://play.funtrack.app', CLERK_PUBLISHABLE_KEY: publishable('live') };
  Object.assign(config.d1_databases[0], { database_name: 'funtrack-production', database_id: productionDatabaseIds[0] });
  config.r2_buckets[0].bucket_name = 'funtrack-production';
  return config;
};

test('staging accepts padded and unpadded valid Clerk keys using runtime validation', () => {
  for (const domain of ['a.clerk.accounts.dev$', 'ab.clerk.accounts.dev$', 'abc.clerk.accounts.dev$']) {
    const config = staging();
    config.vars.CLERK_PUBLISHABLE_KEY = publishable('test', domain);
    assert.deepEqual(validateStandaloneStaging(config, testSecret), []);
    config.vars.CLERK_PUBLISHABLE_KEY = config.vars.CLERK_PUBLISHABLE_KEY.replace(/=+$/, '');
    assert.deepEqual(validateStandaloneStaging(config, testSecret), []);
  }
});

test('staging rejects missing, live, mixed or malformed keys and never prints secret values', () => {
  for (const [key, secret] of [
    ['', testSecret], [publishable('test'), undefined], [publishable('test'), 'sk_test_'],
    [publishable('live'), liveSecret], [publishable('live'), testSecret], [publishable('test'), liveSecret],
    ['pk_test_not_base64', testSecret], [publishable('test', 'https://wrong.example/$'), testSecret],
    [publishable('test', 'no-trailing-marker.example'), testSecret],
  ]) {
    const config = staging(); config.vars.CLERK_PUBLISHABLE_KEY = key;
    const errors = validateStandaloneStaging(config, secret);
    assert.ok(errors.length > 0);
    if (secret) assert.ok(!errors.join('\n').includes(secret));
  }
});

test('staging must opt in to test mode explicitly', () => {
  for (const value of [undefined, '0', 1, true, 'true']) {
    const config = staging(); config.vars.CLERK_TEST_MODE = value;
    assert.ok(validateStandaloneStaging(config, testSecret).some(message => message.includes('CLERK_TEST_MODE')));
  }
});

test('staging accepts only its one exact workers.dev origin', () => {
  for (const origin of [
    'http://funtrack-staging.test-account.workers.dev',
    'https://other-staging.test-account.workers.dev',
    'https://funtrack-staging.test-account.workers.dev/',
    'https://funtrack-staging.test-account.workers.dev/path',
    'https://funtrack-staging.test-account.workers.dev?x=1',
    'https://funtrack-staging.test-account.workers.dev:8443',
    'https://user@funtrack-staging.test-account.workers.dev',
    'https://funtrack-staging.test-account.workers.dev.attacker.invalid',
    'https://preview.funtrack-staging.test-account.workers.dev',
    'https://funtrack-staging.example.workers.dev',
    'https://play.funtrack.app', 'http://127.0.0.1:8787',
  ]) {
    const config = staging(); config.vars.APP_ORIGIN = origin;
    assert.ok(validateStandaloneStaging(config, testSecret).some(message => message.includes('APP_ORIGIN')), origin);
  }
});

test('staging cannot expose custom routes or secondary preview URLs', () => {
  for (const patch of [{ workers_dev: false }, { preview_urls: true }, { routes: [{ pattern: 'play.funtrack.app', custom_domain: true }] }, { route: 'play.funtrack.app/*' }]) {
    assert.ok(validateStandaloneStaging({ ...staging(), ...patch }, testSecret).some(message => message.includes('workers_dev')));
  }
});

test('staging rejects production IDs even with a staging database name', () => {
  const config = staging(); config.d1_databases[0].database_id = productionDatabaseIds[0].toUpperCase();
  assert.ok(validateStandaloneStaging(config, testSecret).some(message => message.includes('production D1 database ID')));
  const custom = staging();
  assert.ok(validateStandaloneStaging(custom, testSecret, { databaseIds: [custom.d1_databases[0].database_id] }).length);
  assert.ok(validateStandaloneStaging(custom, testSecret, { bucketNames: [custom.r2_buckets[0].bucket_name] }).length);
});

test('staging requires real, separate named DB and bucket bindings', () => {
  for (const change of [
    config => { config.d1_databases[0].database_id = placeholderDatabaseId; },
    config => { config.d1_databases[0].database_name = 'funtrack-production'; },
    config => { config.r2_buckets[0].bucket_name = 'funtrack-production'; },
    config => { config.d1_databases.push({ ...config.d1_databases[0], binding: 'OTHER' }); },
    config => { config.r2_buckets.push({ ...config.r2_buckets[0], binding: 'OTHER' }); },
    config => { config.d1_databases[0].binding = 'OTHER'; },
    config => { config.name = 'funtrack-staging-production'; },
  ]) {
    const config = staging(); change(config); assert.ok(validateStandaloneStaging(config, testSecret).length);
  }
});

test('staging never permits config secrets or a Sites entry/binding', () => {
  for (const change of [
    config => { config.vars.CLERK_SECRET_KEY = testSecret; },
    config => { config.secrets.required = []; },
    config => { config.main = './worker/index.ts'; },
    config => { config.services = [{ binding: 'CONNECTORS', service: 'example' }]; },
  ]) {
    const config = staging(); change(config); assert.ok(validateStandaloneStaging(config, testSecret).length);
  }
});

test('provider API keys are refused as plaintext vars; the AI settings that are not secrets are accepted', () => {
  for (const name of ['OPENAI_API_KEY', 'ARK_API_KEY', 'DEEPSEEK_API_KEY', 'openai_api_key', 'VENDOR_API_KEY_2', 'TRYME_SMS_KEY_ID', 'TRYME_SMS_KEY_SECRET', 'TRYME_SMS_PEPPER']) {
    const stage = staging(); stage.vars[name] = 'synthetic-plaintext-value';
    const stageErrors = validateStandaloneStaging(stage, testSecret);
    assert.deepEqual(stageErrors, ['Secret material must use encrypted Worker secrets, never config.vars.'], name);
    const live = production(); live.vars[name] = 'synthetic-plaintext-value';
    const liveErrors = validateStandaloneProduction(live, liveSecret);
    assert.deepEqual(liveErrors, ['Secret material must use encrypted Worker secrets, never config.vars.'], name);
    assert.ok(![...stageErrors, ...liveErrors].join('\n').includes('synthetic-plaintext-value'));
  }
  // Every optional AI setting is an address, a model name, a switch or a count: none is caught by the rule.
  const settings = {
    FUNTRACK_AI_OPENAI_BASE_URL: 'https://api.openai.com/v1', FUNTRACK_AI_OPENAI_IMAGE_MODEL: 'gpt-image-2.6-sunburst', FUNTRACK_AI_OPENAI_TEXT_MODEL: 'gpt-6-luna',
    FUNTRACK_AI_ARK_BASE_URL: 'https://ark.cn-beijing.volces.com/api/v3', FUNTRACK_AI_ARK_IMAGE_MODEL: 'doubao-seedream-5.5', FUNTRACK_AI_ARK_TEXT_MODEL: 'deepseek-v4.1-flash',
    FUNTRACK_AI_DEEPSEEK_BASE_URL: 'https://api.deepseek.com', FUNTRACK_AI_DEEPSEEK_TEXT_MODEL: 'deepseek-flash', FUNTRACK_AI_DESCRIBE_DAILY: '20', FUNTRACK_AI_CHECK_DAILY: '20',
    FUNTRACK_AI_DISABLED: 'portrait', FUNTRACK_AI_POLISH_DAILY: '10', FUNTRACK_AI_COVER_DAILY: '3', FUNTRACK_AI_PORTRAIT_DAILY: '3',
    FUNTRACK_AI_SITE_IMAGE_DAILY: '300', FUNTRACK_AI_SITE_TEXT_DAILY: '3000',
    FUNTRACK_AI_ENABLED_PROVIDERS: 'openai,deepseek',
  };
  const stage = staging(); Object.assign(stage.vars, settings);
  assert.deepEqual(validateStandaloneStaging(stage, testSecret), []);
  const live = production(); Object.assign(live.vars, settings);
  assert.deepEqual(validateStandaloneProduction(live, liveSecret), []);
  // The checked-in configs stay deployable without any AI key: the keys are optional, never "required".
  for (const file of ['wrangler.standalone.jsonc', 'wrangler.standalone.staging.jsonc', 'wrangler.standalone.production.jsonc']) {
    const config = readStandaloneConfig(`${standaloneRoot}/${file}`);
    assert.ok(![...(config.secrets?.required || []), ...Object.keys(config.vars || {})].some(name => /API_KEY/i.test(name)), file);
  }
  // Production allows OpenAI (pictures, and text until DeepSeek has its key) and DeepSeek (text). A provider listed
  // without its key is simply not used, so the list can ship before the key is set.
  assert.equal(readStandaloneConfig(`${standaloneRoot}/wrangler.standalone.production.jsonc`).vars.FUNTRACK_AI_ENABLED_PROVIDERS, 'openai,deepseek');
});

test('交给 Agent is enabled across deployments after real staging acceptance', () => {
  const flag = file => readStandaloneConfig(`${standaloneRoot}/${file}`).vars.FUNTRACK_AGENT_PUBLISH_ENABLED;
  assert.equal(flag('wrangler.standalone.jsonc'), '1');
  assert.equal(flag('wrangler.standalone.staging.jsonc'), '1');
  assert.equal(flag('wrangler.standalone.production.jsonc'), '1');
});

test('playing without an account is a switch each deployment sets itself, so that turning it off survives a release', () => {
  // A variable changed only in the Cloudflare dashboard is replaced by the next deploy; the file is what lasts.
  const flag = file => readStandaloneConfig(`${standaloneRoot}/${file}`).vars.FUNTRACK_GUEST_PLAY_ENABLED;
  assert.equal(flag('wrangler.standalone.jsonc'), '1');
  assert.equal(flag('wrangler.standalone.staging.jsonc'), '1');
  assert.equal(flag('wrangler.standalone.production.jsonc'), '1');
});

test('production rules remain strict and do not accept the staging mode', () => {
  assert.deepEqual(validateStandaloneProduction(production(), liveSecret), []);
  assert.ok(validateStandaloneProduction(staging(), testSecret).length);
  const config = production(); config.vars.CLERK_TEST_MODE = '1';
  assert.ok(validateStandaloneProduction(config, liveSecret).length);
  config.vars.CLERK_TEST_MODE = '0'; config.routes = [];
  assert.ok(validateStandaloneProduction(config, liveSecret).length);
});

test('checked-in staging config has usable public bindings but still requires private secret', () => {
  const config = readStandaloneConfig(`${standaloneRoot}/wrangler.standalone.staging.jsonc`);
  assert.deepEqual(validateStandaloneStaging(config, testSecret), []);
  assert.ok(validateStandaloneStaging(config, undefined).length);
});

test('CLI staging selection is explicit and defaults to production validation', () => {
  const env = { ...process.env, CLERK_SECRET_KEY: testSecret };
  const invoke = args => spawnSync(process.execPath, ['scripts/standalone.mjs', 'validate', '--config', 'wrangler.standalone.staging.jsonc', ...args], { cwd: standaloneRoot, env, encoding: 'utf8' });
  const stage = invoke(['--mode', 'staging']); assert.equal(stage.status, 0, stage.stderr);
  assert.equal(invoke([]).status, 1);
  const unknown = invoke(['--mode', 'preview']); assert.notEqual(unknown.status, 0);
  assert.ok(!`${stage.stdout}${stage.stderr}`.includes(testSecret));
});
