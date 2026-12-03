# 上传提示里关于存档的说法（2026-12-02）

分支：`fix/publish-storage-wording`。**只有在 `feat/game-save-sync` 和 `feat/publish-folder-and-prompts` 都合并之后才需要它**；它建立在这两条（以及 `feat/publish-category-check`）之上。

## 为什么

上传那条分支是照着当时的 `main` 写的：沙箱里一访问 `localStorage` 就报错，所以给 AI 的提示词写的是「不能保存数据，存档只能放在内存里」，文件夹打包时也会对用到 `localStorage` 的脚本给出提醒。

存档那条分支合进来以后，这两处就和实际情况相反了：`localStorage` 不但能用，还会跟着玩家的账号保存。不改的话，平台会一边提供存档，一边教作者把存档去掉。

## 改了什么

- **三段提示词里关于存储的那一条**（中英文）改为：存档用 `localStorage`，平台会让它跟着玩家的账号保存；整份存档不超过 48 KB，只存必要的进度，在过关这样的节点保存；读写仍要包在 `try/catch` 里；`sessionStorage` 能用但不保存；IndexedDB 和 cookie 一访问就报错，不要用。48 这个数字取自 `public/game-save-rules.js` 的常量，测试把两者钉在一起。
- **文件夹打包的提醒**：用到 `localStorage`、`sessionStorage` 不再提醒；用到 `indexedDB`、`document.cookie` 仍然提醒，并建议改用 `localStorage`。
- 测试相应更新：提示词里「IndexedDB 和 cookie 会报错」仍然对应沙箱没有 `allow-same-origin`；「localStorage 会跟着账号保存」对应注入脚本里确实提供了它并且会上报。

## 检查

- `npm run check` 通过；`npm test` 815 项全部通过（这条分支包含上传、分类预检、作品页和存档四条的内容）。

## 没有验证的

- 没有拿改过的提示词去让一个真实的 AI 助手实际改一个项目。
