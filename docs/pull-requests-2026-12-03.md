# 这一批分支的合并请求说明 · 2026-12-03

这一批的分支都已经推到仓库里。下面是每条分支建议的合并请求：标题、基线和说明，可以直接照着开。顺序、需要手动处理的地方和两个迁移见 `docs/handoff-2026-12-02.md`。

想整体对照或整体合并，分支 `integration/2026-12-02` 是全部合好的结果（872 项测试、检查和独立构建都通过）。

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
