// The AI check of a folder upload. When a folder cannot be packed, or packs but uses code the sandbox
// blocks, the publish page sends what the packer found to /api/ai/check (DeepSeek) and shows its short
// explanation under the findings. The findings themselves stay the source of truth; the AI only explains.
//
// What leaves the page: the findings in the words shown to the creator, file names and sizes, a few
// characters around code the packer already flagged, and the start of the README. Never the content of
// any other file, so a key file in the folder is named at most, never read out.
import { getLocale } from './i18n.js';
import { describeIssue } from './folder-pack.messages.js';
import { isIgnoredPath, splitFolderRoot } from './folder-pack.js';

// Findings that pack but stop the work in the sandbox: a creator cannot see these coming.
export const CHECK_WARNINGS = Object.freeze(['WASM', 'WORKER', 'SERVICE_WORKER', 'DYNAMIC_IMPORT', 'NETWORK_CODE', 'NETWORK_URL', 'EVAL', 'STORAGE']);
const MAX_ISSUES = 12, MAX_FILES = 150, CHECK_TIMEOUT_MS = 30000;
// The server reads at most 64 KB of JSON; long Chinese paths are three bytes a character.
export const CHECK_MAX_BYTES = 60000;
const cut = (value, max) => Array.from(String(value ?? '')).slice(0, max).join('');
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;

export function needsCheck(outcome) {
  const result = outcome?.result;
  if (!result || result.choices) return false;
  if (!outcome.file) return (result.errors || []).length > 0;
  return (result.warnings || []).some(issue => CHECK_WARNINGS.includes(issue.code));
}

// entries: the [{path, file}] that were packed, as pickedEntries or droppedEntries listed them.
export function checkFacts(outcome, entries = []) {
  const result = outcome?.result || {}, errors = result.errors || [], warnings = result.warnings || [];
  const blocked = warnings.filter(issue => CHECK_WARNINGS.includes(issue.code)), rest = warnings.filter(issue => !CHECK_WARNINGS.includes(issue.code));
  const issues = [...errors, ...blocked, ...rest].slice(0, MAX_ISSUES).map(issue => ({
    code: issue.code, file: cut(issue.file, 200), detail: cut(issue.detail, 200), ...(issue.count !== undefined ? { count: issue.count } : {}), message: cut(describeIssue(issue), 400),
  }));
  const usable = entries.filter(item => item?.path && !isIgnoredPath(item.path)), { paths } = splitFolderRoot(usable.map(item => item.path));
  let files = usable.slice(0, MAX_FILES).map((item, index) => ({ path: cut(paths[index], 200), size: Number(item.file?.size) || 0 }));
  // Without a worker the in-page retry keeps its own diagnostic under fallbackDiagnostic.
  const failed = [outcome?.diagnostic, outcome?.diagnostic?.fallbackDiagnostic].find(item => item?.code === 'READ_FAILED');
  const read = failed ? { errorName: failed.errorName || '', message: failed.message || '' } : {};
  const facts = {
    lang: getLocale() === 'en' ? 'en' : 'zh', outcome: outcome?.file ? 'warned' : 'failed',
    entry: cut(result.entry || outcome?.summary?.entry || '', 200), issues, files,
    excerpts: (result.excerpts || []).slice(0, 4), readme: cut(outcome?.context?.readme || '', 1500), read,
  };
  // The file list is the least telling part: shorten it until the whole fits.
  while (files.length && bytes(facts) > CHECK_MAX_BYTES) facts.files = files = files.slice(0, Math.floor(files.length * 0.8));
  return facts;
}

const chars = (value, max) => Array.from(String(value)).slice(0, max).join('').trim();
// Returns check(facts, signal) -> {summary, steps, liveSite} or null when the helper is off, out of turns
// or fails: the page then shows the findings alone, as before.
export function createFolderCheck({ api }) {
  return async function check(facts, given) {
    const signal = AbortSignal.any([given, AbortSignal.timeout(CHECK_TIMEOUT_MS)].filter(Boolean));
    try {
      const { capabilities } = await api('/api/ai/capabilities', { signal }) || {};
      if (capabilities?.check?.enabled !== true || !(capabilities.check.remaining > 0) || signal?.aborted) return null;
      const answer = await api('/api/ai/check', { method: 'POST', body: facts, signal });
      const summary = typeof answer?.summary === 'string' ? chars(answer.summary, 200) : '';
      if (!summary) return null;
      const steps = (Array.isArray(answer.steps) ? answer.steps : []).filter(step => typeof step === 'string').map(step => chars(step, 160)).filter(Boolean).slice(0, 3);
      return { summary, steps, liveSite: answer.liveSite === true };
    } catch { return null; }
  };
}
