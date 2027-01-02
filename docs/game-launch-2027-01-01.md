# TryMe 游戏首发执行手册

> 运营指标、采集窗口与限额、0047 迁移和 Google 汇总接入的最新说明见[运营数据与首周验收](operations-insights.md)。下文为首发时的记录。

2027-01-01 · 工程负责发布和回滚，运营核对首屏和每日样本，产品在首周复盘。生产实际版本以 GitHub Actions 的发布记录及两个域名的 /deployment.json 为准。

**首发范围**　采用 12 月 30 日计划的 B 方案。新投稿仅游戏，保留历史其他类型的数据、作者管理和分享。首屏无需看完短片即可去游戏库或发布游戏。沿用 PC 游戏封面与精选交互，展示游戏玩法、设备标注和是否站内托管，手机优先可触控库存。首发用现有排序和人工精选，不启用视频管线、第三方跟踪或联网游戏运行时。

## 一、基线与本次差异

| 证据 | 核对结果 |
| --- | --- |
| 既有《TryMe 游戏方向开工计划与前端文案》 | 12 月 30 日的盘点为 49 件公开作品、41 款桌面游戏、27 款手机游戏、8 件网站，精选 5 位与游戏 8 位仅 10 款不同游戏。手机和桌面可能重叠。这是历史快照。 |
| 发布前远端 main | 94d300c 只同步 README，前一提交为 #208 ae1c230。2027-01-01 08:53 UTC 只读抽查两个正式域名均运行 ae1c230，发现共 49 件，其中游戏 41 款（托管 36、外链 5），网站 8 件，other 0 件。桌面推荐 41 款含 14 款设备未标注，手机 27 款含 26 款托管。D1 至 0044，库存核验 ready=1。 |
| 协作者 PC 基线 | Xubin-pc-creator-ui 的 e6be30d，领先上述主线 1 个提交。游戏库、个人页和发布页交互纳入这次集成，原混合查询和网站选项在本分支收口。 |
| 集成分支 | feat/game-launch-20270101 基于上述提交，不带其他开放草案。部署前比较远端 main 与本分支，尤其留意 0045、0046 是否被其他提交占用。 |

### 发现与库存

- 查询在分页、计数和热门排名前筛选 `game`。游客、登录用户、搜索、关注、作者公开作品、老列表和首页候选使用相同游戏边界。推荐再剔除被排除推荐的作品。主页画廊只显示仍有效的公开样例。旧网站分类链接转到游戏库，重置分页，网站推荐 API 返回空。
- 运营后台保留全类型管理，推荐编辑仅精选与游戏。发布游戏推荐不会提升被隐藏的网站草稿。原网站线上配置与草稿单独保留，恢复该栏目时应显式检查 `websiteDraft` 并预览。作者工作台、既有链接、名片快照、编辑、版本与归档规则保留。作者隐藏和运营下架仍按原访问控制，不可把“移出发现”宣传成彻底撤回。
- **盘点先行**。工程在目标库的获批只读环境运行 [库存 SQL](../scripts/game-inventory.sql)，可在 0045 前执行。它只返回汇总，不返回 URL、标题、用户或作品 ID。下面只操作本机，空库结果不能当生产库存。

```sh
node scripts/standalone.mjs migrate-local
node node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config wrangler.standalone.jsonc --persist-to .preview/standalone-state --file scripts/game-inventory.sql
```

| 核对列 | 运营动作 |
| --- | --- |
| `discoverable_games / unclassified / websites` | 仅列出已允许公开、未归档、运营未隐藏的三类。历史 `other` 可能是游戏。在管理员全部作品里按「可交互趣味作品」（other）筛选，作者确认后通过已有编辑或运营审计改分类，保留原展示偏好。禁止批量改成游戏。 |
| `recommendable_games / linked_games` | 前者再扣除排除推荐，后者为全部可发现游戏中的外链数。优先把能验证操作的托管游戏放到首屏。 |
| `desktop_pool / mobile_pool / both_pool / device_unknown` | 推荐池中桌面含设备未知，手机仅 mobile 或 both。未知数覆盖全部可发现游戏。先让创作者真机检查后补设备，不推断触控支持。 |

**建议发车条件**　两端分别核对 5+8 个运营位置，优先做到 13 款不重复，记录作者数和实玩结果。任一端不足 13 款时只推能玩的精选，收短列表，优先复核 other 和缺设备的存量，够数再扩大投放。旧版轮播或横排不足 3 条会隐藏，PC 还会从候选补齐至多 7 张展示图。若实际可玩不足 3 款则暂停该端宣传，保留单款分享。禁止用下架、未公开、跨设备不适配或非游戏凑数。

### 主玩法与发布

[稳定键](../public/gameplay.js) 依次为 `casual` 轻松解压、`action` 挑战手速、`puzzle` 动动脑筋、`party` 和朋友玩、`simulation` 模拟经营、`story` 沉浸剧情。沿用 PC 已有六个序号和中英文文案。只有游戏显示可选单选框。类型 `category`、来源 `source`、设备 `devices` 各自独立。
发布入口默认 game。旧客户端显式提交 website 或 other 会返回 422，已成功请求的相同幂等重放保留。Agent 只接受游戏，凭证仅用于本人接收本次交接。旧草稿需要确认其确为游戏才可新发。已发布的旧类型可保留或由作者明确改为游戏，不能把游戏改成非游戏绕过。线上不批量重分类。

**站内托管边界**　上传单个 HTML、打包静态文件夹或导入公开 GitHub 仓库，构建产物经校验后放入对象存储。Agent 是交接入口，需本人检查后发布。草稿预览和正式版本隔离，游客打开当前可用版本，账号存档沿用原权限。两站共用正式 Worker、D1 和对象存储，国内站经原有网关转发。这里的“内网部署”指站内托管，未提供企业私有网络、VPN、任意后端进程或访问内网的能力。托管页保持 sandbox 和 CSP，联网服务需自行部署为 HTTPS 游戏链接，受目标站嵌入策略限制。禁止为联机功能放宽跨域策略。生产大文件上限取上传能力接口，当前配置 100,000,000 字节，8 MiB 分片。库存标记异常、维护或预算不足时拒绝相应上传，不手改生产库存。

1. [0045](../drizzle/0045_gameplay.sql) 增加可空的 `ft_works.gameplay` 和 CHECK。存量保持 NULL。只读展示时 PC 优先用已保存选择，历史关键词和精选标签只在本地兜底，不能当人工标注或训练真值。
2. 上传沿用原 AI 简介的文本、仓库材料或截图，在同一响应可附带一个允许的键。自定义提示也追加格式约束。无模型、失败、缺字段、无效建议均不要求重试，正常简介仍能使用。人工修改和主动清空优先，换来源撤销旧猜测。没有为主玩法新增模型请求、补跑或独立配额。
3. `POST /api/works` 的可选字段参与发布幂等校验。在原事务落库。作者用 `PATCH /api/works/:id/discovery`，带 `action=categorize`、类型、`expectedRevision`，可合并改设备和玩法。省略保留、空串清除，非法值或非游戏带非空值返回 422，非作者 403，旧版本 409。转出游戏由触发器清空，运营改类同样适用。修改主玩法不会生成游戏文件新版本。
4. 原客户端、批量、Agent 和导入仍可不传。单条发布或事后编辑可补，旧批量不逐条调用模型。原有设备与手工确认要求保持。历史内容不跑付费回填，运营先检查首屏样本。若新增键，同时更新共享字典、双语显示、AI 格式、SQL 约束和旧序号兼容测试。

## 二、运营怎么读数据

登录管理员账号，进入 `/operations.html#reach`，或从「运营后台 → 站点数据」进入。沿用服务端 `FUNTRACK_ADMIN_IDS` 白名单和已验证应用账号。未配置不授予任何人。静态页面不含数据，普通作者不能读取 `GET /api/operations/reach`。GA4 汇总是管理员本机选择的独立文件。

**已有统计**　[创作者契约](analytics-contract.md) 的 `GET /api/analytics` 仅限本人，支持作品、版本、排除自己、UTC 日或周以及 1–90 天。作品浏览 UV/PV 来自 `work_view`，不能把多个作者各自的 UV 相加当成站点人数。原登录曝光按账号、作品、UTC 日去重。访客浏览与试玩已有独立随机访客编号和预算，每分钟默认合计 240 次，超限可能少记，访客会话失败有免记录试玩降级。作品打开、首个输入、可选完成、外链点击、开始后可见时长分别解读。客户端完成未核验，时长可能含挂机。保留现有行为，不给游客补写创作者曝光账本。

**新增站内样本**　仅覆盖启用后可见的主应用与发布指南。每个文档使用随机 UUID，最长 30 分钟或到 UTC 换日即停。同页路由不增计，刷新、新标签或新页面另计。主键是服务端 UTC 日和该编号，迟到或重复请求不倒退。每次访问只取最佳一条有序路径，曝光过的作品 ID 仅在本页内存保留最近 300 条。按今天或近 7 天（含未结束今天）查看。无分母显示横线。关闭、零样本、故障、超过查询上限各有独立状态。

| 指标 | 分母与边界 |
| --- | --- |
| 页面加载记录、发布指南 | 每页第一次可见并成功上报后计入。指南是其中一部分。此项既不能估算跨页独立人数，也不统计每次 SPA 路由 PV。 |
| 发现页可见 → 详情 → 就绪 | 前台卡片至少一半连续可见 1 秒，包含外链游戏。后续仅同款托管游戏按顺序进入详情、收到 iframe 就绪信号。渲染了容器仍可能加载失败。 |
| 首次操作 / 可见 | 托管游戏就绪后 SDK 收到真实指针按下、触摸开始或按键，按有该路径的访问计。打开、预览播放和站外点击不算开玩。 |
| **持续操作 / 可见** | 首发主指标。同一局前台至少 3 次非重复操作，首尾至少 5 秒，计入的相邻输入间隔 0.25–12 秒。隐藏后重算。同步看持续 / 首次，排查开局流失。长按或低频玩法可能被低估，机器人和恶意游戏可伪造信号。 |
| 全入口首次、持续与再玩另一款 | 包含分享直达。再玩率为同一次访问操作过至少两款不同托管游戏的访问数 / 全入口首次操作访问数。重复同一款不算。它衡量连续探索，不能证明是推荐导致的，也不代表次日留存。 |

渠道优先读 `?utm_source=`，写在 # 前，例如 `/site.html?utm_source=xhs#/feed`。根路由仅转发允许的来源标签。创作者用 creator，社群用 community，小红书、微信、抖音、微博、知乎、B 站等并入社交。ChatGPT、Gemini、豆包、DeepSeek 等并入 AI。没有标签才按来源主机归类，Gemini 先于 Google 搜索。无来源信息也可能因浏览器隐私限制丢失，未知值归其他。没有精确广告归因，也不把 AI 来源等同于模型引用。设备仅按 760px 宽度分组。

**首周决策建议，均为待验证目标**　首轮用同一来源组合做内部基线，先过数据质量门槛。每天固定 UTC 时刻保存汇总与分母，记录投放和版本。连续 7 个日历日同口径，至少 100 次可见和 30 次全入口首次后再初判。建议持续 / 可见 ≥ 10%，持续 / 首次 ≥ 40%，再玩率 ≥ 15%。未达到先检查设备适配、首帧、第一步提示和重复排位。样本小、刚发布、触顶、外链占比变化或自测比例高时只报告观察值，不据此定输赢。后台的近七天包含今天，不能称作七个完整日。

## 三、可选站点 UV、PV 与 Google 方案

**现状和选择**　基线应用代码、配置和部署流程中未找到已启用的 GA4、GTM、Search Console 验证或 Cloudflare Web Analytics 信标。DNS 验证、边缘自动注入和平台已有面板无法从代码判定，本次没有登录外部控制台。先让站点所有者核实已有资源。平台请求数包括资源、接口和自动访问，不可换算为人次。[Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/) 可作为不用 Google 的备选汇总来源，须先验证区域可用性、隐私、哈希路由与统计口径。本次后台只接受指定的 GA4 汇总格式。

**本地立即验收**　管理员在「站点数据 → GA4 流量」选择 [合成示例](../tests/fixtures/ga4-aggregate.example.json)。应显示样例标记、站点、时区、日期、UV 120、PV 327。三行渠道用户数相加为 133，不能用它代替去重总数。清除或刷新后恢复未导入。选择无效 JSON、明细或超过 16 KiB 的文件应拒绝，不能残留上个文件的数字。文件不会上传、写入浏览器存储或进入 D1。仅在授权设备操作，导入前人工核对源文件，勿将报表提交进仓库。

### 已有 GA4 时

1. 选择已验证的 Web 数据流，确认域名、覆盖范围、内部流量过滤、属性时区和数据新鲜度。保持两个站点独立，不能直接相加推算全球去重。指标为 Web 范围 `totalUsers`（指定期间去重的 GA 用户，受同意、身份识别、跨设备与拦截影响）和 `screenPageViews`（含重复浏览，限定 Web 主机）。同一用户可经多个会话渠道进入。详见 [Data API 字段](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema)。
2. 在获批本机，使用有属性只读权限的账号和已开通 Analytics Data API 的 OAuth 客户端，取得短期 `analytics.readonly` 访问令牌。通过本地凭据管理器注入 `GA4_READ_TOKEN`，不要写入文件、命令行、聊天或 Worker。把数字属性号注入 `GA4_PROPERTY_NUMBER`，不要填衡量 ID。日期为示例，改成实际日期。

```sh
node scripts/ga4-summary.mjs --fetch "$GA4_PROPERTY_NUMBER" trymecard.com 2026-12-25 2026-12-31
unset GA4_READ_TOKEN
```

3. [脚本](../scripts/ga4-summary.mjs) 仅在显式执行时访问 Google，按批准域名和 Web 平台过滤，查询 1–90 天。[一次批请求](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/batchRunReports) 获取两张表，第一张无维度取全期总数，第二张按 `sessionDefaultChannelGroup` 分组。无用户、页面、来源网址或日期明细。文件在 `.preview/`，权限 0600，使用后按团队要求删除。脚本拒绝空响应、字段不符或不完整行，后台提示阈值、抽样或合并行。零值必须来自有效报表。不能由“未导入”判断 GA4 是否已部署。
4. 导入后用同一日期、时区、域名、平台和指标在 GA4 探索里交叉核对。若 403 先查属性权限与 API，429 暂停并稍后人工重试，缺数据查标签、同意覆盖及报表延迟。没有定时轮询或线上 Google 密钥。当前只用模拟响应和合成汇总验收，真实属性兼容性、OAuth 与网络待实测。

### 尚无采集时的开通条件

这次未在网站插入外部标签。以下是另行授权后按需执行的接入步骤。导入文件不产生 GA 历史数据。

- 核实已有标签、平台自动注入和 GTM 触发器，只保留一条采集路径。取得相应区域的隐私与同意批准，公布用途、第三方、保留与退出方式。拒绝或撤回后不加载、不发送。先在独立测试属性试验。无批准或不能验证 URL 脱敏时保持关闭。
- 仅在已批准的公开页面使用真实 Web 流 ID。手动 SPA 方案需在每次配置时设置 `send_page_view: false`，关闭增强型衡量的历史变化自动浏览和重复的 GTM 触发器。关闭不需要的表单、站内搜索、外链、广告与跨域关联。参看 [Google 浏览量配置](https://developers.google.com/analytics/devguides/collection/ga4/views) 和 [单页应用验证](https://developers.google.com/analytics/devguides/collection/ga4/single-page-applications)。
- 路由成功渲染时通过唯一监听器按导航实例发一次 `page_view`。首次、刷新、有效前进后退和切换另一款公开游戏分别计一次。相同导航的重绘、加载占位、换语言、弹窗、筛选、滚动、URL 规范化不增加。仅在内存用导航序号去重，不把游戏 ID 发出去。仅覆盖公开路由时，报表必须标注覆盖范围。
- 用固定标题与干净的绝对 `page_location`，例如 `https://trymecard.com/discover`、`/play` 或 `/publish-games`。仅保留审核过的渠道映射或空来源，明确覆盖 `page_referrer`。不要传原始链接、哈希、搜索词、标题、用户标识、Agent 交接码、仓库或草稿参数。登录、管理、发布、工作台、私密、共享快照和沙箱内禁用。SPA 中已经加载的标签可能继续自动发事件，必须验证切换到敏感路由也没有外传，无法隔离就不启用。指南现有 CSP 只允许本站资源，无需为预览改动。
- 用 DebugView 和网络面板逐次比对。一轮“首屏→公开详情→返回→重绘”应恰好 3 个浏览事件，拒绝同意、敏感路径和测试秘密串均为零泄露。复核会话来源准确性，来源裁剪可能增加 Direct。遵循 [Google 对个人信息的要求](https://support.google.com/analytics/answer/6366371?hl=en)。

## 四、后端风险与开关

| 优先级 | 上线前动作及降级 |
| --- | --- |
| P0　数据与权限 | 先核对 D1 绑定与回滚书签，在预发顺序执行 0045、0046。缺 0045 时发布或编辑可能失败，必须先迁移。确认白名单管理员可读，未登录和普通账号不可读。管理页面无可复用凭据。 |
| P0　匿名接口滥用 | 正式配置的 [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) 对该路径 POST 在每个边缘位置用共享键近似限制 90 次/60 秒，包含格式错误请求。超量 429，绑定故障 503。GET 仅读开关。该限制已进入 Worker，不能抵扣 Worker 请求或作为全局精确限流。热点或洪泛要另配上游 WAF，国内代理避免一刀切封出口，保留正常游戏路由。Origin、CSRF、枚举和 UUID 无法证明真人。 |
| P0　写预算与偏差 | 正式站 FUNTRACK_SITE_REACH=1、FUNTRACK_REACH_PER_MINUTE=18。其他环境缺开关默认关闭。分钟预算允许 1–999，非法值回退 120，停采用开关 0。全站共用库内 UTC 分钟预算，访问进阶与当日计数在同一 SQL 事务中完成。重放不花进阶额度，触顶仍有请求和读取成本。 |
| P1　代表性与成本 | 先到先记，高峰渠道和后续输入可能漏记。后台显示单分钟最高进阶次数与上限，不能反推漏记量。触顶、边缘拒绝或中途调额时暂停渠道结论。按 [D1 读写计费口径](https://developers.cloudflare.com/d1/platform/pricing/) 监测。当前上限每 UTC 日 25,920 次进阶，访问和预算两表合计约 51,840 行修改，另计清理与原业务。实际余量不足立即降额或关停。 |
| P1　读取、留存与负载 | 仅管理员手动拉取固定 UTC 窗口。按主键日期前缀先限 20,001 条再聚合，超过 20,000 直接提示缩短窗口。峰值最多读 7 行。独立 Worker 的分钟 cron 每 5 分钟删除最多 1,000 条访问和 32 条到期预算记录，保留今天及此前 7 天，故障时可能积压。未接 cron 的环境禁止先开后补。持续超过 200 次新增访问/分钟可能超过清理吞吐，先降预算或停采。 |
| P1　发现查询与上传 | 现有热门排序仍有候选逐项计数。关注 D1 rows read、p95、429、5xx、R2、队列和大文件并发。新统计不参与排名或权限。异常时先停采，缩减首页槽位和预览，不在列表请求中执行模型或新增分析聚合。 |
| P2　扩量 | 持续接近读上限后，先用受控离线日汇总。验证真实需求后再考虑专用统计服务、预计算候选或队列。 |

[客户端](../public/site-reach.js) 先查同源开关。DNT/GPC 或 iframe 不采。仅发生阶段、全入口或第二款状态变化才叠加到最初的一次上报，450 ms 合并，离页尽力发送，无心跳、无重试。超时、配置关闭、数据库故障不阻塞发布与游戏。载荷限制 512 字节，禁止额外字段，无 Cookie、Referer、账号、作品 ID、原始路径或按键。基础设施本身仍可能处理 IP 和访问日志，需要独立审查。此统计不替代同意管理，若当地需额外同意，接好同意门控前保持关闭。

**停采与回滚**　将目标 Worker 的 `FUNTRACK_SITE_REACH` 设为 `0` 或移除并发布配置，验证 GET 为 false，既有标签页的 POST 不落库。紧急时在边缘封该路径。只改控制台可能在下一次发布时被覆盖。保持定时清理直到过期数据排空。授权维护人员可按批重复执行 [expireReach](../lib/funtrack/site-reach.mjs)，核对最早日期和错误日志。应用异常回退 Worker 与同版本静态资源，保留新增列和表，清理任务随旧版本消失时单独安排。旧版本可能重新显示网站，回退前核对推荐配置。转出游戏已清除的玩法需作者重新确认，不盲目恢复整库。

## 五、GEO 与创作者入口

公开入口为 [游戏发布指南](https://trymecard.com/publish-games)。静态正文由 [发布指南模板](../lib/funtrack/publish-guide.mjs) 生成。首页、站点页脚与关于页有常规链接，无登录也可阅读。正文写明单文件、文件夹、公开 GitHub 仓库、外链、触控和访客试玩的限制。用户自愿复制可见的发布前检查提示词，自己核对、自己确认发布。禁止嵌入隐藏指令、伪造推荐、植入外站或在公开资料中提供 Agent 一次性码。

- canonical、标题、摘要、OG 和 WebPage JSON-LD 与正文一致。`robots.txt` 指向 `/sitemap.xml`，只收录正式域名的固定指南。镜像统一 canonical。预发使用访问限制或边缘 noindex，不提交站点地图。没有动态作品列举、草稿参数或分享凭证。主应用哈希壳、分享页、游戏文档和相关 API 采用保守 noindex，管理页原有 noindex。权限控制独立于爬虫规则。[站点地图](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)和 [noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing) 都不能保证搜索结果立即发生变化。
- 发布后由域名持有人核实现有 Search Console 资源和权限，必要时验证域名、提交站点地图并检查 URL。核对 200、原始 HTML、 canonical 和移动端可用性。按[搜索效果报告](https://support.google.com/webmasters/answer/7576553?hl=en)逐周跟踪该页曝光、点击、CTR、品牌与非品牌查询。它只能描述 Google 搜索的一部分。
- 每周固定 5 个无品牌问题，在相同语言和地区的独立会话人工抽查，例如“如何把 AI 生成的单文件网页游戏分享给手机用户”。记录工具版本、是否提到 TryMe、引用的真实链接和事实是否正确。结合后台来源表的 AI / 搜索 × 发布指南访问、创作者自愿反馈与新游戏数观察。复制动作不追踪，跨页无持久标识，不能声称某次引用促成了发布。四周后决定是否增补英文 FAQ 或逐款公开页。逐款页需单独授权、公开状态实时校验、下架撤链、缓存失效与删除验收。

## 六、二期只预留可验证的改进

**推荐**　当前 `hot-v1` 用过滤后的非本人、非游客浏览前 5，再取余下点赞前 5，其他按新发布，游标保持快照。PC 还有人工精选、插图次序和客户端重排。首发先人工去重、从不同作者和玩法挑选，记录入口和改版时间。

| 阶段 | 必要信息与动作 |
| --- | --- |
| 已落地 | 稳定的类型、主玩法、设备和版本。站内统计保留临时访问、渠道、入口、宽度分组、达到最高阶段的位置与进度，复用原登录曝光与试玩。当前没有逐卡点击归因、实验组或长期画像，不能从最高阶段倒推出展示序列。 |
| 先小实验 | 把快照版本、候选来源、算法版本、实验与组别、展示面、首屏位置区间、当时玩法、媒体类型和可用性加入**抽样**曝光。使用随机展示令牌关联同次试玩，保留期限和访问权限先评审。作品与版本由服务端核验，避免每次滚动写 D1。只保存必要枚举和计数。 |
| 冷启动与试验 | 先在相同设备和可见条件筛选，置顶和安全排除固定。对照沿用线上次序。试验组每 10 位留 1–2 位给合规新作，连续同作者限 1 款，限制同玩法扎堆，先用分层平滑，样本少时退回热门。曝光前按临时访问随机分组，同文档固定，跨刷新可能换组。按分配组全量分析，同时观察可见后的路径，避免只看点击者。 |
| 是否扩大 | 先做 A/A 检查分组比例和上报损失，按基线、最小可检测提升和流量算样本量，至少覆盖完整周。主比较每分配访问的持续操作率，辅看可见率、再玩率、新作和独立作者覆盖、失败率、p95、流量与成本。设定停止条件，数据不够就延长，不能提前挑赢家。 |

**移动视频**　先验证现有合格预览与图文对照，各组保持推荐次序一致。无视频继续展示封面。预览播放与试玩输入分离。首版建议一次只播一条，静音、画面大半可见才启动，离屏立即停，省流、弱网、用户偏好减少动态时只给图。只提前加载下一张海报，不提前启动游戏。按版本缓存公开媒体，检查下架失效、范围请求和跨域，私有对象不能进入公共缓存。复用现有任务状态、去重、队列和 R2 配额，禁止请求现场转码或按帧写库。先用合格的现存样本验证，记录首帧时延、卡顿、每次有效试玩字节数和 R2 请求量。若首帧 p95 超 2 秒、单位试玩字节翻倍或错误率增加 1 个百分点，建议先关预览回图文。验证有增益后再评估批量转码、分辨率梯度、CDN 和个性化投入。

## 七、上线清单与回归

### 放行前

- [ ] 运营核对各端库存和首屏名单，确认主玩法样例、目标阈值和渠道链接。未标注设备先实玩再补，保留每次人工纠错原因。
- [ ] 复核主线、协作者和迁移差异，确认站点域名、CI 和回滚版本。通过 PR 合入后由 .github/workflows/ci.yml 在 main 自动复检，只有最新主线才能触发发布。发布前已运营版本 ae1c230，具体回退版本使用本次 preflight 保存的 previousSiteVersions 和发布记录。
- [ ] 用本机旧数据验证迁移、权限和限流。生产 preflight 保留前一 Worker 版本，先记录恢复书签，按序执行 [0045](../drizzle/0045_gameplay.sql) 和 [0046](../drizzle/0046_site_reach.sql)，再发 Worker 和静态资源。不要重跑 ALTER TABLE 或回滚删表。国际站与国内站均核对 /deployment.json、发现、上传入口、既有游戏和权限，国内沿用香港网关，无新增环境或 DNS 变更。
- [ ] 运营核对未登录、普通作者、管理员三种身份。测试旧链接、旧名片和游戏搜索，检查隐藏、归档、下架、不推荐、非游戏、来源未知和设备不匹配。分别试 HTML、文件夹、导入、批量、Agent、外链、缺模型、旧草稿、人工覆盖和清空。
- [ ] 在真实 iPhone Safari、Android 浏览器及桌面实玩，检查慢网、切后台、横竖屏、左上退出控件遮挡、音频、失败重试与返回。核对 SDK 是否支持该游戏输入方式。验证实际发布指南、CSP 和来源跳转。
- [ ] 检查隐私说明、DNT/GPC、清理 cron、绑定及 D1 预算。分别核对两站匿名 GET /api/public/reach 为 true、带 DNT 为 false，未授权访问 /api/operations/reach 拒绝。结合限量聚合检查首批记录和峰值。不要用测试作品或虚构流量填充生产。GA4 与 Search Console 单独授权配置。
- [ ] 工程首小时观察发布、开玩、错误率、预算与 D1 延迟。建议 5 分钟内关键 API 持续 5xx 超过 1% 或 p95 达基线两倍即暂停放量。权限泄露、错放下架作品、发布或开玩主链路中断立即回退。运营首日排查样本，首周按渠道和分母复盘。

### 本机复验

在隔离仓库根目录使用 Node 22.13+ 和锁文件安装依赖。浏览器测试需可用的 Playwright 和 Chromium。可通过 `PLAYWRIGHT_MODULE` 与 `CHROMIUM_PATH` 指向本机安装位置。

```sh
npm run check
npm test
npm run build:standalone
npm run build
node --test tests/agent-upload-large.test.mjs
node tests/integration/game-launch-d1.mjs
node tests/integration/ai-assist-workerd.mjs
node --test cloud-builder/tests/runner.test.mjs
node tests/browser/game-launch.mjs
```

浏览器业务验收自行启动 `127.0.0.1:18743` 上的测试服务。独立 Worker 指南验收另开一个终端执行下列本地命令，待启动后在原终端运行 `node tests/browser/game-guide.mjs`。截图在 `.preview/game-launch/`。隔离游戏运行时的打包和本地验证沿用 CI 的 dry-run 步骤，不发布。

```sh
export WRANGLER_SEND_METRICS=false CI=1
node scripts/standalone.mjs migrate-local
node node_modules/wrangler/bin/wrangler.js dev --local --config dist-standalone/server/wrangler.json --persist-to .preview/standalone-state --port 18741 --ip 127.0.0.1 --inspector-port 0 --var FUNTRACK_SITE_REACH:1
```

### 本地真实托管链路

在全新临时目录持久化本机模拟数据。下列命令只针对上面 npm run build 的托管构建，本机 Worker 使用测试身份。先核对 DB 标识为 00000000-0000-4000-8000-000000000000，严禁对现有或远端库执行测试初始化。

~~~sh
node --input-type=module -e "import fs from 'node:fs'; const cfg=JSON.parse(fs.readFileSync('dist/server/wrangler.json')); if(cfg.d1_databases[0].database_id!=='00000000-0000-4000-8000-000000000000') throw Error('local only'); cfg.d1_databases[0].migrations_dir='../../drizzle'; fs.writeFileSync('dist/server/release.json',JSON.stringify(cfg))"
STATE=$(mktemp -d)
node --import ./scripts/sites-env.mjs node_modules/wrangler/bin/wrangler.js d1 migrations apply DB --local --config dist/server/release.json --persist-to "$STATE"
node --import ./scripts/sites-env.mjs node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/release.json --persist-to "$STATE" --command "UPDATE ft_upload_guard_inventory SET ready=1 WHERE owner_id='*'"
node --import ./scripts/sites-env.mjs node_modules/wrangler/bin/wrangler.js dev --config dist/server/release.json --local --persist-to "$STATE" --ip 127.0.0.1 --port 18751 --inspector-port 0 --var FUNTRACK_GUEST_PLAY_ENABLED:1 --var FUNTRACK_PREPUBLISH_MEDIA_REQUIRED:1 --var FUNTRACK_UPLOAD_GUARDRAILS_ENABLED:1 --var FUNTRACK_SITE_REACH:1 --var FUNTRACK_ADMIN_IDS:qa-owner --var FUNTRACK_AGENT_PUBLISH_ENABLED:1 --var FUNTRACK_LARGE_UPLOAD_ENABLED:1
~~~

另一终端运行 node tests/integration/release-hosting.mjs。只用合成输入，检查单文件、静态文件夹、Agent、外链元数据、17 MiB 分片、版本、旧版本游客拒绝、名片、桌面和触屏。另跑 tests/integration/ 下的 upload-guardrails-workerd.mjs、github-artifact-workerd.mjs 和 game-stream-workerd.mjs，覆盖并发、模拟仓库产物和流式读取。复验时不要提交 .preview、浏览器日志、令牌或本地数据库。

### 本次实际验收记录

| 项目 | 本地结果 |
| --- | --- |
| 自动化 | 基线 1,712 项。最终 npm test 共 1,726 项，零失败、零跳过。脚本检查、TypeScript、独立 Worker 和托管构建通过，构建仍有 Vinext 动态导入与路由识别提示。 |
| 大文件并发 | 一次全量回归中第三条请求曾返回 201，单文件复跑 17/17。原测试仅等到一份分片便创建会替换前一个等待码的新凭证。已改为分别等到两个不同的流都收到分片，再验证第三条 429、释放后 201。修正后单文件 17/17，完整回归也通过。未修改上传限额或生产逻辑。 |
| 本地 D1 | 空库顺序迁移至 0046，盘点 SQL 执行成功。另用含旧数据的 SQLite 验证迁移前后计数、设备分组与分享。Miniflare D1 复核触发器和统计，预算 3 次已用 2 次时，8 个并发请求仅 1 个新增。过期删除通过。 |
| 浏览器 | 合成账号与模拟 AI，单次简介建议、人工覆盖、发布、编辑、清空、连续操作、另一款及 GA4 汇总预览通过。实际本地 Worker + D1 + R2 测试单文件、文件夹、Agent、外链、17 MiB 乱序和重试、版本、名片、匿名 401 和非管理员 403。390px 触控模拟与桌面均可连续三次点中左上按钮并在同一页试玩第二款。 |
| Worker 与运行时 | 本机实际 Worker 返回公开指南、站点地图、根路由来源白名单和 D1 接收，1280px 与 390px 均可复制，剪贴板由测试替身接收。独立登录未配置时后台返回 503，模拟已验证身份检查非管理员 403 和管理员汇总。workerd 模拟 AI、隔离运行时本地绑定、云构建器 7 项回归通过。另修正旧测试的封面提示词快照和 Wrangler 打包路径适配。 |
| 边界 | 生产基线只读汇总。未在生产创建测试作品，未主动调用真实模型或外部统计。GitHub 以合成产物验证 100,000,000 字节和 12 分片，未发起真实云端仓库构建。真机、真实账号发布、第三方服务联调、真实流量压测、爬虫收录与渠道效果需单独核验。 |

### 后续决策

手机与桌面实际首发名单、内容数量不足时投放顺序、合法同意范围和 Google 属性负责人、统计预算及保留周期、视频可接受的单位成本和是否需要跨访问留存。先以本手册的首发边界运行，再用真实样本定二期优先级。
