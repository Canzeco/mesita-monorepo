<!-- GENERATED — scripts/sync-rules.ts mirrors this file from its sibling CLAUDE.md. Edit CLAUDE.md (root: below its END marker) or §0 of rules/README.md — NEVER this file. -->
# apps/web-landing — mesita.ai: About and the browse-only guest web

> Read root [`CLAUDE.md`](../../CLAUDE.md) first. Package law only.

- Light theme. Only `consumer-*` read functions, publishable key: no session, no write (Rules §2). Actions open the app.
- The guest web copies `apps/mobile`'s look; its pages sit behind `GUEST_WEB`.
- `/terms` and `/privacy` are an unreviewed draft (MESITA-1888): describe only what the code does, name no regulator, promise no retention period. `src/lib/__tests__/legal-routes.test.ts` pins the draft banner on both and that `src/app/sitemap.ts` lists every static route.
- Banned words ("venue": say "place") fail `scripts/vocabulary-ratchet.ts`; the list lives on Docs › Vocabulary.
