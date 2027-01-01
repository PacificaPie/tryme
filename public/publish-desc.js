// The one-line description starts from what the work itself says. When an HTML file, a folder, a GitHub file or a
// live link is chosen, the site asks the model for one sentence (/api/ai/describe) and puts it in the field, grey.
// It is ordinary text: it is sent if the creator publishes as it is, and turns into their own text once they edit it.
// The rules are the name's (publish-name.js): the field follows each new choice while it is empty or still holds our
// last sentence; once the creator has written their own, nothing is asked and nothing is replaced.
// When the work says too little beyond its own name (materialIsThin, e.g. a site that shows only "载入中" until its
// script runs), the site looks at it instead: the page takes a screenshot of its first screen (getShot, the same one
// the AI cover uses) and the model writes the sentence from that. Only when the screenshot can be used: the
// description is on, a try is left and the site reads pictures (capabilities.describe.shot), so no capture is spent
// for nothing. Nothing is shown when anything fails: the creator writes the sentence, as before.
import { t, registerMessages } from './i18n.js';
import { workMaterial, materialIsThin } from './work-material.js';

registerMessages({
  '正在根据作品内容写一句介绍…': 'Writing a one-line description from your work…',
  '正在看作品截图写一句介绍…': 'Writing a one-line description from a screenshot of your work…',
});

export const DESC_MAX = 500, DESC_READ_BYTES = 2_000_000, DESC_TIMEOUT_MS = 40000;
// A screenshot can take most of a minute (a server capture waits for the page to settle), so the screenshot way waits
// longer. It counts from the start of the request; a shot that comes later is given up here (the page still keeps it).
export const DESC_SHOT_TIMEOUT_MS = 90000;
const SHOT_NAMES = { 'image/png': 'shot.png', 'image/jpeg': 'shot.jpg', 'image/webp': 'shot.webp' };
export const SUGGESTED_CLASS = 'is-suggested';

// Is the field still ours to fill: empty (or blank), or exactly the sentence we last put there.
export function descIsOurs(current, filled) {
  const now = String(current || '');
  return !now.trim() || now === String(filled || '');
}

// field: the description textarea; status: a line under it. getDraft(): {name, category, autoDesc}.
// remember(value): keeps our sentence with the draft ('' when there is none). lang(): 'zh' or 'en'.
// getShot(): a picture (Blob) of the chosen work's first screen, or null; without it no screenshot is used.
export function mountDescSuggestion(field, status, { api, lang = () => 'zh', getDraft, remember, onGameplay=()=>{}, isCurrent = () => true, getShot = null, shotTimeoutMs = DESC_SHOT_TIMEOUT_MS }) {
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
    onGameplay(null);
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

  // source: {file, current}, {url, current} or {buildId, current}; current() identifies the chosen work.
  async function suggest(source) {
    if (!alive() || !source.current()) return;
    invalidate();
    const mine = job;
    if (!ours()) return;
    controller = new AbortController();
    const started = Date.now(), own = controller;
    let shotTimer = null;
    const signal = AbortSignal.any([own.signal, AbortSignal.timeout(DESC_TIMEOUT_MS)]);
    const stale = () => mine !== job || !alive() || !source.current();
    status.textContent = t('正在根据作品内容写一句介绍…');
    try {
      const { capabilities } = await api('/api/ai/capabilities', { signal });
      const allowed = capabilities?.describe?.enabled === true && capabilities.describe.remaining > 0;
      if (stale() || !ours()) return;
      if (!allowed) throw Error('AI_UNAVAILABLE');
      const canShoot = capabilities.describe.shot === true && typeof getShot === 'function';
      const draft = getDraft();
      const body = { name: String(draft.name || '').trim().slice(0, 80), category: draft.category || '', lang: lang() === 'en' ? 'en' : 'zh' };
      // A file is read here; a link is read by the server, which answers AI_CONTEXT_REQUIRED (free) when it says too little.
      let thin = false, answer;
      if (source.file) {
        const material = workMaterial(await source.file.slice(0, DESC_READ_BYTES).text());
        thin = materialIsThin(material);
        if (thin && !canShoot) throw Error('AI_CONTEXT_REQUIRED');
        body.material = material;
      } else if(source.buildId) body.buildId = source.buildId;
      else body.url = source.url;
      if (stale() || !ours() || signal.aborted) return;
      if (!thin) {
        try { answer = await api('/api/ai/describe', { method: 'POST', body, signal }); }
        catch (error) { if (source.file || source.buildId || error?.code !== 'AI_CONTEXT_REQUIRED' || !canShoot) throw error; thin = true; }
        if (stale() || !ours()) return;
      }
      if (thin) {
        status.textContent = t('正在看作品截图写一句介绍…');
        const expired = new AbortController();
        shotTimer = setTimeout(() => expired.abort(), Math.max(0, shotTimeoutMs - (Date.now() - started)));
        const late = AbortSignal.any([own.signal, expired.signal]);
        const givenUp = new Promise((_, reject) => { const quit = () => reject(Error('AI_TIMEOUT')); if (late.aborted) quit(); else late.addEventListener('abort', quit, { once: true }); });
        const shot = await Promise.race([Promise.resolve().then(() => getShot()), givenUp]);
        if (stale() || !ours() || late.aborted) return;
        if (!(shot instanceof Blob) || !shot.size) throw Error('AI_CONTEXT_REQUIRED');
        // The same fields as the text request, as a form, with the picture beside them.
        const form = new FormData();
        for (const [key, value] of Object.entries(body)) form.set(key, key === 'material' ? JSON.stringify(value) : value);
        form.set('image', new File([shot], SHOT_NAMES[shot.type] || 'shot.png', { type: shot.type || 'image/png' }));
        answer = await api('/api/ai/describe', { method: 'POST', body: form, signal: late });
        if (stale() || !ours()) return;
      }
      const value = Array.from(String(answer?.desc || '').trim()).slice(0, DESC_MAX).join('');
      if (value) { put(value); onGameplay(answer?.gameplay); } else throw Error('AI_BAD_OUTPUT');
    } catch {
      // Our sentence from an earlier choice describes another work: it goes. The creator's own text stays.
      if (!stale() && ours() && field.value) put('');
    } finally {
      clearTimeout(shotTimer);
      if (mine === job) { status.textContent = ''; controller = null; }
    }
  }
  return { suggest, paint, invalidate, dispose() { disposed = true; stop(); } };
}
