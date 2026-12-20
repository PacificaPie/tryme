import { t, registerMessages } from './i18n.js';
import { isPublicWorkId } from './public-card-links.js';

registerMessages({
  '制作你的第一张名片':'Create your first card', '暂不制作':'Not now', '制作名片':'Create card',
  '加入名片': 'Add to card',
  '暂不加入': 'Not now',
});

const eligible = (owner, work) => Boolean(owner && work?.authorId === owner && isPublicWorkId(work.id) && !work.archivedAt);

// Only a successful publication in this document can offer the question. Keeping
// this ephemeral prevents refresh/back/direct links from reopening it; the normal
// card-builder link remains available. Same-route locale changes keep the offer.
export function createPublishedCardPrompt() {
  let pending = null;
  const seen = new Set();
  const key = (owner, work) => JSON.stringify([owner, work?.id]);
  const matches = (owner, work) => eligible(owner, work) && pending?.key === key(owner, work);
  return {
    published(owner, work) {
      if (!eligible(owner, work) || seen.has(key(owner, work))) return false;
      seen.add(key(owner, work));
      pending = { key: key(owner, work), path: '/published/' + encodeURIComponent(work.id) };
      return true;
    },
    onRoute(path) { if (pending && path !== pending.path) pending = null; },
    shouldOffer: matches,
    resolve(owner, work) {
      if (!matches(owner, work)) return false;
      pending = null;
      return true;
    },
  };
}

export function publishedCardChoiceMarkup(owner, work, offered) {
  if (!eligible(owner, work)) return '';
  const action = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="2" y="4" width="20" height="16" rx="3"/><circle cx="8" cy="10" r="2"/><path d="M5 16q3-4 6 0m3-4h5m-2.5-2.5v5"/></svg><span data-card-label>${t('加入名片')}</span><span aria-hidden="true">→</span>`;
  return `<div id="published-card-choice">
    <section class="published-card-prompt" ${offered ? '' : 'hidden'}>
      <div class="published-card-actions">
        <button type="button" class="text-link" data-published-card="later">${t('暂不加入')}</button>
        <button type="button" class="card-cta" data-published-card="add">${action}</button>
      </div>
    </section>
    <p class="published-card-later published-card-actions" ${offered ? 'hidden' : ''}><button type="button" class="text-link" data-skip-first hidden>${t('暂不制作')}</button><a class="card-cta" href="#/cards/me?addWork=${encodeURIComponent(work.id)}&amp;from=published">${action}</a></p>
  </div>`;
}

const dismissed = new WeakSet();
const publishedWorkPath = work => '/studio/works?work=' + encodeURIComponent(work.id);

export function mountPublishedCardChoice(root, { prompt, owner, work, current, go }) {
  if (!root) return;
  root.querySelectorAll('[data-published-card]').forEach(button => button.addEventListener('click', () => {
    if (!current() || !prompt.resolve(owner, work)) return;
    dismissed.add(root);
    root.querySelector('.published-card-prompt').hidden = true;
    const later = root.querySelector('.published-card-later');
    later.hidden = false;
    if (button.dataset.publishedCard === 'add') go('/cards/me?addWork=' + encodeURIComponent(work.id) + '&from=published');
    else go(publishedWorkPath(work));
  }));
}

// Only an explicit empty result should introduce cards. Do not block the work
// preview or alter the action when the account lookup is unavailable.
export async function explainFirstCard(root,{api,current,work,go}){
  if(!root)return;
  let first=true;
  try{
    const result=await api('/api/cards/me',{cache:'no-store'});
    if(result?.card!==null&&!result?.card)return;
    first=result.card===null;
  }catch(error){
    if(error?.status!==404||error.code&&error.code!=='CARD_NOT_FOUND')return;
  }
  if(!current()||!root.isConnected)return;
  const later=root.querySelector('.published-card-later');
  const label=later.querySelector('[data-card-label]');
  label.textContent=first?t('制作名片'):t('加入名片');
  if(dismissed.has(root))return;
  if(later.hidden){
    if(!first)return;
    root.querySelector('[data-published-card="add"] [data-card-label]').textContent=t('制作你的第一张名片');
    root.querySelector('[data-published-card="later"]').textContent=t('暂不制作');
    return;
  }
  if(first)label.textContent=t('制作你的第一张名片');
  const skip=later.querySelector('[data-skip-first]');
  skip.textContent=first?t('暂不制作'):t('暂不加入');
  skip.hidden=false;
  skip.onclick=()=>{
    if(!current()||dismissed.has(root))return;
    dismissed.add(root);
    skip.hidden=true;
    label.textContent=first?t('制作名片'):t('加入名片');
    go(publishedWorkPath(work));
  };
}
