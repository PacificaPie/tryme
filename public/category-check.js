// Guesses which category an uploaded HTML work belongs to, so the publish page can ask before a game is
// filed under websites (or the other way round). Fixed rules over the file's text: no model, no network,
// and never a verdict. The creator's choice always stands; this only decides whether to ask.
//
// suggestCategory(html) → {suggestion:'website'|'game'|null, scores, reasons}
// categoryMismatch(html, chosen) → null, or {suggestion, reasons} when the evidence clearly points elsewhere.
// mismatchFrom(result, chosen) does the same from an earlier suggestCategory result.
//
// Reasons are Chinese message keys for t().
//
// Only categories a creator can still choose are suggested or compared (work-categories.js). The retired one is
// still scored and reported in `scores`, but never suggested, and a choice of it is never questioned.
import { isPickableCategory } from './work-categories.js';

// A bundle is mostly embedded images, audio and models; its markup and code are small. Those are removed first,
// so the code is still read when megabytes of assets come before it. What remains is capped to keep the scan quick.
const SCAN_LIMIT = 4 * 1024 * 1024;
// Done with a plain loop: a regular expression over a run of several megabytes can exhaust the engine's stack.
function withoutEmbeddedData(html) {
  const kept = []; let from = 0, run = -1;
  for (let i = 0; i <= html.length; i++) {
    const c = i < html.length ? html.charCodeAt(i) : 0;
    const encoded = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 43 || c === 47 || c === 61;
    if (encoded) { if (run < 0) run = i; continue; }
    // Code and prose never go a thousand characters without a space or punctuation; base64 does.
    if (run >= 0 && i - run >= 1024) { kept.push(html.slice(from, run)); from = i; }
    run = -1;
  }
  if (!kept.length) return html;
  kept.push(html.slice(from)); return kept.join(' ');
}
const count = (text, pattern, cap = Infinity) => { let n = 0; pattern.lastIndex = 0; while (n < cap && pattern.exec(text)) n++; return n; };
const distinct = (text, patterns) => patterns.reduce((n, pattern) => n + (pattern.test(text) ? 1 : 0), 0);

// Text a visitor would read: scripts, styles and tags removed. Embedded data (base64 images, JSON) is not prose.
function visibleText(html) {
  return html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ').replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ').replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]{0,2000}>/g, ' ').replace(/&[a-z#0-9]{2,8};/gi, ' ').replace(/\s+/g, ' ').trim();
}

const GAME_WORDS = [/得分|分数|score\b/i, /关卡|第\s*\d+\s*关|\blevel\s*\d|\blevels?\b/i, /游戏结束|game\s*over/i, /生命值?|\blives\b|\bhp\b/i, /再来一[次局]|再玩一次|play\s*again|\brestart\b|重新开始/i,
  /最高分|high\s*score|排行榜|leaderboard/i, /玩家|\bplayer\b/i, /敌人|\benem(y|ies)\b|\bboss\b/i, /通关|胜利|you\s*win|\bvictory\b/i, /开始游戏|start\s*game|press\s+(space|enter|any\s+key)/i];
const SITE_WORDS = [/关于我|关于我们|about\s*(me|us)?\b/i, /作品集|portfolio/i, /简历|resume|\bcv\b/i, /联系我?|联系方式|contact/i, /博客|blog|文章/i, /定价|价格|pricing/i,
  /团队|\bteam\b/i, /服务|services?\b/i, /订阅|subscribe|newsletter/i, /版权所有|©|all\s+rights\s+reserved/i];
const TOY_WORDS = [/粒子|particles?\b/i, /可视化|visuali[sz]/i, /模拟|simulat/i, /生成器?|generator|generative/i, /画板|画布|绘画|\bdraw(ing)?\b|\bpaint\b/i, /计算器|calculator/i,
  /转换|converter/i, /合成器|synth|节拍|sequencer/i, /着色器|shader/i, /调色|palette|color\s*picker/i];

export function suggestCategory(input) {
  const html = typeof input === 'string' ? withoutEmbeddedData(input).slice(0, SCAN_LIMIT) : '';
  const scores = { website: 0, game: 0, other: 0 }, reasons = { website: [], game: [], other: [] };
  if (!html) return { suggestion: null, scores, reasons: [] };
  const add = (category, points, reason) => { scores[category] += points; if (reason && !reasons[category].includes(reason)) reasons[category].push(reason); };
  const text = visibleText(html), lower = html.toLowerCase();

  const canvas = /<canvas\b/i.test(html) || /\.getContext\s*\(/.test(html) || /WebGLRenderer|createCanvas\s*\(/.test(html);
  const loop = /requestAnimationFrame\s*\(/.test(html) || /setAnimationLoop\s*\(/.test(html);
  const keyboard = /['"`]key(down|up)['"`]|onkey(down|up)\s*=|\bKey[WASD]\b|Arrow(Left|Right|Up|Down)|\.code\s*===?\s*['"`]Space/.test(html);
  const pointerGame = /requestPointerLock|getGamepads|gamepadconnected/.test(html);
  const pointer = /(pointer|mouse|touch)(move|down|start)|\.onclick\s*=|['"`]click['"`]/.test(html);
  const engine = /\bPhaser\.(Game|Scene)|\bkaboom\s*\(|\bkaplay\s*\(|\bPIXI\.Application|\bMatter\.(Engine|World|Bodies)|\bplanck\.|\bBox2D|\bcc\.game\b|\bEx\.Engine/.test(html);
  const reportsCompletion = /funtrack\s*\.\s*complete\s*\(/.test(html);
  const gameWords = distinct(text + ' ' + lower.slice(0, 400000), GAME_WORDS);

  // ---- game: something moves continuously, the player steers it, and there is something to win or lose
  if (canvas && loop) add('game', 1, null);
  if (keyboard) add('game', 1.5, '有键盘操作');
  if (pointerGame) add('game', 1.5, '用到了手柄或鼠标锁定');
  if (engine) add('game', 2.5, '用了游戏引擎');
  if (reportsCompletion) add('game', 2, '会上报游戏结果');
  if (gameWords >= 2) add('game', Math.min(3, gameWords * 0.6), '出现了得分、关卡、结束这类用词');

  // ---- website: structure and prose
  const landmarks = distinct(html, [/<nav\b/i, /<header\b/i, /<footer\b/i, /<main\b/i, /<article\b/i]);
  const sections = count(html, /<section\b/gi, 12), headings = count(html, /<h[23]\b/gi, 20);
  const anchors = count(html, /<a\b[^>]{0,300}\bhref\s*=\s*["']#[\w-]/gi, 12), external = count(html, /<a\b[^>]{0,300}\bhref\s*=\s*["']https?:/gi, 20);
  const siteWords = distinct(text, SITE_WORDS);
  if (landmarks >= 2) add('website', Math.min(2, landmarks * 0.6), '有导航、页眉页脚这样的页面结构');
  if (sections >= 3 || headings >= 4) add('website', 1.2, '分成了多个带标题的段落');
  if (anchors >= 2) add('website', 0.8, null);
  if (external >= 3) add('website', 0.6, null);
  if (text.length >= 4000) add('website', 2.5, '有大段可读的文字');
  else if (text.length >= 1500) add('website', 1.5, '有成段可读的文字');
  if (siteWords >= 2) add('website', Math.min(2, siteWords * 0.5), '出现了关于、联系、作品集这类用词');
  if (/<form\b|mailto:/i.test(html)) add('website', 0.5, null);

  // ---- interactive piece: something to play with, nothing to win
  const controls = distinct(html, [/type\s*=\s*["']?range/i, /type\s*=\s*["']?color/i, /<select\b/i, /<textarea\b/i, /type\s*=\s*["']?file/i]);
  const media = distinct(html, [/AudioContext|webkitAudioContext/, /getUserMedia|mediaDevices/, /gl_FragColor|gl_Position|WebGL2?RenderingContext|ShaderMaterial/, /\bnew\s+p5\b|\bfunction\s+setup\s*\(\s*\)[\s\S]{0,4000}function\s+draw\s*\(/]);
  const toyWords = distinct(text + ' ' + lower.slice(0, 200000), TOY_WORDS);
  if (canvas && loop && !keyboard && gameWords < 2) add('other', 2, '画面会动，但没有输赢');
  if (canvas && loop && pointer && gameWords < 2) add('other', 1, '可以用鼠标或手指拨弄');
  if (controls >= 1) add('other', Math.min(1.5, controls * 0.75), '有滑杆、取色这类调节控件');
  if (media >= 1) add('other', Math.min(2, media), '用到了声音、摄像头或着色器');
  if (toyWords >= 1) add('other', Math.min(1.5, toyWords * 0.6), '出现了模拟、生成、画板这类用词');
  // A page that is mostly a canvas is not a website, however many words its code contains.
  if (canvas && loop && text.length < 600) scores.website = Math.max(0, scores.website - 1.5);
  // A site with a small decorative animation is still a site.
  if (text.length >= 1500 && landmarks >= 2 && !keyboard && !engine) scores.game = Math.max(0, scores.game - 1);

  const ranked = Object.entries(scores).filter(([id]) => isPickableCategory(id)).sort((a, b) => b[1] - a[1]), [best, top] = ranked[0], margin = top - ranked[1][1];
  // Below this there is too little to go on; too close a call is not worth interrupting anyone for.
  const suggestion = top >= 3 && margin >= 1.5 ? best : null;
  return { suggestion, scores, reasons: suggestion ? reasons[suggestion].slice(0, 3) : [] };
}

// From a result of suggestCategory, so a file is scanned once however often the chosen category changes.
export function mismatchFrom(result, chosen) {
  if (!result || !isPickableCategory(chosen)) return null;
  if (!result.suggestion || result.suggestion === chosen) return null;
  // Only speak up when the chosen category has little going for it as well.
  if (result.scores[chosen] >= result.scores[result.suggestion] - 1.5) return null;
  return { suggestion: result.suggestion, reasons: result.reasons };
}
export const categoryMismatch = (html, chosen) => mismatchFrom(suggestCategory(html), chosen);
