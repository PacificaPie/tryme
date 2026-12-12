# Connected runtime integration, 2026-12-11

This integrates the isolated-runtime implementation from draft PR #86 onto main after #132–#134 (`26925e30193b5d56d9a66449084d1967eb8bb0b5`). Both staging and production explicitly keep `FUNTRACK_GAME_RUNTIME_ENABLED=0`. Ordinary HTML, folders, GitHub imports and Agent uploads retain the current publish flow. No content domain, DNS/TLS route, runtime signing secret or external-service allowlist has been provisioned by this release.

## Integration changes

- Preserve the current two editing steps plus publication receipt, Agent panel, README description prefill, category choices, cover slot and 100 MB artifact references while adding the gated connected-work source.
- Share the game SDK in `public/game-document.js` instead of restoring an obsolete duplicate. Keep per-account/work origins, signed immutable artifact tickets, exact-origin connection policies, source/origin/nonce checks and save initialization across navigation.
- Connected packages use manual/AI covers. The current cover UI does not offer an offline screenshot or promise an automatic screenshot for these packages. The AI screenshot helper also recognizes a runtime package selected as ordinary HTML.
- Automatic cover, cover-review and video queues reject these transport packages before reserving browser time, including previously queued jobs. Private draft capture already enforces the same boundary. Completed media and ordinary captures retain their existing behavior.
- Switching source or upload method invalidates pending runtime packaging/preview work, so a late result cannot replace the newly selected source.

## Current evidence

- `npm run check`, all 1,419 application tests, seven cloud-builder tests and `npm run build:standalone` pass. Added regression coverage for capture eligibility, current-draft state, unchanged ordinary publication and prevention of blank transport-package screenshots.
- Actual local workerd/R2/Service Binding integration passes: signed launch, account-scoped hosts, bootstrap, streamed range decoding, 270,001 binary bytes matching exactly, and rejection of public signing/writes. CI runs this integration after building the runtime Worker.
- Chrome with the production frontend/router and synthetic local SQLite/R2 fixtures: runtime disabled hides its source option and ordinary HTML publishes successfully; runtime enabled prepares an indexed package, displays upload/AI cover guidance without screenshot controls, and publishes successfully. Local receipts: `c7b30d8c-1bbd-4240-bf18-2f6b2711a9da` and `1cfd9506-0374-4d43-9888-fc370e8ee6f7`. This run does not claim live isolated-domain playback.
- The previous virtual-HTTPS Chromium security/playback evidence remains in `docs/evidence/isolated-game-runtime-2026-12-04/`; it was not rerun as a real DNS/TLS deployment in this integration.

## Remaining launch inputs and order

An independent registrable content domain is still required. Confirm ownership or a purchase budget, then verify the domain boundary using the Public Suffix List. A subdomain of `trymecard.com` does not provide that boundary. The Cloudflare dashboard required sign-in during inventory inspection; ownership of any additional domain was not established.

Use `wrangler.game-runtime.example.jsonc` as the reviewed configuration shape. Provision a staging-only Worker and R2 binding, an independent random signing secret, wildcard DNS/TLS and route, and matching main-app Service Binding. Choose the precise required HTTPS/WSS services; the default allowlist stays empty. Test real browser CSP/CORS, cookies, two-account saves, version rollback and domain TLS before configuring production. Follow the concrete checks in `docs/isolated-game-runtime-2026-12-04.md`. This release leaves the external-network feature unavailable until those steps succeed.

The first release supports HTML and already-built folders with relative resource paths. GitHub source builds for connected packages, WASM/workers, third-party iframe or popup login and HTTP media seeking are outside this implementation.
