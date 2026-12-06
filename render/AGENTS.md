<!-- GENERATED — scripts/sync-rules.ts mirrors this file from its sibling CLAUDE.md. Edit CLAUDE.md (root: below its END marker) or scripts/rules-quickstart.md — NEVER this file. -->
# render/ — the Enricher's workflow (Render)

> Read root [`CLAUDE.md`](../CLAUDE.md) first. Package law only.

- npm, its own install root: `cd render`. `npm test`.
- Entry is `src/index.ts`; each Render Workflow task (`enrich-single.ts`, `enrich-multiple.ts`) must be safe to run twice.
- Render never opens the database: it calls the one write Edge Function (`write-place.ts`) with `ENRICH_WRITE_KEY`.
- Secrets are Render environment variables, never repo files.
- Copies of `_shared` helpers here are pinned by `twins.test.ts`: change both sides together.
