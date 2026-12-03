# main 自动部署到 trymecard.com

`.github/workflows/ci.yml` 的 `check` 先执行脚本/TypeScript 检查、应用测试、构建器 runner 测试和本地目标构建。只有本仓库 `main` 的 push（包括 PR 合并）或选择 `main` 的手动运行，才能在检查通过后进入 `production` 发布任务。PR 检查不会得到生产部署凭据。

发布按以下顺序执行：

1. 核对当前提交仍为远端 main，跳过已经被新提交替代的运行。
2. 从经过检查的准确 SHA 重新构建 production 产物，校验账户、域名及 D1/R2/service binding；主站和构建器分别使用各自锁定的 Wrangler。
3. 检查两套 Worker 的现有加密 secrets，只核对名称，不读取或重新上传内容。记录发布前的 Worker 版本和数据库待执行迁移。
4. 如有待执行迁移，先在 Actions summary 记录 D1 Time Travel 恢复书签，再通过 Wrangler 应用迁移；缺少已执行迁移文件或无法取得书签时停止发布。
5. 构建器输入发生变化时，发布构建器和容器镜像。首次自动发布会建立该基线。普通前端更新复用现有构建器。
6. 发布主站，检查线上 `/deployment.json` 提交 SHA、首页、生产登录配置、公开 Feed 以及匿名账户接口的 401。

生产运行不会因后续 push 自动中断。GitHub concurrency 会保留运行中的任务和一个待运行任务；连续合并可合并为发布最新 main。不要同时执行其他手动生产发布。

## GitHub / Cloudflare 配置

在 GitHub 创建 `production` Environment，仅允许 `main` **分支**部署，且不添加等待审批（合并后的部署自动执行）。在该 Environment 中添加一个 secret：

| 名称 | 用途 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 供 Actions 发布现有生产 Worker/容器，并读取和应用 D1 迁移 |

Cloudflare token 应限制到配置中现有账户和 `trymecard.com` zone，并提供 Worker Scripts、Workers Routes、Containers、D1 以及绑定资源部署所需权限。使用专门命名的 CI token，不使用本机 Wrangler OAuth/refresh token。账户 ID 属于已公开的 production 配置，不需要另存 secret。

`CLERK_SECRET_KEY` 和 `FUNTRACK_BUILD_RUNNER_TOKEN` 继续保存在 Cloudflare Worker secrets 中；不要复制到 GitHub 或仓库。Wrangler deploy 保留已有 secrets。依赖安装与构建步骤不注入 Cloudflare token。

这个 workflow 的触发器是 main 的 push，直接 push 到 main 同样会触发。协作时应使用分支与 PR；如果需要强制执行，可另外配置 main 的 PR/检查保护规则。

## 启用记录（2026-12-03）

已创建专用 Cloudflare account token，并加密保存为 GitHub `production` Environment 的 `CLOUDFLARE_API_TOKEN`；该环境只允许 main 分支，无额外等待审批。凭据没有写入源码或发布文档。

PR #45 的合并提交 `734f8891d97a0bd2347a7d19988a92e3255aa561` 已通过[首次运行 #101](https://github.com/PacificaPie/tryme/actions/runs/47113080121)完成生产资源预检、构建器和主站发布，无待执行数据库迁移。最后的 HTTP 检查发现探测器给公开 Feed 添加了不支持的查询参数；修复后仅对静态版本标记添加缓存参数，保持 API 查询不变。正常公开 Feed 请求已确认返回 200。此记录不将该次运行记为全部成功；以修复提交对应的后续 Actions 结果为准。

## 查看结果与恢复

- GitHub → Actions → **Check and build** → **Deploy trymecard.com**。日志和 summary 记录前一版本、迁移书签及线上检查结果；失败时整次运行显示失败。
- 修复失败后，可从 Actions **Run workflow** 选择最新 `main`，或合并修复 PR 重试。旧提交重跑会被当前 main 检查跳过。
- 不自动回滚数据库或已上线的 Worker：主站、构建器和数据库不能原子发布。若后续步骤失败，先查看该次运行记录，判断哪些步骤已生效，再按兼容性回退 Worker 或修复并重新发布。
- 数据库迁移必须向后兼容旧版本，并保留已执行 SQL 原文。Time Travel 书签不是永久备份，恢复会影响之后写入的数据，不能在发布失败时自动恢复。
- 容器镜像更新可能仍在滚动生效；HTTP smoke check 不等于真实容器构建、真实邮箱投递或完整已登录用户流程通过。涉及这些功能的 PR 仍需要相应 staging 验收。

参考：[Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)、[GitHub Environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)。
