// The one-line description starts from what the work itself says. When an HTML file, a folder, a GitHub file or a
// live link is chosen, the site asks the model for one sentence (/api/ai/describe) and puts it in the field, grey.
// It is ordinary text: it is sent if the creator publishes as it is, and turns into their own text once they edit it.
// The rules are the name's (publish-name.js): the field follows each new choice while it is empty or still holds our
// last sentence; once the creator has written their own, nothing is asked and nothing is replaced.
// Nothing is shown when it fails, or when the work says too little beyond its own name (materialIsThin, e.g. a site
// that shows only "载入中" until its script runs): the creator writes the sentence, as before.
import { t, registerMessages } from './i18n.js';
import { workMaterial, materialIsThin } from './work-material.js';

registerMessages({ '正在根据作品内容写一句介绍…': 'Writing a one-line description from your work…' });

export const DESC_MAX = 500, DESC_READ_BYTES = 2_000_000, DESC_TIMEOUT_MS = 40000;
export const SUGGESTED_CLASS = 'is-suggested';

// Is the field still ours to fill: empty (or blank), or exactly the sentence we last put there.
export function descIsOurs(current, filled) {
  const now = String(current || '');
  return !now.trim() || now === String(filled || '');
}

// field: the description textarea; status: a line under it. getDraft(): {name, category, autoDesc}.
// remember(value): keeps our sentence with the draft ('' when there is none). lang(): 'zh' or 'en'.
export function mountDescSuggestion(field, status, { api, lang = () => 'zh', getDraft, remember, isCurrent = () => true }) {
  let job = 0, focused = false, writing = false, disposed = false, controller = null;
  const alive = () => !disposed && isCurrent() && field.isConnected;
  const ours = () => descIsOurs(field.value, getDraft().autoDesc);
  // Grey while it is our untouched sentence and the creator is not in the field.
  const paint = () => {
    const filled = getDraft().autoDesc;
    field.classList.toggle(SUGGESTED_CLASS, Boolean(filled) && field.value === filled && !focused);
  };
  // Written the way typing writes it, so the form's own saving and checks run.
  const put = value => {
    writing = true;
    try { field.value = value; remember(value); field.dispatchEvent(new Event('input', { bubbles: true })); }
    finally { writing = false; paint(); }
  };
  const stop = () => { ++job; controller?.abort(); controller = null; status.textContent = ''; };
  // Run at the source change, before any asynchronous file/import work. Even an unsupported new source
  // must drop the old suggestion; the creator's own text remains intact.
  const invalidate = () => {
    stop();
    if (!alive()) return;
    if (getDraft().autoDesc && field.value === getDraft().autoDesc) put('');
    else { remember(''); paint(); }
  };
  field.addEventListener('focus', () => { focused = true; paint(); });
  field.addEventListener('blur', () => { focused = false; paint(); });
  field.addEventListener('input', () => {
    // An edit takes ownership even when the creator clears the field or later restores the same text.
    if (!writing && alive()) { stop(); remember(''); }
    paint();
  });
  paint();

  // source: {file, current} or {url, current}; current() says whether it is still the chosen work.
  async function suggest(source) {
    if (!alive() || !source.current()) return;
    invalidate();
    const mine = job;
    if (!ours()) return;
    controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(DESC_TIMEOUT_MS)]);
    const stale = () => mine !== job || !alive() || !source.current();
    status.textContent = t('正在根据作品内容写一句介绍…');
    try {
      const { capabilities } = await api('/api/ai/capabilities', { signal });
      const allowed = capabilities?.describe?.enabled === true && capabilities.describe.remaining > 0;
      if (stale() || !ours()) return;
      if (!allowed) throw Error('AI_UNAVAILABLE');
      const draft = getDraft();
      const body = { name: String(draft.name || '').trim().slice(0, 80), category: draft.category || '', lang: lang() === 'en' ? 'en' : 'zh' };
      if (source.file) {
        const material = workMaterial(await source.file.slice(0, DESC_READ_BYTES).text());
        if (materialIsThin(material)) throw Error('AI_CONTEXT_REQUIRED');
        body.material = material;
      } else body.url = source.url;
      if (stale() || !ours() || signal.aborted) return;
      const answer = await api('/api/ai/describe', { method: 'POST', body, signal });
      if (stale() || !ours()) return;
      const value = Array.from(String(answer?.desc || '').trim()).slice(0, DESC_MAX).join('');
      if (value) put(value); else throw Error('AI_BAD_OUTPUT');
    } catch {
      // Our sentence from an earlier choice describes another work: it goes. The creator's own text stays.
      if (!stale() && ours() && field.value) put('');
    } finally {
      if (mine === job) { status.textContent = ''; controller = null; }
    }
  }
  return { suggest, paint, invalidate, dispose() { disposed = true; stop(); } };
}
