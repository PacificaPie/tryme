# 后端加载优化与验证（2026-12-06）

这批改动减少 Feed 浏览量查询的无关事件扫描，并缩短作品详情、Feed 和名片的串行读取链。API、排序、统计定义、用户隔离及缓存策略均不变。已完成本地实现、验证和 PR 准备；没有合并、生产迁移或部署，不能把下列本地收益称为线上收益。

基线为 `ce2c9e40e1191eae4b1d1beb527379578b1b86b8`，已包含 #118–#120。初始生产只读样本来自 `c5acf329a086bcf0e77058aa8591c20a1fec3110`。独立 worktree，没有修改共享主目录或未跟踪的交接文档。

## 瓶颈与处理顺序

| 优先级 | 证据 | 实施或结论 |
| --- | --- | --- |
| 1 | 推荐 Feed 对每个候选作品计算浏览量；原计划通过 `ft_events_work_received` 读取该作品的所有事件再过滤 `work_view`，排名查询中重复出现该扫描 | 新增 `0033_work_view_index.sql`，仅索引 `work_view`，覆盖 `work_id,received_at,actor_id`；不改变查询条件和计数口径 |
| 2 | 作品详情先由 getWork 读作者资料，再由 withWorkStats 重读；预览查询等待全部统计完成，尽管只依赖已选作品/版本 | 详情省去前一次资料读取；预览元数据与统计同时开始。详情 D1 调用 8→7，串行阶段 4→2；推荐 Feed 串行阶段 4→3 |
| 3 | 名片已知 authorId 后仍先等资料，再查创作者统计 | 两个独立读取并行，查询数保持 3，阶段 3→2；封面和页面壳仍不读统计 |
| 4 | 每个受保护请求先验证 Clerk 会话，再读取用户资料，然后进入业务路由 | 保留。用户资料还检查封禁、锁定、验证邮箱；本轮没有证据支持用缓存延迟这些状态。SDK 验证的 JWK 网络行为和真实 Clerk 耗时未测量 |
| 5 | 游戏读取为版本查询→R2→个人存档查询→流式文档；封面为资格/引用查询→R2 | 本轮保持原样。没有发现需要更换存储、引入公共缓存或新增基础设施的证据 |

发布中的外部 URL 探测、AI 文案/图片、云构建和浏览器媒体捕获没有出现在这些读取链路中。没有调用付费模型、触发截图/构建任务或生成真实用户互动；这些外部任务的耗时不计入 D1。当前主线 #119、#120 已处理各自的截图和文案问题，本 PR 不重复修改。

## 方法与数据范围

- 使用真实 standalone 鉴权边界和业务 router；SQL 在 Node 22.22.0 的 SQLite 执行。fixture 替换 Cloudflare 绑定和 Clerk；统计 SQL 单独计时，D1/R2/鉴权调用记录起止时间，取时间区间并集避免把并行等待相加。handler 剩余时间包括 JS 计算、JSON 序列化、调度及 Response 创建，不是纯 CPU 指标。
- 主样本：300 个合成作品、120,000 条事件，其中 12,000 条为 `work_view`，其余为 `external_open`，分布有偏斜，包含作者访问。用于检验事件增长后的扫描代价，不代表当前生产规模。
- 小样本：15 个作品、600 条事件。仅作品数接近生产公开 Feed，**生产实际事件数未读取**。
- 每个版本、每种数据/延迟配置、每个接口 20 次：保留首读，表中使用其后 19 次的中位数。无 p95 声明；本机并非专用性能机器，小于数毫秒的差异受调度影响。
- 延迟夹具每次 D1 调用增加 8 ms，R2 增加 20 ms，会话验证 2 ms、用户资料 25 ms，另加实际 SQL/路由处理。这是明确设定的敏感度实验，不是 Cloudflare/Clerk 实测值。
- 本地 Chrome 158.0.8127.108：桌面 1440×900、移动模拟 390×844；正常 40 ms / 10 Mbps、弱网 150 ms / 1.6 Mbps；7 个接口，每组合 5 次，共每版本 140 次。每接口先清空浏览器缓存，然后重复读取 4 次，全部响应 `no-store`，因此每次都进入后端。这不等于 Worker 冷启动、数据库冷页或真实手机测试。只验证接口传输，不验证产品页面渲染。
- 生产只读：3 个实际首页查询各 3 次，共 9 GET；每次 curl 新建连接。没有登录生产、没有生产阶段 tracing。总耗时包含 DNS、TLS、网络、Worker 和数据库；不能将 TTFB 当作 D1 耗时。

## 前后结果

主样本，单位 ms。D1 是绑定调用数，batch 中的两条 SQL 算一次调用；推荐游客 Feed 有 8 条 SQL / 7 次调用，登录多一条私人收藏查询。

| 路由 | 实际本地 SQL 中位耗时，前→后 | D1 调用，前→后 | 注入服务延迟后接口总耗时，前→后 |
| --- | --- | --- | --- |
| guest-likes | 0.91 → 0.62 | 6 → 6 | 34.4 → 19.5 |
| guest-recommended | 56.10 → 9.88 | 7 → 7 | 94.3 → 32.9 |
| signed-recommended | 56.31 → 6.34 | 8 → 8 | 126.1 → 61.1 |
| signed-work | 0.09 → 0.02 | 8 → 7 | 70.2 → 47.2 |
| guest-card | 0.06 → 0.06 | 3 → 3 | 29.2 → 20.1 |
| signed-card | 0.06 → 0.16 | 3 → 3 | 59.1 → 50.0 |
| signed-game（未改动） | <0.01 → <0.01 | 2 → 2 | 70.0 → 70.4 |

推荐查询计划由 `SEARCH e USING INDEX ft_events_work_received` 变为 `SEARCH e USING COVERING INDEX ft_events_view_work_received (work_id=? AND received_at<?)`。本地 workerd/D1 也确认选择该覆盖索引。作者排除、asOf 时间、rowid 高水位、点赞/评论排序、分页和实时展示计数保留。小样本游客推荐 SQL 为 0.60→0.55 ms，登录为 0.60→1.09 ms：没有足够证据声称当前小规模下有稳定 CPU 收益。

查询/R2/外部阶段：Feed/作品/名片无 R2 或 AI 调用；游客无 Clerk 调用；每个登录读取都有一次会话验证调用及一次用户资料调用（这是 SDK 方法数，不声称两次网络请求）。游戏有一次 R2 get 和两条 D1 查询。主样本游客 Feed 响应约 2.2 KB、登录约 6.6 KB，作品详情约 770 B。计算/序列化和响应体读取见证据数据，未发现压缩 DTO 值得改变接口的证据。

实际 Chrome 的总耗时中位数（每格 n=5，包括清空缓存首读；并非只列最优样本）：

| 视口 / 网络 | 游客推荐 Feed，前→后 | 登录作品详情，前→后 | 游客名片，前→后 |
| --- | --- | --- | --- |
| 桌面 / 正常 | 98.7 → 43.5 | 73.0 → 49.8 | 44.2 → 46.2 |
| 移动模拟 / 正常 | 96.8 → 43.5 | 67.6 → 52.4 | 43.9 → 46.4 |
| 桌面 / 弱网 | 170.3 → 169.9 | 159.4 → 162.5 | 161.8 → 162.3 |
| 移动模拟 / 弱网 | 164.5 → 169.5 | 163.9 → 163.3 | 161.5 → 162.3 |

弱网的传输延迟下限掩盖了服务端优化，名片在正常网络下也没有可辨别的端到端改善。CDP 网络仿真的计时不可简单等同于“服务端时间 + latency”；因此同时保留 fixture Server-Timing 和浏览器总耗时。首读与重复读取的所有样本均保留，不把清空浏览器缓存写成后端冷缓存。

生产初始样本（n=3/路由）：

| 实际首页请求 | 总耗时范围 | 返回大小 | 可见作品总数 |
| --- | --- | --- | --- |
| sort=likes&limit=5 | 274–340 ms | 2,336 B | 15 |
| sort=recommended&category=game&limit=8 | 180–356 ms | 3,906 B | 9 |
| sort=recommended&category=website&limit=8 | 416–758 ms | 2,282 B | 6 |

生产响应无分阶段 Server-Timing；TLS 建连范围约 38–137 ms。没有部署后的对照，不宣称这些请求已加速，也没有依据称冷启动为瓶颈。

## 正确性、迁移和缓存

- 新测试用有控制的 pending Promise 证明独立读取已经开始，不依赖脆弱的毫秒阈值；验证预览失败仍返回作品、统计失败仍报错、当前作者资料只读一次、账户收藏隔离及匿名 DTO 不泄露身份。
- 索引回归比较迁移前后事件行和查询结果，覆盖作者访问、其他事件类型、未来时间和晚提交 rowid；所有旧推荐/名片/作品/权限测试仍通过。
- API URL、字段、游标、排序版本、浏览统计语义均不变。所有这些 JSON 读取和游戏文档仍 `no-store`；没有用户间共享缓存，也不需要清 CDN。原有私人媒体缓存策略未改动。
- 追加迁移 `0033_work_view_index.sql` 和 schema/journal；不重写历史 migration，不改变数据。代码在索引未应用时仍能运行，只是得不到扫描收益。正常发布流程在部署前应用迁移。
- 索引在合成大样本中约 888,832 B / 12,000 cells，小样本 4,096 B / 60 cells；不是生产存储估算。索引增加 work_view 插入/删除的维护成本。未测生产迁移耗时或写入吞吐；发布前按现有流程记录恢复点。回滚代码可以保留索引，无需删除用户数据。
- Clerk 资料缓存、汇总计数表、通用响应缓存、R2 新域名、基础设施迁移都未加入。

## 验证与复现

最终主线 `ce2c9e4` 上：`npm run check`、1,294 项测试、6 项 cloud-builder 测试、`npm run build:standalone` 通过；本地 workerd/D1 全部迁移（含 0033）及查询计划验证通过。首轮借用旧主目录依赖时 3 个二维码相关测试因缺 jsqr 未能启动；独立按 lockfile 安装后全量通过，没有修改依赖清单。

可审计样本见 [results.json](evidence/backend-loading-2026-12-06/results.json)。它包含基线/改后 SQL、阶段计数、接口首读/重复样本、浏览器 280 个读请求和生产 9 个只读样本；所有账户/事件均为合成数据，生产部分只保留耗时/大小/数量。

```sh
# 在两个独立 checkout 内分别安装各自 lockfile；基线为 ce2c9e4。
# 从要测量的 checkout 运行最终分支中的同一个脚本。
node /path/to/final/tests/performance/backend-loading.mjs > local.json
WORKS=15 EVENTS=600 node /path/to/final/tests/performance/backend-loading.mjs > small.json
node /path/to/final/tests/performance/backend-loading.mjs --latency > latency.json

# 仅本机隔离服务器；Ctrl-C 结束自己启动的进程。
node /path/to/final/tests/performance/backend-loading.mjs --serve --latency
# 另一个终端；使用已有 Playwright 和 Chrome，无需生产凭据。
PLAYWRIGHT_PATH=/absolute/path/to/playwright/index.mjs CHROME_PATH=/absolute/path/to/chrome \
  node /path/to/final/tests/performance/backend-browser.mjs > browser.json
```

跨 session：前端无需适配 API；可以沿用现有请求和局部加载状态。实际页面调度/视觉验收由前端分支记录。集成时只需确认 0033 编号没有和其他待合入迁移冲突，并统一 review；真实登录、生产前后阶段观测、真机及远端写入开销仍未验证。
