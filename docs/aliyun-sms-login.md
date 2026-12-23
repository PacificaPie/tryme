# TryMe 内地手机号登录上线说明

短信通道使用阿里云号码认证服务 PNVS 的短信认证，支持中国内地 +86。现有 Clerk 邮箱和 Google 登录保留。两个站都显示两种登录入口，.cn 默认选中手机号，.com 默认选中邮箱。两个站使用同一份 D1 和同一把手机号索引密钥，浏览器会话按域名独立建立。

**先部署代码和数据库，再启用短信。** 没有完整配置时保留原登录页。无需购买 Clerk 短信套餐，也无需购买阿里云通用短信包。阿里云按量收费，实发前请确认号码为本人或测试者已授权。

## 1. 阿里云账号持有人

1. 打开[功能开启](https://dypns.console.aliyun.com/functions)，确认“短信认证”已开启。进入[短信认证参数配置](https://dypns.console.aliyun.com/smsCertParamsConfig/sign)，从当前有效的系统赠送签名中选择可正式发送的名称。不要把快速测试页的示例名称直接当成正式签名。确认赠送的登录注册模板 `100001` 和绑定模板 `100004` 可用，变量为 `code` 和 `min`。使用默认方案，确认同一方案没有被其他应用用于不同的登录业务。
2. 在 RAM 创建仅允许 API 访问的专用用户，关闭控制台登录，仅绑定下面的自定义策略。不要给它主账号权限、短信全权限或其他用户组权限。两个操作的资源范围由[发码](https://help.aliyun.com/zh/pnvs/developer-reference/api-dypnsapi-2017-05-25-sendsmsverifycode)与[核验](https://help.aliyun.com/zh/pnvs/developer-reference/api-dypnsapi-2017-05-25-checksmsverifycode)接口定义。
3. 为专用用户创建一对 AccessKey。通过团队密码管理器或由账号持有人直接在 Worker 中录入，不在微信、聊天、GitHub、截图、命令行参数、构建日志或前端中传递。不要提供主账号 AccessKey。

```json
{
  "Version": "1",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["dypns:SendSmsVerifyCode", "dypns:CheckSmsVerifyCode"],
      "Resource": "*"
    }
  ]
}
```

## 2. 仓库和 Cloudflare 维护者

1. 检查 [PR #171](https://github.com/PacificaPie/tryme/pull/171) 和短信登录 PR。两者均可独立合并。若 #171 还未合并，建议先完成它。不要重复合并已进入 main 的 #170。
2. 在 [Check and build](https://github.com/PacificaPie/tryme/actions/workflows/ci.yml) 查看当前提交的检查。如果未自动触发，有权限的维护者可选择对应 PR 的分支运行检查。合并后查看最新 main 的发布任务，若未启动，选择 Run workflow 和 main，避免并发重复发布。检查 Deploy trymecard.com 是否成功，特别是 D1 迁移 `0040_sms_auth.sql` 是否已应用。不要在生产数据库手工重复建表。若另一个 PR 同时新增了同号迁移，请在合并前对齐文件名和执行顺序。
3. 核实 [海外站版本](https://trymecard.com/deployment.json) 与 [国内站版本](https://trymecard.cn/deployment.json) 均对应本次包含功能的发布提交，自动生成的 README 提交可能晚于发布。先测试原邮箱登录。
4. 在 Cloudflare 的 Workers & Pages 中选择站点 Worker **funtrack-production**，进入 Settings → Variables and Secrets。按照下表以 Secret 类型写入。仅需要对目标 Worker 修改配置和发布的权限，不需要授予阿里云账号任何 Cloudflare 权限。不要改动现有 Clerk、数据库、对象存储和构建器密钥。详见 [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。
5. 保管好索引密钥，确认其他值后最后设置开关并保存部署。密钥更新会创建新版本，避免与正常发布同时操作。仅在后台录入这些值，不必修改仓库中的配置文件。

| Secret 名称 | 值 |
| --- | --- |
| `TRYME_SMS_KEY_ID` | 专用 RAM 用户的 AccessKey ID |
| `TRYME_SMS_KEY_SECRET` | 与其配对的 AccessKey Secret |
| `TRYME_SMS_SIGN` | 当前可用的系统赠送签名原文，不加方括号 |
| `TRYME_SMS_PEPPER` | 由密码管理器生成并备份的 32 字节随机密钥，例如 64 位随机十六进制字符串。与 AccessKey 分开，两个入口必须完全一致。不要在后续部署中重新生成 |
| `TRYME_SMS_DAY_LIMIT` | 可选，默认 100。有效范围 1 至 10000，两个入口合计滚动 24 小时的发码请求预算，包含向供应商申请失败的次数 |
| `TRYME_SMS_ENABLED` | 最后设置为 `1`。紧急停用时改成 `0` |

首次发码时数据库会记录索引密钥的校验标识。换错密钥会阻止发码，不能通过删除校验标识修复。请恢复原密钥。RAM AccessKey 可以单独轮换。默认还限制每个号码每 60 秒 1 次、滚动 24 小时 8 次、每个来源 IP 每小时 20 次。建议另设云端费用告警。按量付费金额以[阿里云回执和账单](https://help.aliyun.com/zh/pnvs/product-overview/product-pricing/)为准。

## 3. 两个域名的验收

- 分别访问 [海外站配置](https://trymecard.com/api/auth/config) 和 [国内站配置](https://trymecard.cn/api/auth/config)，应有 `smsEnabled: true`。不要公开登录态返回值。确保 .cn 入口保留新增配置字段，转发 `/api/auth/sms/*` 的请求体、自定义防伪请求头和 Cookie，保留响应中的 Set-Cookie。登录接口和个性化配置不得缓存。沿用受信任的同源转发与来源校验，不要允许任意 Origin。若 .cn 使用共享出口 IP，请监控频控情况，不要信任客户端自行填写的转发头。
- 用未绑定的测试号码在 .cn 获取验证码，检查 60 秒倒计时，先输入一次错误验证码，再输入正确的 6 位验证码，测试登录后能完成引导和进入创作中心。验证码有效 5 分钟，每次最多尝试 5 次。退出后再次访问个人接口应返回 401。
- 间隔至少 60 秒后，在 .com 的“手机号登录”用同一个号码重复登录。核对两个入口的用户 ID、作品和名片相同。手机号新账号只在 TryMe 创建，不会自动创建 Clerk 用户、公开手机号或虚构邮箱。纯手机会话最长 7 天。手机号更换和账号找回需要人工支持。
- **已有作品的用户先用原方式登录**，在登录 10 分钟内从头像菜单选择“绑定与管理手机号”，使用另一个从未注册的内地号码绑定。退出后用已绑定号码登录，确认回到原有账号。绑定账号使用有效期 60 秒的 Clerk 单次登录票据，仍依赖 Clerk 可用。管理员及启用双因素认证的账号保留原登录方式。账号与号码一对一，已单独注册的手机号不能自动合并。
- 复查邮箱、Google、退出、手机浏览器、切换账号及原始页面回跳。确保生产没有测试账号、固定验证码或测试通道。检查日志脱敏，禁止记录验证码、完整手机号、Cookie、票据、签名请求 URL 或密钥。上线前按实际代理路径、数据处理地域和服务商审核隐私说明。

## 4. 停用与故障定位

- 将 `TRYME_SMS_ENABLED` 设置为 `0` 并部署即可停用短信发送与手机会话，邮箱和 Google 继续工作。此操作不删除绑定关系，也不会永久撤销现有 Cookie。恢复时未过期的手机会话可能再次可用。若怀疑泄露，请同时按团队事故流程撤销相关会话并轮换泄露的 RAM 密钥。
- 入口未出现时核对服务实际版本、Worker 密钥、开关、代理和浏览器缓存。503 时检查 D1、密钥、签名、赠送模板、余额和 RAM 授权。429 时检查频率限制与云端限额。核验结果必须是 `Model.VerifyResult=PASS`。
- 本地回归可执行 `npm run check`、`npm test`、`npm run build:standalone`、`node tests/integration/sms-workerd.mjs`。安装并配置本地 Playwright 和 Chrome 后可执行 `node tests/browser/sms-login.mjs`。测试使用模拟短信、Clerk 及临时 D1，不验证真实运营商送达或生产 Clerk 配置。
