<!-- GENERATED — scripts/sync-rules.ts mirrors this file from its sibling CLAUDE.md. Edit CLAUDE.md (root: below its END marker) or scripts/rules-quickstart.md — NEVER this file. -->
# apps/web-service — the staff page (service.mesita.ai)

> Root [`CLAUDE.md`](../../CLAUDE.md) first.

- `/pay`, `/bill`: the scan signs in via `service-sign-in`; the staff key lives in the tab's sessionStorage. `/proof/<token>`: no sign-in, the token is the key (MESITA-3304).
- From `@mesita/place-profile`: `lib/*` only.
- **Edge Functions:** `service-*` only. Rules and pesos are the server's.
- Light theme, no search index.
