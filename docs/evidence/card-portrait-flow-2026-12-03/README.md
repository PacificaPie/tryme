# Local portrait flow evidence

All screenshots use synthetic fixture accounts and local storage. No production account or model provider was accessed.

- `disabled-*`: `FUNTRACK_AI_DISABLED=all` with a stand-in key. Zero AI POST requests, zero provider calls, zero quota rows. The input is the repository Orbit test image; this verifies local processing, not human cartoon generation.
- `mock-*`: the real app/router/SQLite pipeline with an in-process provider stub returning the existing `public/opening/img/portrait.jpg`. The cartoon shown is a **canned fixture**, not a real model result from this change. Eight successful and four failed mock calls were exercised.
- Desktop/mobile and Chinese/English; saved card canvas matches the adjusted preview before saving and after reopening. JSON files record viewport/locale outcomes and local request URLs.
- Screenshots were inspected visually. Physical devices, live models and production deployment were not tested.
