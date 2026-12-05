# TryMe 上传作品真实联网：可行性与浏览器原型

状态：**真实联网可行；本 PR 交付实验与实施方案，未开放生产联网。** 基础提交 `8707d3c7ea2d130ab14a4a935940c628f08bb977`，2026-12-03（America/New_York）核对 origin/main 和生产 `/deployment.json` 一致。没有原报错作品，不能声称修好了该作品。#68 的静态本地 fetch 内嵌仍保留，不能当成外网能力。

建议：短期已有后端的作品使用现有网站链接发布；原生上传联网采用**独立注册域下的每作品 origin + 显式连接清单**。优先支持普通文件、公共 API 和作者后端，不先建设开放代理。保留不联网的默认模式，联网按作品版本启用和撤销。

## 已验证的结果

运行 `tests/integration/game-network/browser.mjs --live`，Chrome `158.0.8127.108`，不关闭 CORS / 同源 / CSP 检查。三个方案使用同一份作品代码；本地 `.test` 域通过 Chrome resolver 指向 loopback，自签证书仅在新建测试 browser context 中被接受，不安装系统证书。只有 `--live` 访问两个真实公共互联网地址。结果见 [浏览器报告](evidence/game-network-2026-12-03/browser-report.json)。

| 能力 / 探针 | 生产策略基线 | 指定地址、保留 opaque origin | 独立作品源 + 指定地址 |
| --- | --- | --- | --- |
| 公共 JSON，`Access-Control-Allow-Origin: *` | 失败，无请求 | 成功，Origin 为 `null` | 成功，Origin 为作品源 |
| API 只允许具体作品源 | 失败 | CORS 失败，请求已送出 | 成功 |
| API 没有 CORS | 失败，无请求 | 读失败，请求已送出 | 读失败，请求已送出 |
| 动态本地文件、Request 对象、XHR | 失败 | 失败；主站未列入 connect-src | 成功；真实 HTTPS 文件响应，未内嵌/拦截 fetch |
| 远程图片、脚本、CSS | 失败 | 成功 | 成功 |
| 公网 JSON / jsDelivr 脚本 | 失败 | 成功 | 成功 |
| WebSocket | 失败 | 成功，握手 Origin 为 `null` | 成功；两个独立 browser context 双向收发 |
| 父页面、平台 token / localStorage、另一作品 DOM | 无法读取 | 无法读取 | 无法读取 |
| 作品 document.cookie | 抛 SecurityError | 抛 SecurityError | 可读自己的 cookie 空串，没有主站 cookie |
| 主站 fetch/XHR/script/img/beacon、重定向探针 | 服务端收到 0 次 | 服务端收到 0 次 | 服务端收到 0 次 |
| 作品 iframe 自行导航到主站 | 未扩展测试 | 未扩展测试 | 被父页面 frame-src 阻止，收到 0 次 |

公网读取：`https://jsonplaceholder.typicode.com/todos/1` 返回 `id: 1`；`https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js` 执行后版本为 `4.17.21`。它们只证明这两个公开端点在当次浏览器中可用，不代表所有公共 API 都允许 CORS 或所有地区都可访问 CDN。图片/CSS 为独立 HTTPS fixture 源；字体、媒体、WASM、workers、WebRTC、第三方登录、Safari/Firefox/手机未验收。

独立源为 `a.tryme-games.test`，主站为 `app.tryme.test`，另一作品为 `b.tryme-games.test`，是不同的 origin，主站和作品还属于不同 site。测试设置的主站 HttpOnly Cookie 和 JS token 均为合成值。主站 Cookie 会随现有同源 iframe 的初始 HTML 请求到达主站服务器，但游戏脚本读不到；迁到独立源后，作品 HTML/资源请求不携带主站 Cookie 或 Authorization。测试没有导入用户的浏览器登录态，也没有请求真实私有 API。

### 三个会改变方案选择的实测事实

1. **CSP 不是方法或凭据控制器。** 允许的 API 收到了 POST，也收到了测试代码显式 `credentials: 'include'` 携带的合成第三方 Cookie；WSS 握手也可能带该服务 Cookie。主站 Cookie 没有泄漏。浏览器隐私设置可能进一步限制第三方 Cookie，但平台不能把它当成统一保证。默认 fetch 通常省略跨源凭据不等于作品无法主动携带凭据。
2. **CORS 限制读取，不保证不发送。** 无 CORS 接口的请求已出现在服务端日志。允许 `Origin: null` 不能认证某一作品，其他 opaque-origin 文档也可以产生它。
3. **CSP 路径不能作为严格 endpoint 权限。** 直接请求 `/outside-path` 被阻止；从允许的 `/allowed/redirect-outside` 重定向到同一允许 host 的该路径成功。重定向到未允许的主站则被阻止。仅凭路径 CSP 不能承诺只访问一个只读接口。

## 不同需求怎样支持

| 需求 | 可落地做法 | 兼容性和代价 |
| --- | --- | --- |
| 静态 CDN / 远程素材 | 本地打包可避免运行时依赖；联网模式分别声明 script/style/img/font/media 的具体 HTTPS 源 | 不只改 connect-src；远程模块/字体/跨源 canvas 还受 CORS，固定版本与 SRI 可减少依赖漂移。实测了脚本、图片、CSS |
| 动态读取本地文件 | 多文件原样存储，按版本从作品源提供相对路径；或单独实现虚拟文件系统 | 单 HTML 产物已经丢失未内嵌文件，仅改 CSP 无法找回。真实静态文件服务兼容 fetch/Request/XHR/常见 loader，虚拟文件系统需要逐个 API 适配 |
| 无凭据公共 API | 短期可用 opaque + 精确可信 host；长期作品源 + API CORS | 不需要 TryMe 转发流量。服务需允许相应 Origin；没有 CORS 的接口需要作者后端或受限代理。直接模式不能强制所有代码 omit 凭据 |
| 作者自有后端 / AI | 浏览器连作者 HTTPS 后端，由其服务端保存模型密钥、鉴权和限额 | 不把模型密钥写进 HTML，也不转交 TryMe 的 Clerk/OpenAI token。CORS 不是后端认证；可用作者自己的短期会话/应用令牌。原型验证普通请求，未调用模型或验证第三方登录 |
| 跨用户实时 | 允许明确的 WSS 后端，或 SSE/轮询；后端维护房间、用户和消息 | 已验证两个独立访客双向 WSS；尚未实现房间授权、持久化、并发容量和滥用限制。WebRTC/STUN/TURN 是另一个范围，不能用此结果声称支持 |

## 四条路线的取舍

| 路线 | 能力 / 兼容性 | 平台费用 | 实现复杂度 / 决策 |
| --- | --- | --- | --- |
| 现有外链发布 | 完整网站、作者 API、多人后端；内嵌受对方 X-Frame-Options / frame-ancestors / 登录限制，新窗口兜底 | TryMe 不代付作者 API 或实时连接；作者承担托管 | **最低，已存在。** `public/site-frame.js` / `lib/funtrack/external-embed.mjs`；不会因此获得托管游戏的存档和试玩完成桥接 |
| 当前 opaque iframe + 明确 host | 公共 API、静态 CDN、接受 null Origin 的作者后端/WSS | 主要由访客直连，平台不代理流量 | **中等，最快的原生有限联网。** 要增加每作品策略及各导入入口、预览一致性；仍需批准生产权限扩大。不承诺通用登录、动态包文件或无凭据只读 |
| 独立作品域 + 每作品 origin | 正常动态文件、明确 CORS 来源、作者后端、WSS；保持主站身份隔离 | 域名续费、独立 Worker/资源请求与存储；直接 API 流量仍不经过 TryMe | **较大，推荐的托管路线。** 多文件存储、跨域启动/存档桥、策略、导入和预览需一起改；不能只换 iframe 两个标志 |
| 受限服务端代理 | 允许不支持浏览器 CORS 的公共只读 API；可强制方法、凭据、大小和平台额度 | 每次请求、响应字节、日志/计数均由平台承担；AI 另计模型费 | **最大，按证据增量建设。** 先做注册端点，拒绝用户传任意 URL；不提供通用 CDN/登录/WSS 代理。没有实际无 CORS 需求时不值得先做 |

以上是相对成本和工程范围，不是供应商报价。没有创建域名、Worker、存储桶、付费服务或生产网络代理。

## 推荐路线的具体实现清单

1. **域和存储。** 新注册域（名称待定，不能复用 `*.trymecard.com` 作为身份隔离的最终边界），例如 `w-<workId>.<usercontent-domain>/v/<version>/index.html`。独立静态 Worker 不绑定 Clerk/OpenAI 密钥或主站写库凭据。每作品分 origin；不能把所有作品放在一个共享 origin 的路径里。资源路径规范化，拒绝越界，明确 MIME/nosniff、内容 hash、大小/数量上限和删除策略；只公开该版本已授权的文件，不能暴露源码配置或 `.env`。
2. **启动与权限。** 主站完成当前用户授权后返回经过验证的作品 URL；私有/未发布版本使用只限该版本读取的短期能力票据，不传主站 session token，资源域不以 Domain Cookie 作为权限来源。作品之间即使同站也不能共享账号信任；阻止 document.domain 放宽，独立 origin 的存储仍需验证浏览器分区行为。已发布资源是否对匿名访客可读，是独立的产品决策。
3. **浏览器隔离。** 只有核对过的跨站作品源使用 allow-scripts + allow-same-origin；响应头仍有 sandbox、默认拒绝 CSP、禁止表单/子帧/worker（未启用能力保持拒绝）。父页面 frame-src 限制可导航目标，主站响应禁止被作品框架嵌套；验证初始 URL 与所有导航，不能只验证第一跳。主站所有有副作用接口维持认证/CSRF；不对作品源/null 开放凭据 CORS。
4. **策略数据。** 每版本保存 `networkMode`、分类型的连接 origin 清单及策略版本。默认 offline；server 生成 CSP，作者无法随 HTML 覆盖或注入策略。拒绝主站/身份提供商/平台管理域、任意 scheme、通配符、IP/私网字面量。浏览器 CSP 不能验证 DNS 解析后的地址或阻止受信 host 变更 DNS；首批只允许平台审核的稳定端点，不能声称任意作者域可完全防 DNS rebinding。需要该保证时走有出站控制的网关。
5. **前端和桥接。** `public/site.js:startGame` 当前拒绝跨源 gameUrl，`receiveGame` 只接受 `origin === 'null'`；应按发布模式验证确切的作品 origin、frame source 和每次启动 nonce。保留有界 save/complete 协议，绝不添加“由主站带登录态执行任意 fetch”的消息。主站存档只下发该用户该作品的数据；不把平台用户资料/凭据注入游戏。
6. **入口一致。** `lib/funtrack/rules.mjs` 的 GAME_CSP、`server.ts` 的游戏响应、`build-service.ts` 的预览、`public/versioning-state.js` 的 srcdoc 预览、`versioning.js` 的 iframe 必须统一选择模式。文件夹 packer、GitHub `self-contained.mjs` 校验和 cloud-builder 输出要支持显式多文件/联网模式；现有离线规则继续存在。联网预览需运行于相同作品隔离源，不能把 srcdoc 直接加 allow-same-origin 来模拟。
7. **发布控制。** 每版本披露将连接的外部服务，允许撤销网络能力；外部服务能看到访客 IP 和游戏主动发送的数据。首批限定模板/目的域并设置总体开关。先 staging 验证 Chrome/Firefox/Safari、移动端、完整上传/更新/回滚、存档和私有版本泄漏，再批准生产放行。

### 若之后需要受限代理

本 PR **没有**服务端任意出站请求。实验服务器只返回 fixture 或广播 WSS，不转发目标地址。

代理应是“预注册 endpoint ID + 校验参数”，而不是 `/proxy?url=...`。建议初版只做 GET JSON：无请求体，不转发 Cookie/Authorization，不接受作者任意 headers，响应去除 Set-Cookie；1 MiB 解压后字节上限、5 秒总超时、拒绝所有重定向。若以后允许重定向，每一跳都重新做目的/解析/配额验证。示例起始额度为每访客每作品 30 次/分钟、每作品 5,000 次/日、同时 2 个请求，均为待批准的配置建议；服务端原子计数、失败也消耗额度，有全局预算和熔断，不能相信客户端计数或仅按 IP 限额。

SSRF 验收必须覆盖 IPv4/IPv6 的私网、loopback、link-local/云元数据、混合 DNS 答案、CNAME 和 DNS 重绑定。应由支持连接级出站策略的运行环境把实际连接固定到已验证的公网地址，并保留正确 TLS SNI/证书校验；或使用有等价保证的托管 egress。**先查询 DNS 再调用普通 hostname fetch 不足以证明这一点。** 现有 `external-cover-network.mjs` 有地址/DNS/大小校验，但它的 DNS 查询和实际 hostname fetch 分离，不能未经运行环境证明就直接当成游戏代理的完整 SSRF 防线。无法落实连接级约束时不发布通用代理。

## 交付和验证范围

- 原型在 `tests/integration/game-network/`；没有改动 lib/public/生产配置，没有新增依赖锁文件或自动运行公网测试。
- `npm run check` 通过，`npm test` 1,058 项通过，cloud-builder 6 项通过；standalone 构建通过，仅有既存的 dynamic-import 分包警告。
- 默认运行只访问 loopback；`--live` 真实公共 JSON/CDN 测试通过；可用 `--headed --keep-open` 打开可操作 demo。详细复现见同目录 README。
- 已证明浏览器边界和请求行为；没有证明实际未知作品兼容、生产新域部署、真实账号接入、付费模型调用、多人服务器容量或跨浏览器一致性。
- 部署前要确定：独立域名/资源托管预算；首批允许的连接类型和目的域；是否确有需要无 CORS 代理的接口。未获这些决定前不扩大生产权限，不合并触发部署。

## 规范依据

- [HTML sandbox 标准](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#attr-iframe-sandbox)：脚本权限、opaque origin 与 same-origin 权限的关系。
- [Fetch / CORS 标准](https://fetch.spec.whatwg.org/#http-cors-protocol)：跨源响应读取与凭据规则。
- [CSP3 路径和重定向](https://www.w3.org/TR/CSP3/#source-list-paths-and-redirects)：路径匹配在重定向后的限制。
- [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access)：本地网络访问受浏览器权限策略影响，不能据此承诺所有浏览器替平台实施出站控制。
