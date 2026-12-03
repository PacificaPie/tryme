# 发布来源改为「单个 HTML / 文件夹 / GitHub 项目」，并提供给 AI 的提示词

状态：本地实现，未推送、未部署。基于 `main` 的 `05b5007`，分支 `feat/publish-folder-and-prompts`。服务端、数据库、迁移和依赖都没有改动。

## 改了什么

1. **发布页不再提供外部链接。** 来源改为「单个 HTML 文件 / 文件夹 / GitHub 项目」。原因是不少外链（比如 Vercel）在国内打不开，作品需要在站内直接运行。「已有网站」的选项、网址输入框、校验、提示文案，以及「我的作品」空状态和关于页里邀请填写已部署链接的文案都已去掉。
2. **新增「文件夹」上传。** 选择或拖入一个已经构建好的静态网站文件夹，浏览器把它打包成一个自包含的 HTML，之后完全走原来的单个 HTML 流程（私有草稿、封面和视频候选、发布、版本）。服务端收到的就是一个普通的 `text/html` 文件。
3. **新增「让 AI 帮你打包」。** 来源那一步多了一个随来源切换的小区块，可以一键复制提示词，连同项目发给 Claude、ChatGPT、Cursor 或 Codex，让它把项目整理成这里能上传的样子。提示词有中文和英文两版，跟界面语言走。

### 已有的外链作品

展示方式完全不变：作品页的「打开作品 ↗」、Feed、名片、数据、已有外链作品的封面确认都保留原代码。**服务端仍然接受 `source=url`**（旧页面和大量测试夹具依赖它），由服务端拒绝新外链是后续工作，本次没有做。`public/publish-media.js` 的控制器也仍能处理链接草稿（它对应的接口没变，测试仍在覆盖），只是发布表单不再产生这种输入；等服务端拒绝 `source=url` 时一并清理。

### 旧草稿

发布草稿的文字保存在 `sessionStorage`（键 `funtrack.real.publish:<用户 ID>`，注意不是 localStorage），文件保存在 IndexedDB `funtrack-real-drafts`。站点更新后，停留在旧页面的标签页刷新时可能读到 `source:'url'` 的草稿。处理方式（`normalizePublishDraft`，在两处读取草稿的地方调用）：

- 来源改回「单个 HTML 文件」，链接和为链接准备的截图选择被丢弃，名称、介绍、类型保留，步骤回到第一步。
- 草稿带上一次性标记，发布页在来源下方显示一段说明（链接没有发布、保留了什么、接下来怎么做）。点「知道了」，或重新选择来源、文件之后，说明消失，标记从存储里删除，之后不再出现。
- 「继续发布草稿」提示不再把只填了链接的草稿算作可继续的进度。
- 即使有代码绕过了上面的重置，表单也发不出链接：`publishMediaSource()` 只会返回本地文件或 GitHub 构建，`publishStepIssue` 对任何非 GitHub 来源都要求有文件。

## 文件夹打包怎么工作

入口在 `public/folder-pack.js`（纯函数，输入「路径 → 字节」，输出 `{ok, html, entry, bytes, inlined, warnings, errors, unused}`），`public/folder-upload.js` 是外面薄薄一层界面，`public/script-scan.js` 负责读 JavaScript，`public/folder-pack.messages.js` 是每条发现的中英文说明。

**收集文件。** `<input type="file" webkitdirectory multiple>` 或把文件夹拖到这一栏。自动忽略 `.DS_Store`、`Thumbs.db`、`desktop.ini`、`__MACOSX`、所有以点开头的文件和目录（如 `.git`）以及 `node_modules`。为了防止误选整个项目或主目录：最多 3000 个文件、合计 64 MiB，超过就不读取并直接说明；单个超过 16 MiB 的文件不读入内存。

**找入口页面。** 依次是：根目录的 `index.html`；否则 `dist`、`build`、`out`、`public`、`docs` 里唯一的 `index.html`；否则整个文件夹里唯一的 HTML；多个候选时让作者选。文件夹里有 `package.json`、而根目录的 `index.html` 引用了要构建的模块或源码文件时，如果旁边有能直接用的构建结果（比如 `dist/index.html`）就改用它并说明；没有就直接说「这是还没构建的源码」，并指向 GitHub 导入或提示词。

**合并成一个文件。**

- `<link rel="stylesheet">` 变成 `<style>`（保留 `media`）；样式表里的 `@import` 逐层并入，`url(...)` 按样式表自己的位置解析。
- `<script src>` 变成内联脚本，普通脚本和 `type="module"` 都支持；`defer` 的普通脚本移到文档末尾，保持「等页面解析完再按顺序执行」。
- 图片、字体、音频、视频变成 `data:` 地址：`src`、`poster`、`srcset`、`<link rel="icon">`、SVG 的 `<image href>`、行内 `style` 和 `<style>` 里的 `url(...)`。
- 脚本里**完整写出**的资源路径（`'img/a.png'`、`"./img/a.png"`、`"/img/a.png"`，包括写在 HTML 字符串里的 `src="…"` 和字符串里的 `url(…)`）替换成 `data:` 地址，做法和 `scripts/build-toolkit/bundle.mjs` 一样。
- 路径里的 `?查询` 和 `#片段`、URL 编码、大小写不一致都能找到文件；以 `/` 开头的路径从入口页所在目录算起。
- 内联进去的脚本和样式不会提前结束所在的标签：`</script`、`<!--`、`</style` 都按 HTML 规则处理。
- 文档自己的 doctype、charset、viewport 和其余内容原样保留。上传接口要求文档以 `<!doctype html>`、`<html>`、`<head>` 或 `<body>` 开头，不满足时在最前面补一行 `<!doctype html>`（平台运行时本来就会加）。
- 能内嵌的格式：png、jpg、jpeg、gif、webp、svg、ico、avif、woff、woff2、ttf、otf、mp3、ogg、wav、mp4、webm（这 17 种与构建工具的列表一致，测试里有对照），另外加了 bmp、m4a、aac、flac、vtt。

**打包之后。** 用 `public/import-status.js` 里已有的 `HTML_MAX_BYTES`（16 MiB）和 `htmlFileError` 把关，显示入口、内嵌文件数、打包后的大小和上限、需要留意的事项，然后以名为 `<文件夹名>.html`、类型 `text/html` 的 `File` 交给原来的流程，和手动选了一个 HTML 文件完全一样。

### 明确报出来、不会悄悄打坏的情况

以下行为都在 Chrome 158 里用平台真实的 `GAME_CSP`、`gameDocument()` 和 iframe 的 `sandbox` 属性实测过，不是推断。

会阻止打包的（做出来的作品一定是坏的）：

| 情况 | 说明 |
| --- | --- |
| 脚本之间用 `import` 互相加载、字面量的动态 `import()`、importmap | 站内只运行内联脚本，运行时加载任何模块都会失败。不替作者打包模块图，只报告 |
| `new Worker('文件')` | Worker 一律创建不了 |
| `fetch('本地文件或接口路径')` | `connect-src 'none'`，连 `data:` 地址也读不了 |
| 脚本里写着要在运行时读取的本地文件（`.json`、模型、另一个 `.js`） | 站内读不到其他文件 |
| CDN 上的脚本、非字体的外部样式表、指向外部的 `<base>` | 加载不到 |
| 链接到别的本地页面、用 iframe / object / embed 嵌入本地文件、`meta refresh` | 每件作品只有一个页面；实测相对链接会让游戏框架跳到 `/game/<页面名>`，平台上没有这个地址，作品画面就没了 |
| 需要构建的源码（`.ts`、`.tsx`、`.jsx`、`.vue` 等）、`text/babel` 这类现场转译的脚本 | 请先构建 |
| 引用的脚本或样式表不存在、不是 UTF-8、引用了所选文件夹之外的文件 | — |
| 打包后超过 16 MiB，或单个文件超过 16 MiB | 说明里列出占用最多的文件 |

只提醒、仍然可以上传的：

- 在线字体样式表（已去掉，文字用设备字体）、外部图片和媒体、文件夹里找不到的图片、不能内嵌的格式。
- 脚本里有联网代码但地址是算出来的（`fetch(url)`、`new XMLHttpRequest`）：整包合并成一条提醒。Vite 自带的 modulepreload 兼容代码不算。
- 字面量的外部请求地址、WebSocket、算出来的 Worker 和动态 import、Service Worker（实测读取 `navigator.serviceWorker` 会直接抛错）。
- `localStorage`、`sessionStorage`、`indexedDB`、`document.cookie`（实测一访问就抛错）；`eval`、`new Function`、WebAssembly（被拦截）；`alert`、`confirm`、`prompt`（不弹出）；`<form>`（实测 submit 事件不触发）。
- 外部链接（实测新窗口打不开，普通链接会把作品画面换成那个网页）、指向本地非页面文件的链接、外部 iframe。
- 没有被页面直接引用、因此没有打包进去的文件：列出文件名。用拼出来的路径（`'img/' + name + '.png'`）加载的素材只能靠这一条发现。
- 文件夹里没有被链接到的其他页面、`srcset` 每处只保留一张、页面自带的 CSP 和同站的 `<base>` 被去掉、`defer` 脚本与模块脚本的先后顺序、带条件的 `@import`、没能读完的脚本。

### 已知的局限

- **不是多文件托管。** 结果仍然是一个 HTML。运行时要加载文件的做法（Phaser 的资源加载器、three.js 的 `FileLoader` / `GLTFLoader`、`fetch` 读 JSON）在站内一律失败，哪怕素材已经内嵌：打包器只能提醒，没有伪造一层「本地文件服务」。
- **`srcset` 每处只留一张**（优先 2x，或第一张宽度 ≥ 1280 的）。平台自己的自包含检查只接受单个 `data:` 候选；同一张图内嵌多个分辨率也会让体积成倍增加。
- **同一个文件被引用几次就内嵌几次**，没有去重。
- 脚本里的路径按入口页面所在位置解析；`new URL('./a.png', import.meta.url)` 这种相对于脚本文件的写法不处理（Vite 构建产物会改写成绝对路径，可以处理）。
- 行内事件属性（`onclick="…"`）里的路径、`data-src` 懒加载、`image-set("…")` 的字符串写法不处理；相关文件会出现在「没有打包进去」的提醒里。
- 读 JavaScript 用的是自己写的小型扫描器，不是完整解析器。它只用来判断哪里是代码、哪里是字符串和注释；读不完的脚本会降级为保守处理并提醒。
- 打包在主线程上同步执行。实测接近上限时不到 0.2 秒，没有放进 Worker。
- 以点开头的目录一律忽略，素材放在这类目录里会找不到。
- 文件选择按钮上的字（「选择文件」）由浏览器决定，不随站内语言切换，和原来的 HTML 文件框一样。
- 草稿恢复：同一个标签页里刷新，「文件夹」仍然选中，显示保存下来的打包结果，并注明「浏览器不会保留原文件夹，改动过文件请重新选择」。新开标签页时草稿的文字不存在（一直如此），打包好的文件会作为普通的本地 HTML 出现在「单个 HTML 文件」下，这时没有打包摘要。
- 没打包成功时，之前已经选好的文件保持不变（和 HTML 文件框选错文件时一样），错误列表下面会写明当前文件是哪个。

## 提示词

`public/publish-prompts.js`。三段提示词共用一份「沙箱里的限制」和「体验」，内容都对应代码里真实存在的规则，测试把数字和规则钉在来源上：

- 上限 16 MiB、建议 8 MiB 取自 `import-status.js` 的常量，并与服务端 `limits.mjs` 对照。
- 沙箱的每一句对应 `GAME_CSP` 的一条指令（测试逐条断言）。
- GitHub 提示词里的仓库 64 / 256 / 32 MiB、5000 项、Vite 5–7、锁文件 v2 / v3、安装 4 分钟、构建 3 分钟、总共 8 分钟、可用的资源格式、LICENSE、npm 官方源、不运行安装脚本、读不到 `.env`，分别对照 `scripts/build-toolkit/limits.mjs`、`scripts/repo-builder.mjs`、`scripts/build-toolkit/bundle.mjs`。
- 「打开约 5 秒后自动截图作候选封面」「文字是『开始游戏』的按钮会在录制预览时被点击」「`window.funtrack?.complete({score, label})` 会记录结果并显示分数」分别对照 `publish-draft-service.mjs`、`preview-interaction.mjs`、`rules.mjs` 和 `site.js`。最后一条在浏览器里实测过。

没有承诺平台没有的功能（排行榜、联机等）。关于存档的那一条在 `fix/publish-storage-wording` 里随存档功能一起改了，见 `docs/publish-storage-wording-2026-12-02.md`。复制用剪贴板接口；用不了或被拒绝时，提示词会展开并全选，并写明请手动复制。

## 接入点（给后续改动）

- `public/site.js` 的 `renderPublish` 里，`selectGameFile(file, pack = null)` 是选中文件的唯一入口：本地 HTML 文件框和文件夹打包成功后都调用它（`pack` 是文件夹的打包摘要，HTML 文件为 `null`）。GitHub 单文件导入仍在 `importGithub` 里直接赋值，没有改。
- 模块级的 `publishWizard` 现在是一个合并的句柄 `{refresh(), dispose()}`：`refreshPublishState()` 调它的 `refresh()`，`renderRoute()` 调它的 `dispose()`，里面依次带上向导、文件夹栏和提示词区块。
- `site.js` 没有新增顶层函数，原有函数没有改名或换位置。版本更新表单（`public/versioning.js`）这次没有动，仍然只有本地 HTML 和 GitHub 两种来源。

## 这次没有做

- **真正的多文件托管和 100 MB 上限。** 现在每个版本是 R2 里的一个 HTML，由 `/game/:versionId` 带着 `default-src 'none'` 返回，服务端还会把整个上传读进 Worker 内存。要支持多文件或更大的作品，需要按路径存取资源、独立的沙箱域名或另一套 CSP、分片或直传，这是另一套服务架构，不是放宽一个数字。16 MiB 的上限散在三处常量和若干文案、测试里，这次没有碰。
- 服务端拒绝 `source=url`，以及清理 `publish-media.js` 里的链接分支。
- 版本更新表单的文件夹来源。
- 替作者打包模块图、给 `fetch` 做本地垫片、把大文件放进 Worker 里打包、去重相同的内嵌资源。
- 部署、推送、PR。

## 验证

- `npm run check` 通过。`npm test`：**779 项通过，0 失败**（基线 738，新增 41）。
- 扫描器与 Acorn 的对照（Acorn 是平台自己的导入检查所用的分词器）：测试套件里对 6 个真实文件（three.min.js、qrcode-generator、acorn.js、site.js 等，合计 900 KB 以上、4000 多个字符串）逐个比较字符串和正则字面量的位置与内容。另外在本机一次性比较过约 70 MB 的打包产物（typescript.js 8.9 MB、wrangler cli.js 12.3 MB、terser、react-dom、一份 Vite 构建产物等，共 37 个文件）和 1616 个较小的模块，结果一致；过程中发现并修掉一处差异（模板字符串 `${` 之后紧跟正则）。这部分是一次性的本机比较，脚本没有进仓库。
- 打包结果用平台自己的两道检查验证：仓库导入用的 `validateSelfContainedHTML`，以及上传接口的 `htmlSource`。
- 浏览器（无界面 Chrome 158，本机回环 `127.0.0.1:18843`，真实前端 + 真实路由 + SQLite + 内存对象存储，合成的登录身份；在仓库自带的 `diagnostics/mixed-feed-preview.mjs` 基础上临时加了真实的 `/game/:versionId` 路由）：
  - 三种来源正常显示，页面上没有任何链接输入；提示词随来源切换。
  - 通过真实的文件夹输入框选择一个磁盘上的真实文件夹（12 个可用文件 130,742 字节，另有 `.git`、`node_modules`、`.DS_Store` 被忽略）：打包为 `coin-game.html`，173,570 字节，内嵌 9 个文件。接着走完介绍和媒体两步并发布，作品为 `source: html`、`v1`。
  - 在作品页点「开始试玩」，由真实路由返回，响应头的 CSP 与 `GAME_CSP` 完全一致，iframe 是 `sandbox="allow-scripts allow-pointer-lock"`。在游戏框架内读到：脚本执行、图片（含 srcset 选中的 2x）、样式表里的背景图、内嵌字体、音频元数据全部正常，页面里 0 个外链样式表和外链脚本，脚本没有报错，没有 CSP 违规，服务器没有收到任何多余请求。真实点击三次后分数为 3，平台显示「本次试玩已结束 · 3 分」。
  - 把同一个真实文件夹拖到这一栏（同样由调试协议发出拖放事件），结果相同。
  - 复制提示词：三种来源下剪贴板读回的内容与显示的提示词逐字相同；剪贴板被拒绝时提示词展开、全选并显示说明。
  - 旧的链接草稿：出现说明、来源回到 HTML、存储里不再有链接；点「知道了」后刷新不再出现。
  - 打包失败的列表、未构建源码的说明、多个页面时选择入口、刷新后恢复、移除。
  - 来源一步的这些流程在 1440 宽浅色中文、390 宽深色中文、1440 宽深色英文、390 宽浅色英文各走了一遍；在旧草稿说明、提示词展开、打包失败三个状态下量到的横向溢出都是 0。发布并试玩的整条流程只在 1440 宽浅色中文下走过。截图共 35 张，实际打开看过其中 12 张（四种组合都有），没有逐张看完；截图在本次会话的临时目录里，没有进仓库。
- 打包耗时（同一台机器，无界面 Chrome）：45 个文件 12,297,239 字节（含三份 603 KB 的 three.min.js）读取加打包 173 毫秒，结果 15,792,971 字节；57 个文件 15.4 MB 的超限情况 105 毫秒内给出「打包后 19,987,715 字节，超过上限」。

## 没有验证

- Safari、Firefox、iOS 和 Android 真机，以及这些浏览器上的文件夹选择和拖放。文件夹是通过调试协议放进真实输入框的，没有人手动点过系统的文件夹对话框。
- 封面截图和预览视频对打包文件的效果：本地夹具没有云端浏览器，媒体一步是手动跳过的。
- staging、production、真实登录、真实的 16 MiB 上传。
- 真实项目：只用了自己写的样例和合成的大文件夹，没有拿第三方的游戏或网站试过。
- 提示词没有交给真实的 AI 助手试用；英文文案没有请母语者看过。
- `tests/browser/published-card-prompt.mjs` 里原来用链接来源的两处改成了文件夹来源，但本机没有 Playwright，这个脚本没有运行（它不在 `npm test` 里）。
- `npm run build:standalone` 没有运行。
- `docs/collaboration-handoff.md` 第 7 行仍写着「HTML / GitHub / 外链」三种来源；按范围没有改动它，README 已加上指向本文的说明。
