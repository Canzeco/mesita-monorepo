# Shared code

A function's `index.ts` is its door, not its body. It names the method, opens its caller's door, validates the input, makes one call into a domain module under `supabase/supabase/functions/_shared/`, and replies. The work lives in the domain module, where the next caller can share it. `_shared/guards/thin-index.test.ts` holds every `index.ts` to at most 60 code lines; the header comment, which is the function's documentation, is not counted.

## The folders

- **`core/`** — what every function needs and nothing domain-specific: serving and replies (`http.ts`, `cors.ts`, `errors.ts`), the doors (`request.ts`, `auth.ts`, `auth-super-admin.ts`, `internal.ts`, `agent-secrets.ts`, `test-guest.ts`), feature flags (`flags.ts`: `FLAGS`, read by `flagOn`), rate limits (`limits.ts`), models configuration, phone numbers, geography, local time, Realtime publishing, background work.
- **`integrations/`** — one vendor client each: `apify`, `elevenlabs`, `email`, `google`, `openai`, `stripe`.
- **Domain folders** — one per part of the product: `admin`, `bills`, `business`, `consumers`, `discovery`, `edition`, `enrich`, `notifications`, `partners`, `payouts`, `places`, `premier`, `pricing`, `reservations`, `social`, `tickets`, `wallet`. Each holds the logic and its tests; the folder's subject is documented in its own Docs folder. Two doors can share one body: closing a guest's account is `consumers/delete-history-free.ts` behind `consumers/close-guard.ts`, opened by `consumer-account-delete` (the guest) and `admin-consumer-delete` (an operator, through `admin/consumer-close.ts`); see [Closing an account](../consumers/closing-an-account.md).
- **`guards/`** — tests that read the whole tree and pin a convention CI would otherwise never see (below).
- **`testing/`** — fixtures for tests (`fake-admin.ts`).

## Imports run one way

A function's `index.ts` imports a domain folder; a domain folder imports `integrations/`, `core/` and other domain folders. `core/` imports only `core/`. `integrations/` imports only `integrations/` and `core/`: a vendor client that needs a domain rule belongs to that domain. No `_shared/` module imports a function folder, `guards/` or `testing/`. Tests and fixtures are exempt. `_shared/guards/import-direction.test.ts` checks it, ignoring comment lines.

A function calls another function only when the hop earns its cost (an async acknowledgement, a separate deploy, a cron claim), and then through `_shared/core/internal.ts`. The default is an in-process import of the shared module.

## Code that has a twin

A few modules exist twice, so the server and the screens compute the same answer. `deno task sync-shared` writes the copies byte-identical, and CI's `deno task sync-shared:check` fails on drift. Three have their source here and a copy in `packages/place-profile` and the phone app: `_shared/wallet/money-state.ts`, `_shared/wallet/money-codes.ts` and the Pay Bill offer in `_shared/bills/bill-offer.ts` (`money-twins.test.ts`). Three travel the other way, from `packages/place-profile/src/lib/` into `_shared/`, and are never edited here: the money label (`core/money-label.ts`, `money-label-twin.test.ts`), the ticket catalog (`tickets/catalog.ts`, `ticket-catalog-twin.test.ts`) and the bid amounts (`wallet/bid-amounts.ts`).

The Render enricher (`render/`) cannot import `_shared/` either, so it carries its own copies of a few enrichment helpers (Google hours and prices, field limits, the Resolver's message, the OpenAI parameters). Those are not byte-identical: one table, `_shared/guards/render-twins.fixture.json`, runs through both sides (`render-twins.test.ts` here, `render/src/twins.test.ts` there), so a change to one copy alone fails its suite.

## The guards

Each guard exists because a convention written only in prose drifted. The ones about functions themselves:

- `ef-caller-acl.test.ts` — callers and which app may call what ([Names and callers](callers.md)).
- `app-ef-calls-exist.test.ts` — every function an app names has a folder.
- `ef-config-manifest.test.ts` — `config.toml` and the folders name the same functions, each once ([deploy](deploy.md)).
- `internal-callers.test.ts` — the internal role check runs only on `verify_jwt = true` functions ([doors](doors.md)).
- `serve-json-guard.test.ts` — every function serves through `serveJson` ([serving](serving.md)).
- `mobile-contract.test.ts` — the phone app's contract check in `serveJson` never refuses the web ([serving](serving.md)).
- `deploy-proof.test.ts` — which functions a push must redeploy, and the verdict on the cloud after it ([deploy](deploy.md)).
- `thin-index.test.ts` and `import-direction.test.ts` — this page.
- `leftover-efs.test.ts` — the retirement script's safety checks ([deploy](deploy.md)).

Others guard the data: `read-surface.test.ts` and `write-surface.test.ts` keep reads and writes of the place and other documented tables behind their one door; `dropped-column-refs`, `dropped-table-refs` and `renamed-column-refs` catch code that still names a removed column or table; `contract-drops.test.ts` backs `deno task contract-drops`, which lets a migration drop only what `main`'s functions no longer use; `migration-versions.test.ts` refuses colliding migration versions; `place-name-writes.test.ts` keeps `places.name` Create's alone; `place-families-parity.test.ts` holds the family vocabulary in `places/place-taxonomy.ts` to the `place_families` table; `ticket-status-sql.test.ts` and `ticket-final-sql.test.ts` hold the database's copies of the ticket catalog to `tickets/catalog.ts`; `no-organization-layer.test.ts` keeps organizations out: their tables were dropped (MESITA-7556), so no function may name one ([Organizations, for later](../future/organizations.md)).
