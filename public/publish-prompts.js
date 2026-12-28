// Prompts a creator can paste into their own AI assistant, together with their
// project, to get something this platform can accept. Every rule below is a
// real one: the sandbox and CSP of /game/:versionId (lib/funtrack/rules.mjs),
// the upload limits (public/import-status.js) and the repository builder
// (scripts/repo-builder.mjs, scripts/build-toolkit/). tests/publish-prompts.test.mjs
// pins the numbers to those sources. Do not add a rule here that the code does
// not enforce, or promise a feature the platform does not have.
import { t, getLocale, registerMessages } from './i18n.js';
import { uploadMaxBytes, repositoryMaxBytes } from './import-status.js';
import { SAVE_MAX_BYTES } from './game-save-rules.js';
import { NAME_MAX } from './publication-fields.js';
import { AGENT_HANDOFF } from './agent-handoff-rules.js';
import { COVER_MAX_BYTES } from './cover-limits.js';
import { CAPTURE_SIZE } from './cover-capture-agent.js';
import { PICKABLE_CATEGORIES } from './work-categories.js';

const MiB = 1024 * 1024;
export const PROMPT_SOURCES = Object.freeze(['html', 'folder', 'github']);
// Mirrors of the builder's limits, which live outside public/ and cannot be imported here.
// They are in MiB; the prompts state each as the same number of MB, a little under the real limit,
// so creators see one unit everywhere.
export const PROMPT_FACTS = Object.freeze({
  htmlMiB: 100000000 / MiB,
  archiveMiB: 64, unpackedMiB: 256, fileMiB: 100000000 / MiB, entries: 5000,
  viteFrom: 5, viteTo: 7, lockfiles: [2, 3], installMinutes: 4, buildMinutes: 3, totalMinutes: 8,
  assetTypes: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'avif', 'woff', 'woff2', 'ttf', 'otf', 'mp3', 'ogg', 'wav', 'mp4', 'webm'],
  // What a work may keep with a player's account (public/game-save-rules.js).
  saveKB: SAVE_MAX_BYTES / 1024,
});

registerMessages({
  '让 AI 帮你打包': 'Let your AI package it',
  '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它整理成一个能直接上传的 HTML 文件。': 'Send this prompt with your project to Claude, ChatGPT, Cursor or Codex to get one HTML file you can upload here.',
  '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它整理成一个能在这里上传的文件夹。': 'Send this prompt with your project to Claude, ChatGPT, Cursor or Codex to get a folder you can upload here.',
  '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它把仓库整理成能从 GitHub 导入的样子。': 'Send this prompt with your project to Claude, ChatGPT, Cursor or Codex to make the repository ready for GitHub import.',
  '复制提示词': 'Copy prompt', '已复制': 'Copied', '查看提示词': 'View prompt', '给 AI 的提示词': 'Prompt for your AI',
  '已复制。把它和你的项目一起发给 AI 就行。': 'Copied. Send it to your AI together with your project.',
  '没能自动复制。提示词已展开并选中，请手动复制。': 'Could not copy automatically. The prompt is open and selected; copy it manually.',
});

const INTRO = {
  html: '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它整理成一个能直接上传的 HTML 文件。',
  folder: '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它整理成一个能在这里上传的文件夹。',
  github: '把提示词和你的项目一起发给 Claude、ChatGPT、Cursor 或 Codex，让它把仓库整理成能从 GitHub 导入的样子。',
};

// What the sandbox denies, observed in Chrome with the real GAME_CSP.
const sandbox = {
  'zh-CN': facts => `- 运行时禁止网络请求：未在打包时转换的 fetch、XMLHttpRequest、WebSocket 都会失败。同目录文件也需要先内嵌；直接上传 HTML 或 GitHub 导入时，请把数据写进脚本。
- 不能在运行时再加载代码：动态 import()、动态插入 <script src>、Web Worker、Service Worker 都不行。
- 只能用 localStorage 存数据。sessionStorage 可以用，但不会保存；IndexedDB 和 cookie 一访问就报错，不要用。
- alert、confirm、prompt 不会弹出，请用页面里的提示代替。
- <form> 提交没有反应（不触发 submit 事件），请用按钮的 click 事件和输入框的 keydown 事件。
- eval、new Function、WebAssembly 会被拦截。
- 不能打开新窗口、不能跳转到其他页面、不能用 iframe，也调用不了浏览器的全屏接口（TryMe 自带全屏按钮）。
- 页面地址由 TryMe 决定，不要用依赖网址路径或 # 的前端路由；用页面内的状态来切换界面。
- 不要把密钥、令牌或密码写进文件。`,
  en: facts => `- Runtime network requests are blocked: fetch calls not converted during packing, XMLHttpRequest and WebSocket fail. Files beside the page must also be embedded. For direct HTML upload or GitHub import, put data in the script.
- No code can be loaded at run time: dynamic import(), injected <script src>, Web Workers and Service Workers do not work.
- localStorage is the only storage. sessionStorage works but is not kept. IndexedDB and cookies throw an error as soon as they are accessed; do not use them.
- alert, confirm and prompt do not open. Show messages inside the page instead.
- Submitting a <form> does nothing and no submit event fires. Use button click handlers and keydown on inputs.
- eval, new Function and WebAssembly are blocked.
- No new windows, no navigation to another page, no iframes, and the browser fullscreen API is unavailable (TryMe has its own fullscreen button).
- TryMe decides the page address. Do not use a client-side router that depends on the URL path or the # fragment; switch screens with in-page state.
- Never put secret keys, tokens or passwords in the files.`,
};

// Asked before any change: what the creator decides is not the AI's to guess.
const check = {
  'zh-CN': f => `一、先检查，问完我再动手
- 联网和多人：检查作品是否要连服务器才能玩，比如联网对战、多人游戏、登录、在线排行榜、调用接口或 AI、从网上加载数据。用单个 HTML 文件、文件夹或 GitHub 上传的作品在 TryMe 里不能联网，这些功能都会失效。如果有，先停下来告诉我是哪些功能、去掉后还能不能玩。这类作品要先部署到自己的网站，再在 TryMe 选「已有网站」发布。不要为了能上传就删掉这些功能，也不要用假数据冒充。
- 存档：检查作品有没有存档（保存进度、分数或设置）。
  - 有：确认它用 localStorage 存。用了 IndexedDB 或 cookie 的，改成 localStorage。改完这一项就算通过。
  - 没有：问我要不要加存档。我说要再加，我说不要就不加。
  - 存档用 localStorage：TryMe 会让它跟着玩家的账号保存，下次打开、换一台设备都还在。整份存档不能超过 ${f.saveKB} KB，所以只存必要的进度（关卡、分数、设置），并在过关这样的节点保存，不要每一帧都写。读写要用 try/catch 包住。`,
  en: f => `1. Check first, and ask me before you change anything
- Network and multiplayer: check whether the work needs a server to play, for example online matches, multiplayer, sign-in, online leaderboards, calls to an API or an AI, or data loaded from the web. Works uploaded as one HTML file, a folder or from GitHub have no network access on TryMe, so all of these stop working. If the work has any, stop and tell me which features they are and whether it is still playable without them. Such a work has to be deployed on its own site first and published on TryMe with the "Live website" source. Do not remove these features just to make the upload work, and do not fake them with made-up data.
- Saves: check whether the work saves anything (progress, scores or settings).
  - If it does: make sure it saves with localStorage. If it uses IndexedDB or cookies, switch to localStorage. Once that holds, this check passes.
  - If it does not: ask me whether to add saving. Add it only if I say yes; if I say no, leave it out.
  - Save with localStorage: TryMe keeps it with the player's account, so progress is still there next time and on another device. The whole save must stay under ${f.saveKB} KB, so store only what is needed (level, score, settings) and save at moments such as finishing a level, not every frame. Wrap reads and writes in try/catch.`,
};

const quality = {
  'zh-CN': '- 保持作品原样：帧率、分辨率、画质、音质、素材、关卡和玩法都和原来一样。不要为了变小而降帧、降分辨率、压缩画质或音质、删关卡或功能。只有实测超过上限时，才先无损清理用不到的素材、重复文件和无用的构建内容；还是超，就停下来告诉我超了多少、有哪些可选的取舍，等我决定。',
  en: '- Keep the work as it is: the same frame rate, resolution, visual quality, audio quality, assets, levels and gameplay. Do not lower the frame rate or resolution, compress images or audio, or delete levels or features to make it smaller. Only if the measured output exceeds the limit, first remove unused assets, duplicate files and unused build output without loss. If it is still too large, stop and tell me by how much and which tradeoffs are possible, and wait for my decision.',
};

const experience = {
  'zh-CN': f => `- 电脑和手机都要能用：在 1280×800 的电脑窗口和 390×844 的手机竖屏里都能完整显示、正常操作，支持触摸。
- 打开后的第一屏就要有内容，并且有明确的开始方式。${f.cover??'封面由我手动上传或用 AI 制作。'}
- （可选）一局结束时调用一次 window.funtrack?.complete({ score: 分数, label: "一句话结果" })，TryMe 会记录这次结果并显示分数。在本地直接打开时没有这个对象，所以要用 ?. 。`,
  en: f => `- It must work on desktop and phone: fully visible and usable in a 1280×800 desktop window and on a 390×844 portrait phone screen, with touch support.
- The first screen must show content and a clear way to start. ${f.cover??'I will upload a cover or create one with AI.'}
- Optional: when a round ends, call window.funtrack?.complete({ score: number, label: "one-line result" }) once. TryMe records the result and shows the score. The object does not exist when the file is opened locally, hence the ?. .`,
};

// Checks the AI runs on what it hands over. Each is something it can actually do.
const selfCheck = {
  'zh-CN': f => `每一项都要实际做，不能只凭代码推断：
- 打开试玩：${f.open}第一屏有内容，能按正常玩法玩完一局，浏览器控制台没有报错。
- 搜索产物：没有以 http:// 或 https:// 开头、会被加载的外部地址（SVG 的 xmlns 这类命名空间不算），也没有 eval、new Function、import(、new Worker、WebAssembly、indexedDB、document.cookie。
- 量大小：${f.measure}不超过 ${f.limit}。
- 对比原作品：帧率、分辨率、画质、音效、关卡和玩法都和原来一样。
- 手机：把浏览器窗口调成 390×844 竖屏再试一次，能完整显示，能用触摸操作。`,
  en: f => `Actually do each one; do not infer the result from the code:
- Play it: ${f.open} The first screen shows content, a full round can be played the normal way, and the browser console shows no errors.
- Search the output: no external address starting with http:// or https:// that would be loaded (namespaces such as an SVG xmlns do not count), and no eval, new Function, import(, new Worker, WebAssembly, indexedDB or document.cookie.
- Measure it: ${f.measure} It must not exceed ${f.limit}.
- Compare with the original: the same frame rate, resolution, visual quality, sound, levels and gameplay.
- Phone: resize the browser window to a 390×844 portrait screen and try again; everything is visible and works by touch.`,
};

const report = {
  'zh-CN': extra => `做完后请告诉我：
- 第一步的检查结果：有没有联网或多人功能，存档是怎么处理的。
- 交付前自检每一项的结果；没通过的写明原因。
- 最终大小，${extra}。
- 是否完整保留了画质、音频和玩法，以及还需要我决定的取舍。`,
  en: extra => `When you finish, tell me:
- The result of step 1: whether the work has network or multiplayer features, and what you did about saves.
- The result of each pre-delivery check; for any that failed, say why.
- The final size, and ${extra}.
- Whether visual quality, audio and gameplay are fully preserved, and any tradeoffs awaiting my decision.`,
};

const prompts = {
  html: {
    'zh-CN': f => `请把这个项目整理成一个可以直接上传到 TryMe 的 HTML 文件（index.html）。TryMe 会把作品放进一个不能联网的沙箱里运行。请按下面的顺序做：第一步问完我再动手，交付前逐项自检。

${check['zh-CN'](f)}

二、只交付一个文件
- 所有 CSS 写进 <style>，所有 JavaScript 写进页面里的 <script>，图片、字体、音频、视频都转成 data: 地址（base64）内嵌。
- 不要引用任何其他文件、外部网址、CDN 或在线字体。
- 文件用 UTF-8 编码，以 <!doctype html> 开头。
- 最终 HTML 文件不能超过 ${f.limit}。${f.units}
${quality['zh-CN']}

三、沙箱里的限制
${sandbox['zh-CN'](f)}

四、体验
${experience['zh-CN'](f)}

五、交付前自检
${selfCheck['zh-CN']({...f,open:'在浏览器里直接双击打开这个 HTML 文件。',measure:'看文件的实际字节数，'})}

${report['zh-CN']('内嵌了哪些资源')}`,
    en: f => `Turn this project into one HTML file (index.html) that can be uploaded to TryMe as it is. TryMe runs each work in a sandbox with no network access. Work in this order: ask me what step 1 asks before you change anything, and run every check before you deliver.

${check.en(f)}

2. Deliver a single file
- Put all CSS in <style>, all JavaScript in <script> elements inside the page, and embed images, fonts, audio and video as data: URLs (base64).
- Do not refer to any other file, external URL, CDN or web font.
- Encode the file as UTF-8 and begin it with <!doctype html>.
- The final HTML file must not exceed ${f.limit}. ${f.units}
${quality.en}

3. Limits of the sandbox
${sandbox.en(f)}

4. Experience
${experience.en(f)}

5. Check before you deliver
${selfCheck.en({...f,open:'Open the HTML file directly in a browser.',measure:'Read the file\'s actual size in bytes.'})}

${report.en('which assets you embedded')}`,
  },
  // The creator copies this one into an Agent on their own computer; it packs the work as the html prompt does and uploads it with curl.
  agent: {
    'zh-CN': f => `请把这个项目发布到 TryMe（${f.host}）。先按一到五整理成一个 HTML 文件，再按六上传。第一步问完我再动手，交付前逐项自检。

${check['zh-CN'](f)}

二、只交付一个文件
- 所有 CSS 写进 <style>，所有 JavaScript 写进页面里的 <script>，图片、字体、音频、视频都转成 data: 地址（base64）内嵌。
- 不要引用任何其他文件、外部网址、CDN 或在线字体。
- 文件用 UTF-8 编码，以 <!doctype html> 开头，文件名用 index.html。
- 最终 HTML 文件不能超过 ${f.limit}。${f.units}
${quality['zh-CN']}

三、沙箱里的限制
${sandbox['zh-CN'](f)}

四、体验
${experience['zh-CN']({...f,cover:'封面按第六步处理。'})}

五、交付前自检
${selfCheck['zh-CN']({...f,open:'在浏览器里直接双击打开这个 HTML 文件。',measure:'看文件的实际字节数，'})}

六、上传到 TryMe
- 准备三项文字：作品名（不超过 ${f.nameMax} 字）、一句话介绍（一句话，${f.descWords} 字以内，说清楚这是什么、怎么玩）、分类（${f.categories.map(id=>`${id === 'game' ? '游戏' : '网站'}填 ${id}`).join('，')}）。
- 游戏要检查实际操作方式。结合我的说明和项目实现，分别验证键鼠和触屏能否完成主要玩法。两端都可玩就传 devices=both，仅电脑传 desktop，仅手机传 mobile。不能只看封面或页面能缩放就判断支持手机。不确定时先问我。网站省略 devices 和 portrait。
- 先在本游戏项目和我指定的目录找作者已有的封面，核对文件名、内容和宽高比。电脑横图（16:10，例如 ${f.cover_size}）用 cover，手机竖图（3:4，例如 900×1200）用 portrait。双端游戏有两张就必须在同一次请求中都传，单端只传对应的图片，网站只传 cover。优先原图，不要用截图替换现成封面，不要上传无关文件。有多个候选无法确定时先问我。
- 缺图时才尝试为对应端截图，无法截图就省略该文件参数并告诉我，不要因此改掉设备选择。每张用 PNG、JPEG 或 WebP，不超过 ${f.coverLimit}。
- 运行下面这一行命令上传（Windows 请把 curl 换成 curl.exe）：

${f.command}

把方括号连同里面的内容一起换掉。上面示例中的两个图片文件名都要换成实际路径，删除不适用的参数。JPEG、WebP 分别使用 image/jpeg、image/webp，type 必须和真实格式一致。文字用 --form-string 传，开头是 @ 或 < 也不会被当成文件。
- 文件大时上传要几分钟甚至更久：给这条命令留足运行时间，等它返回再继续，不要中途打断。
- 返回 "ok":true 就是传好了，告诉我设备选择和实际上传的封面文件名。返回 error 时按 message 改好再传，同一个码可以再试。
- 这个码 ${f.codeHours} 小时内有效，传成功一次就失效。不要把它写进项目文件或提交到仓库。

${report['zh-CN']('内嵌了哪些资源，以及上传返回的结果')}`,
    en: f => `Publish this project to TryMe (${f.host}). First turn it into one HTML file following steps 1 to 5, then upload it as step 6 says. Ask me what step 1 asks before you change anything, and run every check before you deliver.

${check.en(f)}

2. Deliver a single file
- Put all CSS in <style>, all JavaScript in <script> elements inside the page, and embed images, fonts, audio and video as data: URLs (base64).
- Do not refer to any other file, external URL, CDN or web font.
- Encode the file as UTF-8, begin it with <!doctype html>, and name it index.html.
- The final HTML file must not exceed ${f.limit}. ${f.units}
${quality.en}

3. Limits of the sandbox
${sandbox.en(f)}

4. Experience
${experience.en({...f,cover:'Handle the cover as step 6 says.'})}

5. Check before you deliver
${selfCheck.en({...f,open:'Open the HTML file directly in a browser.',measure:'Read the file\'s actual size in bytes.'})}

6. Upload to TryMe
- Prepare three texts: the work's name (at most ${f.nameMax} characters), a one-sentence description (one sentence, within ${f.descWords} characters, saying what it is and how to play), and the category (${f.categories.map(id=>`${id === 'game' ? 'a game' : 'a website'}: ${id}`).join('; ')}).
- For games, use my instructions and the implementation to verify the core controls with mouse/keyboard and touch. Send devices=both when both work, desktop for computer only or mobile for phone only. Never infer phone support from a cover or a resizable layout. Ask me if unclear. For websites omit devices and portrait.
- Look for existing artwork in this project and any folder I specify first. Check filenames, content and dimensions. Send the desktop image (16:10, e.g. ${f.cover_size}) as cover and the phone image (3:4, e.g. 900×1200) as portrait. For both, include both available files in the same request. For a single device include only its own image. For websites use cover only. Prefer original artwork over screenshots. Never upload unrelated files. Ask if candidates are ambiguous.
- Only capture a screenshot for a missing image. If unavailable, omit that file argument and tell me. Keep the supported devices unchanged. Each image must be PNG, JPEG or WebP up to ${f.coverLimit}.
- Run this single command to upload (on Windows, replace curl with curl.exe):

${f.command}

Replace each [placeholder], brackets included. Use the actual paths for both images. Delete inapplicable arguments. Match each real image format with image/png, image/jpeg or image/webp. Always pass text with --form-string.
- A large file takes minutes to upload, sometimes longer: give this command enough time to run, wait for it to return, and do not interrupt it.
- "ok":true means it is uploaded. Report the supported devices and the exact filenames of the images uploaded. If it returns an error, fix what its messageEn says and upload again; the same code can be tried again.
- This code is valid for ${f.codeHours} hours and stops working after one successful upload. Do not write it into project files or commit it to a repository.

${report.en('which assets you embedded, and the result the upload returned')}`,
  },
  folder: {
    'zh-CN': f => `请把这个项目整理成一个可以上传到 TryMe 的静态文件夹。我会在 TryMe 的发布页选择这个文件夹，浏览器会自动把里面的文件合并成一个 HTML，再放进不能联网的沙箱里运行。请按下面的顺序做：第一步问完我再动手，交付前逐项自检。

${check['zh-CN'](f)}

二、文件夹的样子
- 选择实际构建完成的入口页面。自动优先根目录 index.html / index.htm，其次是唯一的 dist、build、out、public 或 docs 目录下的 index 页面；也支持唯一的其他 HTML（例如 dist/artifact.html）。有多个候选时在发布页选择正确入口。整件作品是一个页面，不要链接到别的 HTML 页面。
- 只放可以直接运行的静态文件：HTML、CSS、JavaScript、图片、字体、音频、视频。如果项目用了 TypeScript、JSX、Vue、Sass 等需要构建的东西，请先构建，只交付构建结果（比如 dist 文件夹里的内容），不要交付源码和 node_modules。
- 所有引用都用相对路径（比如 css/style.css、img/hero.png），而且要写成完整的固定路径。不要用代码拼接路径："img/" + name + ".png" 这样加载的文件不会被合并进去。脚本里的路径从所选 HTML 入口所在的位置算起。
- 不要引用任何外部网址、CDN 或在线字体；需要的库和字体下载到文件夹里再引用。
- JavaScript 用普通的 <script src> 引入。如果用了构建工具，请把脚本打成一个文件并关闭代码分割；脚本之间不要用 import 互相加载。
- 文件夹上传支持无额外选项的 fetch("levels.json")：固定路径的 JSON、TXT、CSV、TSV 会转换成内嵌 Response，支持 json()、text()、arrayBuffer()，不发网络请求。不要自定义 fetch；动态路径、Request 对象、额外选项和其他格式请手动预加载。Response.url 为空；不要依赖网络响应元数据。此转换只用于文件夹上传。
- 所有文本文件用 UTF-8 编码。
- 合并后的 HTML 不能超过 ${f.limit}。${f.units}图片、音频等素材内嵌后会变大约三分之一，所以要实测打包后的总字节数，不要把文件夹大小当作最终大小。
${quality['zh-CN']}

三、沙箱里的限制
${sandbox['zh-CN'](f)}

四、体验
${experience['zh-CN'](f)}

五、交付前自检
${selfCheck['zh-CN']({...f,open:'在文件夹里启动一个本地静态服务器（比如 npx serve），用浏览器打开入口页面（直接双击打开时，浏览器会拦下读取本地文件的 fetch）。',measure:'文本文件的字节数加上图片、音频等素材字节数的 4/3，'})}

${report['zh-CN']('文件夹里有哪些文件')}`,
    en: f => `Turn this project into a static folder that can be uploaded to TryMe. I will choose the folder on the TryMe publish page; the browser then merges its files into one HTML file, which runs in a sandbox with no network access. Work in this order: ask me what step 1 asks before you change anything, and run every check before you deliver.

${check.en(f)}

2. Shape of the folder
- Choose the actual built entry page. Automatic selection prefers root index.html / index.htm, then the only index page under dist, build, out, public or docs; a single other HTML page (such as dist/artifact.html) also works. Choose the correct entry on the publish page when there are multiple candidates. The work is one page; do not link to other HTML pages.
- Include only static files that run as they are: HTML, CSS, JavaScript, images, fonts, audio and video. If the project uses TypeScript, JSX, Vue, Sass or anything else that needs a build, build it first and deliver only the output (for example the contents of dist), without source files or node_modules.
- Use relative paths everywhere (css/style.css, img/hero.png) and write each one out in full. Do not build paths in code: a file loaded as "img/" + name + ".png" is not merged in. Paths in scripts are relative to the selected HTML entry.
- Do not refer to any external URL, CDN or web font. Download the libraries and fonts into the folder and refer to those copies.
- Load JavaScript with plain <script src>. If you use a build tool, produce a single script file with code splitting off; scripts must not import each other.
- Folder upload converts fetch("levels.json") with no extra options into an embedded Response for fixed-path JSON, TXT, CSV and TSV. json(), text() and arrayBuffer() work without networking. Do not define a custom fetch; preload dynamic paths, Request objects, extra options and other formats yourself. Response.url is empty; do not depend on network response metadata. This conversion applies only to folder upload.
- Encode every text file as UTF-8.
- The merged HTML must not exceed ${f.limit}. ${f.units} Images, audio and other assets grow by about one third when embedded, so measure the packed byte count rather than treating the folder size as the output size.
${quality.en}

3. Limits of the sandbox
${sandbox.en(f)}

4. Experience
${experience.en(f)}

5. Check before you deliver
${selfCheck.en({...f,open:'Start a local static server in the folder (for example npx serve) and open the entry page in a browser (opened by double-click, the browser blocks fetch of local files).',measure:'Add the bytes of the text files to 4/3 of the bytes of images, audio and other assets.'})}

${report.en('which files are in the folder')}`,
  },
  github: {
    'zh-CN': f => `请帮我把这个项目整理成可以被 TryMe 从 GitHub 导入的仓库。TryMe 会读取公开仓库默认分支的最新提交，生成一个 HTML 文件，再放进不能联网的沙箱里运行。请按下面的顺序做：第一步问完我再动手，交付前逐项自检。

${check['zh-CN'](f)}

二、仓库
- 必须是公开仓库。导入时填写仓库主页地址：https://github.com/用户名/仓库名 。
- 仓库压缩包不超过 ${f.archiveMiB} MB，解压后不超过 ${f.unpackedMiB} MB，单个文件不超过 ${Math.floor(f.fileMiB*MiB/1000000)} MB，文件和文件夹加起来不超过 ${f.entries} 项。不要提交 node_modules 和用不到的大文件。
- 仓库导入生成的 HTML 不能超过 ${f.limit}；独立 HTML 文件链接仍须在 16 MB 以内。${f.units}
${quality['zh-CN']}

三、两种形式，选一种
A. 已经打包好的 HTML（TryMe 不执行任何构建）
- 把一个自包含的完整 HTML 文档放在 dist/index.html，或仓库根目录的 index.html（两个都有时用 dist/index.html）。
- 这个文件要把 CSS、JavaScript、图片、字体、音频全部内嵌，不能引用其他文件或外部网址，使用 UTF-8 编码。
- package.json 里不能出现 vite 依赖，否则会按 B 处理。
- 也可以不调整仓库结构：导入时直接填写这个 HTML 文件在 GitHub 上的文件链接。
B. Vite 静态项目（由 TryMe 构建）
- 根目录有 index.html、package.json 和 package-lock.json。只支持 npm，锁文件要是 v${f.lockfiles.join(' 或 v')} 格式；不支持 workspaces。
- package.json 的依赖里有 vite（版本 ${f.viteFrom}–${f.viteTo}），并且有 build 脚本，构建结果输出到 dist 文件夹（Vite 的默认设置）。
- 根目录有内容不为空的 LICENSE 文件（LICENSE、LICENSE.txt 或 LICENSE.md）。
- 所有依赖都来自 npm 官方源（registry.npmjs.org）并写进锁文件；不能用 git 地址、本地路径或私有包。
- 写在 dependencies 里的包和它们的依赖，包内必须带有许可证文件（LICENSE、NOTICE 等）；只在开发时用的包请放进 devDependencies。
- 安装依赖时不会运行安装脚本（如 postinstall），构建时不能联网，也读不到 .env 文件。
- 页面引用的资源只支持这些格式：${f.assetTypes.join('、')}。不要用 srcset 和 <base>，也不要引用外部网址。
- 安装最多 ${f.installMinutes} 分钟，构建最多 ${f.buildMinutes} 分钟，整个过程最多 ${f.totalMinutes} 分钟。

如果项目本来就是 Vite 项目，请按 B 检查；否则按 A，把作品打包成一个自包含的 HTML。

四、沙箱里的限制（两种形式都一样）
${sandbox['zh-CN'](f)}

五、体验
${experience['zh-CN'](f)}

六、交付前自检
${selfCheck['zh-CN']({...f,open:'A 直接用浏览器打开那个 HTML 文件；B 用 npm ci 和 npm run build 构建，再用 npx vite preview 打开 dist 里的页面。',measure:'看最终 HTML 的实际字节数（B 是构建出的 dist/index.html 加上它引用的素材，素材按 4/3 算），'})}

${report['zh-CN']('用的是 A 还是 B、改了哪些文件、我还需要自己做什么（比如把仓库设为公开）')}`,
    en: f => `Help me make this project a repository that TryMe can import from GitHub. TryMe reads the latest commit on the default branch of a public repository, produces one HTML file from it, and runs that file in a sandbox with no network access. Work in this order: ask me what step 1 asks before you change anything, and run every check before you deliver.

${check.en(f)}

2. Repository
- It must be public. The address to import is the repository home page: https://github.com/owner/repository .
- The repository archive must not exceed ${f.archiveMiB} MB, ${f.unpackedMiB} MB unpacked, ${Math.floor(f.fileMiB*MiB/1000000)} MB per file, or ${f.entries} files and folders in total. Do not commit node_modules or large files that are not used.
- Repository imports must produce HTML no larger than ${f.limit}; direct HTML file links remain limited to 16 MB. ${f.units}
${quality.en}

3. Two forms; choose one
A. HTML that is already bundled (TryMe runs no build)
- Put one complete, self-contained HTML document at dist/index.html, or at index.html at the top level (dist/index.html is used when both exist).
- It must embed all CSS, JavaScript, images, fonts and audio, refer to no other file or external URL, and be UTF-8 encoded.
- package.json must not list vite as a dependency, otherwise form B applies.
- Alternatively, leave the repository as it is and import the GitHub file link of that HTML file directly.
B. A static Vite project (TryMe builds it)
- index.html, package.json and package-lock.json are at the top level. Only npm is supported, with a v${f.lockfiles.join(' or v')} lockfile; workspaces are not supported.
- package.json lists vite (version ${f.viteFrom}–${f.viteTo}) and has a build script that writes to the dist folder (the Vite default).
- A non-empty LICENSE file is at the top level (LICENSE, LICENSE.txt or LICENSE.md).
- Every dependency comes from the public npm registry (registry.npmjs.org) and is in the lockfile; no git URLs, local paths or private packages.
- Packages listed under dependencies, and the packages they depend on, must ship a licence file (LICENSE, NOTICE and so on). Put development-only packages under devDependencies.
- Install scripts such as postinstall do not run, the build has no network access, and .env files are not available.
- Assets referenced by the page must be one of: ${f.assetTypes.join(', ')}. Do not use srcset or <base>, and do not refer to external URLs.
- Installing may take up to ${f.installMinutes} minutes, building up to ${f.buildMinutes} minutes, and the whole import up to ${f.totalMinutes} minutes.

If the project already uses Vite, check form B. Otherwise use form A and bundle the work into one self-contained HTML file.

4. Limits of the sandbox (both forms)
${sandbox.en(f)}

5. Experience
${experience.en(f)}

6. Check before you deliver
${selfCheck.en({...f,open:'For A, open that HTML file directly in a browser. For B, build with npm ci and npm run build, then open the page in dist with npx vite preview.',measure:'Read the actual size of the final HTML (for B, the built dist/index.html plus the assets it refers to, counting assets at 4/3).'})}

${report.en('whether you used form A or B, which files you changed, and what I still need to do myself (for example making the repository public)')}`,
  },
};

// The prompt for one source in the given interface language. Sizes are given
// in MB only (1 MB = 1,000,000 bytes), rounded down, so a work that stays under
// the stated number always fits.
export function publishPrompt(source, locale = getLocale()) {
  const set = prompts[PROMPT_SOURCES.includes(source) ? source : 'html'];
  const bytes=source==='github'?repositoryMaxBytes():uploadMaxBytes();
  const limit=`${Math.floor(bytes/1000000)} MB`;
  const units=locale==='en'?'1 MB is 1,000,000 bytes.':'1 MB 按 1,000,000 字节算。';
  return (set[locale] || set['zh-CN'])({...PROMPT_FACTS,limit,units});
}

// The prompt an Agent runs on the creator's computer: the packing rules of the
// HTML prompt plus one curl command that uploads to this site with a one-time code.
// The limit is the page's own live upload limit (16 MB until large uploads are known
// to be on): the server accepts from an Agent exactly what this page may then publish.
export function agentPublishPrompt({ code, origin }, locale = getLocale()) {
  const base = new URL(origin), en = locale === 'en';
  // The texts go first: the server checks them before it takes the file, so a wrong one costs no upload.
  // Each optional image has its own field, independent of the chosen input devices.
  const command = [`curl -sS ${base.origin}/api/agent/upload`, `-H "Authorization: Bearer ${code}"`,
    ...(en ? [['name', '[work name]'], ['desc', '[one-sentence description]'], ['category', '[game or website]']] : [['name', '[作品名]'], ['desc', '[一句话介绍]'], ['category', '[game 或 website]']])
      .map(([key, value]) => `--form-string "${key}=${value}"`),
    '--form-string "devices=[desktop|mobile|both]"', '-F "file=@index.html;type=text/html"',
    '-F "cover=@cover.png;type=image/png"', '-F "portrait=@portrait.png;type=image/png"'].join(' ');
  return (prompts.agent[en ? 'en' : 'zh-CN'])({
    ...PROMPT_FACTS, host: base.host, command, nameMax: NAME_MAX, descWords: 40, codeHours: AGENT_HANDOFF.codeHours,
    limit: `${Math.floor(uploadMaxBytes() / 1000000)} MB`, coverLimit: `${Math.floor(COVER_MAX_BYTES / 1e6)} MB`,
    cover_size: `${CAPTURE_SIZE.width}×${CAPTURE_SIZE.height}`, categories: PICKABLE_CATEGORIES.map(category => category.id),
    units: en ? '1 MB is 1,000,000 bytes.' : '1 MB 按 1,000,000 字节算。',
  });
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function content(source) {
  const key = PROMPT_SOURCES.includes(source) ? source : 'html';
  return `<div class="publish-prompts-head"><div><h3 id="publish-prompts-title">${t('让 AI 帮你打包')}</h3><p>${t(INTRO[key])}</p></div><button type="button" class="button small" data-prompt-copy>${t('复制提示词')}</button></div><p class="publish-prompts-status" role="status" aria-live="polite"></p><details class="publish-prompts-text"><summary>${t('查看提示词')}</summary><textarea readonly rows="12" spellcheck="false" aria-label="${t('给 AI 的提示词')}">${esc(publishPrompt(key))}</textarea></details>`;
}
// A link to a site that is live elsewhere needs no packaging, so a source
// without a prompt of its own keeps the block hidden.
export function publishPromptsMarkup(source) {
  return `<section id="publish-prompts" class="publish-prompts" aria-labelledby="publish-prompts-title" data-prompt-source="${esc(source)}"${PROMPT_SOURCES.includes(source) ? '' : ' hidden'}>${content(source)}</section>`;
}

// Follows the source picker of `form` and copies the visible prompt. Without a
// usable clipboard the prompt is opened and selected so it can be copied by hand.
export function mountPublishPrompts(root, { form, clipboard = () => globalThis.navigator?.clipboard, timers = globalThis } = {}) {
  let timer;
  const refresh=()=>{const area=root.querySelector('textarea');if(area)area.value=publishPrompt(root.dataset.promptSource);};
  const change = event => {
    if (event.target?.name !== 'source' || event.target.value === root.dataset.promptSource) return;
    root.dataset.promptSource = event.target.value; root.hidden = !PROMPT_SOURCES.includes(event.target.value); root.innerHTML = content(event.target.value);
  };
  const click = async event => {
    const button = event.target.closest?.('[data-prompt-copy]');
    if (!button || button.disabled) return;
    refresh();
    const status = root.querySelector('.publish-prompts-status'), area = root.querySelector('textarea');
    button.disabled = true;
    try {
      const board = clipboard();
      if (typeof board?.writeText !== 'function') throw new Error('Clipboard unavailable');
      await board.writeText(area.value);
      status.className = 'publish-prompts-status success'; status.textContent = t('已复制。把它和你的项目一起发给 AI 就行。');
      button.textContent = t('已复制'); timers.clearTimeout(timer);
      timer = timers.setTimeout(() => { button.textContent = t('复制提示词'); }, 2500);
    } catch {
      // A label left by an earlier successful copy must not contradict this message.
      timers.clearTimeout(timer); button.textContent = t('复制提示词');
      root.querySelector('details').open = true; area.focus(); area.select();
      status.className = 'publish-prompts-status'; status.textContent = t('没能自动复制。提示词已展开并选中，请手动复制。');
    } finally { button.disabled = false; }
  };
  form.addEventListener('input', change); root.addEventListener('click', click);
  return { refresh, dispose() { timers.clearTimeout(timer); form.removeEventListener('input', change); root.removeEventListener('click', click); } };
}
