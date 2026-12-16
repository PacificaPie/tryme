import { t, registerMessages } from './i18n.js';
import { isCardId, isPublicWorkId } from './public-card-links.js';
import { planCardAddition } from './card-addition.js';
import {archivedWorksPath} from './archive-controls.js';
import {planCardEdit} from './card-edit-draft.js';
import { earlierTemplateNotice } from './card-templates.js';

registerMessages({
  '加入或更新名片':'Add to or update a card', '更新名片':'Update card', '加入名片':'Add to card',
  '加入现有名片':'Add to current card', '查看当前名片':'View current card',
  '原名片有 {count} 件作品不可用，恢复后可加入。':'Restore the {count} unavailable works on your card before adding this one.',
  '查看归档':'View archive','有作品不可用':'Works unavailable',
  '新建名片':'Create a new card',
  '把这件作品加入原来的名片':'Add this work to your existing card.',
  '只用这件作品做一张新名片':'Make a new card with just this work.',
  '保存后生成新链接，旧链接仍可访问。':'Saving creates a new link. Old links still work.',
  '已在名片中':'Already on this card', '已满 30 件':'Card full (30 works)',
  '这件作品当前不可加入名片。':'This work is not available for your card.',
  '这张名片不可编辑。':'This card cannot be edited by this account.',
  '{count} 件作品已不可用。':'{count} works are unavailable.',
  '返回发布结果':'Back to published work', '返回名片':'Back to cards',
});

export async function renderCardDraftStart(r, { api, readMine, owner, current, getDraft, getPreview, commit, render, esc, notify, go, previewCurrent, replace = go }) {
  const workId = r.params.get('addWork'), cardId = r.params.get('editCard');
  if (r.params.has('addWork') && (!isPublicWorkId(workId) || r.params.has('editCard'))) throw Object.assign(Error(t('这件作品当前不可加入名片。')), { status: 404 });
  if (r.params.has('editCard') && !isCardId(cardId)) throw Object.assign(Error(t('这张名片不可编辑。')), { status: 404 });
  const [works, result] = await Promise.all([readMine(), api(cardId ? '/api/cards/' + encodeURIComponent(cardId) : '/api/cards/me').catch(error => {
    if (!cardId && error.status === 404) return { card: null };
    throw error;
  })]);
  if (!current()) return;
  const work = workId ? works.find(item => item.id === workId && item.authorId === owner && !item.archivedAt) : null;
  if (result.card && result.card.authorId !== owner) throw Object.assign(Error(t('这张名片不可编辑。')), {status:404});
  const card = result.card || null;
  if (workId && !work) throw Object.assign(Error(t('这件作品当前不可加入名片。')), { status: 404 });
  if (cardId && (!card || card.id !== cardId)) throw Object.assign(Error(t('这张名片不可编辑。')), { status: 404 });
  if (cardId) {
    const plan = planCardEdit({card,works,ownerId:owner,draft:getDraft(),preview:getPreview()});
    if (plan.error) throw Object.assign(Error(t('这张名片不可编辑。')), {status:404});
    commit(plan.draft);
    const notices=[earlierTemplateNotice(card)];
    if(plan.removedCount)notices.push(t('{count} 件作品已不可用。',{count:plan.removedCount}));
    if(notices.some(Boolean))notify(notices.filter(Boolean).join(' '));
    replace(plan.draft.ids.length?'/cards/me/template':'/cards/me');return;
  }
  // Publication never resumes or mutates an unfinished card.
  let started = false;
  const begin = source => {
    if (started || !current()) return;
    const plan = planCardAddition({workId, works, ownerId:owner, card, source});
    if (plan.error) {
      notify(t('这件作品当前不可加入名片。'));
      return;
    }
    started = true;
    if (commit(plan.draft,workId) === false) {started=false; return;}
    replace(source==='new'?'/cards/me/template':'/cards/me');
  };
  if (!card) return begin('new');
  const removed = card ? planCardAddition({ workId, works, ownerId: owner, card, source: 'card' }).removedCount : 0;
  // Continuing from a card saved with an earlier layout makes a city card.
  const earlier = earlierTemplateNotice(card);
  const back = workId ? '#/published/' + encodeURIComponent(workId) : '#/card/' + encodeURIComponent(cardId);
  const ids = card?.workIds ?? card?.works?.map(item => item.id) ?? [];
  const count = ids.length;
  const included = ids.includes(workId);
  const viewOnly = card && (included || count >= 30 || removed > 0);
  const viewUrl = viewOnly ? '#/cards/' + encodeURIComponent(card.id) +
    (included ? '?focusWork=' + encodeURIComponent(workId) : '') : '';
  const summary = included ? t('已在名片中') : count >= 30 ? t('已满 30 件')
    : removed ? t('有作品不可用') : t('把这件作品加入原来的名片');
  const thumbnail = item => {
    const url = item?.coverUrl;
    if (typeof url === 'string' && /^\/media\/[\w-]+$/.test(url)) return `<img alt="" src="${esc(url)}">`;
    return `<span>${esc(Array.from(item?.name || '·')[0])}</span>`;
  };
  const existing = (card?.works || []).filter(item => item.id !== workId).slice(0, 2);
  const samples = viewOnly && !included ? (card.works || []).slice(0,3)
    : [...existing,card?.works?.find(item => item.id === workId) || work];
  const choice = (source, label, detail, samples) => {
    const view = source === 'card' && viewOnly;
    const action = view ? `a href="${esc(viewUrl)}"` : `button type="button" data-add-source="${source}"`;
    return `<${action} class="card-source">
    <span class="source-art" aria-hidden="true">${samples.map(thumbnail).join('')}</span>
    <span class="source-copy"><strong>${t(label)}</strong><small class="${view ? 'source-status' : 'source-hint'}">${esc(detail)}</small></span><span aria-hidden="true" class="source-arrow">→</span></${view ? 'a' : 'button'}>`;
  };
  if (!render(`<div class="page narrow card-start-page">
    <a class="back" href="${esc(back)}"><span aria-hidden="true">←</span> ${t('返回发布结果')}</a>
    <header><h1>${esc(work.name)}</h1></header>
    <div class="card-start-options">
      ${card ? choice('card',viewOnly?'查看当前名片':'加入现有名片',summary,samples) : ''}
      ${choice('new','新建名片',t('只用这件作品做一张新名片'),[work])}
    </div>
    ${removed && !included && count < 30 ? `<p>${t('原名片有 {count} 件作品不可用，恢复后可加入。', { count: removed })} <a class="text-link" href="#${archivedWorksPath}">${t('查看归档')}</a></p>` : ''}
    ${earlier ? `<p>${esc(earlier)}</p>` : ''}
    <p id="card-addition-error" class="error" role="alert"></p></div>`)) return;
  document.querySelectorAll('[data-add-source]').forEach(button => button.addEventListener('click', () => {
    if (!current()) return;
    if (button.dataset.addSource === 'card' && card && previewCurrent) {
      previewCurrent(card.id, workId);
      return;
    }
    if (button.dataset.addSource === 'new' || button.dataset.addSource === 'card') begin(button.dataset.addSource);
  }));
}
