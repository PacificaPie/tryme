# GitHub repository artifacts up to 100 MB

Repository imports use the same 100,000,000-byte ceiling and admission limits as large HTML uploads. Direct GitHub HTML-file links and Agent uploads remain on their existing 16 MiB transport. Repository archives remain bounded to 64 MiB compressed, 256 MiB unpacked and 5,000 entries; a single repository file can be up to 100 MB.

The trusted container provides a manifest of SHA-256 hashes and serves at most 8 MiB per part. The builder transfers one part at a time through build-lease-authenticated endpoints. The existing multipart service validates lengths, hashes, HTML/UTF-8, owner/site quotas, storage inventory, concurrent transfers, cancellation and expiration. The container is stopped before finalization. Build completion stores an immutable reference; drafts, publication and previews use that reference without loading/copying the whole artifact in a Worker. Temporary uploads retain the existing 24-hour cleanup policy, while publication retains their reservation and object.

The claim response negotiates artifact uploads. During the builder-before-site deployment window, jobs claimed from an older site keep the legacy 16 MiB path. Existing multipart completion remains supported. Runtime prompts follow the current repository capability and separately state the direct-file limit. Storage quotas, concurrency limits and network/process/privilege isolation are unchanged. The container's per-file output resource limit increases from 64 to 128 MiB to permit a 100 MB artifact; the application still enforces the exact 100,000,000-byte limit.

Validation so far:
- 1,408 application tests and seven container-runner tests pass; static/type checks and standalone staging build pass.
- A 20 MiB unit integration verifies lease/state fencing, ownership, replay, lost completion response, provenance, budget accounting and streamed preview, with whole-object reads prohibited.
- Local workerd + real local D1/R2 accepted exactly 100,000,000 bytes in 12 parts, verified the full hash, retained one R2 object, and streamed a byte-matched private preview. This is a synthetic artifact test, not a GitHub download/build or production test.
- Cloud transport tests cover bounded 100 MB transfer, resumed parts, oversized manifests/parts and stopping the container before finalization.

Real staging acceptance (2026-12-11 America/New_York):
- Site version `c8757519-087a-4b7b-9291-10a27b743bfc`; builder version `cdc21956-5eaa-4767-9f69-205efb55c27d`. Container application readback is `ready`, image `9867109b7c4561ff96fc9efbc6e3fa52ece9a68194ee3b8625af77ca51db0c32`.
- Initialized the staging storage inventory from all 45 R2 objects (15,424,587 bytes, six owners, zero unknown bytes); admission remains fail-closed until this baseline is ready. No production inventory was changed.
- Imported public `yuss-raa/Snake-Game` through the logged-in UI. Build `172ea072-6ef0-42bb-8a28-01cf544acd40` produced 229,573 bytes, SHA-256 `47c025db71bd8c6aea689e2427a82b7f8351df6059ff295887c93b696528e48b`.
- Published staging work `134901e6-14f6-4497-b190-054a3dfb3877`; the UI showed the publication receipt and the loaded SNAKE start screen. D1 readback confirms `ready`, `metadata.uploadId` equal to the build ID, a ready upload, a retained reservation and one published version referencing the same object.
- This verifies real GitHub/container/Worker/R2/publication transport with a small repository. The exact 100 MB boundary was exercised separately in local workerd; no large production fixture was published.
- The initial staging container rollout was rejected by root Wrangler 4.92.0's observability serialization. Retried successfully with the builder's already-pinned Wrangler 4.163.0, which is also what CI installs; dependencies did not change.

Production delivery: PR #134 merged as `26925e30193b5d56d9a66449084d1967eb8bb0b5`; PR CI `48925329291` and main CI/deploy `48925477302` succeeded. `/deployment.json` returned that merge commit and builder hash `44d6f371737d77cef818e63cf3e2f22cc934855ebcf6ec3d3920262921587271`. Builder Worker version `905b0e39-fd1b-4326-8986-82de05510bb3` and site Worker version `6ad59d29-d240-4db3-8beb-c5db88856ca6` were deployed. The container rollout completed as application version 4, image `f2b6bc3e106c831edb759e97ad63af294dc40c47233dbb70053e006936b0bab3`, with no health errors or failed/starting instances. Logged-in production UI advertises repository HTML up to 100 MB and the separate 16 MB direct-file-link limit. No acceptance work was published in production.
