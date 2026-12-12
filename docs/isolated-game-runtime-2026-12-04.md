# 联网作品：独立运行源实现与部署边界

2026-12-11 集成状态与本次复验见 [最新发布记录](./connected-runtime-release-2026-12-11.md)。下文的浏览器证据属于 12 月 4 日版本，不代表已完成真实域名 DNS/TLS 上线验收。

状态：可审阅、默认关闭，未部署运行 Worker、未购买域名、未放开生产联网。实现基于 `0ce3f2e`（2026-12-04 查询时 main 与生产 `/deployment.json` 一致）。原 #68 的静态本地 fetch 内嵌已上线；本次不把内嵌当作联网。此前 [#77 可行性实验](https://github.com/PacificaPie/tryme/pull/77) 仍是独立实验记录，不是生产功能。

## 第一版能做什么

| 需求 | 本次能力 | 兼容性条件与边界 |
| --- | --- | --- |
| CDN 脚本、远程 CSS、图片、字体、音视频 | 每个版本声明需要的精确 HTTPS 源，服务器取运营批准清单的子集生成 CSP | 不是全网开放；脚本不能依赖 eval；跨域模块仍需要服务端 CORS；首次上线清单尚未选择 |
| 动态本地文件 | 原始多文件保留，Worker 从 R2 索引按范围读取，返回真实 HTTP 文件；fetch、Request、XHR、相对脚本/模块及二进制可用 | 使用相对路径；Vite 用 `base: './'`。`/assets/...` 根绝对路径、SPA history 根路由暂不转换；512 个构建文件、封装后最多 100 MB，仍受账号上传能力限制 |
| 不需凭据的公共 API | 浏览器直接请求批准的 API 源 | API 必须允许实际作品源的 CORS；不允许 CORS 的站点仍不可读。失败读取不意味着没有发出请求 |
| 作者后端 / AI | 可批准作者 HTTPS 后端，浏览器直接连接 | 作者后端保管模型密钥、校验用户/额度/支付；平台没有把 OpenAI 或 Clerk 密钥下发。长效密钥不能藏在前端包里。没有新建通用 AI 代理 |
| 跨用户实时通信 | CSP 能批准精确 WSS 源，多个用户由作者的同一后端房间连接 | 平台不提供房间服务器、匹配、数据库或连接额度。前次实验已验证双浏览器 WSS；本 PR 浏览器回归重点为上传到播放的流程，未声称已接通某个真实多人作品 |
| GitHub 源码导入 | 本次仍走原来的离线构建 | 第一版通过“联网作品”选择 HTML/构建完成的文件夹。源码构建、自动联网截图/录像、WASM、Worker/Service Worker、嵌入第三方 iframe、弹窗登录不在首批能力中 |

所有外部连接均为浏览器直连。CSP 限制目标源，不能强制 GET、去掉作者设置的 credentials、限制每个外部 API 的调用次数或 URL 内的所有路径；允许的服务会收到访客 IP/请求。CORS 不是授权机制。作者后端仍需独立鉴权和额度管理。

## 为什么选独立内容源

| 路径 | 能力与工作量 | 成本与取舍 |
| --- | --- | --- |
| 现有 opaque iframe 直接增加少数连接源 | 最少改动；部分公共 API/CDN 可用；Origin 是 null，本地多文件仍需另做服务 | 不需新域名，但后端 Origin 兼容性差；不能仅靠 fetch 包装函数强制方法/凭据 |
| 本次：独立内容源 + 批准源直连 | 中等工作量；真实文件、正常作品源、CDN/API/WSS；接入现有发布、存档、版本链 | 一个额外域名与一个 Worker，共用 R2；无平台代理 API 带宽。多文件需要约 33% base64 储存增量和按资源的 R2/Worker 请求 |
| 受限代理 | 可集中方法、目标、超时、体积和额度；可以解决部分 API CORS | 增加服务端请求和流量成本；必须做 DNS/重定向/私网/元数据阻断、凭据隔离和滥用限额；流式 AI、WSS 要另外实现。本次没有创建代理 |
| 现有“已有网站”外链发布 | 作者自行部署完整网站，登录、模型后端、路由自由度最高；平台改动最少 | 域名/后端/费用由作者承担；仍在新窗口打开，不能自动取得 TryMe 内嵌存档和游戏桥能力 |

**不需要每个作品买域名。** 只需一个与 `trymecard.com` 不同的可注册根域名，配置通配符 DNS、TLS 与 Worker 路由。`player.<内容域名>` 是可信播放器壳；`w-<作品ID>-<账号不可逆范围值>.<内容域名>` 自动路由到同一个 Worker。子域名、作品或账号不会对应一次域名购买或一个 Worker。具体域名续费和流量预算在选择域名、试运行负载后确认，不预设价格。

## 实现与隔离

1. `runtime-package.js` 将构建文件封装成带 ASCII JSON 索引的 HTML 传输包。数据库仍存一个不可变版本对象；普通上传、可恢复的大文件上传、草稿、重复检测、账号存储配额和回滚复用现有流程。按封装后的实际字节计费/计限额，不伪装成原文件大小。没有拦截 fetch 或替换 XHR。
2. 主站检查所有上传路径的包头和连接清单，运行功能关闭或绑定缺失时拒绝联网包。启动/预览由已认证路由授权；预览只能读取本人未过期草稿。普通作品保留原离线 CSP。
3. 主站仅通过 Cloudflare Service Binding RPC 调用 `launch`。运行 Worker 绑定 R2、专用 HMAC secret 和资源限流器，没有 D1、Clerk、OpenAI 或平台 session 密钥绑定。HTTP 仅 GET/HEAD 读取已签名对象，没有上传、签发或任意 URL 抓取端点。R2 binding 本身具有通用 API；当前处理代码只读允许的游戏对象命名空间，不宣称云权限是只读 IAM。
4. 票据限定作品、账号范围、不可变对象、入口和一小时有效期，不含账号 ID、主站事件 token、Cookie、存档。运行域名按作品和账号隔离 IndexedDB 等源存储；共享根域的 Domain Cookie **不是** 作品间安全隔离机制，运行服务不使用 Cookie 鉴权，不在该域名放任何平台身份系统。
5. 主站 iframe 只加载可信播放器壳，壳的 `frame-src` 只允许本次作品源。真正的作品位于下一层；自身导航到主站会被壳阻断。`allow-scripts` 和 `allow-same-origin` 只组合用于与主站隔离的内容源，未用于当前同源 `/game/…` iframe。作品不能改壳的 DOM、sandbox 或 CSP。`Origin-Agent-Cluster: ?1` 与 `document-domain=()` 阻止降级到共享父域。
6. 壳只转发精确 source、origin、随机 bridge nonce 的初始化/ready/input/complete/save。主站只交付当前账号当前作品的存档；写入继续经主站现有存档验证。初始化也覆盖 iframe 刷新/相对页面导航/hash 路由刷新，使用播放器设置的 window.name 保留桥 nonce（作品不要改写它）；SDK 在作者脚本运行前加载存档。
7. 每次读取重新验证签名、有效期、主机、路径、索引和当前批准清单；关闭运行功能或移除目的源后旧票据不能继续获取文件。已有页面中的已执行脚本/已建立外部连接不会被追溯撤销，紧急下线还需退出播放器/刷新。
8. 静态包不生成假截图或录像；预发布捕获在占用浏览器预算前明确拒绝。可以上传封面或沿用描述生图。现有模型提供商、密钥、地区路由和配额不变。

## 成本、限额与当前限制

- HTTP 资源限流器缺失时拒绝读取；示例配置每 IP 每边缘位置 600 请求/分钟，429 带 Retry-After。此限制是 Cloudflare 的近似分布式限流，不是全局字节配额。公网启动仍需批准预算、观察 Worker/R2 用量与告警，不宣称费用有绝对上限。
- 每个资源通常读取一次至多 128 KiB 的索引，再读取该资源的 base64 范围。初版不使用长效跨用户缓存；完整 HTTP 响应使用真实 workerd FixedLengthStream。公开超大视频反复读取的成本需要试运行评估。
- 不依赖第三方 Cookie。票据一小时后晚加载资源会失败，重新从作品页打开可取得新票据。专用签名 key 轮换使旧票据失效，并改变账号范围对应的原生浏览器存储源；平台存档不丢失。
- 目前只响应整个单个资源（Range 请求返回完整 200），没有媒体 seek 优化或压缩包解压。大型流媒体建议继续用批准的专用媒体服务。
- 构建包不得带 node_modules、点文件、环境密钥或源码配置。路径/数量/MIME/总大小检查在客户端和服务端均执行；内容错误或损坏 base64 会终止该资源响应。原失败作品尚未提供，不声称已修好它。

## 部署前的具体决定与顺序

此文件是部署准备，不是部署授权。示例 `wrangler.game-runtime.example.jsonc` 默认关闭、没有生产 route，不应原样部署。

1. 选定一个额外内容根域名及预算。核实它与 APP_ORIGIN 属于不同的可注册域（按 Public Suffix List），不是 `games.trymecard.com`，也不是主站某个同站 sibling 子域。代码拒绝明显的父/子域；`GAME_CONTENT_DOMAIN_APPROVED=1` 是完成这一检查后的运营确认，不能替代检查。
2. 在独立测试配置中部署一个运行 Worker、通配符 DNS/TLS/route 和测试 R2 binding。只创建新的 runtime 专用随机 secret `GAME_TICKET_SECRET`（至少 32 字节随机值），不要复用任何现有密钥。Namespace ID 选取独立限流 namespace。
3. 主站与运行 Worker 设置一致的 `APP_ORIGIN`、`GAME_CONTENT_DOMAIN`、`GAME_CONTENT_DOMAIN_APPROVED`、`GAME_NETWORK_ORIGINS`、`FUNTRACK_GAME_RUNTIME_ENABLED`；仅运行 Worker持有签名 secret。主站服务绑定示例：

   ```json
   {"services":[{"binding":"FUNTRACK_GAME_RUNTIME","service":"<实际运行 Worker 名称>"}]}
   ```

   精确批准清单示例（不是已经批准的生产清单）：

   ```json
   {"connect":["https://jsonplaceholder.typicode.com"],"script":["https://cdn.jsdelivr.net"]}
   ```

4. 检查内容域名 wildcard 的实际 TLS、浏览器 CSP/SOP/CORS（含 Safari/Firefox/手机）、Clerk 主站 Cookie 未发送给运行域、主站拒绝内容源请求、双账号存档和版本回滚。测试配置不能指向生产 R2。确认后再配置生产 binding 与清单，按主站发布流程启用；不改全站默认 CSP、不部署代理。
5. 生产初期保留可快速关闭的 `FUNTRACK_GAME_RUNTIME_ENABLED=0`。关闭会使联网作品不可打开，普通 HTML/文件夹/GitHub/外链不因此得到新权限。合并前再次核对 main 和并行修改。

## 可复验的证据

- `npm run check`、`npm test`（1081 项）、`node --test cloud-builder/tests/runner.test.mjs`（6 项）、`npm run build:standalone` 均通过。
- `tests/game-runtime.test.mjs`：包结构、损坏/越界/路径/策略检查，签名/篡改/过期/跨作品/跨账号、撤销/限流，真实 router 发布/私有预览/版本回滚，关闭状态下拒绝伪装普通 HTML 的联网包，以及捕获不消耗浏览器预算。
- `tests/browser/game-runtime.mjs`：Chrome 158，使用当前公共 UI、生产路由/SQLite、生产运行处理器及合成账号；通过 Playwright 给虚拟 HTTPS 主机传输响应（补齐导航 Sec-Fetch-Dest），保留浏览器 CSP/SOP。真实外网访问 JSONPlaceholder、jsDelivr；example.org 返回无 ACAO，实际浏览器 CORS 控制台确认拒读。验证文件夹准备/预览/发布/游玩/存档/iframe 刷新/相对 HTML 跳页/hash 路由刷新/整页刷新/版本更新/双账号源，以及父 DOM、主站 storage/Cookie/API、自导航逃逸、document.domain 降级与伪造 source/nonce。没有关闭浏览器安全策略，没有调用模型或生产写接口。这不是域名 DNS/TLS 上线验收。
- `tests/integration/game-runtime-workerd.mjs`：本地真实 workerd、R2 Range、分块解码、FixedLengthStream、Service Binding RPC、真实限流 binding、bootstrap、跨账号主机和公共 HTTP 拒绝签发/写入；270001 字节二进制逐字节一致。这个无外网测试已加入 CI。

复验命令：

```sh
node --import ./scripts/sites-env.mjs node_modules/wrangler/bin/wrangler.js deploy --dry-run --config wrangler.game-runtime.example.jsonc --outdir .preview/game-runtime/worker
node tests/integration/game-runtime-workerd.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/browser/game-runtime.mjs
```

紧凑结果存放在 `docs/evidence/isolated-game-runtime-2026-12-04/`；本地详细证据与截图在 `.preview/game-runtime/`。没有生产域名配置或线上联网验收完成的声明。
