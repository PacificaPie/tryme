// File IO shared by the page fallback and the worker. Keep this module free of
// UI, locale and browser-storage imports so worker startup has a small graph.
import {packFolder, isIgnoredPath, splitFolderRoot} from './folder-pack.js';

export const FOLDER_LIMITS = Object.freeze({files: 3000, bytes: 64 * 1024 * 1024});
const packedName = base => (String(base).split('/').pop().replace(/\.html?$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80) || 'site') + '.html';
export const usableEntries = entries => entries.filter(item => item.path && !isIgnoredPath(item.path));
// A cloud-backed file read can remain pending. Cancellation must settle the
// caller even when the native read itself cannot be stopped.
function readFile(file, signal) {
  if (!signal) return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Cancelled', 'AbortError'));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, {once: true});
    Promise.resolve().then(() => file.arrayBuffer()).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
export function packFailure(code, error, stage, values = {}) {
  return {result: {ok: false, errors: [{code, ...values}], warnings: [], inlined: []}, diagnostic: {
    code, stage, errorName: String(error?.name || '').slice(0, 80),
    message: String(error?.message || '').slice(0, 500), stack: String(error?.stack || '').slice(0, 2000),
    ...values,
  }};
}
export function checkFolderLimits(usable, maxBytes) {
  if (usable.length > FOLDER_LIMITS.files) return {code: 'TOO_MANY_FILES', count: FOLDER_LIMITS.files};
  const total = usable.reduce((sum, item) => sum + (item.file.size <= maxBytes ? item.file.size : 0), 0);
  if (total > Math.min(100000000, Math.max(FOLDER_LIMITS.bytes, maxBytes))) return {code: 'FOLDER_TOO_LARGE', size: total, limit: maxBytes};
  return null;
}
export async function packFolderFiles(entries, {entry = '', maxBytes, signal, onStage = () => {}}) {
  const cancelled = () => { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  cancelled();
  const usable = usableEntries(entries), {name, paths} = splitFolderRoot(usable.map(item => item.path));
  const limit = checkFolderLimits(usable, maxBytes);
  if (limit) return {name, result: {ok: false, errors: [limit], warnings: [], inlined: []}};
  const contents = [], unreadable = new Map();
  onStage('read');
  for (const [index, item] of usable.entries()) {
    cancelled();
    // One unreadable file (a README still in cloud storage, a locked key file) must not stop the whole
    // folder: the packer reports it only if the work actually loads it.
    try { contents.push(item.file.size <= maxBytes ? new Uint8Array(await readFile(item.file, signal)) : {tooLarge: true, size: item.file.size}); }
    catch (error) { cancelled(); contents.push({unreadable: true}); unreadable.set(paths[index], error); }
  }
  cancelled();
  const readme = paths.findIndex(path => /^readme(?:\.(?:md|markdown|txt))?$/i.test(path)), notes = contents[readme] instanceof Uint8Array ? new TextDecoder().decode(contents[readme].subarray(0, 8192)).slice(0, 1500) : '';
  const context = notes.trim() ? {context: {readme: notes}} : {};
  // The diagnostic of a read failure names the first file the work needed and could not read.
  const readFailure = result => {
    const issue = result.errors?.find(item => item.code === 'READ_FAILED'), folder = result.entry?.includes('/') ? result.entry.slice(0, result.entry.lastIndexOf('/') + 1) : '';
    const error = issue && (unreadable.get(folder + issue.file) ?? unreadable.get(issue.file));
    return error ? {diagnostic: packFailure('READ_FAILED', error, 'read', {file: issue.file}).diagnostic} : {};
  };
  let stage = 'pack';
  try {
    onStage(stage);
    const result = packFolder(new Map(paths.map((path, index) => [path, contents[index]])), {entry, maxBytes});
    if (!result.ok) {
      // Offer every HTML filename, including dist/artifact.html, without
      // claiming it is built or silently changing the selected entry.
      const candidates = paths.filter(path => /\.html?$/i.test(path)).sort((a, b) => {
        const built = path => /^(dist|build|out)\//i.test(path) ? 0 : 1;
        return built(a) - built(b) || a.localeCompare(b);
      });
      if (!result.choices && candidates.length > 1) result.entryCandidates = candidates.slice(0, 50);
      return {name, result, ...readFailure(result), ...context};
    }
    stage = 'output'; onStage(stage);
    const file = new File([result.html], packedName(name || result.entry), {type: 'text/html'});
    if (!file.size || file.size > maxBytes) return {name, result: {ok: false, errors: [{code: 'TOO_LARGE', size: file.size, limit: maxBytes, detail: result.inlined.slice(0, 3).map(item => item.path).join(', ')}], warnings: [], inlined: []}, ...context};
    return {name, result, file, summary: {name: file.name, size: file.size, lastModified: file.lastModified, folder: name, entry: result.entry, files: result.inlined.length, warnings: result.warnings}, ...context};
  } catch (error) {
    cancelled();
    return {name, ...packFailure('PACK_FAILED', error, stage)};
  }
}
