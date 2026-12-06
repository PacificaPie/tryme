# 发布页封面位与「从作品里截」 · 2026-12-06

状态：已实现，并在真实浏览器里完成验证；未推送、未部署。基线 `9825a37`；分支 `feat/publish-cover-slot`。设计依据：2026-12-05 封面来源方案（用户批准的 B 版）。

## 改了什么

- 发布第二步原来的「选择已有封面」按钮，换成一个封面大小的封面位（`public/cover-slot.js`）。选封面之前是深色底加四个取景角，中间两个按钮「上传图片」「从作品里截」，下面一行「没有封面也可以，下一步我们会画一张」。封面位里不放作品画面，也不在后台运行作品。
- 选好后显示这张图，底部写来源（「上传的图片」「从作品里截的」「开屏截图」）和「换一张」。「换一张」回到空封面位并清掉封面。图片也可以拖到封面位上。发布进行中，封面位里的按钮不可用。
- 新增截图窗口（`public/capture-window.js`）：`<dialog>` 里在隔离 iframe 中运行作品，下面是快门，截下的图排在左下，点一张选中，「用这张」把它设为封面。Esc 和 × 关闭，焦点回到「从作品里截」；关闭时 iframe 卸载、blob 地址回收。
- 两种来源的封面走和手动上传同一条路（同样的大小限制、本地草稿保存、预览、发布）。第三步因此显示这张封面，不再请 AI 画。
- `gameDocument` 和 `GAME_CSP` 从 `lib/funtrack/rules.mjs` 挪到 `public/game-document.js`，`rules.mjs` 改为从那里重新导出，逻辑不变，服务器行为不变。

## 截图怎么工作

1. 页面读出作品的 HTML，用和正式游玩页同一层 `gameDocument` 包装，CSP 写成 `<meta>`，在开头插入截图脚本（`public/cover-capture-agent.js`），做成 blob 地址放进 `sandbox="allow-scripts allow-pointer-lock"` 的 iframe，不给 `allow-same-origin`。页面和作品只用 postMessage 通信，页面检查消息来源是这个 iframe。
2. iframe 先挂上并完成布局，作品才开始加载，所以启动时读 `innerWidth` 的作品拿到完整的 1200×750。
3. 按快门时，脚本取最大的可见 canvas，在作品自己下一帧绘制之后、同一帧内读像素，所以没开 `preserveDrawingBuffer` 的 WebGL 也能截到。canvas 上盖着的 DOM 按位置合成，普通网页画当前可见的一屏。
4. 取 128×80 的采样，如果至少 99.5% 的点与第一个像素相差不超过 6 级，就算空白：提示「这一刻没截到，换个画面再试」，不加入列表。
5. 作品来源变化时，由窗口或服务器截的旧封面会被清掉；用户自己上传的图片保留。
6. 网址作品和 GitHub 整个项目：打开窗口时调用一次现有的 `POST /api/publish-drafts/:id/capture`，不在窗口里运行作品。选用时浏览器把截图下载下来，当作手动上传的封面。截不了时显示「现在截不了，稍后再试，或者上传一张图片」，快门隐藏，「用这张」不可用，不自动重试。

## 限制

- 窗口截图（frame 模式）只支持单个 HTML 文件、打包成 HTML 的文件夹、GitHub 单个文件，大小不超过 16 MiB。
- 网址作品和 GitHub 整个项目构建的作品，沿用服务器第一屏截图，每个作品每天最多 3 次。没有改后端，也没有改额度。
- 画面固定 1200×750，再缩小到窗口里；一个窗口最多 4 张；截图不保存，关掉再打开重新开始。
- 输出 JPEG，必须在 `COVER_MAX_BYTES`（4 MiB）以内，目标约 1 MiB，超了降低质量重压。
- 没有裁剪工具，截下来的就是整个画面。
- Safari 在 canvas 被污染时的退路只合成可见的 canvas，没有在浏览器里验证过。
- 第三步和 AI 封面没有改。

## 验证

2026-12-06 在真实浏览器里验证：

- `public/examples/` 下 10 件作品都能在窗口里正确截图。
- 没开 `preserveDrawingBuffer` 的 WebGL 作品保住了画面，截图正好是 scissor 矩形。
- canvas 加 DOM 分数的作品两层都截到。
- 翻过页的网页，截到的是翻到的那一屏。
- 窗口里 `document.cookie` 会抛错，localStorage 是平台提供的替身，作品读不到 TryMe 的 cookie 和存储。
- 「用这张」填入标着「从作品里截的」的封面位，第三步显示这张封面（`work-capture.jpg`），没有 AI 封面请求。
- 网址作品：打开窗口只发出一次 `POST /api/publish-drafts/:id/capture`。不可用时（本地是 503）显示「现在截不了，稍后再试，或者上传一张图片」，快门隐藏，「用这张」不可用，没有自动重试。
- 浅色模式、英文、375px 宽度都正常。

新增单元测试（全部 1193 项测试、check、build 通过）：`tests/cover-slot.test.mjs`、`tests/capture-window.test.mjs`、`tests/cover-capture-agent.test.mjs`、`tests/game-document.test.mjs`，并更新了 `tests/publish-wizard.test.mjs` 等相关测试。
