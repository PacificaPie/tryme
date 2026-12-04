# 本地运营后台验收 · 2026-12-03

主线基线：`389f3292e1b4c1d005a5cce8eba3bdb31bb75147`。所有账号、作品、原因和操作记录都是本地合成数据。

- `hidden-1440.png` / `hidden-390.png`：桌面、手机视口下架后状态与恢复入口。
- `conflict-390.png`：作者状态变化后的 409 提示，要求刷新确认。
- `denied-author.png` / `denied-guest.png`：普通作者及未登录访问被拒。
- `browser-report.json`：实际 Chromium 页面与真实 router / SQLite 操作结果；覆盖搜索、分页、分类、加权、下架/恢复、排除/恢复、并发冲突、提交后断网重试仅产生一条审计。
- `local-d1-result.json` / `local-d1-immutable.txt`：独立本地 D1 的触发器与审计不可改写验证。
- `validation.json`：项目检查与证据边界。

浏览器身份和 R2 是 fixture；手机为视口模拟。未进行真实 Clerk 登录、生产数据库/内容操作或真实手机验收。复现和发布/回滚说明见 [operations-console.md](../../operations-console.md)。
