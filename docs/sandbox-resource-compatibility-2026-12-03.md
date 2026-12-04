# Game network restrictions and local resource compatibility

Audit base: `39fb79d` (main, including #66). No reported game URL or source was supplied. The fixture below demonstrates the generic behavior, not repair of that unknown game. This change does not deploy or enable AI.

## Runtime policy

`lib/funtrack/rules.mjs:GAME_CSP` is attached by the authenticated game response in `lib/funtrack/server.ts` and build preview in `lib/funtrack/build-service.ts`. It has `connect-src 'none'`, inline scripts/styles only, data/blob images/fonts/media, and `sandbox allow-scripts allow-pointer-lock`. `public/site.js` and `public/versioning.js` use the same iframe sandbox flags. The local preview has its own equivalent CSP in `public/versioning-state.js`.

An opaque origin and blocked connections are real runtime constraints. Native fetch of a relative JSON path, an absolute API URL, and even a data URL fails under this CSP. Downloading data and compiling WebAssembly are separate restrictions: embedding a `.wasm` file would not authorize compilation. No CSP, iframe flags, game storage bridge, server credentials, environment variables or AI switches change in this PR.

## Upload and import checks

| Path | What happens before runtime | Meaning of a finding |
| --- | --- | --- |
| Direct HTML upload | `htmlSource` checks MIME, filename, size, UTF-8 and document shape | Upload acceptance does not establish that dependencies work |
| Work folder | Browser worker packs static resources; `folder-pack.js` scans executable scripts and HTML | Errors stop packing; warnings are static findings, not proof a code path executed |
| GitHub HTML link | Pinned anonymous fetch, then `validateSelfContainedHTML` and the Acorn dependency scanner | Explicit file/URL dependencies can reject the import; computed dependencies can evade the compatibility scan but remain subject to CSP |
| GitHub repository | Prebuilt HTML gets the same script dependency scan; Vite output gets bundling and static markup checks (`validatePackedHTML`) | Vite output can pass with runtime fetch calls still present. Building does not grant network access; loaders still need adaptation |

The prior folder text described every local fetch as networking and every matching data filename as a runtime read. The revised messages distinguish a static finding from runtime evidence, avoid treating comments and display-only filenames as proven reads, and stop suggesting GitHub as a way to escape the sandbox.

## Compatibility implemented

For **folder upload only**, bare `fetch("fixed-path.json")` (also `.txt`, `.csv`, `.tsv`) with exactly one literal argument becomes an expression returning `Promise<Response>` over embedded bytes. The browser never makes a request. `json()`, `text()`, `arrayBuffer()`, `blob()`, `clone()`, status 200 and MIME headers use native Response behavior. The response is synthetic: `url` is empty and there are no HTTP/cache headers. Data is base64 encoded and counted toward the existing output limit.

Relative paths resolve from the entry document, including its local base; query strings/fragments do not select different file contents. Script comments, string escapes and repeated calls are handled by the existing tokenizer. All executable scripts are inspected before conversion; detected custom fetch bindings or unreadable scripts disable conversion. This intentionally conservative analysis can leave adaptable requests unconverted.

It does not rewrite qualified/optional calls, `Request` objects, computed paths, extra arguments/options, POST, missing files, project metadata or other formats. It does not install a global fetch shim or bridge to the parent. A second unsupported call to the same literal still produces a finding. The output also passes the existing GitHub self-contained validator without weakening it.

## Compatibility by dependency

| Need | Supported approach / remaining constraint |
| --- | --- |
| CDN JS/CSS, images, fonts, audio | Download the static dependencies into the supplied folder, change references to local paths, and let the existing packer inline them. Modules need bundling with code splitting disabled. No automatic arbitrary-host downloader is added. |
| Fixed JSON/TXT/CSV/TSV fetch | New folder conversion above; previously uploaded HTML must be rebuilt and uploaded as a new version |
| Other local loaders, dynamic paths, XHR, GLB/engine assets | Preload the data into the bundle and adapt the loader to embedded bytes/objects. A library may contain unused loader code, so review warnings in preview. No general virtual filesystem is promised. |
| WASM / workers | Still blocked by script/child policy; use a JavaScript/main-thread build or a separately hosted website |
| Remote API / AI service | Use the existing website-link publication mode with the creator's own backend; secrets stay server-side. This PR does not provide a TryMe API proxy, model calls or platform credentials. |
| Multiplayer / realtime | Use a separately hosted website with its own websocket/session backend; availability inside an external iframe depends on that site's embedding policy, with the existing new-window fallback |

Hosted games and external website links are distinct publication modes. Do not copy the website iframe's same-origin flag into the hosted-game iframe. A future hosted-game network mechanism requires a separate design: isolated game origin, explicit destination and method allowlists, credential omission, redirects/SSRF controls, per-work quotas and abuse controls, and tests that platform cookies/tokens/data are inaccessible. This audit supplies no evidence that such a mechanism is needed for the unknown game.

## Verification

- `npm test`: 1002 tests passed, including new embedded-byte, repeated-call, options, custom-binding, path, MIME, script-escape and size regressions.
- `npm run check`: script parsing and TypeScript passed.
- `node --test cloud-builder/tests/runner.test.mjs`: 6 passed.
- `npm run build:standalone`: passed; existing dynamic-import bundler warnings only; no deployment.
- Chrome, `node tests/integration/folder-fetch.mjs`, `http://127.0.0.1:8807`: baseline JSON/text reads failed as expected; packed hosted response and local srcdoc preview passed. Browser folder worker packed the fixture successfully.
- In all three iframe cases, parent DOM, cookie access, same-origin API requests, external requests, native data fetch, WebSocket, external script and WASM stayed blocked. The local HTTP server received **0** API/CDN/socket probe requests.
- Production API reads without authentication returned 401. No production game was uploaded and no authenticated production response headers were captured. Runtime browser evidence uses the actual repository policies in a local harness.

Browser behavior references: [CSP connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src), [Response constructor](https://developer.mozilla.org/en-US/docs/Web/API/Response/Response), [iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe).

## Evidence still needed for the reported game

The game URL or original folder/HTML, the exact message and where it appears (packing/import, preview, or gameplay), and the failing request/file identify whether it needs a static dependency fix, loader adaptation, or a real server. Until then, do not describe that specific game as fixed.
