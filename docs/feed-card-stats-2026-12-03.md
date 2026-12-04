# Feed 名片一期下架与数字同步 · 2026-12-03

对应项目修正清单第 1、5 项。独立分支 `fix/feed-card-stats-2026-12-03`，开发及提交前核对的主线为 `389f3292e1b4c1d005a5cce8eba3bdb31bb75147`。本 PR 不合并、不部署，不修改头像处理、发布封面、录制、模型配置或调用额度。

## Feed：从公开发现入口下架，保留个人名片

| 之前 | 现在 |
| --- | --- |
| Feed 的“作品／名片”切换与推荐名片列表 | Feed 只显示作品，保留作品分类、搜索、排序、关注筛选和分页 |
| `#/feed?type=cards` 打开名片列表 | 地址和查询回落到作品，保留其他筛选；旧混合游标重新开始作品遍历，新作品游标可继续分页 |
| 本人名片有“允许在 Feed 中推荐”设置 | 隐藏此设置；旧客户端写入返回 `CARD_FEED_PAUSED`，不伪装成功 |
| 公开 discovery 接口能推荐名片并读推荐封面 | `type=cards/all` 只返回作品；推荐名片封面入口返回 404 |

制作、管理、分享、作者主页中的名片、原有 `/c/<id>` 和 `/u/<code>` 链接及分享封面仍保留。未删除名片、作者或历史 Feed 选择记录。

`public/feed-policy.js` 的 `FEED_CARDS_ENABLED=false` 同时用于前后端，是可恢复的发布范围控制。将来恢复时需要评估原有保存选择是否继续生效；改回 true 会恢复原有选择机制和入口，不需要数据库迁移。这里不改变作品推荐算法或运营控制。

## 数字：复现结果与修复

主线已经通过 `creatorStats` 实时读作品数、试玩计数和去重收藏人数。没有新增每日任务、计数表、指标口径或数据库写入。

本地基线使用原版前端、真实业务路由、SQLite 迁移和合成账号：

| 链路 | 基线结果 |
| --- | --- |
| 初次打开本人名片 | `works=2, plays=0, favorites=0` |
| 其他账号试玩，并收藏这位作者的两件作品 | API 立即变为 `2,1,1` |
| 保持原名片页面打开 | 渲染输入仍是 `2,0,0`，没有刷新机制 |
| 重新打开、公开分享页 | 正确读取 `2,1,1` |

因此已证明的缺陷在已打开页面的统计生命周期。不能把这说成后端没有关联数据，或声称解释了每个真实账号的历史反馈。

源码候选 `(mine && me.stats) || card.stats` 中 `mine` 实际只匹配本人**未保存预览**，不会覆盖保存名片的 API 统计。该候选不是已保存名片的根因。另发现 `syncCardPreview` 在设计指纹不变时提前返回，会保留预览对象中的旧统计；原来的 `me.stats` 分支掩盖了显示问题。现在更新预览统计但保留对象身份、作品快照和保存幂等键，渲染统一使用当前名片的 `stats`。

修复后的刷新规则：

- 已保存灯城名片、公开灯城名片、资料与形象步骤、未保存预览：页面可见时每 60 秒读取一次现有 API。
- 返回标签页／窗口时，距离上次读取达到 60 秒才刷新；隐藏页面不轮询。没有全站后台刷新或每日 cron。
- 可点“刷新数字”立即读取；单个组件只允许一个在途请求，请求 15 秒超时。失败保留上次数字并提示失败；不可用不会显示为 0。
- 离开路由或更换账号后取消请求、计时器及监听，迟到结果不能更新另一张名片。
- 数字变化才向 3D iframe 发送新版本，保持原 iframe、当前翻面和浏览状态。头像绘制算法未修改。
- 分享图原有逻辑已在每次生成时重新读取公开名片。本次验证确认 PNG 画入最新数字；已经下载的静态图片不会自行更新，需要重新生成。

页面下方也显示可访问的文字数字、刷新按钮和刷新说明，便于核对卡面。

## 指标口径（保持现有含义）

| 字段 | 含义 |
| --- | --- |
| works | 作者名下 `listed` 且未归档的作品数；不局限于当前名片选中的作品 |
| plays | 其他账号的 `play_start` 累计次数（内嵌作品就绪后首次输入才记开始，单纯打开不计）；作者自玩不计，事件重试不重复计数；不是独立玩家数或浏览量 |
| favorites | 当前仍收藏作者任一作品的去重其他账号人数；同一人收藏两件仍是 1，取消最后一件才减 1；自收藏不计，不是点赞数 |

试玩与收藏不因作品从 Feed 隐藏而重写口径；试玩是累计值。收藏查询按作者全部作品去重，并非只读当前名片／当前 listed 作品。

## Migration 0026 与生产只读核对

源码 `drizzle/0026_creator_card_face.sql` 已包含历史非自玩 `play_start` 回填和 `ft_count_creator_play` 插入触发器。现有迁移测试验证从 0025 迁移后的回填、重复事件、自玩排除以及所有旧值保留。

本次生产 D1 **仅 SELECT** 的结果：

- `d1_migrations` 记录存在 `0026_creator_card_face.sql`。
- `ft_creator_stats` 表和 `ft_count_creator_play` 触发器存在，触发器 SQL 与源码一致。
- 聚合检查 3 个有计数／事件的作者：事件汇总 22 次，计数表 22 次，不一致作者数 0。

只保留 schema 元数据和聚合值，没有读取输出他人账号身份、收藏明细或内容；没有回填、迁移、修改生产数据。此结果证明读取时的计数一致性，不是生产端到端互动验收。

## 验证与证据

- `npm run check` 通过。
- `npm test`：1019 个测试通过。首次并行 build／browser／全套测试时有一个未修改的分类扫描耗时阈值失败，独立复测及最终全套均通过，未放宽阈值。
- `node --test cloud-builder/tests/runner.test.mjs`：6 个测试通过。
- `npm run build:standalone` 通过；没有部署。
- Chrome 本地真实 UI／路由／SQL：10 组验收通过，无未捕获浏览器错误。包含本人／公开卡面、定时与手动刷新、自玩排除、同一人多作品收藏、取消最后收藏、翻面保持、资料预览、保存后读取、重新打开、生成并下载 PNG，以及 390px 手机模拟视口。
- 额外从真实浏览器的试玩按钮进入作品、在 iframe 内执行键盘首次操作并点击收藏，确认客户端产生 `play_start`、收藏请求，公开名片读取到新数字；见 [客户端互动证据](evidence/feed-card-stats-2026-12-03/interaction-results.json)。
- 单元／路由回归另外覆盖失联与超时、页面隐藏／返回、退出／账号切换的迟到结果、旧 URL／分页／缓存回落、公开字段与分享链接保留。

机器证据：[基线](evidence/feed-card-stats-2026-12-03/baseline.json)、[浏览器](evidence/feed-card-stats-2026-12-03/browser-results.json)、[生产只读](evidence/feed-card-stats-2026-12-03/production-read-only.json)。

| 修复前本人名片 | 修复后本人名片 |
| --- | --- |
| ![基线本人名片](evidence/feed-card-stats-2026-12-03/before-owner.png) | ![本人数字刷新](evidence/feed-card-stats-2026-12-03/after-owner-counts.png) |

[桌面 Feed](evidence/feed-card-stats-2026-12-03/after-feed-desktop.png) · [手机 Feed](evidence/feed-card-stats-2026-12-03/after-feed-mobile.png) · [手机公开名片](evidence/feed-card-stats-2026-12-03/after-public-mobile.png) · [实际导出 PNG](evidence/feed-card-stats-2026-12-03/export-current-counts.png)

### 本地复现

安装锁定依赖 `npm run install:ci`。启动 fixture，然后运行 browser 脚本（需要本地 Playwright 与 Chrome，`PLAYWRIGHT_MODULE` 可指向独立工具目录的模块文件）：

```sh
FEED_CARD_PREVIEW_PORT=18866 node diagnostics/feed-card-stats-preview.mjs
# 在另一终端
node diagnostics/feed-card-stats-browser.mjs
node diagnostics/feed-card-interaction-browser.mjs
```

fixture 只监听 127.0.0.1，使用内存 SQLite／R2 和虚构身份，重启即重置数据。完整 browser 脚本应在刚启动的 fixture 上运行，interaction 脚本也可在其后运行。

复现旧页面不刷新：将基线 `389f329` 的 `public/` 从 `git archive` 提取到临时目录，以 `FEED_CARD_STATIC_ROOT=<临时目录>/public FEED_CARD_PREVIEW_PORT=18865` 启动相同 fixture，再运行 `diagnostics/feed-card-stats-baseline-browser.mjs`。基线前端与本次使用同一现有统计后端；这些统计 SQL 未改动。

### 验证边界

未部署此 PR，未通过真实生产账号新增试玩／收藏，也未验证真实手机、Safari、微信 WebView 或线上 CDN 更新后的缓存。浏览器证据是本地合成数据与 Chrome 手机尺寸模拟；生产证据仅限上述只读 schema／聚合检查。头像流程及 PR #67、沙箱 PR #68、录制 PR #71 的验收仍归各自会话。
