# Resumable HTML uploads (2026-12-03)

A single local HTML file can now be up to **100,000,000 bytes (100 MB)**. The browser hashes and sends 8 MiB parts, with at most two requests per author. Completed parts survive refresh/reselection of the same file. The server owns the R2 upload ID and ETags, checks each part's size/hash, and streams the completed object through UTF-8/HTML validation and SHA-256. Publication and version updates reference that object without copying or resending it.

Existing small HTML, GitHub builds, folders, avatars and media keep their existing individual limits. Files above 16 MiB use manual/omitted cover and video; they do not enter automatic browser capture. Large version previews ask the creator to test locally. A 100 MB limit is an upload limit, not a promise that every game will perform well on a phone.

## Protection

The integration includes the guardrails originally proposed in PR #63:

| Setting | Initial limit |
| --- | --- |
| `FUNTRACK_UPLOAD_MAX_BYTES` | 100,000,000 |
| `FUNTRACK_UPLOAD_OWNER_DAILY_BYTES` | 1,000,000,000 |
| `FUNTRACK_UPLOAD_OWNER_STORAGE_BYTES` | 2,000,000,000 |
| `FUNTRACK_UPLOAD_SITE_DAILY_BYTES` | 10,000,000,000 |
| `FUNTRACK_UPLOAD_SITE_STORAGE_BYTES` | 100,000,000,000 |
| `FUNTRACK_UPLOAD_OWNER_SESSIONS` | 3 |
| `FUNTRACK_UPLOAD_SITE_SESSIONS` | 20 |
| `FUNTRACK_UPLOAD_OWNER_PARTS` | 2 |
| `FUNTRACK_UPLOAD_SESSION_SECONDS` | 86,400 |

Server-side D1 conditional writes reserve bytes/slots before R2 allocation and part I/O. Part attempts remain charged after failure; transfer is capped at twice the declared file size. Publication retains the reservation in the **same D1 transaction** as the permanent version reference. Cleanup first fences publication, aborts multipart, deletes the unreferenced object, confirms absence, and only then releases storage. Crashed part leases are released only after the R2 upload has been fenced.

All bounded single-object writers (legacy publications, versions, builds, portraits/avatars, covers and videos) also reserve before R2 writes. Successful objects absent from R2 can release their storage charge; daily charges remain. Ambiguous writes and the initial inventory remain conservatively charged. This can overestimate storage after deletion or uncertain retries; reconciliation must establish actual objects and outstanding writes before reducing charges. Unknown historical objects count against the site total even when their author cannot be recovered.

The scheduled worker cleans expired sessions. A bucket lifecycle rule aborts **incomplete multipart only** under `games/uploads/` after one day; it must not expire completed objects under that prefix. Session/part records remain for retry fencing. Capacity warnings at 70%, 85% and 100% are emitted to Worker logs every 15 minutes while above a threshold. Email/notification delivery is not configured or verified by this change; the hard admission limits operate independently of warning delivery.

## Agent uploads above 16 MiB (2026-12-15)

`POST /api/agent/upload` accepts an HTML file up to the same limit `/api/uploads/capabilities` reports to the publish page. A request of more than 16 MiB is read as it arrives and its file is stored in 8 MiB parts as **one streamed object** under `agent-handoffs/`, through `storageBudget.open()`: the bytes are reserved before anything is stored (reservation ids begin `object:stream:`), so the owner and site budgets, the session limit, `FUNTRACK_UPLOAD_PAUSED`, `FUNTRACK_LARGE_UPLOAD_PAUSED` and `FUNTRACK_UPLOAD_MAX_BYTES` all apply. With the large route off, unverified or paused the Agent limit is 16 MiB and the request is the buffered form it always was.

A refused upload aborts its multipart upload and releases its storage charge at once; the day's transfer stays charged. Once stored, a streamed object is charged at its real size. An upload whose client leaves part-way is held with `ctx.waitUntil` (`retainAgentUpload`), so the handler still aborts and releases. For a write whose Worker stopped without doing either, migration `0036_streamed_storage_writes` records the multipart upload id and the time of the last part: `storageBudget.cleanup()` treats a streamed write with no new part for 10 minutes (or an expired reservation) as abandoned, aborts its multipart upload by that id, and then lets the bucket decide: no object releases the charge and takes the write off the ledger, an object is recorded as stored. A failed attempt is retried on the next run and is never moved to `retained` unseen; if the "will be tried again" warning repeats for the same write, R2 or D1 is refusing it and its slot stays held. A write is only given back once its multipart upload has been aborted (or R2 says there is none), so the lifecycle rule above, which covers only `games/uploads/`, is not relied on. An upload slower than one 8 MiB part in 10 minutes is cut off with 410 `UPLOAD_EXPIRED`.

At most 2 streamed writes per owner and 6 site-wide are received at once (each holds one 8 MiB part in memory); the count is made in the statement that records the write. Beyond that the upload is answered 429 `UPLOAD_BUSY` and is not charged. The stored copy is temporary: it is deleted when the creator's page claims it or after 24 hours, and the creator's browser then uploads the file through the resumable route as usual, which reserves it a second time for that day. An object under `agent-handoffs/` that no handoff record points at (a request stopped between storing and recording) is deleted by the Agent handoff cleanup once it is an hour old and its code can no longer succeed; the prefix is listed four times an hour, 500 keys at a time from a start that moves with the clock.

## Enable and pause

Migration `0028_large_uploads.sql` adds reservations, multipart state, storage accounting and two nullable draft columns. It seeds global inventory as unverified. Large routes are gated by `FUNTRACK_LARGE_UPLOAD_ENABLED=1`; bounded writers are guarded by that flag or `FUNTRACK_UPLOAD_GUARDRAILS_ENABLED=1`.

On the first deployment, storage writes fail closed until inventory is verified. After old requests have drained, list the actual production R2 objects; map owners using version/work, metadata, build, avatar, draft/capture and preview rows. Record every object once in the site total, plus each recoverable owner's total. Upsert the owner rows in `ft_upload_guard_inventory`, then set the global `*` total and `ready=1` **last**, only if it is still unverified and there are no reservations. Do not reset this baseline on an already-active installation: that would double-count reserved objects.

- Set `FUNTRACK_UPLOAD_PAUSED=1` to pause storage writes and multipart transfer. Published works keep serving.
- Set `FUNTRACK_LARGE_UPLOAD_PAUSED=1` to stop large uploads while preserving small uploads.
- All caps are server variables; malformed values fail closed. A larger configured value cannot exceed the compiled 100 MB ceiling.
- Keep `FUNTRACK_UPLOAD_GUARDRAILS_ENABLED=1` even when disabling the large-upload route.
- Keep `FUNTRACK_AI_DISABLED=all`; this release does not enable AI or require a new key.

Keep the D1 recovery bookmark recorded by the deployment workflow. Rollback should disable the new route while preserving the additive tables and all R2 objects. Never remove published upload objects or restore the whole database automatically.

## Acceptance

Local checks include reservation concurrency, quotas, unknown write results, owner/CSRF isolation, part corruption, UTF-8 validation, publication/cleanup races, idempotency and version CAS. The full suite passed 988 tests before release, plus TypeScript/script checks and the standalone build.

An isolated Cloudflare Worker, D1 database and R2 bucket were used for an actual 100,000,000-byte HTML upload: interrupted/replayed parts, corrupted-part rejection, streamed validation, private draft, publication without a second copy, idempotent retry, streamed game delivery and multipart abort. A controlled R2-delay test against real D1 admitted two concurrent parts and rejected the third with 429; a 30 MB version update, idempotent retry and stale-revision rejection also passed. The 100 MB synthetic game was opened in Chromium and its Play button worked without page errors. The production frontend also published a 20 MB HTML through those real test services at a 390 px viewport with no page errors or horizontal overflow. These are synthetic acceptance tests, not measurements of a collaborator's actual game or physical-phone performance.
