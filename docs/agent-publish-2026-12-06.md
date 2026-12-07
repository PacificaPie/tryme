# 发布作品：交给 Agent

状态：分支 `feat/agent-publish`。在 staging 和本地已打开，在线上（production）关着，要等一次真实试用之后再开。开关是 `FUNTRACK_AGENT_PUBLISH_ENABLED`，只写在三个独立部署的 wrangler 配置里：本地 `1`，staging `1`，production `0`。不是 `1` 时，发布页不显示入口。

## 为什么改

PM 组会 4（12-05）提出「入口：两条路」。越来越多的创作者用 Claude Code、Cursor、Codex 做作品，作品本来就在 Agent 的文件夹里。原来发布还要自己切到网页，选文件、写名字、写介绍、选分类、弄封面。现在可以让 Agent 一次传完，创作者只检查一下，再点「确认并发布」。

## 现在的样子

发布页第一步多了一个二选一：「自己上传」「交给 Agent」。默认还是「自己上传」，会记住上次的选择。

选「交给 Agent」：

- 页面给出一段提示词，里面有一个一次性码（`tma_…`）。点「复制提示词」，贴给你电脑上的 Agent。
- 码 2 小时内有效，只能用一次。它只能把作品传到这里等你确认，不能直接发布。
- 面板显示「等 Agent 上传…」和剩余时间。想换码就点「换一个码」。换码后，旧码作废，面板给出一句「上传请改用这个新码」，可以直接贴给同一个 Agent。
- Agent 传完后，页面每 3 秒问一次，发现了就自动跳到第二步「填写介绍」。作品名、介绍、分类和封面都已填好，顶上有一行提示，旁边有「先玩一下」。
- 「先玩一下」会打开一个窗口，让你先玩一局。不点也能直接发布。
- 最后还是你点「确认并发布」，之后和自己上传完全一样。
- 页面关了也没关系。重新打开发布页，第一步顶上会提示「Agent 传来的《作品名》等你确认」，点「去确认」就行。从 Agent 给的确认链接打开，或者点「去确认」，下载作品那几秒会显示「正在载入 Agent 传来的作品…」。
- 关了页面再打开，或者在另一个标签页打开发布页，如果之前的码还在等 Agent 上传，页面会接着等它，不会生成新码把它作废。这时没有提示词可以复制，因为码只在生成它的那个页面里出现过；要重新复制，点「换一个码」。
- 另一个标签页换了码，原来的标签页会显示「这个码已经换成新码了。」，并留着「换一个码」。

Agent 写的作品名和介绍，算你自己填的文字，不是灰色的建议。Agent 没传封面时，封面栏照常给你选。

只收单个 HTML，最大 16 MiB。文件夹、GitHub、链接和更大的文件，还是用「自己上传」。「先玩一下」目前只在 Agent 传来的作品上显示。

## 接口

都在 `/api/agent/` 下。

- `POST /api/agent/upload`：给 Agent 用，不用登录，用 `Authorization: Bearer tma_…` 认人。收 `file`、`name`、`desc`、`category`，`cover` 可选。成功返回 `{"ok":true,"confirmUrl":…}`。提示词里的 curl 用 `--form-string` 传文字，这样开头是 `@` 或 `<` 的名字不会被当成文件。
- 上传的检查和手动发布用同一套函数，上限和错误码都一样。分类只能是 `game` 或 `website`，否则 422 `INVALID_CATEGORY`。
- 码的错误：401 `CODE_INVALID`（码不对）、410 `CODE_EXPIRED`（过期或已换成新码）、409 `CODE_USED`（已经用过，带上第一次的 `confirmUrl`）、429 `TOO_MANY_ATTEMPTS`（失败 10 次，码作废）。码通过以后每次 4xx 失败算一次，5xx 不算。
- `GET /api/agent/capabilities`：功能关着时返回 `{enabled:false}`。
- `POST /api/agent/handoffs`：生成码。每人每天（UTC）最多 20 个，生成新码时，旧的等待中的码作废。
- `GET /api/agent/handoffs`：返回本人最新一件等确认的作品（`pending`），和最新一个还在等上传的码（`waiting`）。`waiting` 只有编号、状态和到期时间，没有码本身。
- `GET /api/agent/handoffs/<id>`：看状态。只有生成码的账号能看。
- `GET /api/agent/handoffs/<id>/file` 和 `/cover`：下载。只给本人，响应头固定为 `application/octet-stream`、`attachment`、`nosniff`、`private, no-store`，不会被当成网页打开。
- `POST /api/agent/handoffs/<id>/claim`：页面载入后调用，一次只有一个页面能成功，成功后服务器上的两份文件会被删掉。
- 功能关着时，除了 capabilities，其余都返回 503 `AGENT_PUBLISH_DISABLED`。

数据库只存码的 SHA-256，原文只在生成时出现一次，不进日志，不进网址。上传后的内容保留 24 小时，记录保留 7 天，由定时任务清理。迁移是 `drizzle/0034_agent_handoffs.sql`。

## 验证

- `npm run -s check`、`npm run -s build` 通过，`npm test` 1325 项全部通过。
- `tests/standalone-config.test.mjs`：本地和 staging 的开关是 `1`，production 是 `0`。
- 本地真实跑了一遍（`diagnostics/mixed-feed-preview.mjs`，端口 8797，假登录 `qa-owner=1`）：
  - 用提示词里的 curl 原样上传 `public/examples/` 里的 arc-hoops.html 和封面。第一次返回 `"ok":true`，约 20 毫秒。
  - 页面在 3 秒内自动跳到第二步，作品名、介绍、分类和封面都填好了，顶上有提示和「先玩一下」。英文那一次从 curl 开始到提示出现约 0.13 秒。
  - 「先玩一下」打开了作品。「确认并发布」发布成功，进入结果页。
  - 同一条命令再跑一次，返回 `CODE_USED`，附上第一次的 `confirmUrl`。
  - 在第二个标签页点「换一个码」，回到第一个标签页，立刻显示「这个码已经换成新码了。」，没有一直转圈。
  - 中文和英文各截了面板、第二步、「先玩一下」三张图。
- 返回的 `confirmUrl` 在本地试验环境里开头是 `https://site.test`，这是测试夹具的假域名。线上用 `APP_ORIGIN`。
- 还没做：用真实的 Claude Code 在 staging 上走一遍。这一步做完，才打开线上的开关。
