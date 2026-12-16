import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COVER_MAX_BYTES, HTML_MAX_BYTES } from '../lib/funtrack/limits.mjs';
import { uploadGuardCapabilities, uploadGuardPolicy } from '../lib/funtrack/upload-guardrails-policy.mjs';
import { readStandaloneConfig, standaloneRoot } from './standalone-config.mjs';

const start = '<!-- tryme:auto:start -->';
const end = '<!-- tryme:auto:end -->';
const repo = 'https://github.com/PacificaPie/tryme';

function plainTitle(title) {
  const text = title.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(text);
  const short = chars.length > 110 ? chars.slice(0, 109).join('') + '…' : text;
  // Treat titles as text, including Markdown table separators, links and HTML comments.
  return short.replace(/[&<>|\\`*_[\]~@]/g, char => `&#${char.charCodeAt(0)};`);
}

function changeRow(sha, date, subject, body) {
  const merge = subject.match(/^Merge pull request #(\d+) from /);
  const squash = subject.match(/ \(#(\d+)\)$/);
  const number = merge?.[1] ?? squash?.[1];
  const source = number ? `[#${number}](${repo}/pull/${number})` : `[${sha.slice(0, 7)}](${repo}/commit/${sha})`;
  // GitHub puts the PR title on the first body line of a normal merge.
  const title = merge ? body.trim().split('\n')[0] : subject.replace(/ \(#\d+\)$/, '').replace(/^Merge branch '[^']+':\s*/, '');
  return `| ${date} | ${plainTitle(title) || '查看改动'} | ${source} |`;
}

export function recentChanges(cwd = standaloneRoot) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trimEnd();
  if (git('rev-parse', '--is-shallow-repository') !== 'false') {
    throw new Error('README needs full Git history. Run git fetch --unshallow first.');
  }
  // First parents keep a merged feature together. README-only commits never displace it.
  const log = git('log', '--first-parent', '-7', '-z', '--format=%H%x00%cs%x00%s%x00%b', 'HEAD',
    '--', 'app', 'public', 'lib', 'worker', 'db', 'drizzle', 'cloud-builder');
  if (!log) throw new Error('No product history found. Refusing to clear the README.');
  const fields = log.split('\0');
  const rows = [];
  for (let i = 0; i < fields.length - 1; i += 4) rows.push(changeRow(...fields.slice(i, i + 4)));
  return rows;
}

function size(bytes) {
  if (bytes % 1_048_576 === 0) return `${bytes / 1_048_576} MiB`;
  if (bytes % 1_000_000 === 0) return `${bytes / 1_000_000} MB`;
  return `${bytes.toLocaleString('en-US')} 字节`;
}

export function settingsRows(vars, node, migration) {
  const policy = uploadGuardPolicy(vars);
  if (!policy.valid) throw new Error('Invalid upload policy in production config.');
  const uploads = uploadGuardCapabilities(policy, { largeRouteReady: vars.FUNTRACK_LARGE_UPLOAD_ENABLED === '1' });
  const flag = key => vars[key] === '1' ? '开' : '关';
  return [
    `| HTML 上传 | ${uploads.accepting ? '最高 ' + size(uploads.maxBytes) : '已暂停'}，GitHub 单文件直链上限 ${size(HTML_MAX_BYTES)} |`,
    `| 作品封面 | 最高 ${size(COVER_MAX_BYTES)} |`,
    `| 发布辅助 | 交给 Agent（${flag('FUNTRACK_AGENT_PUBLISH_ENABLED')}） · 自动封面（${flag('FUNTRACK_AUTO_COVER_ENABLED')}） |`,
    `| 预览与运行 | 视频预览（${flag('FUNTRACK_VIDEO_PREVIEW_ENABLED')}） · 联网作品（${flag('FUNTRACK_GAME_RUNTIME_ENABLED')}） |`,
    `| 开发环境 | [Node.js](package.json) \`${node}\` |`,
    `| 最新 D1 迁移文件 | [${migration}](drizzle/${migration}) |`,
  ];
}

export function generatedContent(changes) {
  const { engines } = JSON.parse(readFileSync(resolve(standaloneRoot, 'package.json'), 'utf8'));
  const { vars } = readStandaloneConfig(resolve(standaloneRoot, 'wrangler.standalone.production.jsonc'));
  const migration = readdirSync(resolve(standaloneRoot, 'drizzle')).filter(name => /^\d+_[\w-]+\.sql$/.test(name)).sort().at(-1);
  if (!migration || !engines?.node || !vars) throw new Error('Missing README configuration source.');
  return [
    '## 近期产品改动', '',
    '| 日期 | 改动 | 来源 |',
    '| --- | --- | --- |',
    ...changes, '',
    '## 仓库配置', '',
    '| 项目 | 配置值 |',
    '| --- | --- |',
    ...settingsRows(vars, engines.node, migration), '',
    '上传上限和开关来自[生产配置](wrangler.standalone.production.jsonc)和[上传策略](lib/funtrack/upload-guardrails-policy.mjs)。大文件通道就绪后才能使用完整额度，实际可用大小以发布页为准。',
  ].join('\n');
}

export function replaceBlock(readme, content) {
  const from = readme.indexOf(start);
  const to = readme.indexOf(end);
  if (from < 0 || to < from || from !== readme.lastIndexOf(start) || to !== readme.lastIndexOf(end)) {
    throw new Error('Expected one ordered pair of tryme:auto markers in README.md.');
  }
  const newline = readme.includes('\r\n') ? '\r\n' : '\n';
  return readme.slice(0, from + start.length) + newline + content.replaceAll('\n', newline) + newline + readme.slice(to);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--check')) throw new Error('Usage: node scripts/update-readme.mjs [--check]');
  const path = resolve(standaloneRoot, 'README.md');
  const current = readFileSync(path, 'utf8');
  const next = replaceBlock(current, generatedContent(recentChanges()));
  if (current === next) console.log('README.md is up to date.');
  else if (args[0] === '--check') {
    console.error('README.md is out of date. Run npm run readme:update.');
    process.exitCode = 1;
  } else {
    writeFileSync(path, next);
    console.log('Updated the generated section of README.md.');
  }
}
