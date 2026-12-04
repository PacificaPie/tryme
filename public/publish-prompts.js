// Prompts a creator can paste into their own AI assistant, together with their
// project, to get something this platform can accept. Every rule below is a
// real one: the sandbox and CSP of /game/:versionId (lib/funtrack/rules.mjs),
// the upload limits (public/import-status.js) and the repository builder
// (scripts/repo-builder.mjs, scripts/build-toolkit/). tests/publish-prompts.test.mjs
// pins the numbers to those sources. Do not add a rule here that the code does
// not enforce, or promise a feature the platform does not have.
import { t, getLocale, registerMessages } from './i18n.js';
import { HTML_MAX_BYTES, uploadMaxBytes } from './import-status.js';
import { SAVE_MAX_BYTES } from './game-save-rules.js';

const MiB = 1024 * 1024;
export const PROMPT_SOURCES = Object.freeze(['html', 'folder', 'github']);
// Mirrors of the builder's limits, which live outside public/ and cannot be imported here.
export const PROMPT_FACTS = Object.freeze({
  htmlMiB: HTML_MAX_BYTES / MiB,
  archiveMiB: 64, unpackedMiB: 256, fileMiB: 32, entries: 5000,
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
- 存档用 localStorage：TryMe 会让它跟着玩家的账号保存，下次打开、换一台设备都还在。整份存档不能超过 ${facts.saveKB} KB，所以只存必要的进度（关卡、分数、设置），并在过关这样的节点保存，不要每一帧都写。读写仍然要用 try/catch 包住。sessionStorage 可以用，但不会保存；IndexedDB 和 cookie 一访问就报错，不要用。
- alert、confirm、prompt 不会弹出，请用页面里的提示代替。
- <form> 提交没有反应（不触发 submit 事件），请用按钮的 click 事件和输入框的 keydown 事件。
- eval、new Function、WebAssembly 会被拦截。
- 不能打开新窗口、不能跳转到其他页面、不能用 iframe，也调用不了浏览器的全屏接口（TryMe 自带全屏按钮）。
- 页面地址由 TryMe 决定，不要用依赖网址路径或 # 的前端路由；用页面内的状态来切换界面。
- 没有后端：不依赖服务器、登录、数据库或任何接口，也不要把密钥写进文件。若现有玩法依赖无法替代的后端，请先说明并建议通过「已有网站」发布，不要擅自删除玩法。`,
  en: facts => `- Runtime network requests are blocked: fetch calls not converted during packing, XMLHttpRequest and WebSocket fail. Files beside the page must also be embedded. For direct HTML upload or GitHub import, put data in the script.
- No code can be loaded at run time: dynamic import(), injected <script src>, Web Workers and Service Workers do not work.
- Save with localStorage: TryMe keeps it with the player's account, so progress is still there next time and on another device. The whole save must stay under ${facts.saveKB} KB, so store only what is needed (level, score, settings) and save at moments such as finishing a level, not every frame. Still wrap reads and writes in try/catch. sessionStorage works but is not kept. IndexedDB and cookies throw an error as soon as they are accessed; do not use them.
- alert, confirm and prompt do not open. Show messages inside the page instead.
- Submitting a <form> does nothing and no submit event fires. Use button click handlers and keydown on inputs.
- eval, new Function and WebAssembly are blocked.
- No new windows, no navigation to another page, no iframes, and the browser fullscreen API is unavailable (TryMe has its own fullscreen button).
- TryMe decides the page address. Do not use a client-side router that depends on the URL path or the # fragment; switch screens with in-page state.
- No backend: do not depend on a server, sign-in, database or any API, and never put secret keys in the files. If existing gameplay needs an irreplaceable backend, explain it and suggest publishing as a live website URL; do not remove the gameplay.`,
};
const experience = {
  'zh-CN': f => `- 电脑和手机都要能用：在 1280×800 的电脑窗口和 390×844 的手机竖屏里都能完整显示、正常操作，支持触摸。
- 打开后的第一屏就要有内容，并且有明确的开始方式。封面由我手动上传或用 AI 制作。
- （可选）一局结束时调用一次 window.funtrack?.complete({ score: 分数, label: "一句话结果" })，TryMe 会记录这次结果并显示分数。在本地直接打开时没有这个对象，所以要用 ?. 。`,
  en: f => `- It must work on desktop and phone: fully visible and usable in a 1280×800 desktop window and on a 390×844 portrait phone screen, with touch support.
- The first screen must show content and a clear way to start. I will upload a cover or create one with AI.
- Optional: when a round ends, call window.funtrack?.complete({ score: number, label: "one-line result" }) once. TryMe records the result and shows the score. The object does not exist when the file is opened locally, hence the ?. .`,
};

const quality_zh='- 优先完整保留现有画质、音频、素材和玩法。不要为追求更小体积一律压缩素材、降低分辨率或音质、删关卡或功能。只有实测超限时，先清理未使用资源、重复文件和无用构建内容，并采用无损整理；若仍超限，报告超出多少及可选择的取舍，等我确认再修改。';
const quality_en='- Preserve the existing visual quality, audio, assets and gameplay. Do not routinely compress assets, lower resolution or audio quality, or delete levels or features just to make the file smaller. Only if the measured output exceeds the limit, first remove unused assets, duplicates and unused build content with lossless cleanup. If it is still too large, report the excess and optional tradeoffs, and wait for my decision before changing them.';

const prompts = {
  html: {
    'zh-CN': f => `请把这个项目整理成一个可以直接上传到 TryMe 的 HTML 文件（index.html）。TryMe 会把作品放进一个不能联网的沙箱里运行，请严格按下面的要求来。

一、只交付一个文件
- 所有 CSS 写进 <style>，所有 JavaScript 写进页面里的 <script>，图片、字体、音频、视频都转成 data: 地址（base64）内嵌。
- 不要引用任何其他文件、外部网址、CDN 或在线字体。
- 文件用 UTF-8 编码，以 <!doctype html> 开头。
- 最终 UTF-8 HTML 大小不能超过 ${f.limit}。${f.units}
${quality_zh}

二、沙箱里的限制
${sandbox['zh-CN'](PROMPT_FACTS)}

三、体验
${experience['zh-CN'](f)}

做完后请告诉我：最终文件有多大、内嵌了哪些资源、是否完整保留画质、音频和玩法，以及尚待我确认的取舍。`,
    en: f => `Turn this project into one HTML file (index.html) that can be uploaded to TryMe as it is. TryMe runs each work in a sandbox with no network access, so follow these requirements exactly.

1. Deliver a single file
- Put all CSS in <style>, all JavaScript in <script> elements inside the page, and embed images, fonts, audio and video as data: URLs (base64).
- Do not refer to any other file, external URL, CDN or web font.
- Encode the file as UTF-8 and begin it with <!doctype html>.
- The final UTF-8 HTML must not exceed ${f.limit}. ${f.units}
${quality_en}

2. Limits of the sandbox
${sandbox.en(PROMPT_FACTS)}

3. Experience
${experience.en(f)}

When you finish, tell me the final file size, which assets you embedded, and whether visual quality, audio and gameplay are fully preserved, and any tradeoffs awaiting my decision.`,
  },
  folder: {
    'zh-CN': f => `请把这个项目整理成一个可以上传到 TryMe 的静态文件夹。我会在 TryMe 的发布页选择这个文件夹，浏览器会自动把里面的文件合并成一个 HTML，再放进不能联网的沙箱里运行。请严格按下面的要求来。

一、文件夹的样子
- 选择实际构建完成的入口页面。自动优先根目录 index.html / index.htm，其次是唯一的 dist、build、out、public 或 docs 目录下的 index 页面；也支持唯一的其他 HTML（例如 dist/artifact.html）。有多个候选时在发布页选择正确入口。整件作品是一个页面，不要链接到别的 HTML 页面。
- 只放可以直接运行的静态文件：HTML、CSS、JavaScript、图片、字体、音频、视频。如果项目用了 TypeScript、JSX、Vue、Sass 等需要构建的东西，请先构建，只交付构建结果（比如 dist 文件夹里的内容），不要交付源码和 node_modules。
- 所有引用都用相对路径（比如 css/style.css、img/hero.png），而且要写成完整的固定路径。不要用代码拼接路径："img/" + name + ".png" 这样加载的文件不会被合并进去。脚本里的路径从所选 HTML 入口所在的位置算起。
- 不要引用任何外部网址、CDN 或在线字体；需要的库和字体下载到文件夹里再引用。
- JavaScript 用普通的 <script src> 引入。如果用了构建工具，请把脚本打成一个文件并关闭代码分割；脚本之间不要用 import 互相加载。
- 文件夹上传支持无额外选项的 fetch("levels.json")：固定路径的 JSON、TXT、CSV、TSV 会转换成内嵌 Response，支持 json()、text()、arrayBuffer()，不发网络请求。不要自定义 fetch；动态路径、Request 对象、额外选项和其他格式请手动预加载。Response.url 为空；不要依赖网络响应元数据。此转换只用于文件夹上传。
- 所有文本文件用 UTF-8 编码。
- 最终合并后的 UTF-8 HTML 不能超过 ${f.limit}。${f.units} base64 内嵌的二进制素材会增大约三分之一；请实测打包后的总字节数，不要把文件夹大小当作最终大小。
${quality_zh}

二、沙箱里的限制
${sandbox['zh-CN'](PROMPT_FACTS)}

三、体验
${experience['zh-CN'](f)}

做完后请告诉我：文件夹里有哪些文件、总大小是多少、是否完整保留画质、音频和玩法，以及尚待我确认的取舍。`,
    en: f => `Turn this project into a static folder that can be uploaded to TryMe. I will choose the folder on the TryMe publish page; the browser then merges its files into one HTML file, which runs in a sandbox with no network access. Follow these requirements exactly.

1. Shape of the folder
- Choose the actual built entry page. Automatic selection prefers root index.html / index.htm, then the only index page under dist, build, out, public or docs; a single other HTML page (such as dist/artifact.html) also works. Choose the correct entry on the publish page when there are multiple candidates. The work is one page; do not link to other HTML pages.
- Include only static files that run as they are: HTML, CSS, JavaScript, images, fonts, audio and video. If the project uses TypeScript, JSX, Vue, Sass or anything else that needs a build, build it first and deliver only the output (for example the contents of dist), without source files or node_modules.
- Use relative paths everywhere (css/style.css, img/hero.png) and write each one out in full. Do not build paths in code: a file loaded as "img/" + name + ".png" is not merged in. Paths in scripts are relative to the selected HTML entry.
- Do not refer to any external URL, CDN or web font. Download the libraries and fonts into the folder and refer to those copies.
- Load JavaScript with plain <script src>. If you use a build tool, produce a single script file with code splitting off; scripts must not import each other.
- Folder upload converts fetch("levels.json") with no extra options into an embedded Response for fixed-path JSON, TXT, CSV and TSV. json(), text() and arrayBuffer() work without networking. Do not define a custom fetch; preload dynamic paths, Request objects, extra options and other formats yourself. Response.url is empty; do not depend on network response metadata. This conversion applies only to folder upload.
- Encode every text file as UTF-8.
- The final merged UTF-8 HTML must not exceed ${f.limit}. ${f.units} Binary assets embedded as base64 grow by about one third; measure the packed byte count rather than treating the folder size as the output size.
${quality_en}

2. Limits of the sandbox
${sandbox.en(PROMPT_FACTS)}

3. Experience
${experience.en(f)}

When you finish, tell me which files are in the folder, their total size, and whether visual quality, audio and gameplay are fully preserved, and any tradeoffs awaiting my decision.`,
  },
  github: {
    'zh-CN': f => `请帮我把这个项目整理成可以被 TryMe 从 GitHub 导入的仓库。TryMe 会读取公开仓库默认分支的最新提交，生成一个 HTML 文件，再放进不能联网的沙箱里运行。请按下面的要求检查并修改。

一、仓库
- 必须是公开仓库。导入时填写仓库主页地址：https://github.com/用户名/仓库名 。
- 仓库压缩包不超过 ${f.archiveMiB} MiB，解压后不超过 ${f.unpackedMiB} MiB，单个文件不超过 ${f.fileMiB} MiB，文件和文件夹加起来不超过 ${f.entries} 项。不要提交 node_modules 和用不到的大文件。
- GitHub 导入（包括独立 HTML 链接）的最终 HTML 不能超过 ${f.limit}。${f.units}
${quality_zh}

二、两种形式，选一种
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

三、沙箱里的限制（两种形式都一样）
${sandbox['zh-CN'](PROMPT_FACTS)}

四、体验
${experience['zh-CN'](f)}

做完后请告诉我：用的是 A 还是 B、改了哪些文件、我还需要自己做什么（比如把仓库设为公开）。`,
    en: f => `Help me make this project a repository that TryMe can import from GitHub. TryMe reads the latest commit on the default branch of a public repository, produces one HTML file from it, and runs that file in a sandbox with no network access. Check and change the project to meet these requirements.

1. Repository
- It must be public. The address to import is the repository home page: https://github.com/owner/repository .
- The repository archive must not exceed ${f.archiveMiB} MiB, ${f.unpackedMiB} MiB unpacked, ${f.fileMiB} MiB per file, or ${f.entries} files and folders in total. Do not commit node_modules or large files that are not used.
- GitHub imports (including direct HTML file links) must produce HTML no larger than ${f.limit}. ${f.units}
${quality_en}

2. Two forms; choose one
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

3. Limits of the sandbox (both forms)
${sandbox.en(PROMPT_FACTS)}

4. Experience
${experience.en(f)}

When you finish, tell me whether you used form A or B, which files you changed, and what I still need to do myself (for example making the repository public).`,
  },
};

// The prompt for one source in the given interface language.
export function publishPrompt(source, locale = getLocale()) {
  const set = prompts[PROMPT_SOURCES.includes(source) ? source : 'html'];
  const bytes=source==='github'?HTML_MAX_BYTES:uploadMaxBytes();
  const limit=bytes===HTML_MAX_BYTES?'16 MiB (16,777,216 bytes)':`${bytes/1000000} MB (${bytes.toLocaleString('en-US')} bytes, ≈ ${(bytes/MiB).toFixed(2)} MiB)`;
  const units=locale==='en'?'MB = 1,000,000 bytes; MiB = 1,048,576 bytes.':'MB = 1,000,000 字节；MiB = 1,048,576 字节。';
  return (set[locale] || set['zh-CN'])({...PROMPT_FACTS,limit,units});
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
