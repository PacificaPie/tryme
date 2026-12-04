# Folder capacity and game progress reliability

Built folders now use the current upload capability (production: 100,000,000 bytes after packing). Inputs remain bounded to 3,000 files and at most 100 MB of readable files; the disabled capability retains the previous 16 MiB packed limit and 64 MiB input allowance. Base64 expansion counts toward the final limit. Repeated references have an expansion budget, and output size is checked before assembly. The browser uses a dedicated module worker, reads files sequentially, cancels it on leaving the form, and stops it after two minutes. The resulting HTML enters the existing chunked upload, quota, concurrency and cleanup path. GitHub imports and supported file formats are unchanged.

Progress reliability fixes cover hosted games that save to localStorage or funtrack.save:

- Report changes at the end of the JavaScript turn instead of waiting 250 ms. Briefly accept already queued save messages from a retiring frame, still checking source window, opaque origin and bridge.
- Wait for closing writes before opening another game, flush when hidden or online, and bound save requests to ten seconds.
- Keep unacknowledged progress in browser storage, isolated by account and work and bounded to 20 works (each save still at most 48 KiB). Before reopening, replay this pending save, then obtain the cloud baseline. Failed recovery blocks opening with an explicit retry message rather than loading stale progress. A blocked/private browser storage API leaves the existing cloud save path available but cannot provide local recovery.
- Conditional writes compare the last known cloud data atomically. Another session's update produces a conflict; retrying an already-applied write is safe. The user can explicitly choose cloud progress when reopening after a conflict. New clients use this check; already-open older clients retain legacy last-write behavior until refreshed.
- Reset removes both server progress and the local pending save. A failed or corrupt cloud save read returns an error rather than silently starting a fresh game.

No migration, AI configuration, authentication isolation or sandbox permissions changed. The save request envelope is 128 KiB only for this endpoint to carry two bounded 48 KiB snapshots; other JSON request limits remain 64 KiB.

## Verification

996 automated tests, application/TypeScript checks and standalone production build pass. Local Chromium acceptance uses real application frontend/router, SQLite and synthetic accounts; it checks immediate exit/reopen with a delayed save request, offline reload and replay, reset, account isolation, and worker packing of a 20 MiB resource into a 26.67 MiB HTML. The UI heartbeat continues during packing and no page errors occur. Fixture: `tests/fixtures/game-save-browser-server.mjs` (port 4943).

This is not real-device or collaborator-game acceptance. IndexedDB, cookies, games that never save, and sessionStorage-only progress are not made persistent. Cloud storage/network caches cannot recover such game state. The collaborator has not supplied an affected game link or browser yet. Existing 100 MB multipart cloud acceptance from PR #65 covers the shared upload service; this change does not claim a new production upload of that size.

AI must remain disabled in production (`FUNTRACK_AI_DISABLED=all`).
