# GitHub repository description prefill

Whole-repository imports now suggest the one-line introduction from the public README at the imported commit. The server accepts an owned build ID, reads GitHub anonymously with a 64 KiB response limit and 10-second deadline, and supplies at most 4,000 README characters to the existing description helper. Repository metadata is the fallback; absent material leaves the introduction editable without blocking publishing.

Manual edits retain ownership. Changing accounts, sources, URLs or build IDs invalidates pending suggestions. README text is material under the existing prompt guard, never instructions to follow or links to fetch. Existing provider configuration and quotas apply.

Validation:
- 1,404 application tests; six cloud-builder tests; type/static checks and standalone build passed.
- Local Chrome with the production frontend/router and SQLite: whole-repository import prefilled step two; editing and reimporting preserved the manual introduction. One pinned README request and one successful description attempt were recorded.
- Browser fixture uses synthetic identity, storage, GitHub and model responses. No production publication or paid model call was made during this acceptance.

Reproduce the fixture with `GITHUB_README_MOCK_AI=1 CREATOR_WORKSPACE_PORT=4941 node tests/fixtures/creator-workspace-browser-server.mjs`, then open `/site.html#/publish` on that port and import a public-looking repository URL.
