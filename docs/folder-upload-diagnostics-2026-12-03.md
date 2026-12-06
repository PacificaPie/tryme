# Folder upload failures and entry recovery

> 2026-12-06: when a folder fails or will not run, the publish page now sends the findings, file names and sizes, a few flagged code excerpts and the start of the README to the AI check. Unreadable files the work does not use are skipped. See [upload-ai-check-2026-12-06.md](upload-ai-check-2026-12-06.md).

The supplied screenshots show two different failure classes. The external Three.js script finding means the folder was read and its root `index.html` inspected. Google Fonts, a computed fetch, other HTML pages and unreferenced source files were separate findings. Those filenames suggest multiple possible entry pages, but do not prove the creator selected the wrong directory or that `dist/artifact.html` is a usable build. No original game or browser/version was available; the user confirmed they do not know these details.

The other screenshot contains only `READ_FAILED`. In #66 (`39fb79d`), the page catch maps Worker constructor, module-load, clone and timeout errors to that code. The worker catch also maps pack/output exceptions to `READ_FAILED`. This loses the actual failure stage and cannot establish filesystem damage.

## Confirmed regression

The committed browser fixture serves both the pre-#66 implementation (`75934e2`) and #66 from Git, alongside the current implementation. With the same small on-disk folder and actual Chromium directory input:

| Scenario | Before #66 | #66 | Fix |
| --- | --- | --- | --- |
| Worker available | Packs | Packs | Packs |
| Parent CSP prevents Worker startup | Packs | Generic read failure | Bounded compatibility packing succeeds |
| Worker module returns 404 | Packs without requesting a worker | Generic read failure | Bounded compatibility packing succeeds |
| Root HTML uses CDN; `dist/artifact.html` also exists | Blocks root, cannot choose another page | Same | Keeps root findings and offers explicit entry selection |

Fault injection reproduces a real regression condition, not the unknown collaborator browser's cause. The fixture only adds a restrictive parent CSP to reproduce startup failure; the shipped policies and game sandbox are unchanged.

## Changes

- The Worker imports the file/packing core instead of the DOM, translations and capability UI modules. A ready/stage/result protocol distinguishes startup, read, pack, output and transfer. Startup gets a 10-second deadline; total worker work retains the two-minute deadline.
- Worker unavailable/startup/transfer failures can use a bounded page fallback: at most 200 usable files, 4 MiB input and 8 MiB output, also respecting any lower configured upload maximum. Large inputs, pack crashes, protocol mismatch and packing timeouts do not fall back to large synchronous work. Fallback file reads are cancellable and time-limited.
- Failure messages distinguish directory listing, actual file reads (with relative filename), Worker load/transfer/runtime/protocol failures, pack exceptions and timeouts. They give a concrete next step. Expandable diagnostics retain the error code, stage, name, bounded message/stack, relevant sizes, time and browser; the same diagnostics go to the local console. No file contents or diagnostic telemetry are uploaded.
- A failed entry can offer other HTML pages, including non-`index.html` build filenames. The user chooses the entry; existing inspection and output limits still apply. No automatic external dependency fetching or source compilation was added.
- Cancellation stays cancellation, and a late result cannot replace the selected file after leaving the form. A failed attempt keeps the previous selected file.

## Validation

Final local checks: 1,014 automated tests; 6 cloud-builder runner tests; application syntax and TypeScript checks; standalone build. Targeted tests cover constructor/load/runtime/structured-clone/message/protocol errors, startup and pack deadlines, abort cleanup, file read errors, output allocation exceptions, fallback expansion limits, pre-clone file-count checks and entry recovery. Both Chinese and English error messages are checked.

Chromium 159.0.8154.6 passed 16 browser scenarios using synthetic local files. A 20 MiB asset becomes approximately 26.67 MiB HTML in a real module Worker while the UI heartbeat continues. A forced unreadable file reports `READ_FAILED` with its filename and `NotReadableError`. A large folder with blocked Worker reports startup failure without reading it on the UI thread. Entry recovery succeeds only after explicitly selecting the synthetic built page. The real publish form/router/SQLite fixture also publishes a small folder after a forced Worker 404, with no page errors or mobile overflow. This last test uses the fixture's 16 MiB upload capability; the isolated large test explicitly enables 100,000,000 bytes.

Reproduce with `PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tests/integration/folder-upload-diagnostics.mjs`. Browser evidence is in [the evidence directory](evidence/folder-upload-diagnostics-2026-12-03/browser-results.json). Screenshots cover the [actual mobile publish form](evidence/folder-upload-diagnostics-2026-12-03/app-fallback-mobile.png), [entry selection](evidence/folder-upload-diagnostics-2026-12-03/entry-recovery.png) and [startup failure diagnostics](evidence/folder-upload-diagnostics-2026-12-03/worker-failure-mobile.png).

## Scope and remaining evidence

Main was checked at `39fb79d`. Open PR #68 separately changes local fetch embedding and sandbox guidance; this branch leaves `folder-pack.js`, script scanning, CSP and iframe permissions untouched. It does not merge that PR. No migration, production AI setting, secret or paid provider call changes are included. Production AI must remain `FUNTRACK_AI_DISABLED=all`.

The collaborator's original game, browser/version, Safari/Firefox and physical devices remain unverified. The first screenshot's CDN dependency still needs bundling or a confirmed usable entry; this change does not make it safe to load remote scripts or prove that the actual game will run. Deployment evidence is recorded separately after merging.
