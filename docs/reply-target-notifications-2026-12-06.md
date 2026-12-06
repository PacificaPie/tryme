# 回复目标与互动通知（2026-12-06）

回复 B 的回复时，原来只把 `@B` 写进正文，通知仍只给楼主和作品作者。现在客户端提交真实 `replyToId`；服务端从该评论查出作者，保存 `reply_to_id` / `reply_to_author_id`，数据库在评论成功写入的同一事务内通知 B。

## 数据与通知规则

- `parentId` 仍是根评论 ID，列表保持一层平铺，样式不变。`replyToId` 可以指向该根评论或同一串中的一条回复。
- 服务端校验根评论、作品和目标评论串一致；不使用请求中的 `replyToAuthorId`、收件人或作者 ID 决定身份。私密反馈不是公开评论，不能用其 ID 作为目标。
- 被回复者与楼主收到 `reply`；作品作者若尚未收到这条回复事件，再收到 `comment`。按账号去重，所有角色都排除发送者本人。
- 通知的 `target_id` / `commentId` 仍指向新发出的那条回复。既有定位 API、原地高亮、行内回复框和顶层新评论流程不变。
- 新迁移 `0032_comment_reply_targets.sql` 在写入事务中再次核对目标及作者；目标在校验后被删除或关系改变，会回滚评论和通知，并返回可重试的 409 提示。事先不存在的目标返回 404，跨作品/串返回 422。
- 回复目标作为历史引用保存，不设删除级联或清空外键。目标在成功提交后被删除，不删除后续回复、不改写收件人，也不破坏原提交回执。通知自身所指的新回复被删除时，继续使用原有“内容不可用”展示。

## 兼容与权限边界

- 迁移只加列与触发器，不从历史 `@文字` 猜测目标、不补发历史通知。旧数据的新字段为 `null`；旧客户端继续按楼主/作者规则发送。
- 新请求将具体目标纳入幂等哈希，换目标不能重用原提交标识。无目标的请求哈希保持原格式，旧的带版本及不带版本回执仍能重试。
- 未修改的升级前待发送/待确认草稿保留旧请求格式和 key，避免已成功但丢失回执的回复重复发出；编辑草稿或换回复对象后使用新目标协议。
- 延续现有认证和 CSRF 边界。当前站内公开评论没有单独的用户级 ACL；归档/下架仍遵循现有直链与历史访问规则，本 PR 不重新定义作品访问权限。归档作品在非作者通知列表中继续隐藏正文与跳转信息。
- “打开分类列表即标已读”不变。铃铛保留评论/点赞/关注三个分类及“查看全部互动”；历史入口仍能打开已读消息。逐条打开才已读是另一种产品选择，本次未采用。

## 发布次序

先应用 D1 迁移，再部署应用（现有生产流水线已按此顺序）。旧代码与新增列/触发器兼容；新代码需要新列。回退应用时保留这项增量迁移即可，不能把删除列当作常规回退。本任务只准备 PR，没有在远程数据库运行迁移或部署。

## 验证证据

- `npm run check`：脚本语法与 TypeScript 通过。
- `npm test`：1168 项通过。新增覆盖四种角色的全部 15 种身份重合、自己回复、跨作品/串、私密反馈/伪造用户、缺失目标、删除竞态、提交回滚、丢失回执、并发重复、目标纳入幂等哈希及历史迁移兼容；复用已有分类已读、高亮和草稿测试。
- `node --test cloud-builder/tests/runner.test.mjs`：6 项通过；`npm run build:standalone` 通过。
- `node tests/integration/notifications-d1.mjs`：全套迁移应用到全新本地 D1，重放 61 条真实路由 SQL，验证 B 与楼主各得一条通知、发送者无通知，以及分组、已读和收件人隔离。
- `tests/integration/reply-target-browser.mjs` + `tests/fixtures/comment-context-browser-server.mjs`：真实前端、HTTP 路由、SQLite 和三份独立浏览器账号上下文；桌面定位第二页评论/第六条回复；回复 B；B 从铃铛和历史入口打开原位置高亮并继续行内回复；顶层输入框仍发新评论。390px Chromium 视口无横向溢出。
- 本地浏览器测试使用 `fixture-account=owner|root|target` 的固定虚构身份 Cookie，仅 loopback 测试服务支持，生产认证未改。

生产仅只读核对 `deployment.json`，提交前 main 与生产均为 `4db9576fc5cc3a3bc1e75c175bdad8e8f75d4ca4`。没有向真实用户发送测试消息，没有生产数据库写入。未进行真实手机、Safari 或 Firefox 验收；390px 测试是浏览器视口模拟。

本地运行示例：

```sh
FUNTRACK_COMMENT_FIXTURE_PORT=4896 node tests/fixtures/comment-context-browser-server.mjs
# 另一个终端，PLAYWRIGHT_MODULE 可指向已有的 Playwright index.mjs：
REPLY_TARGET_URL=http://127.0.0.1:4896 node tests/integration/reply-target-browser.mjs
```
