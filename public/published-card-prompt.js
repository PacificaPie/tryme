import { t, registerMessages } from './i18n.js';
import { isCardId, isPublicWorkId } from './public-card-links.js';

registerMessages({
  '要把这件作品加入名片吗？': 'Add this work to your card?',
  '加入名片': 'Add to card',
  '暂不加入': 'Not now',
  '正在加入…': 'Adding…',
  '已加入名片': 'Added to your card',
  '查看名片': 'View card',
  '重试': 'Retry',
  '管理名片': 'Manage cards',
  '名片已有 30 件作品，请先移除一件。': 'Your card has 30 works. Remove one to make room.',
  '所选作品中有已归档的作品。': 'One of the selected works is archived.',
  '这件作品当前不可加入名片。': 'This work is not available for your card.',
  '请先检查当前名片。': 'Check your current card before adding this work.',
  '登录账号已变化，请刷新页面后重试。': 'Your account has changed. Refresh the page and try again.',
  '当前名片已变化，请重试。': 'Your card has changed. Try again.',
  '暂时无法确认是否已加入，请重试。': 'Couldn’t confirm the update. Try again.',
});

const eligible = (owner, work) => Boolean(owner && work?.authorId === owner && isPublicWorkId(work.id) && !work.archivedAt);

// Only a successful publication in this document can offer the question.
// Same-route locale changes retain the choice, including an in-flight save.
export function createPublishedCardPrompt() {
  let pending = null;
  const seen = new Set();
  const key = (owner, work) => JSON.stringify([owner, work?.id]);
  const choiceFor = (owner, work) => eligible(owner, work) && pending?.key === key(owner, work) ? pending : null;
  return {
    published(owner, work) {
      if (!eligible(owner, work) || seen.has(key(owner, work))) return false;
      seen.add(key(owner, work));
      pending = { key: key(owner, work), path: '/published/' + encodeURIComponent(work.id) };
      return true;
    },
    onRoute(path) { if (pending && path !== pending.path) pending = null; },
    choiceFor,
    dismiss(owner, work) {
      const choice = choiceFor(owner, work);
      if (!choice || choice.saving || choice.cardId) return false;
      pending = null;
      return true;
    },
  };
}

const errors = new Map([
  ['CARD_FULL', { message: '名片已有 30 件作品，请先移除一件。', manage: true }],
  ['WORK_ARCHIVED', { message: '所选作品中有已归档的作品。', manage: true }],
  ['INVALID_CARD', { message: '请先检查当前名片。', manage: true }],
  ['CARD_CHANGED', { message: '当前名片已变化，请重试。' }],
  ['AUTH_SESSION_CHANGED', { message: '登录账号已变化，请刷新页面后重试。', unavailable: true }],
  ...['NOT_OWNER', 'WORK_NOT_FOUND', 'CARD_DELETED'].map(code => [code, { message: '这件作品当前不可加入名片。', unavailable: true }]),
]);

function choiceMarkup({ saving, cardId, error }) {
  if (cardId) return `<div class="published-card-saved">
    <span role="status" tabindex="-1"><span aria-hidden="true">✓</span> ${t('已加入名片')}</span>
    <a class="text-link" href="#/card/${encodeURIComponent(cardId)}">${t('查看名片')} ↗</a>
  </div>`;
  const issue = errors.get(error);
  const message = issue?.message || '暂时无法确认是否已加入，请重试。';
  const label = saving ? '正在加入…' : error ? '重试' : '加入名片';
  let action = `<button type="button" class="button primary" data-published-card="add" ${saving ? 'disabled' : ''}>${t(label)}</button>`;
  if (issue?.manage) action = `<a class="button" href="#/cards">${t('管理名片')}</a>`;
  if (issue?.unavailable) action = '';
  return `<section class="published-card-prompt" aria-labelledby="published-card-question">
    <h2 id="published-card-question">${t('要把这件作品加入名片吗？')}</h2>
    <div class="published-card-actions">
      ${action}
      <button type="button" class="button quiet" data-published-card="later" ${saving ? 'disabled' : ''}>${t('暂不加入')}</button>
    </div>
    ${error ? `<p role="alert">${t(message)}</p>` : ''}
  </section>`;
}

export function mountPublishedCardChoice(root, { prompt, owner, work, current, api, onSaved, onDismiss }) {
  const choice = prompt.choiceFor(owner, work);
  if (!root || !choice) return;
  const active = () => current() && prompt.choiceFor(owner, work) === choice;
  // Replace the render callback on a language switch so a late response
  // updates only the current view. Never write to a card draft or preview.
  choice.render = (focus = false) => {
    if (!active()) return;
    root.innerHTML = choiceMarkup(choice);
    if (focus) root.querySelector('[role="status"], a, button')?.focus({ preventScroll: true });
  };
  choice.render();
  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-published-card]');
    if (!button || !active() || choice.saving || choice.cardId) return;
    if (button.dataset.publishedCard === 'later') {
      if (prompt.dismiss(owner, work)) {
        root.replaceChildren();
        onDismiss();
      }
      return;
    }
    choice.saveKey ||= crypto.randomUUID();
    choice.saving = true;
    choice.error = null;
    choice.render();
    try {
      const { cardId } = await api('/api/cards/me/works', {
        method: 'POST', headers: { 'Idempotency-Key': choice.saveKey }, body: { workId: work.id }, timeoutMs: 20000,
      });
      if (!isCardId(cardId)) throw Error('Invalid card response');
      choice.cardId = cardId;
    } catch (error) {
      choice.error = error.code || 'NETWORK';
    }
    choice.saving = false;
    if (choice.cardId) onSaved();
    choice.render(true);
  });
}
