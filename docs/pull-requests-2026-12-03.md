# 这一批分支的合并请求说明 · 2026-12-03

**2026-12-03 更新：1 到 11 已经由维护者合并并上线。** 合并请求 60 号把 `integration/2026-12-02` 整条合进了 `main`（13:57 UTC），自动部署随后发布；`https://trymecard.com/deployment.json` 在 16:30 UTC 报告的提交是 `892085c`。下面 1 到 11 的说明留作记录。

**还没有合并的是 13 到 17**：13 到 15 是 12-03 新做的名片正面、AI 服务端、AI 入口；16 是「作品可以从公共库地址加载」，它改的是作品沙箱的约定，单独一条分支，请单独看；17 是「外链网站在作品页里直接打开」，产品负责人要求做完就推，已经并进集成分支。所有讨论过但还没上线的事，汇总在 `docs/open-items-2026-12-03.md`。另外还有 12 号文档分支上后来新增的两处：国内访问和手机号登录的方案、这份说明的更新（设计文档的主体已经随第一批进了 `main`）。这几条分支都已经并入当前的 `main`，基线一律是 `main`。

这一批的分支都已经推到仓库里。下面是每条分支建议的合并请求：标题、基线和说明，可以直接照着开。第一批的顺序和迁移见 `docs/handoff-2026-12-02.md`。

想整体对照或整体合并，分支 `integration/2026-12-02` 是 1 到 12 全部合好的结果，并且已经并入 2026-12-03 的 `main`（含自动部署那次合并；876 项测试、检查和独立构建都通过）。

13 到 15 和 17 是 12-03 之后新做的，合在一起的结果是分支 `integration/2026-12-03`（已并入 14:06 UTC 的 `main`；959 项测试、检查和独立构建都通过）。想一次合完，直接从这条分支开一个合并请求即可，做法和 60 号一样。

16 号 `feat/work-public-libraries` 不在这条集成分支里，基线是 `main`（888 项测试）。它和集成分支合在一起没有冲突，12-03 在并入 17 之前跑过一遍：952 项测试、检查和独立构建都通过。

还没上线的迁移有两个，都只增不改：`0026`（名片正面，带四个触发器）、`0027`（AI 的额度表）。`0024`、`0025` 已经随第一批上线。

一件要知道的事：产品负责人的 GitHub 账号被平台隐藏，他推送或合并不会触发 Actions（45 号就是他合并的，当时没有任何运行启动），他开的合并请求别人也看不到。所以仍然需要维护者来开合并请求并合并。

| # | 分支 | 基线 | 备注 |
| --- | --- | --- | --- |
| 1 | `fix/opening-original-pacing-dark-only` | `main` |  |
| 2 | `fix/interface-polish-2026-12-02` | `main` |  |
| 3 | `feat/work-categories-and-feed-filter` | `main` |  |
| 4 | `feat/work-page-inline-browse` | `main` |  |
| 5 | `fix/profile-layout-responsive` | `main` |  |
| 6 | `feat/game-save-sync` | `feat/work-page-inline-browse` | 叠在作品页那条上，先合 4 |
| 7 | `feat/work-favorites` | `main` |  |
| 8 | `feat/single-city-card-template` | `main` |  |
| 9 | `feat/publish-folder-and-prompts` | `main` |  |
| 10 | `feat/publish-category-check` | `feat/publish-folder-and-prompts` | 叠在上传那条上，先合 9 |
| 11 | `fix/publish-storage-wording` | `feat/publish-category-check` | 依赖 6 和 10，等它们合并后再开 |
| 12 | `docs/designs-2026-12-03` | `main` | 只有文档 |
| 13 | `feat/default-card-face` | `main` | 12-03 新做的。迁移 0026 |
| 14 | `feat/ai-assist` | `main` | 12-03 新做的。只有服务端；迁移 0027；没有配密钥时线上行为不变 |
| 15 | `feat/ai-assist-ui` | `main`（等 13、14 合并后） | 12-03 新做的。发布页上的两个 AI 入口和接线测试。这条分支里已经并入 13 和 14，等它们合并以后再开，差异就只剩前端这一部分 |
| 16 | `feat/work-public-libraries` | `main` | 12-03 新做的，和 13 到 15 互不依赖。改的是作品沙箱的约定，说明里有实测和两个原本就有的口子，请先看 |
| 17 | `feat/external-site-inline` | `main` | 12-03 新做的。没有迁移；新增一个只读接口。已并进 `integration/2026-12-03` |

## 1. `fix/opening-original-pacing-dark-only`

基线：`main`

标题：

```text
fix(opening): original pacing, one night look, and the creator face on the last card
```

说明：

```markdown
The first-visit film played a compressed timeline (20.3 s instead of 24 s) and followed the site theme with a second, light variant. Its last card showed a TryMe panel instead of the creator face the film was designed with. The film's author asked for the original.

- `original` pacing is the default and what `bridge.js` requests: film time equals elapsed time until the card settles. The works side then rests for two seconds, turns once in 0.85 s and stays (24.03 s overall).
- One look: the light variant and the opening's theme files are removed; the pre-film cover, the logo and the end buttons no longer follow the site theme, so a light-theme visitor does not see a white flash before a black film.
- The last card is the original painter again (byte-identical to `6b0a554`): dot portrait, name, figures and a QR. The QR used to open the page the film was drafted on; it now opens `https://trymecard.com`, and `scripts/opening-qr.mjs` regenerates it when the address changes.
- Unchanged: explicit Explore entry, the flip button, skip rules, the seen marker, the portrait framing fix.

Phones use the same timeline as desktop. The film only felt much faster there because the portrait camera turns further, which the 1.38x compression exaggerated.

**Validation.** `npm run check`; `npm test` 742 passing (738 on main). Headless Chrome at 1280x800 and 390x844 with touch and a phone UA: 24.03 s, timeline equal to wall clock, ends on the portrait face, Explore enters the site.

**Migration.** None. No auth or API change.

**Not verified.** Real phones, iOS Safari, the WeChat webview; scanning the card's QR with a phone (it was read back with jsQR only).

Details: `docs/opening-original-pacing-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 2. `fix/interface-polish-2026-12-02`

基线：`main`

标题：

```text
fix(ui): plain comment list, no version labels for visitors, new refresh icon, card entry in the create menu
```

说明：

```markdown
Small interface fixes the product owner asked for after looking at production.

- Comments read as a plain list, like the comment sections people already know: the boxed composer and the per-comment frames are gone.
- Version labels such as "v1" are no longer shown to visitors (comment composer and list, card tiles in the feed, the public card dialog, the game frame title). Authors still see versions where they manage them.
- The feed's refresh icon is redrawn.
- "Make a card" in the create menu opens the cards page instead of the builder's first step.
- The work page is laid out for phones.

**Validation.** `npm run check`; `npm test` 739 passing. Looked at in headless Chrome at 1440 and 390 wide, light and dark.

**Migration.** None.

**Not verified.** Real devices.

Details: `docs/interface-polish-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 3. `feat/work-categories-and-feed-filter`

基线：`main`

标题：

```text
feat(feed): Works and Cards tabs with category chips; rename the three categories
```

说明：

```markdown
The feed had three top-level tabs (all, works, cards). The product owner wants works first, with the categories under it.

- The feed opens on Works. Under it: All works, Website inspiration, Games, Interactive pieces. Cards is the second tab; the separate top-level "all" tab is gone.
- The three categories are renamed in the interface only: ids stay `website`, `game`, `other`, so stored data needs no change.
- On phones the chips scroll sideways instead of wrapping.

**Validation.** `npm run check`; `npm test` 739 passing. Headless Chrome at 1440 and 390 wide: default tab, each chip, the cards tab, empty states, no horizontal overflow.

**Migration.** None.

**Not verified.** Real devices; `tests/browser/` Playwright scripts were only syntax-checked.

Details: `docs/feed-works-cards-and-categories-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 4. `feat/work-page-inline-browse`

基线：`main`

标题：

```text
feat(work): hosted websites open in place; the start button follows the category
```

说明：

```markdown
Every hosted work used the same "start playing" step, which makes little sense for a website someone only wants to look at.

- A hosted work in the website category opens in the frame as soon as its page loads: no start or exit step, only fullscreen.
- Games keep "Start playing"; interactive pieces say "Start"; loading, failure and replay wording follow the category.
- External-link works are unchanged and still open in a new tab.
- A start requested while another start is pending is queued, so moving quickly between two website works no longer leaves the second one on its cover.
- `diagnostics/mixed-feed-preview.mjs` now serves `/game/...` and `/media/...`, so hosted works and covers load in the local preview.

Note for the data pages: because websites open on arrival, their "opens" count will be close to visits.

**Validation.** `npm run check`; `npm test` 746 passing. Headless Chrome, desktop and phone width: website, game, interactive and external works; the queued start reproduced by delaying the session request.

**Migration.** None.

**Not verified.** Real devices.

Details: `docs/work-page-inline-browse-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 5. `fix/profile-layout-responsive`

基线：`main`

标题：

```text
fix(profile): rebalance the creator page and adapt it to phones and tablets
```

说明：

```markdown
The creator page left most of a wide screen empty and stacked awkwardly on phones.

- Wide screens: identity on the left, the card on the right, aligned to the top; a compact prompt when the creator has no card yet.
- Owners with no works see a publish action in the works area.
- Breakpoints at 1000, 700 and 370 px; touch targets are 44 px on coarse pointers.

**Validation.** `npm run check`; `npm test` 740 passing. Measured and looked at in headless Chrome from 320 to 1440 wide, with and without a card, as owner and as visitor.

**Migration.** None.

**Not verified.** Real devices.

Details: `docs/profile-layout-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 6. `feat/game-save-sync`

基线：`feat/work-page-inline-browse`

标题：

```text
feat(play): keep a game's progress with the player's account
```

说明：

```markdown
Hosted works run in a sandbox with an opaque origin, where reading `localStorage` throws. No hosted game could keep progress, and games that did not guard the call failed outright.

- The injected SDK gives works a working `localStorage` and `sessionStorage`. What a work writes to `localStorage` is reported to the page and stored per account and work; it is inlined into the document on the next start, so the game reads it synchronously as before.
- `GET/POST /api/works/:id/save`: replace, reset, 48 KiB per work. Saving never creates sessions or events.
- The player sees a small save state and a "reset progress" control beside the frame.
- Authors do not have to change their games, and nothing here uses a model.

Stacked on `feat/work-page-inline-browse`: both change the start and toolbar code of the work page.

**Migration.** `0025_game_saves.sql` adds `ft_work_saves` and an index; it touches no existing data. If the code is live before the migration runs, works still open and play; saving reports "could not save for now" until the table exists. This case is tested.

**Validation.** `npm run check`; `npm test` 764 passing. End to end in headless Chrome (desktop and phone emulation) and in Safari on the iOS 26.2 simulator: reach level 2, leave, come back to level 2; reset.

**Not covered.** Games that store progress in IndexedDB or cookies; saves above 48 KiB (the player is told). Not verified on real devices or against real D1.

Details: `docs/game-save-sync-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 7. `feat/work-favorites`

基线：`main`

标题：

```text
feat(favorites): save works and find them again under My favourites
```

说明：

```markdown
There was no way to come back to a work someone liked.

- A favourite button on the work page and a "My favourites" page in the account menu.
- Favourites are private: authors cannot see who saved a work, and nothing is counted, notified, ranked or recorded as an event.
- `POST/GET /api/works/:id/favorite`, `GET /api/favorites`; works carry `favoritedByMe` for the signed-in reader.

**Migration.** `0024_work_favorites.sql` adds `ft_work_favorites`; it touches no existing data. If the code is live before the migration runs, the feed and work pages still load (the lookup tolerates the missing table); the button and the page report an error until the table exists. This case is tested.

**Validation.** `npm run check`; `npm test` 769 passing. Headless Chrome, desktop and phone width: add, remove, the list, empty state, signed-out behaviour.

**Not verified.** Real devices; real D1.

Note: a later design proposes showing one aggregate number of people who saved a creator's works on the card. That is a separate decision and not part of this change.

Details: `docs/work-favorites-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 8. `feat/single-city-card-template`

基线：`main`

标题：

```text
feat(cards): new cards use the lit-city template in one dark look
```

说明：

```markdown
The builder offered six templates and three back styles. The product owner wants one card: the lit city, dark only.

- New cards are always `city` with the `ink` back. The builder keeps three steps, but the second no longer asks for a template: choose works, profile and signature, generate.
- The lit-city card has one dark look whatever the site theme; the page around it still follows the theme.
- Saved cards are untouched: cards made with the other five templates, or with the ivory and cobalt backs, render as before under their own names. Links to the old template previews go to the lit-city one.
- Starting a new card from an old one produces a lit-city draft and says so.

Left as is on purpose: the server still accepts the six template ids (older clients, idempotent replays and many tests send them). Whether to refuse them is for the maintainer to decide.

Deploy note: `public/lit-city/theme.js` changed the name it exports. A browser holding an old `controller.js` with a new `theme.js` (or the reverse) would fail to load the card; whether that can happen depends on asset caching, which was not checked.

**Validation.** `npm run check`; `npm test` 754 passing. Before/after pixel comparison of 47 fixture pages; screenshots in `docs/evidence/single-city-template-2026-12-02/`.

**Migration.** None; no change under `lib/funtrack/`.

**Not verified.** Real devices, Safari, Firefox; `npm run build:standalone` on this branch alone (it passes on the combined branch).

Details: `docs/single-city-template-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 9. `feat/publish-folder-and-prompts`

基线：`main`

标题：

```text
feat(publish): folder upload packed in the browser, prompts for an AI assistant, four sources
```

说明：

```markdown
Publishing accepted one self-contained HTML file, a GitHub project or a live website. Most small projects are a folder of files, and people did not know how to turn one into something uploadable.

- New source: a folder. The browser packs a built static site (up to 3000 files and 64 MiB picked) into one self-contained HTML and then follows the existing single-file path, so the server still receives one `text/html` file within the 16 MiB limit. What cannot be packed is reported, not silently dropped.
- "Let an AI assistant package it": a block that follows the chosen source and copies a prompt, in Chinese or English, that tells an assistant how to prepare the project for this platform.
- Sources are now single HTML file, folder, GitHub project and live website. The website source behaves as on main. (An earlier revision of this branch withdrew it; the product owner decided to keep it.)

**Validation.** `npm run check`; `npm test` 780 passing. Headless Chrome: a real folder picked and dropped, packed, published and played under the real CSP; the four sources; an external link published through all three steps.

**Migration.** None; no server, schema or dependency change.

**Not verified.** Third-party projects; the prompts with a real assistant; `tests/browser/published-card-prompt.mjs` (no Playwright on this machine).

This does not raise the 16 MiB limit. A design for larger, multi-file works is in the docs PR.

Details: `docs/publish-folder-and-prompts-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 10. `feat/publish-category-check`

基线：`feat/publish-folder-and-prompts`

标题：

```text
feat(publish): point out a category that does not match the uploaded file
```

说明：

```markdown
Creators sometimes file a game under websites, or the reverse.

- After a file and a category are chosen, the page reads the file in the browser and scores it against plain rules (no model). If it clearly looks like another category, a note under the category field says which one and why, with two actions: switch, or keep my choice.
- It never blocks publishing, stays silent when unsure, and does not ask again for the same file and category.
- Checked: single HTML files, packed folders, single files imported from GitHub. Not checked: cloud builds and live websites, where the browser has no file to read.

On 17 real single-file works from one author it spoke up for 9, all correctly, and stayed silent for 8.

Stacked on `feat/publish-folder-and-prompts`.

**Validation.** `npm run check`; `npm test` 791 passing. Headless Chrome: choose a game file, pick the website category, see the note, both actions.

**Migration.** None.

**Not verified.** A wider sample of works; real devices.

Details: `docs/publish-category-check-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 11. `fix/publish-storage-wording`

基线：`feat/publish-category-check`

标题：

```text
fix(publish): prompts and pack warnings describe saves kept with the account
```

说明：

```markdown
Needed only once both the save branch (`feat/game-save-sync`) and the publish branches (`feat/publish-folder-and-prompts`, `feat/publish-category-check`) are merged.

The publish prompts were written against main, where the sandbox could store nothing, so they told assistants to keep saves in memory. With account-kept saves that advice is wrong.

- Prompts now say: save with `localStorage`, it is kept with the player's account, stay under 48 KB, save at moments such as finishing a level. `sessionStorage` works but is not kept. IndexedDB and cookies still throw.
- The folder packer warns only about IndexedDB and cookies.

This branch contains the save branch and the category-check branch, so its diff is only its own once those are in. It is opened as a draft until then.

**Validation.** `npm run check`; `npm test` 817 passing.

**Migration.** None of its own.

Details: `docs/publish-storage-wording-2026-12-02.md`.

Part of the 2026-12-02 batch requested by the product owner; the index and merge order are in `docs/handoff-2026-12-02.md` (docs PR).
```

## 12. `docs/designs-2026-12-03`

基线：`main`

标题：

```text
docs: handoff index for the 2026-12-02 batch and design notes for what comes next
```

说明：

```markdown
Documents only.

- `docs/handoff-2026-12-02.md`: what each of the eleven branches does, the order to merge them, the three places that need a hand when they meet, the two migrations and deploy notes.
- `docs/designs-2026-12-03.md`: index of the design notes below, the decisions already made by the product owner, the suggested order and every open question.
  - default card: the portrait face with live figures, an account QR and an AI-drawn portrait rendered as dots
  - one QR per account and a signed-out profile page
  - AI assist: description polish, cover and portrait on one shared base, two providers chosen by region
  - large works: manifest plus content-addressed files, chunked upload, on-demand serving
  - a note on serving visitors inside and outside mainland China, which defers to the dual-domain plan in #22
- `docs/product-discussion-2026-12-02.md`: the earlier discussion note; the index says which of its points no longer hold.

Three proposals would change existing agreements and need the maintainer's decision: a public endpoint grouped by creator (keyed by a public code, never the account id), one public aggregate for favourites, and user content served as several files, possibly from a separate hostname.

Nothing here changes code.
```

## 13. `feat/default-card-face`

基线：`main`

标题：

```text
feat(card): portrait face with live numbers and an account QR
```

说明：

```markdown
The default (city, ink) card now opens on a portrait face drawn like the opening film's card: a dithered figure, name, latin name, headline, one line, three live numbers, two lines of biography and a QR. The works city is the other side; its intro plays the first time the card is turned to it. Cards saved with ivory or cobalt paper, and the five earlier layouts, are unchanged.

What changes for people
- The cards page keeps one entry, making the card. The sample block under it ("Lit city / See what a card looks like") is removed at the product owner's request; `/cards/templates/` still opens for old links.
- Step two of the card maker is "profile and portrait": a live preview of the face with this account's real numbers, a portrait, and the one line printed on the card. The intended portrait path is photo -> a model draws a greyscale cartoon -> code dots it; where that capability is available it is the first button, and using the photo as it is (prepared in the browser: plain background removed, greyscale, levels) is the alternative. Either way the result is saved only after it is accepted in the preview.
- The first look at the works side is a soft cut into the entrance; later turns are real flips. City cards saved with ivory or cobalt paper behave exactly as before.
- A portrait that is replaced or removed is deleted (row and stored bytes) and its address stops answering.
- Every account gets a stable public code. `GET /u/<code>` redirects to the creator's current public card; an unknown code and a creator without a card answer alike.
- The share image of a city card is its own front. "Share profile" copies the account address when the creator has a card.
- The profile has an optional latin name.

Data
- Migration `0026_creator_card_face.sql`, additive: five columns on `ft_profiles`, a per-creator play counter `ft_creator_stats`, and four triggers (public code on profile insert, creator number on the first saved card, a count of other people's `play_start`). Existing rows are backfilled. A Worker deployed before the migration keeps working.
- Opened cards carry `latin`, `serial`, `since`, `portraitUrl`, `profileUrl` and `stats {works, plays, favorites}`. Lists carry no live numbers.

Needs a decision from the maintainer
- The public card DTO gains those six fields. `profileUrl` is the public code, never the account id.
- Favourites: an opened card may now read ONE aggregate, the number of distinct people who bookmarked any of the creator's works. Who bookmarked what stays private; the Feed still never reads the favourites table. The two tests that pinned "never" now pin "only this total".
- `/u/*` is a new dynamic path. After deploying, please check anonymously that it reaches the Worker and not the static fallback, as was done for `/c/*`.

Not included: self-hosted fonts (the face uses system fonts), the AI portrait, the signed-out profile page.

Verification: `npm run check`, `npm test` (898), `npm run build:standalone`; headless Chrome at 1440 and 390 wide and Safari in the iOS simulator through the card page, the first look and later flips, the maker, portrait upload, confirm and removal, the public page, `/u/`, the share image, and an earlier ivory card. An independent reviewer read the change: nothing found in the migration or the security surface; the eleven behaviour findings are fixed and covered by tests. Not verified: scanning the QR with a real phone (inside the 3D card on a phone it is only about 45 px wide; the share image and share dialog carry a large one), fonts on Windows and Android, the migration on production D1.

Details: `docs/default-card-face-2026-12-03.md`.
```

## 14. `feat/ai-assist`

基线：`main`

标题：

```text
feat(ai): optional description polish, cover and portrait helpers behind per-region providers
```

说明：

```markdown
Server side only. Without a configured key every endpoint answers "unavailable" and the site behaves exactly as it does today.

Endpoints (signed-in only)
- `GET /api/ai/capabilities`: which helpers are available to this caller and how many are left today.
- `POST /api/ai/polish`: name, type, draft and page text in; a suggested description and up to two questions out.
- `POST /api/ai/cover`: a picture of the work in; a redrawn 16:10 cover out.
- `POST /api/ai/portrait`: a photo (with consent) in; a greyscale cartoon bust on black out.

Nothing is stored: no photo, screenshot, prompt material or output. The only write is one row per attempt in the quota ledger.

Providers
- Requests from mainland China, Hong Kong and Macau go to Volcengine Ark and never to OpenAI. Everyone else goes to OpenAI when its key exists, else Ark. There is no fallback from one provider to the other after an upstream error.
- Keys are Worker secrets, set by whoever deploys: `OPENAI_API_KEY`, `ARK_API_KEY`. They are NOT added to `secrets.required`, so a deployment without them is valid. The plaintext-vars guard now also refuses names containing `API_KEY`.
- Models, base URLs, daily limits and a kill switch (`FUNTRACK_AI_DISABLED`) are optional vars with defaults. See `docs/ai-assist-2026-12-03.md`.

Data
- Migration `0027_ai_attempts.sql`, additive: `ft_ai_attempts` and two indexes. Limits count finished attempts and attempts possibly still in flight; failed attempts do not count.

Also included: a script that runs the service in a local Workers runtime with local D1 (`tests/integration/ai-assist-workerd.mjs`, not part of `npm test`), and the same plaintext-variable guard in `scripts/production-release.mjs`.

Not verified, on purpose: no real call to either provider was made and no key was used. Request fields were checked against both providers' references by reading only; the prompts are untried, and the two default Ark model names may need the dated ids from the Ark console (`FUNTRACK_AI_ARK_IMAGE_MODEL`, `FUNTRACK_AI_ARK_TEXT_MODEL`). `diagnostics/ai-smoke.mjs` makes one text and one image call per configured provider from keys in the environment and prints status, latency and size, never a key. Please run it once with fresh keys before enabling the helpers. The full list of open points is in `docs/ai-assist-2026-12-03.md`.
```

## 15. `feat/ai-assist-ui`

基线：`main`，等 13 和 14 合并以后再开（分支里已经并入这两条）

标题：

```text
feat(publish): optional AI helpers for the description and the cover
```

说明：

```markdown
Two blocks inside the publish form, shown only when `GET /api/ai/capabilities` reports the feature enabled with allowance left. A deployment without keys looks exactly as it does today.

- "Polish": sends the name, type, draft and the visible words of the chosen HTML page. The suggestion is written into the field only when the creator accepts it, the way typing would write it.
- "Draw a cover": redraws the picture already chosen, else the screenshot taken of the work. The accepted result becomes the cover through the same checks and saving as a picked file.

The card maker's "upload a photo, draw a cartoon" entry (in the card face branch) uses the same capability check; it is the default way to make a portrait whenever the capability is available.

A drawn cover larger than the 2 MiB a cover may be is re-encoded in the browser until it fits.

Depends on the server side in `feat/ai-assist`, which is merged into this branch together with the card face branch.

Verification: `npm test` (947 on the integration branch), including `tests/ai-assist-wiring.test.mjs`, which sends the front end's exact request bodies through the real router with a stand-in key and provider. Headless Chrome: both blocks stay hidden and the three-step form is unchanged when the endpoints are absent; with a local stand-in provider the suggestion, the cover and the portrait flows were each walked through to "use this". Real provider calls were not made.
```

## 16. `feat/work-public-libraries`

基线：`main`

标题：

```text
feat(works): a work may load from a fixed list of public hosts
```

说明：

```markdown
A hosted work could fetch nothing at all. A page that takes three.js, Tailwind, React or a web font from a CDN, as most generated single-page works do, uploaded fine and then showed nothing. The product owner asked for such works to open.

- A work may load from a short fixed list in `public/work-network.js`: seven library hosts (jsDelivr, unpkg, cdnjs, esm.sh, the Tailwind CDN, code.jquery.com), Google Fonts, and five picture and file hosts. https only. Scripts come from the library hosts only. No socket address is listed.
- Every other address still fails, so a work still cannot contact a server of its author's.
- `'unsafe-eval'` and `'wasm-unsafe-eval'` are allowed. Every script in a work is already the author's own, so this gives it nothing new; Vue templates, PixiJS shaders and WebAssembly libraries need it.
- `GAME_CSP` and the preview before publishing are built from the one list. The folder packer keeps listed addresses as written, accepts an import map that points only at them, and no longer warns about eval or WebAssembly. The prompts for authors and the packer messages say what loads.

Unchanged on purpose
- The cloud browser that takes cover screenshots stays offline, so a work that loads from these hosts may get an empty candidate cover. Opening it up means changing the capture policy, the request interception and `guardrails.allowedDomains`; the last one could not be tried locally.
- GitHub import and the cloud build still require self-contained output (`scripts/build-toolkit/self-contained.mjs` is untouched; the builder image does not change).
- Workers, frames, popups and form submission.

Measured in headless Chrome 158 on the real work page
- A probe work using Tailwind, three.js through an import map, React with Babel, Vue in-page templates, GSAP, Google Fonts, a picture, a fetch from jsDelivr, `new Function` and WebAssembly: all ten load.
- A second probe tries 36 kinds of web request, 4 kinds of popup and top navigation, 5 ways of navigating its own frame, and WebRTC, against two servers that are not listed; the server counts what arrives. With no sandbox the 36 request kinds do arrive (control). On the work page, under the old policy and under the new one, the result is identical: none of the 36 requests and none of the popups or top navigations arrive.

Two gaps that predate this change (present on production today)
- A work can navigate its own frame to any address (location, a link, meta refresh, a download link), carrying data in the address. The sandbox stops forms, popups and top navigation, not this. Closing it needs `frame-src` on the page that embeds the work, checked against real sign-in, so it is not done here.
- WebRTC is outside the content policy. `webrtc 'block'` was tried and did not stop the connection in Chrome 158.

So the no-network rule stopped ordinary works and not a determined one. This change does not make that worse; whether and how to close the two gaps is the maintainer's call.

Mainland China: the listed hosts are not reliably reachable there, so the prompts still tell authors to embed whatever they can.

Open product question: letting a work reach its author's own server (multiplayer, leaderboards, APIs). Suggested shape if wanted: the author declares the hosts at publish time, the policy is issued per work, and the work page tells the player.

**Validation.** `npm run check`; `npm test` 888 passing (883 on main); `npm run build:standalone`. Combined with `integration/2026-12-03`: 952 passing.

**Migration.** None. No API change.

Details: `docs/work-public-libraries-2026-12-03.md`.
```

## 17. `feat/external-site-inline`

基线：`main`

标题：

```text
feat(work): an external site opens inside its page when it allows framing
```

说明：

```markdown
An external-link work showed a cover and a button that opened the site in a new tab. The product owner wants websites to open in place like hosted ones: the page itself, with full screen.

Whether a site may be framed is that site's decision, and a page cannot read those headers across origins, so the server asks once.

- `GET /api/works/:id/embed` (signed-in, read-only) answers `{embed:{allowed}}` and nothing else. The server requests the work's address once and reads `X-Frame-Options` and `frame-ancestors`, with the same guards as the cover screenshot: public https only, DNS checked, redirects not followed automatically and re-checked at every hop, no credentials, a 6 s limit. The answer is kept in memory for ten minutes; no answer means no.
- On a yes the work page replaces the cover with the framed site, a full-screen control and a small "open in new window" link; the big button on the right is hidden. On a no nothing changes.
- The frame: `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock"`, `referrerpolicy="no-referrer"`. It cannot navigate the top page, so a site that tries to break out of frames does nothing here. An address on this site or on a host above or below it is never framed (checked on the server and on the page). The sandbox of uploaded works is untouched.
- No play session is created and nothing is counted for showing a site in place. Only a real click on the link out is an outbound click, as before, so that number will drop for link works.

**Validation.** `npm run check`; `npm test` 895 passing (883 on main); `npm run build:standalone`. Headless Chrome at 1440 and 390 wide against real sites: threejs.org, Wikipedia and example.com are shown in place (frame 836x670 on desktop, 356x634 on a phone; full screen in and out); GitHub and MDN refuse and keep the cover and the button. Production `/site` currently sends no CSP or X-Frame-Options, so nothing of ours blocks the frame.

**Migration.** None.

**Not verified.** Real phones and Safari (third-party cookies are blocked there, so a site that needs sign-in will want the new-window link). The server's request leaves from this machine locally and from Cloudflare in production; a site that answers data-centre addresses differently will read as a no. While the answer is on its way (a second or two the first time) the page shows the cover; showing the site at once would need the answer stored at publish time, which needs a migration.

Details: `docs/external-site-inline-2026-12-03.md`.
```
