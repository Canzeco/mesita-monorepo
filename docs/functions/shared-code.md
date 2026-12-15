# Shared code

A function's `index.ts` is its door, not its body. It names the method, opens its caller's door, validates the input, makes one call into a domain module under `supabase/supabase/functions/_shared/`, and replies. The work lives in the domain module, where the next caller can share it. `_shared/guards/thin-index.test.ts` holds every `index.ts` to at most 60 code lines; the header comment, which is the function's documentation, is not counted.

## The folders

- **`core/`** — what every function needs and nothing domain-specific: serving and replies (`http.ts`, `cors.ts`, `errors.ts`), the doors (`request.ts`, `auth.ts`, `auth-super-admin.ts`, `internal.ts`, `agent-secrets.ts`, `test-guest.ts`), feature flags (`flags.ts`: `FLAGS`, read by `flagOn`), rate limits (`limits.ts`), models configuration, phone numbers, geography, local time, Realtime publishing, background work.
- **`integrations/`** — one vendor client each: `apify`, `elevenlabs`, `email`, `google`, `openai`, `stripe`.
- **Domain folders** — one per part of the product: `admin`, `bills`, `business`, `consumers`, `discovery`, `edition`, `enrich`, `notifications`, `partners`, `places`, `premier`, `pricing`, `reservations`, `social`, `tickets`, `wallet`. Each holds the logic and its tests; the folder's subject is documented in its own Docs folder.
- **`guards/`** — tests that read the whole tree and pin a convention CI would otherwise never see (below).
- **`testing/`** — fixtures for tests (`fake-admin.ts`).

## Imports run one way

A function's `index.ts` imports a domain folder; a domain folder imports `integrations/` and `core/`. `core/` imports only `core/`. `integrations/` imports only `integrations/` and `core/`: a vendor client that needs a domain rule belongs to that domain. No `_shared/` module imports a function folder, `guards/` or `testing/`. Tests are exempt. `_shared/guards/import-direction.test.ts` checks it, ignoring comment lines.

A function calls another function only when the hop earns its cost (an async acknowledgement, a separate deploy, a cron claim), and then through `_shared/core/internal.ts`. The default is an in-process import of the shared module.

## Code that has a twin

A few modules exist twice, once here and once in `packages/place-profile` or the phone app, so the server and the screens compute the same answer (the Pay Bill offer in `_shared/bills/bill-offer.ts`, the money labels, the ticket catalog). The copies are byte-identical: `deno task sync-shared` writes them, and twin tests (`money-twins.test.ts`, `money-label-twin.test.ts`, `ticket-catalog-twin.test.ts`, `render-twins.test.ts`) fail on drift.

## The guards

Each guard exists because a convention written only in prose drifted. The ones about functions themselves:

- `ef-caller-acl.test.ts` — callers and which app may call what ([Names and callers](callers.md)).
- `app-ef-calls-exist.test.ts` — every function an app names has a folder.
- `ef-config-manifest.test.ts` — `config.toml` and the folders name the same functions, each once ([deploy](deploy.md)).
- `internal-callers.test.ts` — the internal role check runs only on `verify_jwt = true` functions ([doors](doors.md)).
- `serve-json-guard.test.ts` — every function serves through `serveJson` ([serving](serving.md)).
- `thin-index.test.ts` and `import-direction.test.ts` — this page.
- `leftover-efs.test.ts` — the retirement script's safety checks ([deploy](deploy.md)).

Others guard the data: `read-surface.test.ts` and `write-surface.test.ts` keep reads and writes of the place and other documented tables behind their one door; `dropped-column-refs`, `dropped-table-refs` and `renamed-column-refs` catch code that still names a removed column or table; `contract-drops.test.ts` backs `deno task contract-drops`, which lets a migration drop only what `main`'s functions no longer use; `migration-versions.test.ts` refuses colliding migration versions; `place-name-writes.test.ts` keeps `places.name` Create's alone.
