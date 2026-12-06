<!-- GENERATED — scripts/sync-rules.ts mirrors this file from its sibling CLAUDE.md. Edit CLAUDE.md (root: below its END marker) or scripts/rules-quickstart.md — NEVER this file. -->
# packages/place-profile — the place screen, shared by the web apps

> Read root [`CLAUDE.md`](../../CLAUDE.md) first. Package law only.

- pnpm, its own install root: `cd` here. `pnpm typecheck`, `pnpm test`.
- No root workspace: apps import it as `@mesita/place-profile`; the phone and the Edge Functions get byte copies, never an import.
- **Generated, never hand-edited:** `src/money-state.ts`, `src/money-codes.ts`, `src/bill-offer.ts` copy `_shared/`. Edit the source there, then `deno task sync-shared`.
- **Sources of copies:** the `MOBILE_MODULES` and `SERVER_COPIES` in `scripts/sync-shared.ts` are edited here, then copied out by `deno task sync-shared`. Such a module imports no package, no browser global, and a server copy imports nothing.
- Pure rules and words live here; apps own routing and data fetching.
