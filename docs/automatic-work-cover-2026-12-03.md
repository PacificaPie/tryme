# Automatic work-cover suggestions

## Creator experience

The details step now offers **Choose an existing cover** before any automatic image call. A selected upload or screenshot, or an explicit skip, suppresses automatic generation. On the cover step, a work with no selected cover gets one AI candidate. An available screenshot is reference material; its mere existence never suppresses AI generation.

Creators explicitly use, discard, replace, or redraw the suggestion. Selecting another image while a request is running preserves that selection. The suggestion is never applied automatically. Manual uploads and accepted AI files share the existing 2 MiB validation, browser draft storage, preview, and publication path.

The existing screenshot and video capture lifecycle is retained. This PR does not merge or implement the separate video-pause PR #71 or portrait/card PR #67.

## Missing screenshots

The cover step waits at most 15 seconds for a pending screenshot. Missing, failed, unsupported large-file capture, or a screenshot download failure falls back to the work name, description, category and up to 6,000 visible page-text characters (when a local HTML file is available). Screenshot downloads time out after 12 seconds. A missing screenshot does not require uploading an unrelated image.

The server accepts explicit multipart `mode=text` without an image; it requires a name and description or page text. Invalid image-edit uploads remain validation errors. The text prompt asks for a restrained thematic illustration, prohibits invented screenshots/features and text/logos, and treats the JSON material as data rather than instructions. The UI labels these candidates as illustrations based on the description and asks the creator to check the match.

OpenAI uses `/images/edits` for a reference image and `/images/generations` for text only, retaining the configured model, medium quality, one JPEG image and 1280×800 output. The [official image generation reference](https://developers.openai.com/api/reference/resources/images/methods/generate) lists the configured `gpt-image-2.6-sunburst` model and prompt-only generation. Ark's adapter can omit the reference image, but production availability and CN/HK/MO routing are unchanged: an unenabled Ark path does not fall through to OpenAI.

## Duplicate prevention and recovery

- Automatic attempt IDs are stable for the private work draft. Explicit redraws receive new IDs. The browser persists the attempt marker before downloading reference material or sending the request.
- The server hashes the signed-in owner, operation and request key into the existing ledger primary key. Atomic `INSERT OR IGNORE` both reserves quota and fences concurrent duplicates. A running, completed, failed or aged-out attempt ID cannot dispatch another model call, even if the response was lost. No schema migration is required.
- Reentering a step does not create an attempt. A successful candidate is saved in account-scoped IndexedDB and restored on refresh. Interrupted/missing results offer an explicit redraw, upload or skip; they are never silently regenerated. A duplicate server response also takes this recovery path.
- Switching source invalidates in-flight UI results. A new screenshot invalidates an unaccepted screenshot-based suggestion without starting another paid call. A failed redraw keeps the previous candidate available. Previously selected covers remain creator choices.
- Generation does not own the publish button. The existing cover/video choice checks continue to determine publish readiness. Failure, exhaustion and disabled availability retain upload/screenshot/skip actions. No client or provider retry loop was added.
- Existing server personal quotas, shared image budget, global disable switch and provider allowlist remain authoritative. This PR changes no production bindings or credentials. Browser restoration is best effort: if local storage is unavailable or a response was lost, the image may not be recoverable; its attempt still cannot be replayed under the same ID.

Server storage remains metadata-only: no prompt, source image or generated image is persisted there. Candidate bytes are local to the browser until the author publishes them. Candidates for the completed draft are removed from local storage after publication.

## Validation

- 1,028 application tests; script/TypeScript checks; standalone build; 6 cloud-builder tests.
- Targeted tests cover existing choices, bounded screenshot waiting, text fallback, duplicate navigation, restore/lost responses, failed replacements, quotas, regional restrictions and late results.
- Real local workerd + D1: prompt-only generation and four concurrent identical requests produced one upstream fixture call; subsequent replay was refused. Existing quota, multipart, consent and provider-isolation checks also passed.
- Real Chrome against the application frontend and HTTP router/SQLite: existing cover, screenshot-based candidate, description-based candidate, failure, quota exhaustion, disabled availability, mid-request refresh, source switching and manual selection during generation. Includes successful local publication of an accepted candidate, candidate restoration, explicit retry with a new ID, Chinese desktop/mobile and English 320px layout. Capture and model responses are controlled fixtures; **zero paid model calls** were made by this suite. Evidence: [browser matrix](evidence/automatic-work-cover-2026-12-03/browser-results.json) and [English mobile check](evidence/automatic-work-cover-2026-12-03/browser-english-results.json).

Run the browser matrix with `node tests/browser/automatic-work-cover.mjs`; set `PLAYWRIGHT_MODULE` and `CHROME_EXECUTABLE` if using installed tools outside this checkout. Run runtime checks with `node tests/integration/ai-assist-workerd.mjs`.

## Release boundary

At the December 3 (America/New_York) baseline check, `origin/main` and production `/deployment.json` both identified `389f3292e1b4c1d005a5cce8eba3bdb31bb75147`. [Workflow #127](https://github.com/PacificaPie/tryme/actions/runs/47240169086) completed both check and production deploy successfully. The later duplicate push workflow #133 was cancelled without jobs; cancellation did not undo the earlier deployment.

PR #70's production acceptance records a successful real OpenAI screenshot-cover generation. This PR builds on that integration, but its new automatic trigger and prompt-only path are **not yet deployed or tested against a paid production model**. After merge/deploy, verify the new commit in `/deployment.json`, then make at most one signed-in prompt-only cover request, review the candidate, and verify refresh does not spend again. Do not publish the test work. No other PR should be merged as part of this check.
