# 作品可以从公共库地址加载 · 2026-12-03

分支 `feat/work-public-libraries`，基线是 `main`（`892085c`）。没有迁移，没有接口变化，没有新依赖。它和 `integration/2026-12-03` 互不依赖，两条可以分开合；合在一起也试过，没有冲突。

这条分支改的是维护者定下的一条安全约定，所以单独拿出来，请先看「原本就有的两个口子」那一节再决定。

## 起因

产品负责人反馈：有的作品需要联网加载，在站内打不开。

托管的作品此前完全不能联网：脚本和样式只认写在页面里的，图片、字体只认 `data:`，`connect-src 'none'`。发布接口并不拦外部地址，所以一个从 CDN 取 three.js、Tailwind、React 或在线字体的页面传得上去，打开却是空白。用 AI 生成的单页作品大多是这种写法。

## 改了什么

### 一份清单

`public/work-network.js` 里列出作品可以加载的外部地址，只有这些，都必须是 https：

| 用途 | 地址 |
| --- | --- |
| 库、样式、字体文件、数据文件 | `cdn.jsdelivr.net`、`fastly.jsdelivr.net`、`unpkg.com`、`cdnjs.cloudflare.com`、`esm.sh`、`cdn.tailwindcss.com`、`code.jquery.com` |
| 在线字体（Google Fonts） | `fonts.googleapis.com`（样式）、`fonts.gstatic.com`（字体文件） |
| 图片、音频、数据文件 | 上面的库地址，加上 `images.unsplash.com`、`picsum.photos`、`fastly.picsum.photos`、`placehold.co`、`raw.githubusercontent.com` |

脚本只能来自第一行。清单里没有任何套接字地址，所以 WebSocket 一律连不上。

选这些地址的标准：只提供固定的公开文件，发布文件的人看不到是谁请求的；没有上传、表单、跳转或代理服务。以后要加地址，也按这一条。`cdn.bootcdn.net`、`cdn.staticfile.org` 没有列入，它们在 2024 年出过被换成恶意脚本的事。

### 策略

- `GAME_CSP`（`lib/funtrack/rules.mjs`）和发布前的本地预览（`public/versioning-state.js`）由同一份清单生成，不会再各写各的。
- `script-src` 加了 `'unsafe-eval'` 和 `'wasm-unsafe-eval'`。作品里的脚本本来就全是作者自己写的，允许它把字符串当代码执行并不多给它任何能力；而 Vue 的模板编译、PixiJS 的着色器、带 WebAssembly 的库都需要它。
- 其余不变：`sandbox allow-scripts allow-pointer-lock`、`default-src 'none'`、`child-src 'none'`、`form-action 'none'`、`base-uri 'none'`、`frame-ancestors 'self'`。

### 文件夹打包器

- 指向清单内地址的脚本、样式、图片、字体保留原样，不再报错或去掉。
- `importmap` 里的地址全部在清单内时接受，页面里的模块可以用它定义的名字；否则照旧报错。
- 页面上从清单内地址加载了 Babel 时，写在页面里的 `text/babel` 脚本不再报错。
- 被引入的样式表里如果有指向清单内地址的 `@import`，会被提到最外层样式表的开头，否则浏览器会忽略它。
- 不再提醒 `eval` 和 WebAssembly。

### 给作者的提示词和提示语

提示词里「沙箱里的限制」一节改成：连不了服务器；只有清单里的公共地址能加载；能内嵌的尽量内嵌。GitHub 那一份多一句：导入时检查得更严，一个外部地址都不收。测试把这几句话逐条对应到策略上。

## 有意没改的

- **作品仍然连不了作者自己的服务器。** 联机、排行榜、调用接口都还不行。要不要放开是产品决定，见最后一节。
- **截图和预览视频用的云端浏览器仍然完全离线**（`lib/funtrack/auto-cover-capture.mjs`）。从公共库加载的作品在那里加载不出来，自动截出的候选封面可能是空白或不完整，作者需要自己传封面。要补上得改三处：`captureDocument` 里的策略、请求拦截、`guardrails.allowedDomains`。第三处我没有办法在本地验证，所以留给维护者。
- **GitHub 导入和云端构建仍然要求产物完全自带**（`scripts/build-toolkit/self-contained.mjs` 没动，构建器镜像不用重新部署）。从公共库加载的页面，请走「单个 HTML」或「文件夹」。
- Worker、iframe、弹窗、表单提交仍然不可用。

## 怎么验的

- `npm run check`、`npm test`（888 项，`main` 是 883 项，新增 `tests/work-network.test.mjs` 5 项）。和 `integration/2026-12-03` 合在一起的结果另外跑过，数字见合并请求说明。
- 真浏览器：无界面 Chrome 158，在本地真路由的作品页里打开一件探针作品（真实的沙箱画框和响应头）。它同时用了 Tailwind、three.js（`importmap` 加模块）、React 加 Babel、Vue 的页面内模板、GSAP、Google Fonts、一张 picsum 图片、一次对 jsDelivr 的 `fetch`、`new Function` 和 WebAssembly，十项全部成功。

### 对照实验：有没有请求真的送到清单外的服务器

另一件探针作品用 36 种网页请求、4 种弹窗和顶层跳转、5 种让画框自己跳转的写法，再加 WebRTC，往两个不在清单里的地址发请求（一个是别的来源，一个是本站自己的地址）。本地服务器只负责数收到了几个。

先做对照，确认探针本身是通的：同一件探针不进沙箱、不带策略，直接当普通页面打开，36 种网页请求对本站地址全部送达（36/36），对另一个来源送达 30 种，差的 6 种是浏览器本来就不让跨来源做的事。

然后同一件作品放进真实的作品页，在旧策略和新策略下各跑一遍：

| 办法 | 旧策略 | 新策略 |
| --- | --- | --- |
| `fetch`（三种写法）、`XMLHttpRequest`、`sendBeacon`、`EventSource`、`WebSocket` | 没到 | 没到 |
| 图片、脚本、模块、动态 `import()`、样式表、CSS 里的 `@import` / 背景图 / 字体 | 没到 | 没到 |
| `prefetch`、`preload`、`modulepreload`、图标 | 没到 | 没到 |
| `iframe`、`object`、`embed`、音频、视频、字幕、SVG 图片 | 没到 | 没到 |
| Worker（地址、`blob:`、`data:` 三种）、SharedWorker、Service Worker | 没到 | 没到 |
| 弹窗、带 `target=_blank` 的链接、改顶层或父页面地址、表单提交（提交到自己、提交到内嵌画框） | 没到 | 没到 |
| 作品画框自己跳转：`location.href`、点链接、`<meta http-equiv="refresh">`、带 `download` 的链接 | **到了** | **到了** |
| WebRTC（`RTCPeerConnection` 配一个中继地址） | **到了** | **到了** |

两遍结果一模一样。也就是说，放开公共库没有新增任何能把请求送到作者服务器的办法。

## 原本就有的两个口子

上表最后两行在现在的线上版本里就存在，和这次改动无关，但既然量出来了就要写清楚。

1. **作品画框可以自己跳转到任意地址**，地址里可以带上它知道的任何东西。沙箱拦住了表单、弹窗和顶层跳转，拦不住画框自己换页面；内容安全策略也没有管这件事的指令。要堵住，得由承载作品的页面限制它的画框能加载什么，例如给站点页面加 `frame-src 'self'`（再加上登录用到的地址）。这要在有真实登录的环境里验证，我在本地没有条件，所以没动。
2. **WebRTC 不受内容安全策略管。** 试过在策略里加 `webrtc 'block'`，Chrome 158 下连接照样发出去了。在注入的脚本里拿掉这个接口能挡住大多数写法，但作品可以从一个空白 `iframe` 里把它拿回来，所以没有干净的办法。

含义：「完全不联网」挡住了正常作品，却挡不住有心往外送数据的作品。作品在画框里能拿到的东西很少（它自己的存档，以及玩家在它里面输入的内容），所以实际风险主要是在作品里伪造一个登录框。是否处理、怎么处理，请维护者定。

另外，清单里个别地址公开每个文件每天被请求的次数（例如 jsDelivr）。作者可以借这个数字极慢地带出很少的信息。和上面两条比它不值一提，只是不想漏写。

## 国内访问

清单里的地址在中国大陆不一定打得开：jsDelivr、unpkg、Google Fonts 都不稳定。所以提示词仍然建议能内嵌的尽量内嵌，完全自带的作品在哪里都能打开。以后做国内访问时，可以把这份清单换成由本站转发的镜像，已经发布的作品不用改。

## 留给产品和维护者决定的

**作品要不要能连接作者自己的服务器。** 联机游戏、排行榜、调用模型接口都需要它。建议的做法是按作品放开而不是全部放开：作者发布时写明要连的地址，服务端按这件作品下发 `connect-src`，作品页上告诉玩家「这件作品会连接这些地址」。在那之前，这类作品可以用「已有网站」来源发布，它会在新窗口打开。
