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

// With one design, visitors enter their own card workspace.
export function remixActionLabel() {
  return '制作我的名片';
}

export function cardRemixPath() {
  return '/cards';
}
