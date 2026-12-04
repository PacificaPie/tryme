// The DOM shell of the folder upload. It collects the picked or dropped files,
// reads them, runs the pure packer in folder-pack.js and shows what happened.
// A packed folder is handed over as an ordinary HTML File, so drafts, covers,
// videos, publishing and versions use the single-HTML pipeline unchanged.
import { t, registerMessages } from './i18n.js';
import { HTML_MAX_BYTES, uploadMaxBytes, sizeMiB } from './import-status.js';
import { packFolder, isIgnoredPath, normalizeFolderPath, splitFolderRoot } from './folder-pack.js';
import { describeIssue } from './folder-pack.messages.js';

registerMessages({
  '固定路径的 fetch("levels.json") 可在文件夹打包时内嵌 JSON、TXT、CSV、TSV（不带额外选项）；运行时不联网。远程 API、AI 服务和联机游戏请使用自托管网站及「网站链接」。': 'Folder packing embeds JSON, TXT, CSV and TSV loaded by fixed-path fetch("levels.json") without extra options; no runtime network request is made. For remote APIs, AI services or online games, use a self-hosted website and publish its link.',
  '作品文件夹': 'Work folder',
  '选择已经构建好的网站文件夹（里面要有 index.html），也可以把文件夹拖到这里。浏览器会把它打包成一个 HTML 再上传，打包后最大 {limit} MiB。': 'Choose a built website folder with an index.html inside, or drop the folder here. Your browser packs it into one HTML file before uploading; the packed file can be up to {limit} MiB.',
  '这台设备的浏览器不能选择整个文件夹。可以一次选中文件夹里的所有文件，或在电脑上操作。': 'This browser cannot choose a whole folder. Select all the files inside it at once, or use a computer.',
  '正在读取并打包…': 'Reading and packing…',
  '已打包为 {name}': 'Packed as {name}',
  '入口 {entry} · 内嵌 {files} 个文件 · 打包后 {size} MiB（上限 {limit} MiB）': 'Entry {entry} · {files} file(s) embedded · {size} MiB packed (limit {limit} MiB)',
  '这是之前打包好的结果，浏览器不会保留原文件夹。改动过文件的话，请重新选择文件夹。': 'This is the result packed earlier; the browser does not keep the original folder. If the files have changed, choose the folder again.',
  '需要留意 {count} 项': '{count} thing(s) to check',
  '这个文件夹还不能上传': 'This folder cannot be uploaded yet',
  '另外还需要留意：': 'Also worth checking:',
  '修好后重新选择文件夹，或复制下面的提示词整理项目。GitHub 导入使用相同的沙箱限制。': 'Fix these and choose the folder again, or use the prompt below to prepare the project. GitHub import uses the same sandbox restrictions.',
  '入口页面': 'Entry page', '打包这个页面': 'Pack this page',
  '当前文件：{name}（{size} MiB）。选择文件夹并打包后会替换它。': 'Current file: {name} ({size} MiB). Choosing and packing a folder replaces it.',
});

// A built site is small. These bounds only stop a mistaken pick, such as a
// whole project or home directory, before its bytes are read into memory.
export const FOLDER_LIMITS = Object.freeze({ files: 3000, bytes: 4 * HTML_MAX_BYTES });
const fresh = new WeakSet();
// The last attempt that could not be packed, kept while the same file stays
// selected so that a language switch does not lose the explanation.
let failure = null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hint = () => t('选择已经构建好的网站文件夹（里面要有 index.html），也可以把文件夹拖到这里。浏览器会把它打包成一个 HTML 再上传，打包后最大 {limit} MiB。', { limit: sizeMiB(uploadMaxBytes()) });
const packedName = base => (String(base).split('/').pop().replace(/\.html?$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80) || 'site') + '.html';

export function folderFieldMarkup() {
  return `<div class="field" id="folder-field"><label for="folder-input">${t('作品文件夹')}</label><input id="folder-input" type="file" webkitdirectory multiple><small data-folder-hint>${esc(hint())}</small><small>${esc(t('固定路径的 fetch("levels.json") 可在文件夹打包时内嵌 JSON、TXT、CSV、TSV（不带额外选项）；运行时不联网。远程 API、AI 服务和联机游戏请使用自托管网站及「网站链接」。'))}</small><p class="folder-unsupported tiny muted" hidden>${t('这台设备的浏览器不能选择整个文件夹。可以一次选中文件夹里的所有文件，或在电脑上操作。')}</p><div id="folder-result" class="folder-result" aria-live="polite"></div></div>`;
}

// The saved description of a packed folder, only while it still describes the
// selected file. Any other file (a local HTML, a GitHub import) makes it stale.
export function folderSummary(file, pack) {
  return file && pack && pack.name === file.name && pack.size === file.size && pack.lastModified === file.lastModified ? pack : null;
}

export function pickedEntries(files) {
  return Array.from(files || [], file => ({ path: normalizeFolderPath(file.webkitRelativePath || file.name), file }));
}
// Dropped folders arrive as entries that have to be walked. Ignored
// directories such as node_modules are skipped before they are listed.
export async function droppedEntries(dataTransfer, limit = FOLDER_LIMITS.files) {
  const roots = Array.from(dataTransfer?.items || [], item => item.kind === 'file' ? item.webkitGetAsEntry?.() : null).filter(Boolean);
  if (!roots.length) return pickedEntries(dataTransfer?.files);
  const found = [];
  const children = entry => new Promise((resolve, reject) => {
    const reader = entry.createReader(), all = [];
    const next = () => reader.readEntries(batch => { if (!batch.length) resolve(all); else { all.push(...batch); next(); } }, reject);
    next();
  });
  async function walk(entry, path) {
    if (found.length > limit || isIgnoredPath(entry.name)) return;
    if (entry.isFile) found.push({ path, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) });
    else if (entry.isDirectory) for (const child of await children(entry)) await walk(child, path + '/' + child.name);
  }
  for (const root of roots) await walk(root, root.name);
  return found;
}

// Reads the usable files and packs them. Resolves to {result, name} and, when
// packing succeeded within the upload limit, {file, summary} as well.
export async function packEntries(entries, { entry = '', maxBytes = uploadMaxBytes(), signal, background = true } = {}) {
  if (background && typeof Worker !== 'undefined') return packInWorker(entries, {entry, maxBytes, signal});
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const usable = entries.filter(item => item.path && !isIgnoredPath(item.path));
  const { name, paths } = splitFolderRoot(usable.map(item => item.path));
  const failed = (code, values = {}) => ({ name, result: { ok: false, errors: [{ code, ...values }], warnings: [], inlined: [] } });
  if (usable.length > FOLDER_LIMITS.files) return failed('TOO_MANY_FILES', { count: FOLDER_LIMITS.files });
  // A single file above the upload limit can never be embedded, so it is not read.
  const readable = item => item.file.size <= maxBytes, total = usable.reduce((sum, item) => sum + (readable(item) ? item.file.size : 0), 0);
  if (total > Math.min(100000000, Math.max(FOLDER_LIMITS.bytes, maxBytes))) return failed('FOLDER_TOO_LARGE', { size: total, limit: maxBytes });
  let contents;
  try { contents = []; for (const item of usable) { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); contents.push(readable(item) ? new Uint8Array(await item.file.arrayBuffer()) : { tooLarge: true, size: item.file.size }); } }
  catch { return failed('READ_FAILED'); }
  const result = packFolder(new Map(paths.map((path, index) => [path, contents[index]])), { entry, maxBytes });
  if (!result.ok) return { name, result };
  const file = new File([result.html], packedName(name || result.entry), { type: 'text/html' });
  // The same check the single-HTML field applies before a file is accepted.
  if (!file.size || file.size > maxBytes) return failed('TOO_LARGE', { size: file.size, limit: maxBytes, detail: result.inlined.slice(0, 3).map(item => item.path).join(', ') });
  return { name, result, file, summary: { name: file.name, size: file.size, lastModified: file.lastModified, folder: name, entry: result.entry, files: result.inlined.length, warnings: result.warnings } };
}

function packInWorker(entries, {entry, maxBytes, signal}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const worker = new Worker(new URL('./folder-pack.worker.js', import.meta.url), {type: 'module'});
    const done = (error, value) => { clearTimeout(timeout); signal?.removeEventListener('abort', abort); worker.terminate(); error ? reject(error) : resolve(value); };
    const abort = () => done(new DOMException('Cancelled', 'AbortError'));
    const timeout = setTimeout(() => done(new Error('Packing timed out')), 120000);
    signal?.addEventListener('abort', abort, {once: true});
    worker.onmessage = event => done(null, event.data);
    worker.onerror = () => done(new Error('Packing failed'));
    try { worker.postMessage({entries, entry, maxBytes}); } catch (error) { done(error); }
  });
}

const issues = list => `<ul>${list.map(issue => `<li>${esc(describeIssue(issue))}</li>`).join('')}</ul>`;
function summaryMarkup(pack, restored) {
  const warnings = Array.isArray(pack.warnings) ? pack.warnings : [];
  return `<div class="folder-panel"><p class="folder-panel-title">${esc(t('已打包为 {name}', { name: pack.name }))}</p><p class="folder-panel-facts">${esc(t('入口 {entry} · 内嵌 {files} 个文件 · 打包后 {size} MiB（上限 {limit} MiB）', { entry: pack.entry, files: pack.files, size: sizeMiB(pack.size), limit: sizeMiB(uploadMaxBytes()) }))}</p>${restored ? `<p class="folder-panel-note">${t('这是之前打包好的结果，浏览器不会保留原文件夹。改动过文件的话，请重新选择文件夹。')}</p>` : ''}${warnings.length ? `<div class="folder-warnings"><p>${esc(t('需要留意 {count} 项', { count: warnings.length }))}</p>${issues(warnings)}</div>` : ''}<div class="folder-panel-actions"><button type="button" class="button quiet small" data-folder-remove>${t('移除')}</button></div></div>`;
}
function failureMarkup(result) {
  const errors = result.errors || [], warnings = result.warnings || [];
  return `<div class="folder-panel is-error" role="alert"><p class="folder-panel-title">${t('这个文件夹还不能上传')}</p>${issues(errors)}${warnings.length ? `<div class="folder-warnings"><p>${t('另外还需要留意：')}</p>${issues(warnings)}</div>` : ''}<p class="folder-panel-note">${t('修好后重新选择文件夹，或复制下面的提示词整理项目。GitHub 导入使用相同的沙箱限制。')}</p></div>`;
}

// getState() -> {file, pack, busy}. onPacked(file, summary) stores the packed
// file as the selected game file; onRemove() clears the selected file.
export function mountFolderUpload(root, { getState, onPacked, onRemove }) {
  const input = root.querySelector('#folder-input'), output = root.querySelector('#folder-result');
  let status = 'idle', pending = [], choices = [], run = 0, shown = null, disposed = false, controller = null;
  if (!('webkitdirectory' in input)) root.querySelector('.folder-unsupported').hidden = false;
  function refresh() {
    if (disposed) return;
    const helper = root.querySelector('[data-folder-hint]'); if (helper) helper.textContent = hint();
    const state = getState(), file = state.file || null, summary = folderSummary(file, state.pack);
    if (failure && failure.file !== file) failure = null;
    input.disabled = Boolean(state.busy) || status === 'packing';
    let html = '';
    if (status === 'packing') html += `<p class="folder-status" role="status">${t('正在读取并打包…')}</p>`;
    if (status === 'choice') html += `<div class="folder-panel"><p class="folder-panel-title">${esc(describeIssue({ code: 'ENTRY_CHOICE' }))}</p><div class="folder-choice"><select id="folder-entry" aria-label="${t('入口页面')}">${choices.map(path => `<option value="${esc(path)}">${esc(path)}</option>`).join('')}</select><button type="button" class="button small" data-folder-pack>${t('打包这个页面')}</button></div></div>`;
    if (failure) html += failureMarkup(failure.result);
    if (summary) html += summaryMarkup(summary, !fresh.has(file));
    else if (file) html += `<p class="folder-current">${esc(t('当前文件：{name}（{size} MiB）。选择文件夹并打包后会替换它。', { name: file.name, size: sizeMiB(file.size) }))}</p>`;
    // Rewriting only on change keeps the entry choice and focus while typing elsewhere.
    if (html !== shown) { output.innerHTML = html; shown = html; }
  }
  async function pack(entries, entry = '') {
    const current = ++run; controller?.abort(); controller = new AbortController();
    pending = entries; status = 'packing'; failure = null; refresh();
    // Let the status paint before the synchronous packing starts.
    await new Promise(resolve => setTimeout(resolve, 30));
    let outcome;
    try { outcome = await packEntries(entries, { entry, signal: controller.signal }); }
    catch { outcome = { result: { ok: false, errors: [{ code: 'READ_FAILED' }], warnings: [] } }; }
    if (disposed || current !== run) return;
    status = 'idle';
    if (outcome.file) { fresh.add(outcome.file); pending = []; await onPacked(outcome.file, outcome.summary); }
    else if (outcome.result.choices) { status = 'choice'; choices = outcome.result.choices; }
    else failure = { result: outcome.result, file: getState().file || null };
    refresh();
  }
  const busy = () => Boolean(getState().busy) || status === 'packing';
  const change = () => { const entries = pickedEntries(input.files); input.value = ''; if (entries.length && !busy()) void pack(entries); };
  const click = event => {
    if (event.target.closest('[data-folder-remove]')) { failure = null; onRemove(); input.focus(); }
    else if (event.target.closest('[data-folder-pack]') && !busy()) void pack(pending, root.querySelector('#folder-entry').value);
  };
  const over = event => { if (![...(event.dataTransfer?.types || [])].includes('Files')) return; event.preventDefault(); root.classList.add('is-dragging'); };
  const leave = event => { if (!root.contains(event.relatedTarget)) root.classList.remove('is-dragging'); };
  const drop = async event => {
    if (![...(event.dataTransfer?.types || [])].includes('Files')) return;
    event.preventDefault(); root.classList.remove('is-dragging');
    if (busy()) return;
    let entries = [];
    try { entries = await droppedEntries(event.dataTransfer); } catch { failure = { result: { errors: [{ code: 'READ_FAILED' }], warnings: [] }, file: getState().file || null }; refresh(); return; }
    if (entries.length && !disposed) void pack(entries);
  };
  input.addEventListener('change', change); output.addEventListener('click', click);
  root.addEventListener('dragenter', over); root.addEventListener('dragover', over); root.addEventListener('dragleave', leave); root.addEventListener('drop', drop);
  refresh();
  return { refresh, dispose() {
    disposed = true; run++; controller?.abort();
    input.removeEventListener('change', change); output.removeEventListener('click', click);
    root.removeEventListener('dragenter', over); root.removeEventListener('dragover', over); root.removeEventListener('dragleave', leave); root.removeEventListener('drop', drop);
  } };
}
