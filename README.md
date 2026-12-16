# TryMe

[打开 TryMe](https://trymecard.com) · [浏览作品](https://trymecard.com/site#/feed) · [本地开发](#本地开发) · [查看发布记录](https://github.com/PacificaPie/tryme/actions/workflows/ci.yml)

在 TryMe 上，你可以把小游戏和网站放进同一张作品名片。朋友打开分享链接，就能逛你的作品展厅。访客也可以从首页发现作品、搜索创作者。

- **发布作品**　上传 HTML 文件或文件夹，导入 GitHub 项目，或填写已有网站的链接。也可以把发布页的提示词交给编程助手，回到 TryMe 检查作品、简介和封面后确认发布。
- **分享名片**　发布后可一键把作品加入名片。创作者可以挑选作品、调整顺序，通过链接或二维码分享。保存时会记录所选作品的版本。
- **跟进反馈**　在创作者工作台查看访问、试玩和评论。外链作品可以统计出站点击，站外试玩数据未知。托管作品的完成事件由客户端上报，具体口径见[统计说明](docs/analytics-contract.md)。

<!-- tryme:auto:start -->
## 近期产品改动

| 日期 | 改动 | 来源 |
| --- | --- | --- |
| 2026-12-15 | 发布后可一键加入名片，并将工作台入口改为「前往个人主页」 | [#152](https://github.com/PacificaPie/tryme/pull/152) |
| 2026-12-15 | Fix oversized author avatars in the recommendation preview | [#151](https://github.com/PacificaPie/tryme/pull/151) |
| 2026-12-15 | Fix drag and arrow reordering when recommendation slots share a ranking rule | [#143](https://github.com/PacificaPie/tryme/pull/143) |
| 2026-12-15 | Add homepage recommendation management, scheduled picks and bilingual preview | [#142](https://github.com/PacificaPie/tryme/pull/142) |
| 2026-12-15 | Keep the creator card face level and sync lighting across previews | [#141](https://github.com/PacificaPie/tryme/pull/141) |
| 2026-12-15 | Give creator cards the landing page’s tilt, soft shadow and satin highlights | [#140](https://github.com/PacificaPie/tryme/pull/140) |
| 2026-12-15 | Agent uploads take the publish page's limit | [14f9424](https://github.com/PacificaPie/tryme/commit/14f94240f51af32d0de7f62b1b82f22a5579dce9) |

## 仓库配置

| 项目 | 配置值 |
| --- | --- |
| HTML 上传 | 最高 100 MB，GitHub 单文件直链上限 16 MiB |
| 作品封面 | 最高 4 MiB |
| 发布辅助 | 交给 Agent（开） · 自动封面（开） |
| 预览与运行 | 视频预览（关） · 联网作品（关） |
| 开发环境 | [Node.js](package.json) `>=22.13.0` |
| 最新 D1 迁移文件 | [0036_streamed_storage_writes.sql](drizzle/0036_streamed_storage_writes.sql) |

上传上限和开关来自[生产配置](wrangler.standalone.production.jsonc)和[上传策略](lib/funtrack/upload-guardrails-policy.mjs)。大文件通道就绪后才能使用完整额度，实际可用大小以发布页为准。
<!-- tryme:auto:end -->

## 本地开发

独立站使用 Cloudflare Workers 运行网站和 API，用 D1 保存业务数据、R2 保存作品文件与封面，登录由 Clerk 处理。

安装上表要求的 Node.js，在仓库根目录运行以下命令。检查、测试和本地构建无需云端密钥。

```sh
npm run install:ci
npm run check
npm test
npm run build:standalone
```

启动独立站预览前，先将迁移应用到本地 D1。

```sh
node scripts/standalone.mjs migrate-local
npm run dev:standalone
```

打开[本地作品页](http://127.0.0.1:8787/site.html#/feed)。本地 D1 和 R2 保存在 `.preview/standalone-state/`。默认配置可预览页面，登录和上传需要[配置 Clerk 开发实例](docs/independent-deployment.md#现在可以做的本地操作)。可用[示例作品](examples/README.md)测试发布流程。

## 代码与文档

| 要做什么 | 代码入口 | 说明 |
| --- | --- | --- |
| 修改首页和推荐位 | [访客首页](public/landing/) · [发现页](public/discovery.js) | [首页推荐管理](docs/homepage-recommendations.md) |
| 修改发布流程 | [发布步骤](public/publish-wizard.js) · [Agent 上传](public/publish-agent.js) · [云端构建](cloud-builder/) | [上传限制与运维](docs/large-upload-operations.md) · [Agent 上传](docs/agent-upload-100mb-2026-12-15.md) |
| 修改名片与分享 | [名片工作台](public/card-workspace.js) · [公开名片](app/c/) | [名片数据](docs/card-numbers-2026-12-08.md) |
| 修改接口与存储 | [API](app/api/) · [业务逻辑](lib/funtrack/) · [数据表](db/schema.ts) | [接口契约](docs/api-contract.md) · [D1 迁移](drizzle/) |
| 检查独立站发布 | [Cloudflare Worker](worker/standalone.ts) · [CI](.github/workflows/ci.yml) | [自动部署与恢复](docs/automatic-production-deployment.md) · [线上版本](https://trymecard.com/deployment.json) |

早期记录可查阅 [Sites 阶段的验证与运行方式](https://github.com/PacificaPie/tryme/blob/a6be45c357840d61c0d445c1ff729de74d44fb9c/README.md#验证状态)、[独立站首发](docs/production-launch-2026-11-17.md)和 [2026 年 11 月架构图](docs/system-architecture-2026-11-19.md)。

## README 如何更新

提交 PR 时，GitHub Actions 会检查、测试和构建项目。合入 `main` 后，检查通过就会自动部署到 [trymecard.com](https://trymecard.com)。

发布成功后，[Sync README](.github/workflows/readme.yml) 会列出最近 7 条涉及产品代码的主线改动，保留原始标题和链接，并从仓库文件读取配置。只有生成内容发生变化且主线没有新提交时，机器人才会向 `main` 提交 `README.md`。这次文档提交不会再次触发部署，所以线上版本可能比 `main` 少一次文档提交。

直接编辑标记外的产品介绍、开发步骤和文档链接。要调整自动区的内容或格式，请改[生成脚本](scripts/update-readme.mjs)。在有完整 Git 历史且已安装依赖的本地仓库，可以运行 `npm run readme:update` 更新本地文件，或运行 `npm run readme:check` 只检查差异。
