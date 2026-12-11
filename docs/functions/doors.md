# How a function opens

**Tables are closed by default.** The event trigger `ensure_rls` (`public.rls_auto_enable()`, defined in a migration) turns on row level security for every table created in `public`. With no policy, only Edge Functions reach it.

Every handler opens through its caller's door in `_shared/core/request.ts`, in three lines: `const ctx = await require…Request(req); if (ctx instanceof Response) return ctx; const { env, admin, user } = ctx;`.

All doors share one base, `openRequest`: CORS preflight, 405 for any method but POST, 500 when the Supabase env is missing, then the service-role client. Each door then adds its own check:

| Prefix | Door | What it checks |
| --- | --- | --- |
| `consumer-*` | `requireConsumerRequest` | A signed-in guest. Its `signIn` option turns the 401 into `{ code: "sign_in" }` with the screen's own words. |
| `consumer-*` (Social's reads) | `consumerOrAnonymousRequest` | A guest or nobody. |
| `business-*` | `requireBusinessRequest` | A Google sign-in (`requireBusinessSuperAdmin` for ops-only doors). |
| `admin-*` | `requireAdminRequest` | A super-admin. |
| `agent-*` | `requireAgentRequest` | The `x-agent-secret`. |
| `cron-*`, `internal-*` | `requireInternalRequest` | A service-role bearer (verify_jwt on). |
| `internal-enricher-*` | `requireEnrichWriteRequest` | `ENRICH_WRITE_KEY`. |
| `service-*`, `public-*`, a `consumer-*` with its own in-code proof | `openRequest` alone | Its own proof, in code. |

The body is read after the door, so a caller's 401/403 always comes before its 400. Webhooks (`webhook-*`) answer their vendor's protocol and open by hand. A caught failure answers through `failWithRequestId` (`_shared/core/http.ts`): one `request_id` in the log line and in the 500.

[Callers](callers.md) lists the prefixes, live and retired.
