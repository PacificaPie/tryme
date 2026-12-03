import { NEW_CARD_STYLE } from './card-templates.js';
import { registerMessages } from './i18n.js';

registerMessages({
  '用同款制作': 'Use this template',
  '使用这个模板': 'Use this template',
  '制作我的名片': 'Create my card',
  '同款名片': 'Make a card like this',
  '你有未完成的名片草稿。使用同款会开始一份新草稿。': 'You have an unfinished card draft. Using this template will start a new draft.',
});

const text = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';

// This explicit projection is the reuse boundary: a source card's identity,
// content and saved design never spread. Every new card uses the one layout and
// back made now, whichever saved card it starts from.
export function remixStyle() {
  return { ...NEW_CARD_STYLE };
}

export function createRemixDraft(card, user) {
  return {
    ids: [], ...remixStyle(card),
    signature: text(user?.signature, 80),
  };
}

// "Same style" is only true of a card saved with the layout new cards use.
export function remixActionLabel(card) {
  return card?.template === NEW_CARD_STYLE.template ? '用同款制作' : '制作我的名片';
}

export function cardRemixPath(cardId) {
  return '/cards/me?templateFrom=' + encodeURIComponent(String(cardId));
}
