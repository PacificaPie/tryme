import { NEW_CARD_STYLE } from './card-templates.js';

// "The user has an unfinished draft": selected works, a signature or a
// generated preview. A draft is always saved with NEW_CARD_STYLE, so its layout
// and back are never what makes it one; they only tell it apart from a saved
// card that was made with another layout or back.
export function hasCardDraft(draft, preview, savedCard = null) {
  if (draft?.previousDraft) return true;
  const content = (value, style) => JSON.stringify({ ids: value?.ids || value?.workIds || [], template: style?.template || 'wall', signature: value?.signature || '', backStyle: style?.backStyle || 'ink' });
  const references = value => JSON.stringify((value?.works || []).map(work => [work.id, work.versionId, work.metadataId, work.coverUrl]));
  if (savedCard && content(draft, NEW_CARD_STYLE) === content(savedCard, savedCard) && (!preview || references(preview) === references(savedCard))) return false;
  return Boolean(draft?.ids?.length || draft?.signature || preview);
}

// A saved card is an immutable starting point, not an update target. Resolve
// current works again when generating a preview; the server validates at save.
// Whatever the starting point was made with, the next card is a new card: it
// keeps the works and signature and takes the one layout and back made now.
export function planCardAddition({ workId, works, ownerId, draft, card, source = 'draft' }) {
  const available = new Set(works.filter(work => work.authorId === ownerId && !work.archivedAt).map(work => work.id));
  if (!ownerId || (workId && !available.has(workId))) return { error: 'WORK_UNAVAILABLE' };
  let base;
  if (source === 'card') {
    if (!card || card.authorId !== ownerId) return { error: 'CARD_UNAVAILABLE' };
    base = { ids: card.workIds || card.works?.map(work => work.id) || [], signature: card.signature };
  } else if (source === 'new') {
    base = { ids: [], signature: '' };
  } else if (source === 'draft') {
    base = draft || { ids: [], signature: '' };
  } else return { error: 'INVALID_SOURCE' };
  const original = Array.isArray(base.ids) ? [...new Set(base.ids)] : [];
  if (base.update && original.some(id=>!available.has(id))) return {error:'WORK_UNAVAILABLE'};
  const ids = original.filter(id => available.has(id));
  if (workId && !ids.includes(workId)) ids.push(workId);
  if (ids.length > 30) return { error: 'CARD_FULL' };
  return { removedCount: original.filter(id => !available.has(id)).length, draft: {
    ...(base.update?base:{}), ids, template: NEW_CARD_STYLE.template,
    signature: typeof base.signature === 'string' ? base.signature : '',
    backStyle: NEW_CARD_STYLE.backStyle,
  } };
}
