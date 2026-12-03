# 名片只提供灯城一个模板、一种深色外观 · 2026-12-02

产品负责人的要求：「目前好像有很多种名片模版，我们只提供一种，其他的都删除。」「这个名片只需要有黑色一个模版，不需要白色的。」

基线 `05b5007`（main，PR #43 之后），分支 `feat/single-city-card-template`，独立 worktree。本记录是本地实现与本地验收，没有推送、没有部署、没有读写线上数据。无数据库迁移，`lib/funtrack/` 服务端代码未改。

## 用户看到的变化

- **新名片只有灯城名片（`city`）。** 制作流程仍是三步，第二步不再选模板：`选作品 → 资料与签名 → 生成名片`。第二步只显示会印在名片上的个人资料、「编辑个人资料」和「个性设置」里的签名；六个模板的格子和「卡背样式」选择都已移除。第一步的按钮从「选择模板 →」改为「下一步 →」，预览页的返回从「← 返回选模板」改为「← 返回资料与签名」。路由不变（`#/cards/me`、`#/cards/me/template`、`#/cards/me/preview`）。
- **名片工作台（`#/cards`）不再有「探索模板」六格目录。** 只保留一个入口：灯城名片的示意图 +「看看名片长什么样」，进入 `#/cards/templates/city` 的示例体验。空状态文案改为「选几件自己的作品，点亮一张灯城名片…」。
- **灯城名片只有深色一种外观。** 不论站点是浅色、深色还是跟随系统，制作预览、站内名片页、公开页 `/c/<id>`、模板体验里的灯城名片都是同一张深色卡；原来浅色主题下的银灰卡面已删除。名片周围的页面仍然跟随站点主题。
- **新名片的卡背只有墨黑（`ink`）。** 个人主页与工作台里的灯城缩略图本来就是固定深色，没有变化。
- 旧模板体验链接 `#/cards/templates/wall|fold|collection|editorial|filmstrip` 不再显示各自的示例，也不报错，统一跳到 `#/cards/templates/city`（`location.replace`，不留历史记录）。不存在的模板 id 仍是原来的「这个名片模板不存在」。

## 已保存的旧名片

快照不可变的约定不变：用另外五个模板保存的名片，在站内名片页、公开页、个人主页缩略图和工作台里都按原来的模板渲染，名称也仍是自己的模板名（卡中展厅、白墙画展…），不会因为兜底而被标成灯城名片。Feed 里的名片条目和 PNG 分享图本来就是与模板无关的统一排版，代码未改。五个旧渲染器、`public/gallery/`、`public/collection/` 及其样式没有改动。已用象牙白 / 钴蓝卡背保存的灯城名片继续用保存时的卡背。

旧名片页面上唯一的变化是「模板 + 用同款制作」那一栏的按钮文字：旧模板名片不再承诺「同款」，按钮改为「制作我的名片」；灯城名片仍是「用同款制作」。本地前后截图逐像素比对，14 张旧模板页面的差异都只落在这个按钮内（见验证）。

## 从旧名片出发的动作

| 动作 | 结果 | 用户看到什么 |
| --- | --- | --- |
| 用同款制作 / 制作我的名片（`#/cards/me?templateFrom=<id>`，含公开页登录后回跳） | 新草稿固定为灯城 + 墨黑卡背，作品为空，只带自己的签名；来源名片的模板、卡背、身份和作品都不带入 | 确认页标题和说明都是灯城名片。来源是旧模板时标题为「制作我的名片」，并多一句「原名片使用早期模板「卡中展厅」，新名片统一使用灯城名片。」；来源是灯城时仍是「用同款制作 · 沿用这张名片的模板，选择你自己的作品。」 |
| 更新名片（`#/cards/me?editCard=<id>`）及发布后「加入名片」里的「从当前名片继续制作」 | 草稿沿用原名片的作品和签名，模板变为灯城、卡背变为墨黑；保存后是一张新的灯城名片，原名片的链接和快照不变 | 起点选择页在原名片是旧模板时显示同一句「原名片使用早期模板…」 |
| 更新名片封面（`#/cards/covers/<id>`） | 由服务端基于同一张已保存名片另存新版，只换封面，**保留原模板和原卡背**（本次未改） | 与之前一致。也就是说旧模板名片仍可以通过换封面产生新版本，但不能再通过制作流程产生 |

另外两种边界情况：改版前留在浏览器里的未完成草稿，载入时保留作品和签名，模板 / 卡背改为灯城 + 墨黑；改版前生成的旧模板或彩色卡背预览会被丢弃并回到第二步重新生成，不会被显示出来保存。「有未完成的草稿」现在只看是否选了作品、写了签名或生成了预览，不再因为模板不是白墙而成立。

## 一种外观的实现

- `public/lit-city/index.html` 不再加载 `/theme-init.js`，`controller.js` 不再引入站点的 `/theme.js`，文档上不会再出现 `data-theme`；`style.css` 只剩一套深色变量并声明 `color-scheme: dark`。
- `public/lit-city/theme.js` 删除了浅色材质、灯光、后期和着色器补丁，只剩把场景背景设为舞台色 `#15191e`；主题变化时重建播放器的路径一并删除。占位封面、卡背 `ink` 调色固定为深色，`ivory` / `cobalt` 保留给已保存的名片。
- 嵌入名片的页面在 `public/theme.css` 里给灯城的 iframe 及其外框一个深色「舞台」：iframe 未绘制前的底色、加载提示条、超时后的「重新加载 3D」按钮、无 3D 时的示例作品列表都在同一块深色上。选择器按 `.gallery-frame[src*="/lit-city/"]` 匹配，三处渲染入口（站内、公开页、模板体验）都不需要改标记。
- 名片文档内的 HTML 控件（「灯城名片」字样、翻面按钮、署名与作品数、分页、作品目录、悬停标题）用的是名片自己的深色变量，与站点主题无关。

## 有意保留、没有做的

- **服务端仍接受六个模板 id。** `lib/funtrack/rules.mjs` 的 `cardTemplate()` 没有改：旧客户端、幂等重放和大量测试还在提交旧 id。是否在服务端拒绝旧 id 是后续决定；在此之前，绕过界面直接调 API 仍能存出旧模板名片。
- 五个旧渲染器及其样式原样保留，用于渲染旧名片。`card-template-experience.js` 里旧模板的示例分支现在从界面到不了（路由已统一到灯城），制作流程模板格子和卡背色块的 CSS 也已无人使用；这些死代码留给上面那个后续决定一起清理。
- PNG 分享图仍是原来的统一浅色静态排版，没有改成深色。
- 没有给名片加二维码；没有改 `public/opening/` 的开屏影片。开屏在浅色主题下的收尾卡面仍是浅色，与现在只有深色的名片不一致，需要负责开屏的同事决定是否跟进。
- 模板体验页的文案（「模板体验」「使用这个模板」）没有改。
- `diagnostics/city-opening-compare.html` 仍按同一主题并排对照开屏与名片，浅色主题下两侧现在必然不同。

## 改动范围

- 模板与草稿：`public/card-templates.js`（`CARD_TEMPLATES` 仍是六个，用于命名和渲染已保存名片；新增 `NEW_CARD_TEMPLATE`、`NEW_CARD_STYLE`、`earlierTemplateNotice`）、`card-addition.js`、`card-remix.js`、`card-draft-flow.js`。
- 页面：`public/site.js`（草稿默认值、模板体验路由、制作第一至三步、同款确认页、名片页按钮文字）、`card-workspace.js` / `.css`、`creator-home.js`、`public-card.js`、`site.messages.js`、`creator-social.messages.js`、`theme.css`。
- 灯城渲染器：`public/lit-city/` 的 `index.html`、`controller.js`、`theme.js`、`style.css`、`back.js`、`player.js`、`config.js`（仅注释）、`README.md`。
- 新增文字都有英文条目。

## 验证

环境：macOS，Node v22.14.0，本机 Chrome 158.0.8127.91（无界面），Playwright 1.62.1（取自本机 npx 缓存，仓库没有安装）。本地服务只用了 18842 端口，结束后已全部停止。

### 自动检查（提交时的工作区）

- `npm run check`：退出码 0。
- `npm test`：754 项，754 通过，0 失败，0 跳过。基线 `05b5007` 是 738 通过、0 失败；多出的 16 项是 `tests/single-city-template.test.mjs` 的 15 项和 `tests/card-template-route.test.mjs` 的 1 项。
- `git diff --check`：无输出。

新增的 `tests/single-city-template.test.mjs` 覆盖：登记表仍是六个而可制作的只有灯城；草稿默认值和旧草稿载入后都是灯城 + 墨黑，`site.js` 里不再有 `template:'wall'`；制作第二步没有模板格子和卡背选择（中、英文）；旧模板 / 彩色卡背的预览被丢弃并回到第二步；六个模板、三种卡背以及未知模板的名片走「同款」和「更新名片」都不抛错并得到灯城草稿；经真实路由和 SQLite 走一遍「旧名片 → 更新 → 保存」，新名片是灯城，旧快照逐字节不变；旧名片在站内页、公开页、个人主页、工作台仍用自己的渲染器和自己的名称；`hasCardDraft` 的新语义；灯城文档不再依赖站点主题（不加载主题脚本、只有一套深色变量、控件对比度不低于 4.5）；`theme.css` 的舞台变量与站点深色主题一致；新增文字都有英文条目。

修改过的既有测试（断言确实应该变的）：

| 文件 | 改了什么 | 原因 |
| --- | --- | --- |
| `tests/card-addition.test.mjs` | 继续制作得到的草稿改为断言灯城 + 墨黑；`new` 起点默认灯城 | 以前沿用来源名片的模板和卡背，现在新名片只有一种 |
| `tests/card-feature-flow.test.mjs` | 各模板名片继续制作后断言 `city` / `ink`、签名不变，并补充断言原名片仍是原模板和钴蓝卡背；「有草稿」的用例重写；起点路由用例里的草稿改为靠签名区别于已保存名片 | 模板和卡背不再构成草稿差异 |
| `tests/card-template-route.test.mjs` | 挂载 / 使用模板的用例改用 `city`；新增五个旧 id 跳转到灯城的用例；测试环境补 `NEW_CARD_TEMPLATE` 和 `location.replace` | 模板体验只剩灯城 |
| `tests/card-workspace.test.mjs` | 六模板目录的断言改为单个示例入口（含英文文案）；英文下已保存旧名片的断言从目录里的「Try the Gallery card template」改为它自己的标签「Gallery card · 1 works in this card」 | 「探索模板」目录已移除 |
| `tests/creator-home.test.mjs` | 同款草稿 / 样式断言灯城 + 墨黑；访客按钮在灯城名片是「用同款制作」、旧模板名片是「制作我的名片」，含英文 | 同款不再带出旧模板 |
| `tests/creator-site-lifecycle.test.mjs` | 接受同款后断言灯城 + 墨黑，并出现点名「放映册」的说明；测试环境补 `NEW_CARD_STYLE`、`earlierTemplateNotice` | 同上 |
| `tests/navigation-contract.test.mjs` | 「探索模板」和卡中展厅链接的断言改为「看看名片长什么样」且只有灯城链接 | 工作台入口变了 |
| `tests/public-card-lifecycle.test.mjs`、`tests/studio-empty-state.test.mjs` | 只给测试环境补新标识符（`remixActionLabel`、`NEW_CARD_STYLE`），断言没改 | 这些测试按函数名切出 `site.js` 的片段运行 |

不在 `npm test` 里的三个脚本也跟着改了：`diagnostics/city-physical-back-browser.mjs`（切换站点主题后改为断言灯城文档没有 `data-theme`、底色仍是 `rgb(21, 25, 30)`）、`tests/browser/published-card-prompt.mjs`（预置草稿和结果断言改为灯城 + 墨黑）、`tests/fixtures/creator-workspace-browser-server.mjs`（能返回目录的 `index.html`，因为现在保存出来的名片是 `/lit-city/` 里的 3D 名片）。

### 浏览器里看过的

本地夹具（`diagnostics/settled-city-preview.mjs`，合成账号和数据），无界面 Chrome 截图后逐张看过下面这些拼图。「390」指 390×844 视口、3 倍像素比。

| 证据 | 内容 |
| --- | --- |
| [city-desktop.jpg](evidence/single-city-template-2026-12-02/city-desktop.jpg) | 9 件作品的灯城名片：站内名片页、公开页 `/c/<id>`，站点浅色和深色各一张。浅色页面里名片是一整块深色舞台，深色页面里与改动前一致 |
| [city-390.jpg](evidence/single-city-template-2026-12-02/city-390.jpg) | 同上，390 宽；外加 30 件作品、展开作品目录的公开页 |
| [city-miniature.jpg](evidence/single-city-template-2026-12-02/city-miniature.jpg) | 当前名片是灯城时，工作台和个人主页的缩略图，浅色 / 深色 |
| [builder-steps.jpg](evidence/single-city-template-2026-12-02/builder-steps.jpg) | 制作三步（桌面）：选作品、资料与签名、生成名片（浅色 / 深色） |
| [builder-steps-390.jpg](evidence/single-city-template-2026-12-02/builder-steps-390.jpg) | 第二步在 390×844 视口里的样子（浅色 / 深色）、第三步、英文界面的第二和第三步 |
| [workspace.jpg](evidence/single-city-template-2026-12-02/workspace.jpg) | 工作台：改动前的六模板目录，改动后的单个入口（浅色 / 深色），当前名片是卡中展厅 |
| [earlier-templates.jpg](evidence/single-city-template-2026-12-02/earlier-templates.jpg) | 白墙画展、卡中展厅、点亮收藏、作品手记、放映册五张旧名片的公开页，各自的渲染器和名称，按钮是「制作我的名片」 |
| [saved-backs.jpg](evidence/single-city-template-2026-12-02/saved-backs.jpg) | 翻到背面：墨黑、已保存的象牙白、已保存的钴蓝（浅色站点） |
| [start-from-saved-card.jpg](evidence/single-city-template-2026-12-02/start-from-saved-card.jpg) | 从卡中展厅名片「制作我的名片」、从灯城名片「用同款制作」、从卡中展厅名片「更新名片」的起点页 |
| [stage-states.jpg](evidence/single-city-template-2026-12-02/stage-states.jpg) | 浅色站点里的加载提示条、超时后的「重新加载 3D」、无 WebGL 时模板体验的示例作品和公开页的作品目录 |
| [controls-on-stage.jpg](evidence/single-city-template-2026-12-02/controls-on-stage.jpg) | 悬停标题、30 件作品翻到第 2 / 4 页并展开目录、从第 30 个位置打开的作品对话框、iframe 文档尚未绘制时的深色底 |

另外看过但没有放进仓库的两张拼图：1 / 3 / 6 / 10 件作品的公开页（390 宽，10 件时才出现分页）和深色站点下的超时、无 WebGL、同款确认页、更新名片起点页。

### 浏览器里由脚本核对的

- **前后像素比对**（[pixel-comparison.txt](evidence/single-city-template-2026-12-02/pixel-comparison.txt)，同一夹具页面在 `05b5007` 和本分支各截一次，共 47 组）：14 张旧模板名片页面（站内 + 公开，含 390 宽和深色）的差异都只落在按钮那一小块，占全图 0.017%–0.139%；4 张个人主页为 0.00000%；9 张深色站点下的灯城页面不超过 0.00516%；12 张浅色站点下的灯城页面只在名片舞台的方框内变化；其余 8 组是制作流程和工作台：第一步只变了步骤名和按钮文字（0.059%），第二、三步和工作台的页面高度变了。
- **灯城文档与站点主题无关**：在浅色和深色站点下读取 iframe 文档，都没有 `data-theme`，背景 `rgb(21, 25, 30)`，`color-scheme` 为 dark；舞台上的悬停标题 `rgb(230, 201, 142)`、标签 `rgb(170, 174, 181)`、翻面按钮文字 `rgb(233, 230, 222)` 两种主题下数值相同。iframe 高度与改动前相同（760 / 417 / 420 / 1026 / 1084 px）。
- **iframe 未绘制前不闪白**：把 iframe 换成空白的浅色文档再截图，浅色和深色站点下都是深色底。第一版只在外框上写 `color-scheme: dark` 时这里是一块白色，因此给 iframe 自身加了 `color-scheme: light`。
- **数量与打开作品**：1 / 3 / 6 / 10 件作品的作品目录分别是 1 / 3 / 6 / 9 项，10 件及以上才有分页，390 宽无横向溢出。公开页点位置弹出「名片中的版本 · v1」对话框并带登录回跳地址；站内页点位置跳到 `#/work/<id>?from=%2Fcard%2F<card>&card=<card>&play=1`。
- **制作并保存**：在浏览器里选 3 件作品走完三步并保存，页面显示「已保存」，接口返回的名片是 `template: city`、`backStyle: ink`、3 件作品。
- **旧链接**：五个旧模板 id 的体验链接，站内跳转和直接打开（含 `?sample=tiles`）最后都停在 `#/cards/templates/city`；不存在的 id 仍是「这个名片模板不存在」。
- **从旧名片出发**：从作品手记名片点「使用这个模板」、从卡中展厅名片点「从这张名片继续制作」之后，`sessionStorage` 里的草稿都是灯城 + 墨黑。
- **英文界面**：制作第二、三步、工作台、同款确认页、更新名片起点页、旧名片站内页在英文下没有残留的中文界面文字（作者资料是测试数据里的中文）。
- **390×844 视口里的第二步**：签名输入框在 490–542 px，吸底操作栏在 607–676 px，互不遮挡。
- **灯城物理卡背验收**（`diagnostics/city-physical-back-browser.mjs`，Playwright，[city-browser-checks.json](evidence/single-city-template-2026-12-02/city-browser-checks.json)）：13 项全部通过，页面错误 0 条。改动前的基线也是 13 / 13。
- **创作工作台验收**（`tests/integration/creator-workspace-browser.mjs`，[creator-workspace-browser-results.json](evidence/single-city-template-2026-12-02/creator-workspace-browser-results.json)）：7 项全部通过，其中包括「新作品加入已有名片 → 保存成新名片，原快照不变」。这次运行里保存出的灯城名片在站内页带真实封面。
- **发布后「加入名片」验收**（`tests/browser/published-card-prompt.mjs`，[publish-card-prompt-browser-results.json](evidence/single-city-template-2026-12-02/publish-card-prompt-browser-results.json)）：1440 / 390 / 320 三种宽度 × 中英文 × 三种起点共 18 个场景和 2 条边界路径全部通过。脚本原本自己找空闲端口，这次用一份只把端口固定为 18842 的临时副本运行。

## 没有验证的

- 真机、iOS Safari、微信内置浏览器、桌面 Safari、Firefox 都没有测。只有本机 Chrome 158 无界面模式，手机宽度是视口模拟。
- 没有碰预发和线上，没有真实 Clerk 登录、真实 D1 / R2；全部是本地夹具和合成账号。
- `npm run build:standalone` 没有跑。`diagnostics/city-consistency-browser.mjs`、`diagnostics/city-interaction-browser.mjs` 没有跑。
- Feed 里的名片条目和 PNG 分享图没有在浏览器里看（代码未改）。
- 站内名片页用眼睛看的只有 9 件作品的灯城名片和制作预览里的 3 件；1 / 3 / 6 / 10 / 30 件只看了公开页，两处用的是同一个 `/lit-city/` 文档。
- 旧模板名片的站内页没有逐张看，只做了前后像素比对；逐张看的是五张公开页。
- 灯城预览夹具不提供 `/media/*`，站内页截图里的作品封面是占位图；站内真实封面只在工作台验收的一张截图里看到。
- 舞台的外框、提示条和按钮配色依赖 CSS `:has()`。不支持 `:has()` 的浏览器只剩 iframe 自己的深色底，外框和提示条仍是站点主题色；没有在这样的浏览器上看过。
- `lit-city/theme.js` 的导出改了名字。部署时如果浏览器拿到新旧混搭的 `controller.js` / `theme.js`，名片会加载失败，是否会发生取决于静态资源的缓存策略，没有验证。
- 浅色站点下，已保存的象牙白卡背现在和深色站点下一样带着深色舞台的辉光（见 saved-backs.jpg），没有另外调整。

## 复现

```bash
npm run check
npm test

# 灯城预览夹具（合成数据），打开 http://127.0.0.1:18842/site.html#/cards
CITY_PREVIEW_PORT=18842 node diagnostics/settled-city-preview.mjs

# 夹具运行时，另开终端跑灯城验收（证据写到当前目录的 docs/evidence/ 下，建议在临时目录里运行）
CITY_PREVIEW_ORIGIN=http://127.0.0.1:18842 PLAYWRIGHT_MODULE=<playwright 的 index.mjs> node <仓库>/diagnostics/city-physical-back-browser.mjs

# 创作工作台验收
CREATOR_WORKSPACE_PORT=18842 node tests/fixtures/creator-workspace-browser-server.mjs
CREATOR_WORKSPACE_URL=http://127.0.0.1:18842 CREATOR_WORKSPACE_EVIDENCE=<输出目录> PLAYWRIGHT_MODULE=<playwright 的 index.mjs> node tests/integration/creator-workspace-browser.mjs

# 发布后加入名片验收（自己找空闲端口）
PUBLISH_CARD_EVIDENCE=<输出目录> PLAYWRIGHT_MODULE=<playwright 的 index.mjs> node tests/browser/published-card-prompt.mjs
```
