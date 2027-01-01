# 作品运营后台

入口：`/operations.html`。管理员登录后，账号菜单出现「运营后台」。非管理员和游客无法读取作品列表、详情、审计或执行操作；静态页面不包含用户数据。

## 站点数据

管理员从侧栏进入，也可打开 `/operations.html#reach`。站内试玩统计需要单独开启。可在浏览器本地导入 GA4 汇总查看 UV、PV 和会话渠道。参阅[游戏首发执行手册](game-launch-2027-01-01.md)。

## 首页推荐

「作品管理」包含「全部作品」和「推荐管理」两个视图。操作方法、展示规则与本机验收步骤见[首页推荐管理](homepage-recommendations.md)。推荐管理复用已有的 0031 配置表。

## 配置与发布顺序

1. 先备份目标数据库，应用 `drizzle/0029_work_operations.sql`。它只新增两张表、索引和触发器；现有作品、版本、作者展示设置、名片、统计、上传和 AI 配置不变。必须先迁移再发布此版本，公共发现查询依赖新增表。
2. 发布经审核的代码。沿用原来的 Clerk / Sites 认证边界。
3. 在目标 Worker 的服务端绑定中显式配置 `FUNTRACK_ADMIN_IDS`，以逗号或空白分隔**已验证的应用用户 ID**。Clerk 身份形如 `clerk:user_...`，不能填写邮箱、昵称或裸 `user_...`。默认空值拒绝所有管理员请求。管理员可见的 `/api/me` 响应提供自己的 `user.id`；管理员名单由部署维护者核实后配置。
4. 用授权账号打开后台，核对当前账号与作品身份。无配置时 `/api/operations` 返回 `403 OPERATIONS_FORBIDDEN`。

管理员由部署维护者核实应用身份后配置。部署迁移保留现有名单；静态页面不能授予权限。

## 操作语义

| 操作 | 结果 | 保留的边界 |
| --- | --- | --- |
| 从公开发现下架 | 作品退出所有 Feed 排序、搜索、作者公开作品列表；引用该作品的名片退出 Feed | 作者列表仍有作品；作品页、游戏/媒体历史版本、已有名片分享仍可访问 |
| 解除运营下架 | 只解除运营隐藏 | 作者仍隐藏或归档时不会重新展示；不恢复删除的名片 |
| 分类修改 | 更新作品现有分类，并推进作者展示版本 | 不更改标题、内容、所有权、上传文件或版本；作者仍可再次改分类 |
| 推荐加权 | 后台只读展示历史值 | 2026-12-06 起不再影响排序（默认排序改为浏览量、点赞、发布时间，见 [Feed 默认排序](feed-hot-order-2026-12-06.md)）；设置和审计照旧保留 |
| 排除推荐 | 作品退出首页全部推荐位和默认推荐排序，旧加权清零 | 最新、点赞、评论排序及已有链接仍可用；恢复推荐也不解除隐藏或归档 |

这是发现层运营控制，**不是违规访问封禁工具**。不能用它承诺撤回已经分享或缓存的内容。当前 API、前端说明、测试均按这一边界实现。

浏览量、点赞量和发布时间决定自动推荐顺序。推荐加权不参与计算。访客与已登录用户使用相同的选品规则。

## API、审计与并发

- `GET /api/operations`：授权能力、当前操作者 ID、合法分类、加权上限。
- `GET /api/operations/works?q=...&state=...&category=...&source=...&sort=...&before=...&limit=25`：作品名/ID、作者名/ID 字面搜索；可组合状态、分类和来源筛选。`source` 为 html/url，`sort` 为 newest/oldest；按作品内部序号做 keyset 分页，每页最多 100 件，API 未指定时保持 24 件。
- `GET /api/operations/works/:id?before=...`：当前状态和每页 30 条审计，返回下一页游标。
- `POST /api/operations/works/:id`：`action`、必填 `reason`、`expected: {work, discovery, operations}`；分类操作另带 `category`，推荐操作另带 `boost` 与布尔 `excluded`。拒绝其他字段。

写请求沿用同源 / CSRF 校验，并带 `X-Funtrack-Expected-User` 以防换号。服务端以认证 ID 查询 allowlist，不信任前端能力开关、邮箱或请求中的用户 ID。

每次写入需要 `Idempotency-Key`。同一操作者重试同一内容返回同一审计回执，并附当前状态；同一 key 改内容返回 409。不同 key 是新的有审计操作。界面连接失败后保留 key，可重试；刷新详情或更改内容会创建新的提交。

单条 `INSERT SELECT` 在数据库写入时匹配作品、作者展示、运营三个版本，捕获实际前后 JSON；触发器同时更新运营覆盖状态与分类。任一步失败整体回滚。审计包含操作者、作品、原因、时间、操作、版本 ID / metadata ID、作者 ID、前后状态及三个版本号。数据库触发器禁止更新或删除审计。并发修改返回 409，必须刷新、重新确认后提交。作者自身的后续操作仍走原有 API，并通过既有版本号使过期运营表单失效。

## 本地验证与复现

```sh
npm run install:ci
npm run check
npm test
node --test cloud-builder/tests/runner.test.mjs
npm run build:standalone
node scripts/standalone.mjs migrate-local

# 可选浏览器依赖安装在本 checkout 的 .preview，不改应用依赖
npm install --prefix .preview --no-save playwright
.preview/node_modules/.bin/playwright install chromium
node tests/integration/operations-browser.mjs

# 人工查看：仅监听 127.0.0.1，合成账号和内存数据库
node tests/integration/operations-preview.mjs 8907
```

浏览器脚本使用真实页面、真实 API router、全部 SQLite 迁移和事务；身份、R2、analytics/build transport 是本地 fixture。它不能证明生产 Clerk 登录、真实 D1 网络或真实手机设备行为。截图和结果保存在 `.preview/operations/`；可用 `PLAYWRIGHT_MODULE` 指向已安装的 Playwright 模块。

部分旧功能的迁移测试显式启用 `operationsPrerequisite`，给当今 router 提供独立的 0029 表，同时继续缺省它们正在测试的历史目标迁移；不把旧 schema 无法执行当今查询误当作该旧迁移的数据回归。0029 自身另外从完整 0028 基线验证升级且不改旧数据。

## 回滚与撤销

- 撤销某次运营效果：重新核对当前状态、填写原因，执行恢复、还原分类或重新参与推荐。形成新审计；不要修改旧记录。
- 停止管理员访问：移除 `FUNTRACK_ADMIN_IDS`，已有运营控制继续生效。普通作者不能据此覆盖运营隐藏。
- 代码回滚：优先回滚 UI/写入入口、保留服务端读取控制的代码。完整回滚到本 PR 之前的版本会忽略运营隐藏和推荐控制，可能重新展示作品；需要维护者明确评估这一结果。旧代码兼容保留新增表，分类更改仍在原分类列中。
- 保留数据库迁移和审计；没有自动 destructive down migration，不删表、不删作品、不清除日志。

## 首页封面更换（2026-12-05）

先应用 `0030_operations_covers.sql` 再部署。管理员在作品详情中选择「更换首页封面」，上传 4 MiB 以内的 PNG、JPEG 或 WebP，预览并填写原因后提交。更新的是当前作品封面，因此首页卡片、该作品所在的顶部轮播及当前作品页共同生效；没有新增独立 Banner，也不更改轮播选品和排序。作者后续仍可换封面，历史版本和已生成名片保持原图。

`POST /api/operations/works/:id/cover` 接受 multipart：`cover`、`reason`、JSON 字符串 `expected`（work / discovery / operations）。继续要求管理员、CSRF、账号核对和幂等 key。归档作品拒绝更新。R2 使用新的不可变对象名并计入上传额度；SQL 单次 INSERT 检查三个版本，触发器原子创建 metadata、推进当前指针和写入不可修改的 `ft_operation_cover_actions`。与旧审计表共享幂等 key 边界；详情将两类记录按作品运营 revision 合并分页，`before` 使用返回的 `next` 游标。

部署不会自动授予管理员权限，仍须显式配置已核实的 `FUNTRACK_ADMIN_IDS`。回滚应用可保留 0030 表和触发器；旧 UI 不显示封面审计，但封面和历史快照仍可正常读取。

## 后台布局与配置管理（2026-12-06）

使用主站的深色主题、品牌标识、字体、按钮与颜色变量。作品采用紧凑表格，支持每页 25 / 50 / 100 件、组合筛选、重置和前后翻页；URL 保留筛选条件。详情和审计按需在抽屉中读取。不会一次下载全站作品或依赖深页 OFFSET；字面关键词搜索仍使用子串匹配，尚未实现全文检索或任意页码跳转。

左侧「AI 动态配置」管理提示词、功能开关和每日额度。读写都使用同一管理员权限、CSRF、账号核对；修改先预览并填写原因，发布后下一次请求读取。历史版本的「载入」只填入草稿，必须再次发布才生效。迁移与回滚见 [运行配置说明](runtime-config-2026-12-06.md)。

新增浏览器验收：`node tests/integration/operations-config-browser.mjs`，与作品浏览器验收分别运行，沿用 `PLAYWRIGHT_MODULE` 和本地 fixture。
