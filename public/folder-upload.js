// The DOM shell of the folder upload. It collects the picked or dropped files,
// reads them, runs the pure packer in folder-pack.js and shows what happened.
// A packed folder is handed over as an ordinary HTML File, so drafts, covers,
// videos, publishing and versions use the single-HTML pipeline unchanged.
import { t, registerMessages } from './i18n.js';
import { uploadMaxBytes, sizeMiB } from './import-status.js';
import { isIgnoredPath, normalizeFolderPath } from './folder-pack.js';
import { packFolderFiles, packFailure, FOLDER_LIMITS } from './folder-pack.files.js';
import { packWithWorker } from './folder-pack.client.js';
export { FOLDER_LIMITS };
import { describeIssue } from './folder-pack.messages.js';
import { needsCheck, checkFacts } from './folder-ai-check.js';

registerMessages({
  '固定路径的 fetch("levels.json") 可在文件夹打包时内嵌 JSON、TXT、CSV、TSV（不带额外选项）；运行时不联网。远程 API、AI 服务和联机游戏请使用自托管网站及「网站链接」。': 'Folder packing embeds JSON, TXT, CSV and TSV loaded by fixed-path fetch("levels.json") without extra options; no runtime network request is made. For remote APIs, AI services or online games, use a self-hosted website and publish its link.',
  '作品文件夹': 'Work folder',
  '选择已经构建好的网站文件夹，也可以拖到这里，再选择 HTML 入口。浏览器会把它打包成一个 HTML 再上传，打包后最大 {limit} MiB。': 'Choose a built website folder, or drop it here, then choose its HTML entry. Your browser packs it into one HTML file before uploading; the packed file can be up to {limit} MiB.',
  '这台设备的浏览器不能选择整个文件夹。可以一次选中文件夹里的所有文件，或在电脑上操作。': 'This browser cannot choose a whole folder. Select all the files inside it at once, or use a computer.',
  '正在读取并打包…': 'Reading and packing…',
  '已打包为 {name}': 'Packed as {name}',
  '入口 {entry} · 内嵌 {files} 个文件 · 打包后 {size} MiB（上限 {limit} MiB）': 'Entry {entry} · {files} file(s) embedded · {size} MiB packed (limit {limit} MiB)',
  '这是之前打包好的结果，浏览器不会保留原文件夹。改动过文件的话，请重新选择文件夹。': 'This is the result packed earlier; the browser does not keep the original folder. If the files have changed, choose the folder again.',
  '需要留意 {count} 项': '{count} thing(s) to check',
  '这个文件夹还不能上传': 'This folder cannot be uploaded yet',
  '另外还需要留意：': 'Also worth checking:',
  '修好后重新选择文件夹，或复制下面的提示词整理项目。GitHub 导入使用相同的沙箱限制。': 'Fix these and choose the folder again, or use the prompt below to prepare the project. GitHub import uses the same sandbox restrictions.',
  '诊断信息（可复制给开发者）': 'Diagnostics (copy for the developer)',
  '本次检查入口：{entry}。还发现了其他页面，可以改选后重新打包；页面是否为构建产物需要确认。': 'Checked entry: {entry}. Other pages were found. You can choose one and pack again; confirm which page is the build output.',
  '本次文件夹处理未完成': 'Folder processing did not complete',
  '入口页面': 'Entry page', '打包这个页面': 'Pack this page',
  '当前文件：{name}（{size} MiB）。选择文件夹并打包后会替换它。': 'Current file: {name} ({size} MiB). Choosing and packing a folder replaces it.',
  'AI 分析': 'AI analysis', '仅供参考': 'for reference only',
  'AI 正在看是什么问题…': 'AI is looking into what went wrong…',
  '这类作品要联网才能玩：请部署到自己的网站，再选「已有网站」发布。': 'This kind of work needs the internet to play: deploy it to your own website, then publish it as a "Live website".',
});

const fresh = new WeakSet();
// The last attempt that could not be packed, kept while the same file stays
// selected so that a language switch does not lose the explanation.
let failure = null;
// The AI's explanation of the last failure or risky pack: {key, controller, answer}. key is the failure
// object or the packed File it explains, and the note goes as soon as that is no longer on screen.
// Like failure it outlives a remount, so a language switch neither loses nor repeats the question.
let note = null;
// The field on screen now: the publish page mounts one at a time, so a late answer redraws only that one.
let active = null;
function dropNote() { note?.controller.abort(); note = null; }
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hint = () => t('选择已经构建好的网站文件夹，也可以拖到这里，再选择 HTML 入口。浏览器会把它打包成一个 HTML 再上传，打包后最大 {limit} MiB。', { limit: sizeMiB(uploadMaxBytes()) });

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
  return background ? packWithWorker(entries, {entry, maxBytes, signal}) : packFolderFiles(entries, {entry, maxBytes, signal});
}

const issues = list => `<ul>${list.map(issue => `<li>${esc(describeIssue(issue))}</li>`).join('')}</ul>`;
function summaryMarkup(pack, restored) {
  const warnings = Array.isArray(pack.warnings) ? pack.warnings : [];
  return `<div class="folder-panel"><p class="folder-panel-title">${esc(t('已打包为 {name}', { name: pack.name }))}</p><p class="folder-panel-facts">${esc(t('入口 {entry} · 内嵌 {files} 个文件 · 打包后 {size} MiB（上限 {limit} MiB）', { entry: pack.entry, files: pack.files, size: sizeMiB(pack.size), limit: sizeMiB(uploadMaxBytes()) }))}</p>${restored ? `<p class="folder-panel-note">${t('这是之前打包好的结果，浏览器不会保留原文件夹。改动过文件的话，请重新选择文件夹。')}</p>` : ''}${warnings.length ? `<div class="folder-warnings"><p>${esc(t('需要留意 {count} 项', { count: warnings.length }))}</p>${issues(warnings)}</div>` : ''}<div class="folder-panel-actions"><button type="button" class="button quiet small" data-folder-remove>${t('移除')}</button></div></div>`;
}
function noteMarkup({ answer }) {
  if (!answer) return `<div class="folder-panel folder-ai" role="status"><p class="folder-ai-wait">${t('AI 正在看是什么问题…')}</p></div>`;
  return `<div class="folder-panel folder-ai" role="status"><p class="folder-ai-title">${t('AI 分析')}<span class="folder-ai-note">${t('仅供参考')}</span></p><p>${esc(answer.summary)}</p>${answer.steps.length ? `<ol>${answer.steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol>` : ''}${answer.liveSite ? `<p class="folder-ai-live">${t('这类作品要联网才能玩：请部署到自己的网站，再选「已有网站」发布。')}</p>` : ''}</div>`;
}
function failureMarkup(result, diagnostic) {
  const errors = result.errors || [], warnings = result.warnings || [];
  const processingError = errors.some(({code}) => /^(WORKER_|READ_FAILED$|FOLDER_LIST_FAILED$|PACK_FAILED$|PACK_TIMEOUT$)/.test(code));
  return `<div class="folder-panel is-error" role="alert"><p class="folder-panel-title">${t(processingError ? '本次文件夹处理未完成' : '这个文件夹还不能上传')}</p>${issues(errors)}${warnings.length ? `<div class="folder-warnings"><p>${t('另外还需要留意：')}</p>${issues(warnings)}</div>` : ''}${diagnostic ? `<details><summary>${t('诊断信息（可复制给开发者）')}</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(JSON.stringify(diagnostic, null, 2))}</pre></details>` : ''}${processingError ? '' : `<p class="folder-panel-note">${t('修好后重新选择文件夹，或复制下面的提示词整理项目。GitHub 导入使用相同的沙箱限制。')}</p>`}</div>`;
}

// getState() -> {file, pack, busy}. onPacked(file, summary) stores the packed
// file as the selected game file; onRemove() clears the selected file.
// check(facts, signal), optional, asks the AI why a folder failed or will not run (folder-ai-check.js).
export function mountFolderUpload(root, { getState, onPacked, onRemove, check }) {
  const input = root.querySelector('#folder-input'), output = root.querySelector('#folder-result');
  let status = 'idle', pending = [], choices = [], run = 0, shown = null, disposed = false, controller = null;
  if (!('webkitdirectory' in input)) root.querySelector('.folder-unsupported').hidden = false;
  function refresh() {
    if (disposed) return;
    const helper = root.querySelector('[data-folder-hint]'); if (helper) helper.textContent = hint();
    const state = getState(), file = state.file || null, summary = folderSummary(file, state.pack);
    if (failure && failure.file !== file) failure = null;
    if (note && note.key !== failure && note.key !== file) dropNote();
    input.disabled = Boolean(state.busy) || status === 'packing';
    let html = '';
    if (status === 'packing') html += `<p class="folder-status" role="status">${t('正在读取并打包…')}</p>`;
    if (failure) html += failureMarkup(failure.result, failure.diagnostic);
    if (failure && note?.key === failure) html += noteMarkup(note);
    if (status === 'choice' || (status !== 'packing' && failure && choices.length)) html += `<div class="folder-panel"><p class="folder-panel-title">${esc(failure ? t('本次检查入口：{entry}。还发现了其他页面，可以改选后重新打包；页面是否为构建产物需要确认。', {entry: failure.result.entry || 'index.html'}) : describeIssue({ code: 'ENTRY_CHOICE' }))}</p><div class="folder-choice"><select id="folder-entry" aria-label="${t('入口页面')}">${choices.map(path => `<option value="${esc(path)}">${esc(path)}</option>`).join('')}</select><button type="button" class="button small" data-folder-pack>${t('打包这个页面')}</button></div></div>`;
    if (summary) html += summaryMarkup(summary, !fresh.has(file)) + (note?.key === file ? noteMarkup(note) : '');
    else if (file) html += `<p class="folder-current">${esc(t('当前文件：{name}（{size} MiB）。选择文件夹并打包后会替换它。', { name: file.name, size: sizeMiB(file.size) }))}</p>`;
    // Rewriting only on change keeps the entry choice and focus while typing elsewhere.
    if (html !== shown) { output.innerHTML = html; shown = html; }
  }
  async function pack(entries, entry = '') {
    const current = ++run; controller?.abort(); controller = new AbortController();
    const signal = controller.signal;
    pending = entries; choices = []; status = 'packing'; failure = null; dropNote(); refresh();
    // Let the status paint before the synchronous packing starts.
    await new Promise(resolve => setTimeout(resolve, 30));
    let outcome;
    try { outcome = await packEntries(entries, { entry, signal }); }
    catch (error) {
      if (error?.name === 'AbortError') return;
      outcome = packFailure('PACK_FAILED', error, 'page');
    }
    if (disposed || current !== run) return;
    status = 'idle';
    if (outcome.diagnostic) {
      outcome.diagnostic = {...outcome.diagnostic, time: new Date().toISOString(), browser: globalThis.navigator?.userAgent || ''};
      console.warn('[folder-upload]', outcome.diagnostic);
    }
    if (outcome.file) { fresh.add(outcome.file); pending = []; await onPacked(outcome.file, outcome.summary); if (disposed || current !== run) return; ask(outcome.file, outcome, entries); }
    else if (outcome.result.choices) { status = 'choice'; choices = outcome.result.choices; }
    else { choices = outcome.result.entryCandidates || []; failure = { result: outcome.result, diagnostic: outcome.diagnostic, file: getState().file || null }; ask(failure, outcome, entries); }
    refresh();
  }
  // Ask once per outcome; the answer lands only if the same failure or file is still the one shown.
  function ask(key, outcome, entries) {
    if (typeof check !== 'function' || !needsCheck(outcome)) return;
    const mine = { key, controller: new AbortController(), answer: null };
    dropNote(); note = mine;
    Promise.resolve().then(() => check(checkFacts(outcome, entries), mine.controller.signal)).catch(() => null).then(answer => {
      if (note !== mine) return;
      if (answer?.summary) mine.answer = answer; else note = null;
      active?.();
    });
  }
  const busy = () => Boolean(getState().busy) || status === 'packing';
  const change = () => { const entries = pickedEntries(input.files); input.value = ''; if (entries.length && !busy()) void pack(entries); };
  const click = event => {
    if (event.target.closest('[data-folder-remove]')) { failure = null; dropNote(); onRemove(); input.focus(); }
    else if (event.target.closest('[data-folder-pack]') && !busy()) void pack(pending, root.querySelector('#folder-entry').value);
  };
  const over = event => { if (![...(event.dataTransfer?.types || [])].includes('Files')) return; event.preventDefault(); root.classList.add('is-dragging'); };
  const leave = event => { if (!root.contains(event.relatedTarget)) root.classList.remove('is-dragging'); };
  const drop = async event => {
    if (![...(event.dataTransfer?.types || [])].includes('Files')) return;
    event.preventDefault(); root.classList.remove('is-dragging');
    if (busy()) return;
    let entries = [];
    const current = ++run;
    status = 'packing'; failure = null; choices = []; dropNote(); refresh();
    try { entries = await droppedEntries(event.dataTransfer); } catch (error) {
      if (disposed || current !== run) return;
      status = 'idle';
      const outcome = packFailure('FOLDER_LIST_FAILED', error, 'list');
      console.warn('[folder-upload]', outcome.diagnostic);
      failure = {...outcome, file: getState().file || null}; ask(failure, outcome, []); refresh(); return;
    }
    if (disposed || current !== run) return;
    status = 'idle'; refresh();
    if (entries.length && !disposed) void pack(entries);
  };
  input.addEventListener('change', change); output.addEventListener('click', click);
  active = refresh;
  root.addEventListener('dragenter', over); root.addEventListener('dragover', over); root.addEventListener('dragleave', leave); root.addEventListener('drop', drop);
  refresh();
  return { refresh, dispose() {
    disposed = true; run++; controller?.abort(); if (active === refresh) active = null;
    input.removeEventListener('change', change); output.removeEventListener('click', click);
    root.removeEventListener('dragenter', over); root.removeEventListener('dragover', over); root.removeEventListener('dragleave', leave); root.removeEventListener('drop', drop);
  } };
}
