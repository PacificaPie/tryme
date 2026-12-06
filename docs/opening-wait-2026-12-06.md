# 首访 TryMe 等待：原因、修复与验证

对应 2026-12-06 清单第 14 项。基线为 `4db9576fc5cc3a3bc1e75c175bdad8e8f75d4ca4`，独立分支 `fix/opening-wait-2026-12-06`。未合并、未部署，没有后台、AI、额度、账号或线上作品修改。

## 原因

**没有固定 5 秒的品牌停留。** 控制器只有从 head guard 开始计算的最低 800 ms 品牌展示，以及首帧准备好后的 320 ms 淡出。慢启动时，800 ms 早已耗尽，不会额外再等 800 ms。

启动顺序是：head guard 显示 TryMe → 站点模块和登录状态确认 → guest iframe → 同步脚本及样式表 → 字体/图片 → 构建画布、实时作品、展厅与名片 → shader/texture 编译 → `warmAll` → 移动端 `calibrate` → `prep` → 连续稳定帧 → `ready` → 遮罩淡出 → `start` 后时间线才走。

三个会叠加的等待来自：

- iframe 的外部 Google Fonts 样式表在同步脚本之前；它未完成时 `main.js` 不能执行，原来的 3 秒计时还没有开始。
- 原版在 `main.js` 执行后才请求 15 张固定图片，并通过 `document.fonts.load` 请求字体。这次 Chrome 实际请求 46 个字体分片；字体、图片竞争带宽。
- 原版随后重新给予完整 3 秒资源预算，再执行绘图初始化。这个预算不能代表从访客看到 TryMe 起的总耗时。

本地正常网、桌面冷缓存的基线中位数：iframe 到主脚本执行 1,110 ms，之后的资源等待 2,655 ms；构建约 340 ms、编译 65 ms、`warmAll` 66 ms、`prep` 18 ms、稳定帧 79 ms。手机模拟另有约 0.1 秒画质校准。这台机器上的主要问题在下载路径，而非动画节奏或画质校准；不能据此推断低端真机的 GPU 时间。

## 最终改动

1. 同一套 6 个原字体家族、11 个字重/样式声明，按固定开屏文案制作本地 WOFF2 子集。相同变量字体去重后为 7 个文件，共 277,336 字节。保留来源 URL、SHA-256、原始 OFL 授权及显式再生成脚本；构建和访客访问不请求 Google Fonts。
2. iframe 解析时预加载字体和固定图片，图片设为低优先级。图片文件逐字节保留。
3. 资源预算从 iframe 开始预加载时计时。脚本加载慢时只花剩余预算，不重新增加 3 秒。保留缺失图片/字体的原有 fallback，以及父页 12 秒启动看门狗。下载极慢时，fallback 仍可能使用默认字体或占位画面；不把未完成下载算作资源完整验收。
4. TryMe 下方显示「正在准备开场…」，右上有「跳过开场」。head guard 阶段即可点击或按 Esc 跳过，之后登录确认完成也不会重新出现开屏。iframe 加载及播放中保留可聚焦的跳过按钮；片尾收起它，让原有翻面/探索按钮接管。

没有调整 `timing.js`、`warmAll/calibrate/prep` 的实现、黑色背景、原图、名片正反面内容或进站过渡。原片仍为 24.033 秒，正面静止 2 秒、翻面 0.85 秒、背面等待用户操作。

## 同场景性能

Chrome 158.0.8127.108，无头模式，本机硬件加速。桌面 1280×800/DPR1；手机为 390×844/DPR3、触屏模拟。正常网为 40 ms 延迟/10 Mbps 下载，弱网为 150 ms/1.6 Mbps。没有额外 CPU 限速。

表中为 **TryMe 首次内容绘制到开场第一张运动帧**，包含原有 320 ms 淡出；单位秒。每个主矩阵场景 3 次，取中位数。冷缓存清空浏览器 HTTP 缓存；热缓存等待资源加载完成后复用同一上下文，只清除已看标记。完整逐次数据和 `ready` 时间见 [measurements.json](evidence/opening-wait-2026-12-06/measurements.json)。

| 视口 | 网络 | 缓存 | 基线 | 修复后 |
| --- | --- | --- | ---: | ---: |
| 桌面 | 正常 | 冷 | 4.69 | 2.37 |
| 桌面 | 正常 | 热 | 1.11 | 1.11 |
| 桌面 | 弱网 | 冷 | 10.64 | 10.35 |
| 桌面 | 弱网 | 热 | 1.11 | 1.11 |
| 手机模拟 | 正常 | 冷 | 4.68 | 2.39 |
| 手机模拟 | 正常 | 热 | 1.11 | 1.11 |
| 手机模拟 | 弱网 | 冷 | 10.76 | 10.35 |
| 手机模拟 | 弱网 | 热 | 1.08 | 1.11 |

主矩阵是可复现的未压缩静态资源夹具，并非生产 CDN。未压缩弱网的总字节量仍主导等待，改善有限；热缓存保留约 1.1 秒的原设计品牌展示与淡出。

另做同条件 gzip 静态资源弱网对照（每种视口/缓存 1 次，**样本少，只作补充**；线上只读请求确认 JS 支持 gzip）：

| 视口 | 缓存 | 基线 gzip | 修复后 gzip |
| --- | --- | ---: | ---: |
| 桌面 | 冷 | 6.28 | 5.12 |
| 桌面 | 热 | 1.11 | 1.10 |
| 手机模拟 | 冷 | 6.29 | 5.08 |
| 手机模拟 | 热 | 1.11 | 1.10 |

这些结果没有被外推为生产上线收益。夹具使用真实开屏文件和控制器、简化页面以及立即确认的 guest 身份；不包含真实首页模块、Clerk、Feed/API 下载竞争。性能计时通过本地服务器在函数边界插入 `performance.mark`，没有把 profiling 或诊断开关放入产品。

## 生产只读核对

- `deployment.json` 仍返回上述基线；`site.html`、开屏控制器、head guard、CSS、iframe HTML、`main.js`、`timing.js` 共 7 个文件与基线 SHA-256 全部一致。
- 用干净访客上下文实际打开 `https://trymecard.com/`，桌面和手机模拟各 1 次，未修改已部署资源。为保证只读，浏览器拒绝所有非 GET/HEAD/OPTIONS 请求（拦住遥测/防护 probe）；因此也不是完全未经干预的真实访客会话。
- 桌面：TryMe 出现后约 881 ms 创建开屏覆盖层，再约 2,736 ms 收到 `ready`；手机模拟约 682 ms + 1,479 ms。它证实登录/站点初始化也是总等待的一部分，不能只归因于 `main.js` 的资源计时器。两次均无页面脚本异常；没有从这两个样本宣称线上总是停 5 秒。

## 验证与边界

- `npm run check`：脚本与 TypeScript 通过。
- `npm test`：1,167 项通过，其中开屏专项 25 项，涵盖剩余资源预算、提前跳过、不重放、焦点与时间线约定。
- `node --test cloud-builder/tests/runner.test.mjs`：6 项通过；`npm run build:standalone` 通过，本地构建产物包含新字体。
- Chrome 浏览器 14 组验收通过，见 [browser.json](evidence/opening-wait-2026-12-06/browser.json)：完整播放、翻面与 Explore、auth 确认前按钮/Esc 跳过、加载中按钮/键盘/减少动态效果/路由取消且迟到消息不复活、首访 reduced-motion、已登录、深链接、WebGL 失败、图片/字体失败、启动看门狗。
- 最终代码完整播放墙钟：桌面 24.067 秒、手机模拟 24.067 秒（时间线均为 24.033 秒）；正常资源场景无页面异常、开屏外部资源请求为 0。

完整播放、片尾正反面、加载页面截图已检查。两个视口均保留黑色外观；加载提示和 44 px 以上跳过按钮可见。字体在正常加载场景完整就绪，开屏不产生外部资源请求。

没有真实手机、iOS Safari、微信 WebView、Firefox 或桌面 Safari 验收；手机模拟不能代表真机帧率。未执行生产部署后的 CDN、真实账号或真实移动网络验收。旧资源迟到时不重新制作画布纹理的行为仍是原版 fallback 的限制；本次没有引入异步重建整个场景。

## 复现

安装项目锁定依赖，并提供本机 Playwright 模块和 Chrome。基线可以在独立目录通过 `git archive 4db9576 public` 导出，不需要切共享主目录的分支。

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  node diagnostics/opening-startup.mjs /absolute/path/to/baseline/public /absolute/path/to/before
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  node diagnostics/opening-startup.mjs public /absolute/path/to/after
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs OPENING_GZIP=1 NETWORKS=weak RUNS=1 \
  node diagnostics/opening-startup.mjs public /absolute/path/to/after-gzip
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs OPENING_EVIDENCE=/absolute/path/to/acceptance \
  node tests/browser/opening-startup.mjs
node --test tests/opening.test.mjs tests/opening-assets.test.mjs tests/opening-card-face.test.mjs
```

完整原始资源时间、试验中的中间版本、生产只读记录和截图保存在本次本地输出 `output/opening-wait-2026-12-06/`。本报告和提交中的精简数据只将 `after-final` 与 `after-final-gzip-isolated` 作为最终性能结果。
