// Stable keys for storage and AI. Order also backs the existing PC mood=1…6 links.
export const gameplayLabels = Object.freeze({
  casual:'轻松解压', action:'挑战手速', puzzle:'动动脑筋',
  party:'和朋友玩', simulation:'模拟经营', story:'沉浸剧情'
});
export const isGameplay = key => typeof key === 'string' && Object.hasOwn(gameplayLabels,key);

// An explicit blank is also a creator decision. Never carry a model guess across sources.
export function suggestGameplay(draft, key) {
  if (draft.gameplayManual || (draft.gameplay && !draft.gameplayAI)) return false;
  const value = isGameplay(key) && (!draft.category || draft.category==='game') ? key : '';
  if ((draft.gameplay || '') === value) return false;
  draft.gameplay = value;
  draft.gameplayAI = Boolean(value);
  return true;
}
