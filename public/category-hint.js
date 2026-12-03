import { t, registerMessages } from './i18n.js';
import { suggestCategory, mismatchFrom } from './category-check.js';
import { workCategoryLabel } from './work-categories.js';
import './discovery-messages.js';   // category names in English

// The note under the category field on the publish page: when the chosen category clearly disagrees with
// the selected file, say why and offer both ways out. It never blocks publishing and never changes the
// category by itself. Once the creator keeps their choice for a file, it stays quiet about that pair.
registerMessages({
  '看起来更像「{category}」：{reasons}。': 'This looks more like “{category}”: {reasons}.',
  '改成「{category}」': 'Change to “{category}”', '仍按「{category}」发布': 'Keep “{category}”', '；': '; ',
  '有键盘操作': 'keyboard controls', '用到了手柄或鼠标锁定': 'gamepad or pointer lock', '用了游戏引擎': 'a game engine',
  '会上报游戏结果': 'it reports a game result', '出现了得分、关卡、结束这类用词': 'words like score, level and game over',
  '有导航、页眉页脚这样的页面结构': 'navigation, header and footer', '分成了多个带标题的段落': 'several titled sections',
  '有大段可读的文字': 'long readable text', '有成段可读的文字': 'paragraphs of readable text', '出现了关于、联系、作品集这类用词': 'words like about, contact and portfolio',
  '画面会动，但没有输赢': 'it moves, but there is nothing to win', '可以用鼠标或手指拨弄': 'it reacts to the pointer',
  '有滑杆、取色这类调节控件': 'sliders or colour pickers', '用到了声音、摄像头或着色器': 'sound, camera or shaders', '出现了模拟、生成、画板这类用词': 'words like simulation, generator and canvas',
});

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Enough to tell one selected file from another without reading it.
export const fileKey = file => file ? [file.name, file.size, file.lastModified].join(':') : '';

export function categoryHintMarkup(mismatch, chosen) {
  if (!mismatch) return '';
  const suggested = t(workCategoryLabel(mismatch.suggestion)), current = t(workCategoryLabel(chosen));
  const reasons = mismatch.reasons.map(reason => t(reason)).join(t('；'));
  return `<p class="category-hint-text">${escape(t('看起来更像「{category}」：{reasons}。', { category: suggested, reasons }))}</p><div class="category-hint-actions"><button type="button" class="button small" data-category-accept="${escape(mismatch.suggestion)}">${escape(t('改成「{category}」', { category: suggested }))}</button><button type="button" class="button quiet small" data-category-keep>${escape(t('仍按「{category}」发布', { category: current }))}</button></div>`;
}

// getFile / getCategory read the current draft. setCategory applies a suggestion the creator accepted.
// kept is a plain object stored with the draft: {fileKey: category} pairs the creator has confirmed.
export function mountCategoryHint(root, { getFile, getCategory, setCategory, kept = {}, onKeep = () => {}, read = file => file.text() }) {
  let disposed = false, turn = 0, scanned = { key: '', result: null }, shown = '';
  const draw = html => { if (shown === html) return; shown = html; root.innerHTML = html; root.hidden = !html; };
  async function refresh() {
    const file = getFile(), chosen = getCategory(), key = fileKey(file), mine = ++turn;
    if (disposed) return;
    if (!file || !chosen || kept[key] === chosen) { draw(''); return; }
    if (scanned.key !== key) {
      // The file is read once per selection; only the small result is kept, not its text.
      let result = null;
      try { result = suggestCategory(await read(file)); } catch { /* An unreadable file simply gets no note. */ }
      if (disposed || mine !== turn) return;
      scanned = { key, result };
    }
    draw(categoryHintMarkup(mismatchFrom(scanned.result, chosen), chosen));
  }
  const click = event => {
    const accept = event.target.closest?.('[data-category-accept]'), keep = event.target.closest?.('[data-category-keep]');
    if (accept) { setCategory(accept.dataset.categoryAccept); void refresh(); }
    else if (keep) { const key = fileKey(getFile()), chosen = getCategory(); if (key && chosen) { kept[key] = chosen; onKeep(kept); } draw(''); }
  };
  root.addEventListener('click', click);
  return { refresh, dispose() { disposed = true; root.removeEventListener('click', click); } };
}
