import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatedContent, recentChanges, replaceBlock, settingsRows } from '../scripts/update-readme.mjs';

const start = '<!-- tryme:auto:start -->';
const end = '<!-- tryme:auto:end -->';

test('sync preserves handwritten sections and line endings, including on repeat runs', () => {
  for (const newline of ['\n', '\r\n']) {
    const before = ['# 中文', '', start, 'stale', end, '', 'Manual footer'].join(newline);
    const after = replaceBlock(before, 'one\ntwo');
    assert.equal(after, before.replace('stale', 'one' + newline + 'two'));
    assert.equal(replaceBlock(after, 'one\ntwo'), after);
  }
});

test('missing, duplicate or reversed markers never cause a rewrite', () => {
  for (const bad of ['', start, end, end + start, start + start + end, start + end + end]) {
    assert.throws(() => replaceBlock(bad, 'new'), /markers/);
  }
});

test('upload caps and feature switches reflect only allowlisted settings', () => {
  const vars = { FUNTRACK_LARGE_UPLOAD_ENABLED: '1', FUNTRACK_UPLOAD_MAX_BYTES: '50000000',
    FUNTRACK_AGENT_PUBLISH_ENABLED: '1', CLERK_SECRET_KEY: 'never-print-this' };
  const settings = extra => settingsRows({ ...vars, ...extra }, '>=23', '0099_example.sql').join('\n');
  const table = settings();
  assert.match(table, /最高 50 MB/);
  assert.match(table, /交给 Agent（开）/);
  assert.match(table, /联网作品（关）/);
  assert.match(table, />=23/);
  assert.match(table, /\(drizzle\/0099_example.sql\)/);
  assert.doesNotMatch(table, /never-print|CLERK/);
  assert.match(settings({ FUNTRACK_LARGE_UPLOAD_PAUSED: '1' }), /最高 16 MiB/);
  assert.match(settings({ FUNTRACK_UPLOAD_PAUSED: '1' }), /已暂停/);
  assert.throws(() => settings({ FUNTRACK_UPLOAD_MAX_BYTES: 'bad' }), /Invalid upload policy/);
});

test('README can be regenerated from the real configuration even in a shallow PR checkout', () => {
  // CI checks the template, not freshness. The new merge does not exist yet in a PR.
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const content = generatedContent(['| date | title | source |']);
  assert.match(content, /drizzle\/\d+_[\w-]+\.sql/);
  assert.match(replaceBlock(readme, content), /date \| title \| source/);
});

test('first-parent history handles merges, squash, direct and docs-only commits without rendering markup', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'tryme-readme-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com',
    '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8' });
  const commit = (message, file = 'public/app.js') => {
    writeFileSync(join(cwd, file), message);
    git('add', file);
    git('commit', '-q', '-m', message);
  };
  git('init', '-q', '-b', 'main');
  mkdirSync(join(cwd, 'public'));
  commit('direct');
  git('checkout', '-q', '-b', 'feature');
  commit('implementation');
  commit('follow-up');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'feature', '-m', 'Merge pull request #42 from example/feature',
    '-m', '标题 | [link](url) <img> @someone\nprivate body');
  commit('Squashed (#43)');
  commit('docs: sync README from main', 'README.md');

  const rows = recentChanges(cwd);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /Squashed \| \[#43\].*\/pull\/43\)/);
  assert.match(rows[1], /标题 .*\/pull\/42\)/);
  assert.equal(rows[1].split('|').length, 5);
  assert.doesNotMatch(rows[1], /<img>|\[link\]|@someone|private body/);
  assert.match(rows[2], /direct .*\/commit\/[a-f0-9]{40}\)/);
  assert.deepEqual(recentChanges(cwd), rows);
  for (let i = 0; i < 5; i++) commit('change ' + i);
  assert.equal(recentChanges(cwd).length, 7);
  assert.match(recentChanges(cwd)[0], /change 4/);
  git('clone', '-q', '--depth=1', 'file://' + cwd, 'shallow');
  assert.throws(() => recentChanges(join(cwd, 'shallow')), /full Git history/);
});
