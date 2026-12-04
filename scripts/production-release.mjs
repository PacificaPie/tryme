import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStandaloneConfig, standaloneRoot } from './standalone-config.mjs';

export const target = Object.freeze({
  account: '26ecbb83a9773e88121606953aeca69f',
  site: 'funtrack-production',
  builder: 'funtrack-builder-production',
  origin: 'https://trymecard.com',
  database: '106c5ea7-2c17-44ea-93f5-5383168365c0',
  bucket: 'funtrack-production',
});

// This CI path preserves existing remote secrets. It never supplies a fabricated
// Clerk key to the separate offline/operator validator or copies secrets to CI.
export function validateTarget(site, builder) {
  assert.equal(site.account_id, target.account, 'Unexpected production account');
  assert.equal(site.name, target.site, 'Unexpected website Worker');
  assert.equal(site.vars?.APP_ORIGIN, target.origin, 'Unexpected website origin');
  assert.equal(site.vars?.FUNTRACK_AI_DISABLED, 'all', 'Production AI must stay disabled until separately approved');
  assert.equal(site.workers_dev, false);
  assert.equal(site.preview_urls, false);
  assert.deepEqual(site.routes, [{ pattern: 'trymecard.com', custom_domain: true }]);
  assert.equal(site.d1_databases?.length, 1);
  assert.equal(site.d1_databases[0].binding, 'DB');
  assert.equal(site.d1_databases[0].database_id, target.database);
  assert.equal(site.r2_buckets?.length, 1);
  assert.equal(site.r2_buckets[0].binding, 'BUCKET');
  assert.equal(site.r2_buckets[0].bucket_name, target.bucket);
  assert.equal(site.services?.find(item => item.binding === 'FUNTRACK_CLOUD_BUILDER')?.service, target.builder);
  assert(!site.services?.some(item => item.binding === 'CONNECTORS'));
  assert(!site.vars.CLERK_TEST_MODE || site.vars.CLERK_TEST_MODE === '0');
  assert.match(site.vars.CLERK_PUBLISHABLE_KEY, /^pk_live_[A-Za-z0-9_+/=-]+$/);
  assert.equal(Buffer.from(site.vars.CLERK_PUBLISHABLE_KEY.slice(8), 'base64').toString(), 'clerk.trymecard.com$');
  assert(site.secrets?.required?.includes('CLERK_SECRET_KEY'));
  assert.equal(builder.account_id, target.account);
  assert.equal(builder.name, target.builder);
  assert.equal(builder.vars?.FUNTRACK_SITE_ORIGIN, target.origin);
  assert.equal(builder.vars?.FUNTRACK_BUILD_WORKER, target.builder);
  assert.equal(builder.services?.find(item => item.binding === 'FUNTRACK_SITE')?.service, target.site);
  assert.equal(builder.workers_dev, false);
  assert.equal(builder.preview_urls, false);
  assert.equal(builder.routes?.length ?? 0, 0);
  for (const config of [site, builder]) {
    assert(!Object.keys(config.vars ?? {}).some(key => /SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY/i.test(key)), 'Secrets must remain encrypted remote bindings');
  }
}

export function requireRemoteSecrets(settings, names) {
  const present = new Set(settings.bindings?.filter(item => item.type === 'secret_text').map(item => item.name));
  for (const name of names) assert(present.has(name), `Missing encrypted Worker secret: ${name}`);
}

export function pendingMigrations(localNames, appliedNames) {
  const local = new Set(localNames);
  for (const name of appliedNames) assert(local.has(name), `Applied migration is missing from this release: ${name}`);
  const applied = new Set(appliedNames);
  return localNames.filter(name => !applied.has(name));
}

function commitSha() {
  const sha = process.env.GITHUB_SHA;
  assert.match(sha ?? '', /^[a-f0-9]{40}$/, 'GITHUB_SHA must identify the tested commit');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sha, 'Checkout differs from tested commit');
  return sha;
}

async function summary(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function api(endpoint, body) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  assert(token, 'Set CLOUDFLARE_API_TOKEN in the GitHub production environment');
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${target.account}${endpoint}`, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  // API response bodies are deliberately not logged (bindings can contain vars).
  assert(response.ok && data.success, `Cloudflare ${endpoint} failed: HTTP ${response.status}, codes ${(data.errors ?? []).map(item => item.code).join(',')}`);
  return data.result;
}

export async function siteFetch(resource, fetchImpl = fetch) {
  const url = new URL(resource, target.origin);
  // Only the static release marker needs cache busting. API query parameters
  // are validated by the application and must not be extended by this probe.
  if (url.pathname === '/deployment.json') url.searchParams.set('release_check', String(Date.now()));
  return fetchImpl(url.href, {
    redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'Cache-Control': 'no-cache' },
  });
}

async function prepare() {
  const commit = commitSha();
  const site = readStandaloneConfig('wrangler.standalone.production.jsonc');
  const builder = readStandaloneConfig('cloud-builder/wrangler.production.jsonc');
  validateTarget(site, builder);
  const files = execFileSync('git', ['ls-files', '-z', 'cloud-builder', 'scripts/repo-builder.mjs', 'scripts/build-toolkit'], { encoding: 'utf8' }).split('\0').filter(Boolean).sort();
  const hash = createHash('sha256');
  for (const file of files) hash.update(file + '\0').update(await readFile(file)).update('\0');
  const manifest = { commit, builderHash: hash.digest('hex') };
  await writeFile('public/deployment.json', JSON.stringify(manifest) + '\n');
  console.log(`Prepared production release ${commit}`);
}

async function preflight() {
  const commit = commitSha();
  validateTarget(readStandaloneConfig('dist-standalone/server/wrangler.json'), readStandaloneConfig('cloud-builder/wrangler.production.jsonc'));
  const manifest = JSON.parse(await readFile('dist-standalone/client/deployment.json', 'utf8'));
  assert.equal(manifest.commit, commit);
  const [site, builder, deployments, builderDeployments, migrationRows] = await Promise.all([
    api(`/workers/scripts/${target.site}/settings`),
    api(`/workers/scripts/${target.builder}/settings`),
    api(`/workers/scripts/${target.site}/deployments`),
    api(`/workers/scripts/${target.builder}/deployments`),
    api(`/d1/database/${target.database}/query`, { sql: 'SELECT name FROM d1_migrations ORDER BY id', params: [] }),
  ]);
  requireRemoteSecrets(site, ['CLERK_SECRET_KEY', 'FUNTRACK_BUILD_RUNNER_TOKEN']);
  requireRemoteSecrets(builder, ['FUNTRACK_BUILD_RUNNER_TOKEN']);
  assert(migrationRows[0]?.success, 'Could not read the production migration ledger');
  const local = (await readdir('drizzle')).filter(name => name.endsWith('.sql')).sort();
  const pending = pendingMigrations(local, migrationRows[0].results.map(row => row.name));
  let previousManifest;
  const response = await siteFetch('/deployment.json');
  if (response.ok && response.headers.get('content-type')?.includes('json')) previousManifest = await response.json();
  else assert([200, 404].includes(response.status), `Unable to check previous release: HTTP ${response.status}`);
  const builderChanged = previousManifest?.builderHash !== manifest.builderHash;
  const record = {
    commit, previousSiteVersions: deployments.deployments[0]?.versions,
    previousBuilderVersions: builderDeployments.deployments[0]?.versions,
    pendingMigrations: pending, builderChanged,
  };
  assert(record.previousSiteVersions?.length && record.previousBuilderVersions?.length, 'Existing production deployments must be recorded before release');
  await mkdir('.preview', { recursive: true });
  await writeFile('.preview/production-release.json', JSON.stringify(record, null, 2));
  await summary('### Production release preflight\n```json\n' + JSON.stringify(record, null, 2) + '\n```');
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `builder_changed=${builderChanged}\nmigrations_pending=${pending.length > 0}\n`);
}

export async function verifyRelease(expectedCommit, fetchSite = siteFetch) {
  const release = await fetchSite('/deployment.json');
  assert.equal(release.status, 200, 'Release marker is unavailable');
  assert.equal((await release.json()).commit, expectedCommit, 'The website is serving a different commit');
  const home = await fetchSite('/site');
  assert.equal(home.status, 200, 'Homepage is unavailable');
  assert(home.headers.get('content-type')?.includes('text/html'), 'Homepage did not return HTML');
  const auth = await fetchSite('/api/auth/config');
  assert.equal(auth.status, 200, 'Login configuration is unavailable');
  const config = await auth.json();
  assert.equal(config.configured, true, 'Login is not configured');
  assert.equal(config.environment, 'production', 'Login is not using production');
  assert.equal((await fetchSite('/api/public/discover?limit=1')).status, 200, 'Public feed is unavailable');
  assert.equal((await fetchSite('/api/me')).status, 401, 'Anonymous account access must remain protected');
}

async function verify() {
  const commit = commitSha();
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      await verifyRelease(commit);
      await summary(`Published and verified [${commit}](https://github.com/PacificaPie/tryme/commit/${commit}) at ${target.origin}.\n\nVerified: release commit, homepage, production login configuration, public feed, anonymous account protection. Container cold-start and authenticated user journeys are not covered by this smoke check.`);
      return;
    } catch (error) {
      if (attempt === 12) throw error;
      console.log(`Waiting for production checks (${attempt}/12): ${error.message.split('\n')[0]}`);
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
  }
}

async function recordBookmark() {
  const info = JSON.parse(await readFile('.preview/production-d1-bookmark.json', 'utf8'));
  assert(typeof info.bookmark === 'string' && info.bookmark.length > 0, 'A recovery bookmark is required before migrations');
  await summary(`### D1 recovery bookmark\nDatabase: ${target.database}\n\nBookmark: \`${info.bookmark}\`\n\nDo not automatically restore the database after a failed deployment; restoring can discard subsequent user writes.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(standaloneRoot);
  const commands = { prepare, preflight, verify, 'record-bookmark': recordBookmark };
  const run = commands[process.argv[2]];
  assert(run, 'Usage: node scripts/production-release.mjs prepare|preflight|verify|record-bookmark');
  await run();
}
