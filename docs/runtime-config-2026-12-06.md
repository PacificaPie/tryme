# AI 运行配置

后台 `/operations#config` 可由管理员调整 6 项 Prompt（一句话介绍、上传检查、简介润色、截图封面、文字封面、照片形象）、5 项功能开关，以及 5 项每人每日额度、2 项全站每日额度。默认值沿用既有服务端提示词和部署环境配置；此次迁移不写入覆盖值。

文件夹上传的 AI 检查新增 `prompt.check`、`enabled.check`、`limit.check`（环境默认 `FUNTRACK_AI_CHECK_DAILY`，未设置时 20，后台最多 100）。和自动介绍一样只用 DeepSeek，与 `describe`、`polish` 共用 `limit.siteText`；部署 `FUNTRACK_AI_DISABLED=check` 仅关闭上传检查。见 [文件夹上传的 AI 检查](upload-ai-check-2026-12-06.md)。

上传整合新增 `prompt.describe`、`enabled.describe`、`limit.describe`（环境默认 `FUNTRACK_AI_DESCRIBE_DAILY`，未设置时 20）。复用当前配置和不可变版本历史，不需要新迁移。`describe` 与 `polish` 共用 `limit.siteText`；部署 `FUNTRACK_AI_DISABLED=describe` 仅关闭自动介绍。自动介绍在所有地区只使用明确启用且有密钥的 DeepSeek，不回退到其他提供方。后台开关不能绕过提供方名单或部署停用项。

看截图写一句话介绍（2026-12-08）新增 `prompt.describeShot`、`enabled.describeShot`（默认开）。不加新额度，算在 `limit.describe` 里。关掉 `enabled.describeShot` 只停掉截图这条路。关掉 `enabled.describe` 或部署 `FUNTRACK_AI_DISABLED=describe` 时，截图这条路也不走；后一种情况配置页把 `enabled.describeShot` 显示为被部署层关闭。见 [看截图写一句话介绍](describe-from-screenshot-2026-12-08.md)。

## 数据与生效

- 迁移 `0031_runtime_config.sql` 新增当前配置表、版本表和不可修改的审计触发器，并为作品分类筛选增加索引，不改作品数据。
- `GET /api/operations/config` 返回白名单定义、部署默认值、当前覆盖值、有效值与版本。`GET /api/operations/config/:key?before=...` 返回当前配置和每页 20 条历史。
- `POST /api/operations/config/:key` 接收 `{value, expectedRevision, reason}`，同时要求 `Idempotency-Key`、CSRF、管理员权限与当前账号核对。拒绝额外字段和未知键。
- Prompt 长度为 20–8,000 字；开关只接受布尔值；每人每日文字上限 100、封面与形象各 20，全站文字 10,000、图片 1,000。整数最小为 0。额度按 UTC 日计算，改变上限不会清空已发生的用量。
- `value: null` 表示跟随部署默认值。以后部署默认值变化时，该配置随之变化；显式覆盖值不会随部署默认值变化。
- 每个新 AI 请求从 D1 读取当前配置，无跨请求缓存。已经发出的生成不受之后发布的配置影响。部署总开关、提供方启用名单、地区选择、输入图片/授权检查、输出结构校验仍生效。密钥、模型地址、管理员名单和上传额度不在此管理范围。
- 使用单条 `INSERT SELECT` 在写入时核对版本、捕获旧值，触发器原子更新当前值。并发写冲突返回 409；同一提交重试只产生一个版本。旧版本恢复是一次新发布，保留完整操作记录。
- 配置预览展示当前有效值和待发布有效值，不调用模型；尚未提供在线试跑或 A/B 比较。

## 故障与兼容

D1 连接失败或存储值无效返回 `503 CONFIG_UNAVAILABLE`，不会以默认值绕过已设置的开关或额度。没有可用提供方或部署关闭所有 AI 功能时，仍按原行为返回关闭状态，无须访问配置表。为旧 schema 升级兼容，确实缺少 `ft_runtime_config` 表时继承默认值；生产必须先应用迁移，不应删除该表。

配置修改历史永久保留，不支持通过管理 API 删改历史。后台「载入此版本」只改变草稿，提交时仍核对最新版本，因而不会覆盖其他管理员的后续修改。

## 发布与回滚

发布流程先记录 D1 恢复书签，再应用 0031，最后部署代码。迁移初始为零覆盖值；部署不会改变模型提示词、额度或管理员名单。

回滚某项业务配置：载入旧版本或恢复默认值，填原因并发布。完整代码回滚到支持动态配置之前会忽略 D1 覆盖值，包括在后台关闭的功能；如需代码回滚，先将必要停用项写入部署层 `FUNTRACK_AI_DISABLED` 或额度环境变量，并核对有效值。保留新增表及历史，无破坏性 down migration。

## 验证

`tests/runtime-config.test.mjs` 覆盖权限、输入边界、版本并发、事务回滚、幂等、审计不可变、恢复、分页与迁移；AI 服务测试通过提供方 stub 验证配置作用于下一次请求，并保持 JSON 输出约束。浏览器测试使用实际 router + SQLite 合成身份，覆盖预览/发布、网络中断后重试、历史恢复、并发冲突、开关/额度及移动端布局。真实提供方付费调用和真实手机设备不属于这些 fixture 测试。
