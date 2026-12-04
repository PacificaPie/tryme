# 暂停新视频录制，保留已有视频

生产配置将 `FUNTRACK_VIDEO_PREVIEW_ENABLED` 从 `1` 改为 `0`。这停止的是云浏览器自动录制：导入作品后按预设动作操作并录制约 8 秒静音 MP4；不是通用 AI 视频生成。目前通用动作主要是点击开始，部分示例另有定制交互脚本。

## 发布和播放行为

- 草稿 API 返回 `videoGenerationEnabled`。关闭时，前端自动选择跳过视频，不展示录制或重试按钮；封面仍可自动截图、手动上传或跳过。
- 后端在创建录制任务、预算预留或浏览器调用之前拒绝新的草稿视频录制。发布后队列也不再入队或处理；关闭期间已有排队任务保持原样。
- 已经生成的视频继续展示和播放，支持 Range / HEAD；作者权限、公开状态、归档和当前版本校验保持有效。
- 已有的私有草稿视频仍可显式选用。未选用时默认跳过；缺少能力字段的客户端响应也按暂停处理。
- 开关切换时已经进入旧 Worker 的录制请求可能完成。本次没有实现远程取消正在执行的浏览器任务，也没有删除已有媒体；已有媒体仍有存储和传输成本。

## 恢复方式

录制、交互、预算、队列和测试代码均保留，没有用整段注释隐藏实现，也没有数据库迁移。之后若决定恢复，先检查现有排队任务，再将该开关改回 `1`，确认 BROWSER 配置及预算后走正常发布流程。重新启用会允许旧队列继续处理。

本 PR 基于 main `389f329`，只修改视频开关，不修改该版本的 OpenAI 供应商配置。AI 启用状态和费用验收属于独立变更；本次没有读取密钥、调用真实模型或部署生产。

## 验证

- `npm run check`：通过。
- `npm test`：1023 项通过。
- `node --test cloud-builder/tests/runner.test.mjs`：6 项通过。
- `node scripts/standalone.mjs build --config wrangler.standalone.production.jsonc`：通过，仅本地构建。
- `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/browser/video-generation-pause.mjs`：3 个 Chrome 浏览器场景通过（1440px 中文 HTML、390px 英文文件夹、320px 中文 GitHub 导入）。

浏览器验收使用真实前端、HTTP 路由和本地 SQLite。GitHub 导入响应、账号和对象存储为本地夹具；既有 MP4 由本地 canvas 合成。三个场景均实际播放旧视频，并完成新作品发布；云浏览器调用、新视频请求和新增视频预算记录均为零，无脚本错误或横向溢出。这是本地功能验证，不是云端录制、真实模型或生产验收。

截图与机器记录见 [验收证据](evidence/video-generation-pause-2026-12-03/README.md)。
