# Real game networking lab (not production code)

Tests the shipped offline CSP, limited direct networking with an opaque origin,
and an experimental separate work origin. The platform policy is never changed.
The lab binds only to `127.0.0.1`, generates a temporary certificate, and uses
fresh synthetic browser contexts. It never uses an existing browser profile.

Prerequisites: the project's Node/npm dependencies, `openssl`, optional Playwright
and Chromium. Playwright is not added to the production dependency lockfile.

```sh
npm install --prefix .preview --no-save playwright
.preview/node_modules/.bin/playwright install chromium
node tests/integration/game-network/browser.mjs
```

If Playwright or Chrome is already installed, `PLAYWRIGHT_MODULE` may point to its
absolute `index.mjs`, and `CHROME_PATH` to the browser executable. The runner's
`ignoreHTTPSErrors` only accepts the temporary local certificate; it does not
disable CSP, CORS, or same-origin checks. No host file or OS trust store is changed.

Optional public-internet probes (no credentials, secrets, paid services or private APIs):

```sh
node tests/integration/game-network/browser.mjs --live
node tests/integration/game-network/browser.mjs --live --headed --keep-open
```

The first command exits after verification. The second leaves its test browser
open; use the three mode links in its first page to inspect the demo, then Ctrl+C
to clean up. The ephemeral URLs work in that browser's resolver context, not an
unconfigured system browser.

Outputs: `.preview/game-network/report.html` (offline capability table),
`browser-report.json` (assertions, per-probe results and actual fixture request
audit), and screenshots. Override the directory with `NETWORK_LAB_OUTPUT`.
The JSON contains deliberately synthetic cookie values, never account tokens.
`--live` failures fail the run rather than being silently skipped. It needs the
two public sites to be reachable; deterministic default tests do not.

The server models independent HTTPS hosts, a CORS API, CDN files and a WSS room.
It deliberately includes permissive CORS and a third-party fixture cookie to
show that CSP cannot guarantee read-only requests or credential omission.
It is not an application router, API gateway, upload implementation, or proxy.
No fixture accepts a destination URL or makes server-side outbound requests.
The separate-origin mode is refused on the synthetic platform host.

The API and CDN fixtures share one loopback listener for repeatability; browser
origins/site boundaries remain distinct. JSONPlaceholder and jsDelivr are real
internet requests only in `--live`. Two independent browser contexts exchange
messages through the fixture WSS room; this is not a multiplayer capacity test.

The default CI does not run this optional browser lab. Do not expose it on a
public server or copy the sample policy into production without implementing
the [deployment design](../../../docs/game-network-feasibility-2026-12-03.md).
