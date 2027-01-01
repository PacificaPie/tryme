// 「交给 Agent」 on the publish page: a one-time code inside a prompt the creator
// copies to the Agent on their computer, a wait for the Agent's upload, and the
// download and claim of that upload. The status of a code always comes from the
// server; the panel never decides on its own that a code has expired.
import { t, registerMessages } from './i18n.js';
import { gameDevices } from './game-devices.js';
import { agentPublishPrompt } from './publish-prompts.js';
import { AGENT_HANDOFF, AGENT_CODE_PATTERN } from './agent-handoff-rules.js';

registerMessages({
  '把下面这段话复制给你电脑上的 Agent（Claude Code、Cursor、Codex 等）。它会把作品打包成一个网页文件，传到这里等你确认。': 'Copy the text below to the Agent on your computer (Claude Code, Cursor, Codex and others). It packs your work into one web page file and uploads it here for you to confirm.',
  '这段话里的码 {hours} 小时内有效，只能用一次，只能把作品传到这里等你确认，不能直接发布。': 'The code in this text works for {hours} hours and only once. It can only upload a work here for you to confirm; it cannot publish.',
  '等 Agent 上传…': 'Waiting for the Agent to upload…',
  '已经有一个码在等 Agent 上传，是在之前打开的页面里生成的。Agent 传上来后，这里会自动载入。想重新复制提示词，就点「换一个码」，旧码会作废。': 'A code is already waiting for your Agent to upload. It was made in a page you opened earlier. When the Agent uploads, the work loads here. To copy the prompt again, click Get a new code; the old code will stop working.',
  '正在载入 Agent 传来的作品…': 'Loading the work your Agent sent…',
  '还剩 {h} 小时 {m} 分': '{h} h {m} min left', '还剩 {m} 分': '{m} min left',
  '换一个码': 'Get a new code', '复制': 'Copy', '给 Agent 的新码': 'New code for your Agent',
  '上传请改用这个新码：{code}（{hours} 小时内有效）': 'Upload with this new code instead: {code} (valid for {hours} hours)',
  '没能自动复制。这句话已选中，请手动复制。': 'Could not copy automatically. The line is selected; copy it manually.',
  '这个码已经过期了。': 'This code has expired.',
  '这个码已经换成新码了。': 'This code was replaced by a newer one.',
  '这个码失败次数太多，已经作废。': 'This code failed too many times and no longer works.',
  'Agent 传来的作品已经在另一个页面载入了。': 'The work from your Agent was already loaded in another page.',
  '登录已过期，': 'Your session has expired.', '重新登录': 'Sign in again',
  '今天生成的码太多了，明天再试，或者自己上传。': 'You have made too many codes today. Try again tomorrow, or upload it yourself.',
  '交给 Agent 暂未开放，请自己上传。': 'Publishing through an Agent is not open yet. Please upload it yourself.',
  '找不到这次交接，请用生成码的账号登录。': 'This handoff was not found. Sign in with the account that made the code.',
  '暂时无法完成，请重试。': 'Something went wrong. Try again.',
  '已经在另一个页面载入了。': 'It was already loaded in another page.',
  'Agent 传来的作品已经过期了，请重新生成码。': 'The work from your Agent has expired. Make a new code.',
  'Agent 传来的《{name}》等你确认': '“{name}” from your Agent is waiting for you to confirm',
  '去确认': 'Review',
  '已发布过这个文件，无需再次确认。': 'This file has already been published. No further confirmation is needed.',
});

registerMessages({
  '复制一次性提示词':'Copy the one-time prompt',
  '含一次性上传码，{hours} 小时内有效。':'Includes a single-use upload code valid for {hours} hours.',
  '发给项目里的 Agent':'Send it to your coding agent',
  '在 Codex、Cursor 或 Claude Code 中打开游戏项目，粘贴提示词并发送。':'Open your game in Codex, Cursor or Claude Code. Paste the prompt and send it.',
  '回来确认发布':'Review before publishing',
  '上传完成后，这里会自动打开作品资料。只有你能确认发布。':'This page will open your game details after upload. Only you can publish.',
});

const VIA_KEY = 'tryme.publish.via', HANDOFF_KEY = 'tryme.agent.handoff:';
const LIMIT = '今天生成的码太多了，明天再试，或者自己上传。';
// What the panel says for each status that ends a code, and whether a new code can follow.
const ENDED = {
  expired: ['这个码已经过期了。', true],
  replaced: ['这个码已经换成新码了。', true],
  locked: ['这个码失败次数太多，已经作废。', true],
  claimed: ['Agent 传来的作品已经在另一个页面载入了。', false],
};

// The creator's last choice between 「自己上传」 and 「交给 Agent」.
export function rememberedVia(store = globalThis.localStorage) {
  try { return store?.getItem(VIA_KEY) === 'agent' ? 'agent' : 'self'; } catch { return 'self'; }
}
export function rememberVia(value, store = globalThis.localStorage) {
  try { store?.setItem(VIA_KEY, value === 'agent' ? 'agent' : 'self'); } catch { /* Private browsing can deny storage. */ }
}

// The upload choice of a stored draft. One that is already past step 0 and has no choice of its own was made
// before 交给 Agent existed; the panel is not on its step, so it stays a self upload.
export function draftVia(draft, store = globalThis.localStorage) {
  if (draft?.via === 'self' || draft?.via === 'agent') return draft.via;
  return draft?.step > 0 ? 'self' : rememberedVia(store);
}

const handoffPath = id => '/api/agent/handoffs/' + encodeURIComponent(id);
const renewalText = code => t('上传请改用这个新码：{code}（{hours} 小时内有效）', { code, hours: AGENT_HANDOFF.codeHours });
function timeLeft(expiresAt, at) {
  const minutes = Math.max(0, Math.floor((Date.parse(expiresAt) - at) / 60000) || 0), hours = Math.floor(minutes / 60);
  return hours ? t('还剩 {h} 小时 {m} 分', { h: hours, m: minutes % 60 }) : t('还剩 {m} 分', { m: minutes });
}

// Static markup only: the prompt, the code and every server text reach the panel as values or textContent.
function panelMarkup() {
  return `<div class="publish-agent" data-agent-panel><p class="publish-agent-intro" data-agent-intro hidden>${t('把下面这段话复制给你电脑上的 Agent（Claude Code、Cursor、Codex 等）。它会把作品打包成一个网页文件，传到这里等你确认。')}</p>`
    + `<p class="publish-agent-intro" data-agent-elsewhere hidden>${t('已经有一个码在等 Agent 上传，是在之前打开的页面里生成的。Agent 传上来后，这里会自动载入。想重新复制提示词，就点「换一个码」，旧码会作废。')}</p>`
    + `<div class="publish-agent-code" data-agent-code hidden>
       <section class="pc-handoff pc-handoff-copy"><strong>${t('复制一次性提示词')}</strong><small>${t('含一次性上传码，{hours} 小时内有效。',{hours:AGENT_HANDOFF.codeHours})}</small></section>
       <details class="publish-prompts-text"><summary>${t('查看提示词')}</summary><textarea data-agent-prompt readonly rows="12" spellcheck="false" aria-label="${t('给 AI 的提示词')}"></textarea></details>`
    + `<div class="publish-agent-actions"><button type="button" class="button small" data-agent-copy-prompt>${t('复制提示词')}</button></div>`
    + `<section class="pc-handoff pc-handoff-send"><strong>${t('发给项目里的 Agent')}</strong><small>${t('在 Codex、Cursor 或 Claude Code 中打开游戏项目，粘贴提示词并发送。')}</small></section>
       <section class="pc-handoff pc-handoff-review"><strong>${t('回来确认发布')}</strong><small>${t('上传完成后，这里会自动打开作品资料。只有你能确认发布。')}</small></section>`
    + `<p class="publish-agent-note">${t('这段话里的码 {hours} 小时内有效，只能用一次，只能把作品传到这里等你确认，不能直接发布。', { hours: AGENT_HANDOFF.codeHours })}</p>`
    + `<div class="publish-agent-renewal" data-agent-renewal hidden><textarea data-agent-renewal-text readonly rows="3" spellcheck="false" aria-label="${t('给 Agent 的新码')}"></textarea><button type="button" class="button small" data-agent-copy-renewal>${t('复制')}</button></div></div>`
    + `<p class="publish-prompts-status" data-agent-copy-status role="status" aria-live="polite"></p>`
    + `<p class="publish-agent-state"><span data-agent-state role="status" aria-live="polite"></span><span class="publish-agent-left" data-agent-left></span><a class="text-link" data-agent-signin target="_top" hidden>${t('重新登录')}</a><button type="button" class="button small quiet" data-agent-renew hidden>${t('换一个码')}</button></p></div>`;
}

export function mountAgentPanel(root, {
  api, owner, origin, session = globalThis.sessionStorage, clipboard = () => globalThis.navigator?.clipboard, timers = globalThis,
  visible = () => globalThis.document?.visibilityState === 'visible', events = globalThis.document, now = () => Date.now(), signinURL, onUploaded,
} = {}) {
  const key = HANDOFF_KEY + owner;
  // `epoch` changes with every state change; an answer from an older epoch is dropped.
  let current = null, waiting = false, epoch = 0, asking = -1, timer, copyTimer;
  root.innerHTML = panelMarkup();
  const q = selector => root.querySelector(selector);
  const panel = q('[data-agent-panel]'), intro = q('[data-agent-intro]'), elsewhere = q('[data-agent-elsewhere]'), stateText = q('[data-agent-state]'), left = q('[data-agent-left]'), signin = q('[data-agent-signin]'), renew = q('[data-agent-renew]');
  const copies = {
    prompt: { button: q('[data-agent-copy-prompt]'), area: q('[data-agent-prompt]'), label: '复制提示词', manual: '没能自动复制。提示词已展开并选中，请手动复制。', text: () => agentPublishPrompt({ code: current.code, origin }) },
    renewal: { button: q('[data-agent-copy-renewal]'), area: q('[data-agent-renewal-text]'), label: '复制', manual: '没能自动复制。这句话已选中，请手动复制。', text: () => renewalText(current.code) },
  };

  function recall() {
    try {
      const entry = JSON.parse(session?.getItem(key) ?? 'null');
      if (typeof entry?.id === 'string' && typeof entry.code === 'string' && AGENT_CODE_PATTERN.test(entry.code) && Date.parse(entry.codeExpiresAt) > now()) return { id: entry.id, code: entry.code, codeExpiresAt: entry.codeExpiresAt };
    } catch { /* An unreadable entry is ignored. */ }
    return null;
  }
  const remember = entry => { try { session?.setItem(key, JSON.stringify(entry)); } catch { /* The code still works in this page. */ } };
  const forget = () => { try { session?.removeItem(key); } catch { /* Nothing to keep. */ } };

  function show(text, { remaining = '', canRenew = false, signedOut = false, busy = false } = {}) {
    panel.dataset.state = busy ? 'waiting' : 'stopped';
    stateText.textContent = text; left.textContent = remaining;
    renew.hidden = !canRenew; renew.disabled = false;
    signin.hidden = !signedOut; if (signedOut) signin.href = signinURL?.() || '';
  }
  function halt() { epoch++; waiting = false; timers.clearTimeout(timer); timer = undefined; }
  function wait() { waiting = true; timers.clearTimeout(timer); timer = visible() ? timers.setTimeout(tick, AGENT_HANDOFF.pollMs) : undefined; }
  function tick() { timer = undefined; if (waiting && visible()) poll(); }
  function onVisibility() { if (waiting && visible() && asking !== epoch) { timers.clearTimeout(timer); timer = undefined; poll(); } }

  // A code picked up from another page: the page knows its handoff but never its code.
  const pickedUp = () => Boolean(current && !current.code);
  function answer(handoff) {
    const status = handoff?.status;
    elsewhere.hidden = !(status === 'waiting' && pickedUp());
    if (status === 'waiting') { show(t('等 Agent 上传…'), { remaining: timeLeft(handoff.codeExpiresAt ?? current.codeExpiresAt, now()), canRenew: true, busy: true }); wait(); return; }
    if (status === 'uploaded' && handoff.alreadyPublished) {
      halt(); forget(); show(t('已发布过这个文件，无需再次确认。'), { canRenew: true }); return;
    }
    if (status === 'uploaded') { halt(); forget(); show(t('正在载入 Agent 传来的作品…'), { busy: true }); onUploaded?.(handoff); return; }
    if (ENDED[status]) { halt(); forget(); show(t(ENDED[status][0]), { canRenew: ENDED[status][1] }); return; }
    wait();
  }
  function refused(error, creating) {
    const status = error?.status, disabled = error?.code === 'AGENT_PUBLISH_DISABLED';
    // A poll that meets network or server trouble asks again; only the server's answers change the state.
    if (!creating && !disabled && !(status >= 400 && status < 500)) { wait(); return; }
    halt(); elsewhere.hidden = true;
    if (status === 401) show(t('登录已过期，'), { signedOut: true });
    else if (creating && status === 429) show(t(LIMIT));
    else if (disabled) show(t(error.message));
    else { if (status === 404) forget(); show(t(error?.message || '暂时无法完成，请重试。'), { canRenew: true }); }
  }
  async function poll() {
    const mine = epoch; asking = mine;
    try { const { handoff } = await api(handoffPath(current.id)); if (mine === epoch) answer(handoff); }
    catch (error) { if (mine === epoch) refused(error, false); }
    finally { if (asking === mine) asking = -1; }
  }
  async function create() {
    halt(); const mine = epoch, previous = current;
    renew.disabled = true;
    try {
      const { handoff, code } = await api('/api/agent/handoffs', { method: 'POST', body: {} });
      const made = { id: handoff.id, code, codeExpiresAt: handoff.codeExpiresAt };
      // The server voided the previous code for this one. Kept even if the panel closed meanwhile, so the
      // panel shows its prompt when it opens again instead of picking up a code the creator never saw.
      remember(made);
      if (mine !== epoch) return;
      current = made; delete panel.dataset.copied; intro.hidden = false;
      // Whatever was copied before carried the old code.
      labels(); q('[data-agent-copy-status]').textContent = '';
      q('[data-agent-code]').hidden = false; copies.prompt.area.value = copies.prompt.text();
      // The short paste points the same Agent from a code it already has to the new one.
      if (previous) { q('[data-agent-renewal]').hidden = false; copies.renewal.area.value = copies.renewal.text(); }
      answer(handoff);
    } catch (error) { if (mine === epoch) refused(error, true); }
  }
  // Without a code of its own, the page first asks whether one is still waiting: the creator may have given
  // it to the Agent from another tab or a page since closed, and a new code would void it. A failed question
  // never makes a code by itself: a refusal is said once (with 换一个码 where it can help), and network or
  // server trouble is said and asked again, like a poll.
  async function pickUp() {
    halt(); const mine = epoch;
    try {
      const { waiting } = await api('/api/agent/handoffs');
      if (mine !== epoch) return;
      if (waiting?.status !== 'waiting' || typeof waiting.id !== 'string') { create(); return; }
      current = { id: waiting.id, code: null, codeExpiresAt: waiting.codeExpiresAt };
      answer(waiting);
    } catch (error) {
      if (mine !== epoch) return;
      const status = error?.status;
      if (status >= 400 && status < 500 || error?.code === 'AGENT_PUBLISH_DISABLED') { refused(error, false); return; }
      show(t(error?.message || '暂时无法完成，请重试。'));
      timer = timers.setTimeout(askAgain, AGENT_HANDOFF.pollMs);
    }
  }
  function askAgain() { timer = undefined; if (visible()) pickUp(); else timer = timers.setTimeout(askAgain, AGENT_HANDOFF.pollMs); }

  function labels() { timers.clearTimeout(copyTimer); copyTimer = undefined; for (const copy of Object.values(copies)) copy.button.textContent = t(copy.label); }
  async function copyText(kind) {
    const copy = copies[kind], status = q('[data-agent-copy-status]');
    copy.area.value = copy.text(); copy.button.disabled = true;
    try {
      const board = clipboard();
      if (typeof board?.writeText !== 'function') throw new Error('Clipboard unavailable');
      await board.writeText(copy.area.value);
      labels(); status.textContent = ''; copy.button.textContent = t('已复制');
      if(kind==='prompt')panel.dataset.copied='true';
      copyTimer = timers.setTimeout(labels, 2500);
    } catch {
      labels();
      if (kind === 'prompt') q('details').open = true;
      copy.area.focus(); copy.area.select();
      status.textContent = t(copy.manual);
    } finally { copy.button.disabled = false; }
  }
  const click = event => {
    const target = event.target;
    if (target?.closest?.('[data-agent-renew]')) return renew.disabled ? undefined : create();
    for (const kind of Object.keys(copies)) if (target?.closest?.(`[data-agent-copy-${kind}]`)) return copies[kind].button.disabled || !current?.code ? undefined : copyText(kind);
  };

  root.addEventListener('click', click);
  events?.addEventListener?.('visibilitychange', onVisibility);
  const stored = recall();
  if (stored) { current = stored; intro.hidden = false; q('[data-agent-code]').hidden = false; copies.prompt.area.value = copies.prompt.text(); waiting = true; tick(); }
  else pickUp();
  let gone = false;
  return {
    // The prompt states how large a file may be, which the page learns after this panel is up: the one on
    // show is written again. Nothing is asked of the server, and a panel without a code of its own has none.
    refresh() { if (!gone && current?.code) copies.prompt.area.value = copies.prompt.text(); },
    dispose() {
      gone = true; halt(); labels();
      root.removeEventListener('click', click);
      events?.removeEventListener?.('visibilitychange', onVisibility);
    },
  };
}

// Fetches what the Agent uploaded and claims it. The claim comes last, after all
// downloads, so a failed download leaves the upload for another try. `still` is asked
// right before the claim: a page the creator has left returns null and claims nothing,
// so the upload stays for 去确认.
export async function receiveHandoff({ api, download, id, still = () => true }) {
  const path = handoffPath(id), { handoff } = await api(path);
  if (handoff?.alreadyPublished) throw Object.assign(new Error(t('已发布过这个文件，无需再次确认。')), { code: 'HANDOFF_PUBLISHED' });
  if (handoff?.status !== 'uploaded') {
    const claimed = handoff?.status === 'claimed';
    throw Object.assign(new Error(claimed ? '已经在另一个页面载入了。' : 'Agent 传来的作品已经过期了，请重新生成码。'), { status: claimed ? 409 : 410, code: claimed ? 'HANDOFF_CLAIMED' : 'HANDOFF_EXPIRED' });
  }
  const work = await download(path + '/file');
  const picture = handoff.hasCover ? await download(path + '/cover') : null;
  const vertical = handoff.hasPortrait ? await download(path + '/portrait') : null;
  const file = new File([work], handoff.filename || 'work.html', { type: 'text/html' });
  const cover = picture ? new File([picture], 'cover', { type: handoff.coverMime }) : null;
  const portrait = vertical ? new File([vertical], 'portrait', { type: handoff.portraitMime }) : null;
  if (!still()) return null;
  let claimed = handoff;
  try { claimed = (await api(path + '/claim', { method: 'POST' }))?.handoff ?? handoff; } catch (error) {
    // A refusal stands (loaded in another page, signed out, expired). With no answer the claim may have
    // gone through, and then the server has deleted its copy: the work already in hand is used.
    if (error?.status >= 400 && error?.status < 500) throw error;
  }
  return { handoff: claimed, file, cover, portrait };
}

// Use the server selection, never the previously active cover tab or draft.
// A mobile-only upload may send its single image in the original cover field.
export function handoffImages({handoff,cover,portrait}) {
  const devices = handoff.category === 'game' ? gameDevices(handoff.devices) : undefined;
  return {
    devices,
    desktop: devices === 'mobile' ? null : cover,
    mobile: devices === 'mobile' ? portrait || cover : devices === 'both' ? portrait : null,
  };
}

// Once an upload is loaded its code is used up. Dropping the panel's stored entry for it
// means the next 交给 Agent makes a new code; an entry for any other handoff stays.
export function forgetHandoff(owner, id, session = globalThis.sessionStorage) {
  const key = HANDOFF_KEY + owner;
  try { if (JSON.parse(session?.getItem(key) ?? 'null')?.id === id) session.removeItem(key); } catch { /* An unreadable or refused entry is left as it is. */ }
}

// What the page shows while it loads an upload that the panel did not hand over (the confirm link, 去确认).
export function agentLoadingMarkup() {
  return `<p class="publish-agent-loading" role="status">${t('正在载入 Agent 传来的作品…')}</p>`;
}

// What the page says about Agent uploads outside the panel. step0: the markup above the upload choice.
// ready: what the details step's box says ('loading', 'filled' or nothing). A load the page started (the
// confirm link, 去确认; `notice`) is said on whichever step shows, even before the page knows 交给 Agent is
// on; one the waiting panel started is said by the panel. A waiting upload is offered only when nothing is
// loading, 交给 Agent is on, and it is not the one already in the form.
export function agentNotices({ loading, notice, enabled, pending, loadedId, filled }, esc) {
  const saying = Boolean(loading && notice), offer = enabled && !loading && pending && pending.id !== loadedId ? pending : null;
  return { step0: saying ? agentLoadingMarkup() : offer ? agentPendingMarkup(offer, esc) : '', ready: saying ? 'loading' : filled ? 'filled' : null };
}

// Step 0's notice of an upload that is still waiting to be loaded.
export function agentPendingMarkup(handoff, esc) {
  return `<div class="publish-agent-pending"><p>${t('Agent 传来的《{name}》等你确认', { name: esc(handoff?.name) })}</p><button type="button" class="button small" data-agent-confirm data-agent-id="${esc(handoff?.id)}">${t('去确认')}</button></div>`;
}
