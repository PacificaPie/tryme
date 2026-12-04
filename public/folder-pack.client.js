import {packFolderFiles, packFailure, usableEntries, checkFolderLimits} from './folder-pack.files.js';

// The fallback is intentionally small: losing the worker must not move a
// 100 MB pack or unbounded base64 expansion onto the UI thread.
export const FALLBACK_LIMITS = Object.freeze({files: 200, inputBytes: 4 * 1024 * 1024, outputBytes: 8 * 1024 * 1024});
const recoverable = new Set(['WORKER_UNAVAILABLE', 'WORKER_START_FAILED', 'WORKER_TRANSFER_FAILED']);
export async function packWithWorker(entries, options) {
  if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const usable = usableEntries(entries), limit = checkFolderLimits(usable, options.maxBytes);
  if (limit) return {result: {ok: false, errors: [limit], warnings: [], inlined: []}};
  const started = Date.now();
  let outcome = typeof Worker === 'undefined'
    ? packFailure('WORKER_UNAVAILABLE', null, 'start')
    : await packInWorker(usable, options);
  if (outcome.diagnostic) {
    outcome.diagnostic = {...outcome.diagnostic, files: usable.length, inputBytes: usable.reduce((sum, item) => sum + item.file.size, 0), maxBytes: options.maxBytes, elapsedMs: Date.now() - started};
    if (recoverable.has(outcome.diagnostic.code) && usable.length <= FALLBACK_LIMITS.files && outcome.diagnostic.inputBytes <= FALLBACK_LIMITS.inputBytes) {
      const diagnostic = outcome.diagnostic;
      // Yield once before the bounded compatibility path.
      await new Promise(resolve => setTimeout(resolve, 0));
      const controller = new AbortController();
      let timedOut = false;
      const abort = () => controller.abort();
      options.signal?.addEventListener('abort', abort, {once: true});
      if (options.signal?.aborted) abort();
      const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs ?? 120000);
      try { outcome = await packFolderFiles(usable, {...options, signal: controller.signal, maxBytes: Math.min(options.maxBytes, FALLBACK_LIMITS.outputBytes)}); }
      catch (error) {
        if (!timedOut) throw error;
        outcome = packFailure('PACK_TIMEOUT', error, 'fallback');
      } finally { clearTimeout(deadline); options.signal?.removeEventListener('abort', abort); }
      if (options.maxBytes > FALLBACK_LIMITS.outputBytes && outcome.result.errors.some(issue => ['TOO_LARGE', 'FILE_TOO_LARGE'].includes(issue.code) && issue.limit === FALLBACK_LIMITS.outputBytes)) {
        outcome = packFailure('WORKER_FALLBACK_LIMIT', null, 'fallback');
      }
      outcome.result.warnings.push({code: 'WORKER_FALLBACK'});
      outcome.diagnostic = {...diagnostic, fallback: outcome.file ? 'success' : 'failed', ...(outcome.diagnostic ? {fallbackDiagnostic: outcome.diagnostic} : {})};
    }
  }
  return outcome;
}

export function packInWorker(entries, {entry = '', maxBytes, signal, timeoutMs = 120000, startupTimeoutMs = 10000}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    let worker, timer, startupTimer, settled = false, ready = false, stage = 'start';
    const done = (value, error) => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearTimeout(startupTimer);
      signal?.removeEventListener('abort', abort); worker?.terminate();
      error ? reject(error) : resolve(value);
    };
    const workerURL = new URL('./folder-pack.worker.js', import.meta.url);
    const fail = (code, error) => {
      const outcome = packFailure(code, error, stage);
      outcome.diagnostic.workerURL = workerURL.pathname;
      done(outcome);
    };
    const abort = () => done(null, new DOMException('Cancelled', 'AbortError'));
    try { worker = new Worker(workerURL, {type: 'module'}); }
    catch (error) { fail('WORKER_START_FAILED', error); return; }
    signal?.addEventListener('abort', abort, {once: true});
    timer = setTimeout(() => fail('PACK_TIMEOUT', new Error('Folder packing exceeded its deadline')), timeoutMs);
    startupTimer = setTimeout(() => fail('WORKER_START_FAILED', new Error('Folder worker did not become ready')), startupTimeoutMs);
    worker.onerror = event => { event.preventDefault?.(); fail(ready ? 'WORKER_FAILED' : 'WORKER_START_FAILED', event.error || new Error(event.message || 'Folder worker failed to load or execute')); };
    worker.onmessageerror = () => fail('WORKER_TRANSFER_FAILED', new Error('Could not deserialize the worker message'));
    worker.onmessage = ({data}) => {
      if (settled) return;
      if (data?.type === 'ready' && !ready) {
        ready = true; stage = 'transfer'; clearTimeout(startupTimer);
        try { worker.postMessage({type: 'pack', entries, entry, maxBytes}); }
        catch (error) { fail('WORKER_TRANSFER_FAILED', error); }
      } else if (ready && data?.type === 'stage' && ['read', 'pack', 'output'].includes(data.stage)) stage = data.stage;
      else if (ready && data?.type === 'result' && typeof data.outcome?.result?.ok === 'boolean' && Array.isArray(data.outcome.result.errors) && Array.isArray(data.outcome.result.warnings) && (!data.outcome.result.ok || (data.outcome.file instanceof File && data.outcome.summary))) done(data.outcome);
      else fail('WORKER_PROTOCOL_FAILED', new Error('Unexpected folder worker response; refresh to reload matching scripts'));
    };
  });
}
