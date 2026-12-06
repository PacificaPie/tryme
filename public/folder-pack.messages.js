import { t, registerMessages } from './i18n.js';
import { HTML_MAX_BYTES, sizeMiB } from './import-status.js';

// One sentence per finding of public/folder-pack.js: what was found, in which
// file, and what to change. Errors stop packing; warnings are shown beside the
// packed result. Every statement about the sandbox was observed in Chrome with
// the real GAME_CSP and iframe attributes (docs/publish-folder-and-prompts-2026-12-02.md).
export const FOLDER_ISSUES = Object.freeze({
  EMPTY_FOLDER: ['这个文件夹里没有可以打包的文件。', 'This folder has no files that can be packed.'],
  NO_HTML: ['没有找到网页文件。文件夹里需要有一个 index.html 作为入口。', 'No web page was found. The folder needs an index.html to start from.'],
  ENTRY_CHOICE: ['找到了多个页面，请选择作品从哪一个页面开始。', 'Several pages were found. Choose the page your work starts from.'],
  ENTRY_MISSING: ['没有找到入口页面 {file}。', 'The entry page {file} was not found.'],
  UNBUILT_SOURCE: ['这个文件夹看起来是还没构建的项目源码（有 package.json，但 {file} 不能直接运行）。请先在项目里运行构建（通常是 npm run build），再选择生成的 dist 文件夹；也可以改用「GitHub 项目」导入。', 'This folder looks like unbuilt project source: it has a package.json, but {file} cannot run as it is. Build the project first (usually npm run build) and choose the generated dist folder, or use GitHub project import instead.'],
  UNBUILT_SOURCE_EMPTY: ['这个文件夹看起来是还没构建的项目源码（有 package.json，没有 index.html）。请先在项目里运行构建（通常是 npm run build），再选择生成的 dist 文件夹；也可以改用「GitHub 项目」导入。', 'This folder looks like unbuilt project source: it has a package.json but no index.html. Build the project first (usually npm run build) and choose the generated dist folder, or use GitHub project import instead.'],
  NOT_UTF8: ['{file} 不是 UTF-8 编码，无法打包。请把它另存为 UTF-8 后重试。', '{file} is not UTF-8 encoded and cannot be packed. Save it as UTF-8 and try again.'],
  FILE_TOO_LARGE: ['{file} 有 {size} MiB，超过了 {limit} MiB 的上限，放不进一个 HTML 里。请压缩或去掉它。', '{file} is {size} MiB, above the {limit} MiB limit, so it cannot fit in one HTML file. Compress or remove it.'],
  FILE_MISSING: ['{file} 引用了 {detail}，但文件夹里没有这个文件。请检查路径，或选择包含它的上一级文件夹。', '{file} refers to {detail}, which is not in the folder. Check the path, or choose the parent folder that contains it.'],
  SOURCE_FILE: ['{file} 引用了源码文件 {detail}，浏览器不能直接运行它。请先构建项目，再选择构建产物（通常是 dist 文件夹）。', '{file} refers to the source file {detail}, which a browser cannot run directly. Build the project first, then choose the build output (usually the dist folder).'],
  SCRIPT_TRANSPILE: ['{file} 里有需要在浏览器里现场转译的脚本（type="{detail}"），站内无法运行。请先把它构建成普通 JavaScript。', '{file} contains a script that must be transpiled in the browser (type="{detail}"). It cannot run on TryMe. Build it into plain JavaScript first.'],
  EXTERNAL_SCRIPT: ['{file} 从外部网址加载脚本：{detail}。作品在站内不能联网，这个脚本加载不到。请把它下载到文件夹里再引用，或打包进你的脚本。', '{file} loads a script from an external address: {detail}. Works cannot reach the network on TryMe, so it will not load. Download it into the folder and refer to that copy, or bundle it into your script.'],
  EXTERNAL_STYLE: ['{file} 从外部网址加载样式：{detail}。作品在站内不能联网，页面会缺少这些样式。请把它下载到文件夹里再引用。', '{file} loads a stylesheet from an external address: {detail}. Works cannot reach the network on TryMe, so the page would lose these styles. Download it into the folder and refer to that copy.'],
  EXTERNAL_BASE: ['{file} 用 <base> 把所有资源指向了外部网址 {detail}，站内加载不到。请改成相对路径。', '{file} uses <base> to point every resource at the external address {detail}, which cannot load on TryMe. Use relative paths instead.'],
  MODULE_IMPORT: ['{file} 用 import 加载了 {detail}。站内只能运行写在页面里的脚本，不能在运行时再加载其他模块。请用构建工具打成一个文件（关闭代码分割），或改用「GitHub 项目」导入。', '{file} imports {detail}. Only scripts written into the page can run on TryMe; other modules cannot be loaded at run time. Bundle everything into one file (with code splitting off), or use GitHub project import.'],
  IMPORT_MAP: ['{file} 用了 importmap 来加载模块，站内不支持。请用构建工具把模块打成一个文件。', '{file} uses an import map to load modules, which TryMe does not support. Bundle the modules into one file.'],
  WORKER_FILE: ['{file} 要启动 Web Worker（{detail}）。站内不允许创建 Worker，这部分代码不会运行。请把这段逻辑放回页面脚本里。', '{file} starts a Web Worker ({detail}). Workers cannot be created on TryMe, so that code will not run. Move the logic into the page script.'],
  RUNTIME_SCRIPT: ['{file} 要在运行时加载脚本 {detail}。站内只能运行写在页面里的脚本，请在 index.html 里用 <script src> 直接引用它。', '{file} loads the script {detail} at run time. Only scripts written into the page can run on TryMe. Refer to it with <script src> in index.html instead.'],
  RUNTIME_FILE: ['静态检查发现 {file} 中的文件路径 {detail}，尚未确认是否用于读取。若加载器需要这份文件，请先内嵌数据；运行时读取其他文件会被沙箱拦截。仅用于显示的文件名不受影响。', 'Static inspection found the file path {detail} in {file}; it has not confirmed whether it is loaded. If a loader needs this file, embed its data first; runtime file requests are blocked by the sandbox. A filename used only as display text is unaffected.'],
  NETWORK_PATH: ['静态检查发现 {file} 请求 {detail}，未能内嵌。文件夹打包只自动转换无额外选项的 fetch("固定路径.json/txt/csv/tsv")；请确认文件存在且未自定义 fetch，或把数据写进脚本。其他文件读取和服务器请求会被沙箱拦截；换成 GitHub 导入也不会开放联网。', 'Static inspection found a request for {detail} in {file} that could not be embedded. Folder packing converts only fetch("fixed-path.json/txt/csv/tsv") without extra options. Include the file and avoid a custom fetch binding, or embed the data in the script. Other file reads and server requests are blocked by the sandbox; GitHub import does not enable networking.'],
  META_REFRESH: ['{file} 会自动跳转或刷新（meta refresh）。站内每件作品只有一个页面，请去掉这个标签，把内容直接放在入口页面里。', '{file} redirects or reloads itself with meta refresh. A work on TryMe is a single page. Remove the tag and put the content in the entry page.'],
  MULTI_PAGE: ['{file} 链接到了其他页面：{detail}。站内每件作品只运行一个页面，这些链接打不开。请把内容合并到一个页面里。', '{file} links to other pages: {detail}. A work on TryMe runs as a single page, so these links cannot open. Merge the content into one page.'],
  FRAME_PAGE: ['{file} 用 iframe、object 或 embed 嵌入了 {detail}。站内不能嵌入其他文件，请把内容直接放进入口页面（图片请改用 <img>）。', '{file} embeds {detail} with an iframe, object or embed element. Other files cannot be embedded on TryMe. Put the content directly in the entry page, and use <img> for pictures.'],
  OUTSIDE_FOLDER: ['{file} 引用了所选文件夹之外的 {detail}。请选择包含它的上一级文件夹。', '{file} refers to {detail}, which is outside the chosen folder. Choose the parent folder that contains it.'],
  TOO_LARGE: ['打包后有 {size} MiB，超过了 {limit} MiB 的上限（图片、音频转成内嵌格式后会增大约三分之一）。占用最多的是：{detail}。请压缩或删减素材后重试。', 'The packed file is {size} MiB, above the {limit} MiB limit. Embedded images and audio grow by about one third. The largest items are: {detail}. Compress or remove assets and try again.'],
  FOLDER_TOO_LARGE: ['这个文件夹有 {size} MiB，太大了，没有读取。打包结果不能超过 {limit} MiB，请只选择构建产物所在的文件夹（比如 dist）。', 'This folder is {size} MiB, too large to read. The packed result cannot exceed {limit} MiB. Choose only the folder that holds the build output, such as dist.'],
  TOO_MANY_FILES: ['这个文件夹里的文件太多（超过 {count} 个），没有读取。请只选择构建产物所在的文件夹（比如 dist）。', 'This folder has too many files (more than {count}) and was not read. Choose only the folder that holds the build output, such as dist.'],
  READ_FAILED: ['浏览器没能读取 {file}。请确认文件仍在本机、已从网盘下载且有读取权限，再重新选择文件夹。', 'The browser could not read {file}. Check that the file is still on this device, downloaded from cloud storage and readable, then choose the folder again.'],
  FOLDER_LIST_FAILED: ['浏览器没能列出拖入文件夹的内容。请改用上方的文件夹选择按钮，并确认文件已下载到本机。', 'The browser could not list the dropped folder. Use the folder picker above and check that the files are downloaded to this device.'],
  WORKER_UNAVAILABLE: ['当前浏览器不支持后台打包。请在新版 Chrome、Edge、Firefox 或 Safari 中重试，或上传已经打包好的 HTML。', 'This browser does not support background packing. Retry in an up-to-date Chrome, Edge, Firefox or Safari, or upload an already packed HTML file.'],
  WORKER_START_FAILED: ['后台打包程序未能启动或加载。请刷新页面后重试；若仍失败，请换用新版浏览器或上传已打包的 HTML。', 'The background packer could not start or load. Refresh and retry; if it still fails, use an up-to-date browser or upload packed HTML.'],
  WORKER_TRANSFER_FAILED: ['浏览器未能在页面和后台打包程序之间传递文件。请重新选择本机文件夹；若仍失败，请换用新版浏览器或上传已打包的 HTML。', 'The browser could not transfer files between the page and background packer. Choose the local folder again; if it still fails, use an up-to-date browser or upload packed HTML.'],
  WORKER_FAILED: ['后台打包程序意外停止。请刷新后重试，或先减少素材；若再次失败，请将下方诊断信息交给开发者。', 'The background packer stopped unexpectedly. Refresh and retry, or reduce the assets; if it fails again, share the diagnostics below with the developer.'],
  WORKER_PROTOCOL_FAILED: ['页面和后台打包程序的版本可能不一致。请刷新页面后重新选择文件夹；若仍失败，请将下方诊断信息交给开发者。', 'The page and background packer may have different versions. Refresh and choose the folder again; if it still fails, share the diagnostics below with the developer.'],
  PACK_TIMEOUT: ['读取和打包超过了两分钟，已停止。请确认文件已下载到本机，并只选择构建产物、压缩大素材后重试。', 'Reading and packing exceeded two minutes and was stopped. Check that files are downloaded to this device, choose only the build output and compress large assets before retrying.'],
  PACK_FAILED: ['文件夹打包时发生异常。请刷新后重试；若再次失败，请将下方诊断信息和作品文件交给开发者检查。', 'An error occurred while packing the folder. Refresh and retry; if it happens again, share the diagnostics below and the work files with the developer.'],
  WORKER_FALLBACK: ['后台打包不可用，已尝试兼容模式（最多 200 个文件、4 MiB 原始文件和 8 MiB 打包结果）。', 'Background packing was unavailable, so compatibility mode was attempted (up to 200 files, 4 MiB of input and 8 MiB of packed output).'],
  WORKER_FALLBACK_LIMIT: ['当前浏览器的兼容模式无法容纳这个打包结果。请刷新或换用支持后台打包的新版浏览器，或上传已打包的 HTML。', 'This packed result exceeds compatibility mode capacity. Refresh or use an up-to-date browser with background packing, or upload already packed HTML.'],
  ENTRY_FALLBACK: ['根目录的 {detail} 是没构建的源码，已改用构建好的 {file}。', '{detail} at the top level is unbuilt source, so the built page {file} was used instead.'],
  EXTERNAL_FONT: ['已去掉外部字体样式 {detail}（站内不能联网），文字会用设备自带的字体显示。想保留字体，请把字体文件下载到文件夹里。', 'The external font stylesheet {detail} was removed because works cannot reach the network on TryMe. Text will use the device fonts. To keep the font, download its files into the folder.'],
  EXTERNAL_ASSET: ['{file} 引用了外部网址 {detail}。站内不能联网，这个资源不会显示。请把它下载到文件夹里再引用。', '{file} refers to the external address {detail}. Works cannot reach the network on TryMe, so it will not appear. Download it into the folder and refer to that copy.'],
  ASSET_MISSING: ['{file} 引用了 {detail}，但文件夹里没有这个文件，它不会显示。', '{file} refers to {detail}, which is not in the folder, so it will not appear.'],
  ASSET_TYPE: ['{detail} 不是能内嵌的图片、字体、音频或视频格式，没有打包进去。', '{detail} is not an image, font, audio or video format that can be embedded, so it was not packed.'],
  NETWORK_CODE: ['静态检查发现联网或读取文件的代码（{detail}，在 {file}），尚未确认它是否执行。未内嵌的请求会被沙箱拦截；请在预览中检查相关功能。远程 API、AI 服务和实时联机需要自托管网站，可使用「网站链接」发布。', 'Static inspection found network or file-loading code ({detail}, in {file}); it has not confirmed whether it runs. Requests that were not embedded are blocked by the sandbox. Check the relevant features in preview. Remote APIs, AI services and real-time multiplayer need a self-hosted website, which can be published as a website link.'],
  NETWORK_URL: ['静态检查发现 {file} 中的外部请求 {detail}；若执行，会被沙箱拦截。静态资源请下载并内嵌；远程 API、AI 服务和实时联机请使用自托管网站及「网站链接」。不要把密钥写进作品。', 'Static inspection found an external request to {detail} in {file}; it will be blocked if executed. Download and embed static resources. For remote APIs, AI services or real-time multiplayer, use a self-hosted website and publish its link. Never put secret keys in the work.'],
  WORKER: ['{file} 里有创建 Web Worker 的代码。站内不允许创建 Worker；如果作品要用到它，会运行不了。', '{file} contains code that creates a Web Worker. Workers cannot be created on TryMe; if the work needs one, it will not run.'],
  SERVICE_WORKER: ['{file} 会注册 Service Worker。站内读取 navigator.serviceWorker 会直接报错，可能让后面的代码不再执行；请删掉这段注册代码。', '{file} registers a service worker. Reading navigator.serviceWorker throws an error on TryMe and can stop the code after it. Remove the registration.'],
  DYNAMIC_IMPORT: ['{file} 里有动态 import()。站内不能在运行时加载模块；如果作品要用到它，会运行不了。', '{file} contains a dynamic import(). Modules cannot be loaded at run time on TryMe; if the work needs it, it will not run.'],
  STORAGE: ['{file} 用了 {detail}。站内访问它们会直接报错；存档请改用 localStorage，TryMe 会让它跟着玩家的账号保存。', '{file} uses {detail}. Accessing them throws an error on TryMe. Save with localStorage instead: TryMe keeps it with the player\'s account.'],
  EVAL: ['{file} 用了 {detail}。站内禁止把字符串当代码执行，执行到这里会报错。', '{file} uses {detail}. Running a string as code is blocked on TryMe and throws an error when reached.'],
  DIALOG: ['{file} 用了 {detail}。站内不会弹出这些系统对话框（会直接返回空值），请改成页面里的提示。', '{file} uses {detail}. These system dialogs do not open on TryMe and return an empty value at once. Show the message inside the page instead.'],
  WASM: ['{file} 用到了 WebAssembly。站内不能编译运行 WebAssembly；如果作品要靠它运行，会启动不了。', '{file} uses WebAssembly, which cannot be compiled or run on TryMe. If the work depends on it, it will not start.'],
  FORM: ['{file} 里有表单（<form>）。站内提交表单不会有任何反应（不触发 submit 事件），请改用按钮的点击事件。', '{file} contains a <form>. Submitting a form does nothing on TryMe and no submit event fires. Use a button click handler instead.'],
  FRAME_EXTERNAL: ['{file} 里嵌入的 iframe 或插件内容（{detail}）在站内不会显示。', 'The frame or plug-in content embedded in {file} ({detail}) will not appear on TryMe.'],
  BASE_REMOVED: ['已按 {file} 里的 <base> 找到文件，并去掉了这个标签（站内不支持 <base>）。', 'Files were found using the <base> tag in {file}, and the tag was removed because TryMe does not support it.'],
  META_CSP: ['已去掉 {file} 自带的 Content-Security-Policy 设置；站内统一使用平台的安全策略。', 'The Content-Security-Policy set by {file} was removed. TryMe applies its own policy to every work.'],
  DEFER_ORDER: ['{file} 原本用 defer 延后执行，打包后会排在模块脚本之前运行。如果两者有先后依赖，请检查运行结果。', '{file} was deferred. Once packed it runs before module scripts. If they depend on each other, check the result.'],
  SRCSET_REDUCED: ['{file} 里按屏幕分辨率准备的多张图片（srcset），每处只保留了一张较清晰的，以免文件过大。', 'Where {file} offers several images for different screens (srcset), only one sharp version was kept at each place to limit the size.'],
  UNUSED_FILES: ['有 {count} 个文件没有被页面直接引用，没有打包进去：{detail}。如果脚本是用拼出来的路径加载它们（比如 "img/" + name + ".png"），站内会加载不到。', '{count} file(s) are not referred to directly by the page and were not packed: {detail}. If a script builds their paths, for example "img/" + name + ".png", they will not load on TryMe.'],
  UNREADABLE_SKIPPED: ['有 {count} 个作品没用到的文件浏览器读不出来，已跳过：{detail}。作品本身不受影响。', '{count} file(s) the work does not use could not be read by the browser and were skipped: {detail}. The work itself is not affected.'],
  OTHER_PAGES: ['文件夹里还有 {count} 个页面没有打包：{detail}。站内每件作品只运行入口这一个页面。', '{count} other page(s) in the folder were not packed: {detail}. A work on TryMe runs its entry page only.'],
  RUNTIME_STYLE: ['{file} 要在运行时加载样式 {detail}，站内加载不到。请在 index.html 里用 <link rel="stylesheet"> 直接引用它。', '{file} loads the stylesheet {detail} at run time, which cannot load on TryMe. Refer to it with <link rel="stylesheet"> in index.html instead.'],
  SELF_PAGE: ['{file} 里用到了入口页面的地址 {detail}（常见于用跳转来“重新开始”）。站内没有这个地址，请改成在页面内重置。', '{file} uses the address of the entry page, {detail}, as pages often do to restart. That address does not exist on TryMe. Reset the state inside the page instead.'],
  LOCAL_LINK: ['{file} 链接到了 {detail}。站内没有这个地址，点了以后作品画面会被错误页替换；请去掉这个链接。', '{file} links to {detail}. That address does not exist on TryMe, so following the link replaces the work with an error page. Remove the link.'],
  EXTERNAL_LINK: ['{file} 里有 {detail} 个指向外部网站的链接。站内点开新窗口的链接不会有反应，普通链接则会把作品画面换成那个网页；建议去掉。', '{file} has {detail} link(s) to external websites. On TryMe a link that opens a new window does nothing, and an ordinary link replaces the work with that page. Consider removing them.'],
  SCRIPT_UNREAD: ['没能完整分析 {file}（可能有语法错误），其中用到的功能没有逐项检查。', '{file} could not be fully analysed, possibly because of a syntax error, so its features were not checked one by one.'],
  CSS_IMPORT_CONDITION: ['{file} 用带条件的 @import 引入了 {detail}，打包后这个条件不再生效。', '{file} imports {detail} with a condition on @import. The condition no longer applies once packed.'],
  SVG_USE: ['{file} 用 <use> 引用了另一个文件里的图标（{detail}），站内不会显示。请把图标的 <symbol> 直接放进页面。', '{file} uses <use> to refer to an icon in another file ({detail}), which will not appear on TryMe. Put the icon <symbol> directly in the page.'],
});
registerMessages(Object.fromEntries(Object.values(FOLDER_ISSUES)));

// Returns the sentence for one issue in the current interface language.
export function describeIssue(issue) {
  const code = issue.code === 'UNBUILT_SOURCE' && !issue.file ? 'UNBUILT_SOURCE_EMPTY' : issue.code, message = FOLDER_ISSUES[code];
  if (!message) return String(issue.code);
  return t(message[0], { file: issue.file || '', detail: issue.detail || '', count: issue.count ?? '', size: Number.isFinite(issue.size) ? sizeMiB(issue.size) : '', limit: sizeMiB(Number.isFinite(issue.limit) ? issue.limit : HTML_MAX_BYTES) });
}
