import {hasCardDraft,planCardAddition} from './card-addition.js';

// Editing starts with the saved works/signature, or resumes this card's edits.
// Keep one recoverable draft when switching from other unfinished work.
export function planCardEdit({card,works,ownerId,draft,preview}) {
  if(!card||card.authorId!==ownerId)return {error:'CARD_UNAVAILABLE'};
  const resume=Boolean(card?.id)&&draft?.editingCardId===card.id;
  const plan=planCardAddition({card,works,ownerId,draft,source:resume?'draft':'card'});
  if(plan.error)return plan;
  let previous=draft?.previousDraft;
  if(!resume&&!previous&&hasCardDraft(draft,preview,card)){
    const {previousDraft,...saved}=draft||{};
    previous={draft:structuredClone(saved),preview:structuredClone(preview||null)};
  }
  return {...plan,draft:{...plan.draft,editingCardId:card.id,...previous?{previousDraft:previous}:{}}};
}
