# 发布流程、4 MiB 封面与打包提示词

对应 [项目修正文档](https://docs.google.com/document/d/1SjE3ZwARZ-i_HvAJ3RlTjE4LXsORTrl1sQhzoCIXpMw/edit) 第 4、6、8、9 项。独立 worktree 从 main `389f329` 创建，再快进到 PR #71 的 `f092b2c`；本 PR 以 #71 分支为基底，仅展示本次改动。没有合并、部署、迁移或修改真实用户内容。

## 发布行为

- 删除来源页的示例入口，保留 examples 测试素材。
- 删除发布页的自动截图、候选封面、视频录制和媒体确认控制器。`publish-draft.js` 仅准备私有上传草稿，保留文件指纹、丢失响应重试、过期重试、取消和分片续传。
- 封面可不填；上传与 AI 接受结果走相同的验证和本地文件保存。AI 仍根据作者选择的作品画面重绘，使用现有供应商能力和额度，不调用截图服务。编辑作品也只提供上传和 AI 重绘；没有选新封面时沿用旧封面。
- 恢复旧草稿只复用与来源内容匹配的上传 ID。候选截图、视频、失败任务和旧选择不进入新状态；API 的兼容字段由当前文件派生为 manual/skip 与 video skip。迁移时更新发布幂等键，避免沿用旧媒体请求的内容哈希。
- 新发布和版本更新不再排队自动封面／视频任务。已有作品、对象、版本、名片快照和历史任务不删除。旧媒体读取和旧 API 仍保留；已有视频继续在 Feed 播放。#71 的录制暂停和权限／Range 读取修复是本分支依赖。
- 历史任务的兼容测试通过 `legacy-media-fixture.mjs` 显式种入旧任务，不再把新发布自动入队当成现行行为。旧任务可能仍按其原有开关处理；本 PR 不做队列迁移或清空。若未来恢复自动录制，单独重新打开 #71 的开关不会恢复已删除的发布入口／入队接线。

## 封面边界

`public/cover-limits.js` 为前后端共同的 4 × 1024 × 1024 = **4,194,304 字节（4 MiB）**。4 MiB 包含在限额内，4 MiB + 1 字节拒绝。

覆盖手动选择、草稿恢复与提交、直传、已完成分片上传、版本更新、编辑信息、AI 结果保存、服务端封面验证及 multipart 总体积预算。AI 输出已经符合限制时保持原文件；超限结果才沿用已有缩放策略。头像仍为其独立的 2 MiB 限制，AI 输入限额和模型调用额度未变。

## 提示词与沙箱

- HTML／文件夹读取上传 capabilities，启用时显示 **100 MB = 100,000,000 字节，约 95.37 MiB**；缺失、关闭或非法 capabilities 回退到 16 MiB。界面内容与复制内容同时更新。
- GitHub 仓库构建和独立 GitHub HTML 文件导入仍是 **16 MiB = 16,777,216 字节**，不宣称支持 100 MB。
- 文件夹按实际入口选择规则说明根 index、构建目录和其他 HTML（例如 dist/artifact.html），不再要求根目录必须有 index.html。GitHub 仓库的 dist/index.html 优先规则保持不变。
- 中英文都优先保留画质、音频、素材和玩法。只有实测超限时先整理未使用／重复内容；仍超限则报告可选取舍，等待作者决定。移除建议压到 8 MiB、文件夹约 11 MiB、预先压缩素材及自动截图／录制承诺。
- 没有修改 CSP、网络权限或模型配置。提交前核对 #68 仍 open（`e556df4`），沿用其“未在打包时转换的网络调用受限、同目录文件也须内嵌”表述。本 PR 不宣称已实现 #68 的自动本地 fetch 转换。后端必需的作品应考虑现有网站 URL 通路，不靠删玩法满足沙箱。

## 验证与复现

运行环境：Node 22、Chrome，本地真实前端／HTTP 路由／SQLite；身份和对象存储为夹具。`npm run check` 通过，全部 1,023 项测试通过，6 项 cloud-builder 测试通过，standalone 本地构建通过。

```sh
npm run check
npm test
node --test cloud-builder/tests/runner.test.mjs
npm run build:standalone
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/browser/publish-flow.mjs
```

浏览器覆盖 1440px 中文 HTML、390px 英文文件夹、320px 中文 GitHub 文件、390px 英文 URL、1440px 英文 GitHub 构建导入。HTML／文件夹恢复带有旧失败媒体状态的真实本地草稿；4 MiB 上传、4 MiB + 1 拒绝、删除封面、无封面发布、AI 结果接受、编辑信息和版本更新均经过操作。每个场景实际播放已有合成 MP4，Range 返回 206，没有新增截图／录制调用，没有脚本错误或横向溢出。

GitHub 下载／构建结果、100 MB capabilities 响应和 AI 图片响应在浏览器验收中为明确的本地桩；发布及封面存取经过真实路由。AI 桩验证选择／保存链路，不代表真实模型出图质量。分片完成与封面组合、权限、旧数据和边界通过路由测试验证。没有生产、真实账号、真实 GitHub 构建、模型计费或手机真机验收。

截图与机器记录见 [本地验收证据](evidence/publish-flow-2026-12-03/README.md)。
