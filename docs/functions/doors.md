# How a function opens

A function's first lines open its caller's door, one function per caller in `supabase/supabase/functions/_shared/core/request.ts`. The door either returns a context the handler works with, or the exact refusal to send. Behind the doors the tables are closed: the event trigger `ensure_rls` (`public.rls_auto_enable()`) turns on row level security for every new table in `public`, and with no policy only an Edge Function's service-role client reaches it.

```ts
const ctx = await requireConsumerRequest(req);
if (ctx instanceof Response) return ctx;
const { env, admin, user } = ctx;
```

## The shared base

Every door runs `openRequest` first, in this order: answer a CORS preflight, refuse any method but POST with 405, answer 500 when the Supabase environment is missing, then build the service-role client (`admin`). Then the door adds its own check. The body is read after the door, in the handler, so a caller's 401 or 403 always comes before its 400.

## The doors

| Prefix | Door | Who gets in |
| --- | --- | --- |
| `consumer-*` | `requireConsumerRequest` | A signed-in guest. An anonymous session is refused. Its `signIn` option turns the 401 into `{ code: "sign_in", error: <the screen's words> }`, which the app turns into its sign-in sheet. |
| `consumer-*` (reads a visitor may make) | `consumerOrAnonymousRequest` | A guest, or nobody: `user` is null with no session or with the project key. A broken session is a 401 `session_invalid`, never served as anonymous. |
| `business-*` | `requireBusinessRequest` | A real Google sign-in, read fresh from the Auth server: a Google identity under the account's own email and no password identity. Otherwise 403 `google_only`. Which place the member may touch is checked per place after the door. A function whose body names one place opens through `requireBusinessPlace` (`_shared/business/place-door.ts`): this door, then the JSON body, then a valid `place_id`; `requirePlaceAccess` still comes after it, in the function. |
| `business-*` (ops only) | `requireBusinessSuperAdmin` | The same, and a super-admin; else 403. |
| `admin-*` | `requireAdminRequest` | A super-admin (`super_admins`): 401 with no identity, 403 otherwise. |
| `agent-*` | `requireAgentRequest` | An `x-agent-secret` header equal to the agents' tool secret in Vault. A missing or wrong secret is 401; a Vault read that fails is 503. |
| `cron-*`, `internal-*` | `requireInternalRequest` | A service-role bearer. |
| `internal-enricher-*` | `requireEnrichWriteRequest` | `Authorization: Bearer <ENRICH_WRITE_KEY>`, compared in constant time. |
| `service-*`, `public-*`, a `consumer-*` with its own proof | `openRequest` alone | Anyone; the handler checks its own proof (a scan token, a calendar token), or has nothing to protect (`public-capabilities-get`). |
| `webhook-*` | none | Each answers its vendor's protocol (signatures, plain text, hook envelopes) and opens by hand. |

## Two limits on every guest

After a guest is known, `requireConsumerRequest` and `consumerOrAnonymousRequest` check one more thing. Guests are never suspended: the old 403 `suspended` check (`refuseSuspended`) and its two admin functions, `admin-security-list` and `admin-consumer-reinstate`, are retired (MESITA-7275). The test guest (`consumers.is_test_guest`, the account store reviewers and end-to-end flows sign in with) is limited by one rule per `consumer-*` function in `_shared/core/test-guest.ts`: `open`, refused at the door (`buy`, `pay`, `credit`, `account`), reserving only at a test place (`reserve`), or writing nothing another person sees (`uncounted`). The context carries `testGuest: true` for the handler.

## The internal role check is safe only behind the gateway

`requireInternalRequest` decodes the bearer's role without verifying its signature. That is safe only because the gateway verifies it first, on a function deployed with `verify_jwt = true`. The functions that run this check are listed in the header of `_shared/core/internal.ts`, and `internal-callers.test.ts` holds that list to the code and to `config.toml`. The enricher's two write functions (`internal-enricher-place-write`, `internal-enricher-sources-sync`) run with `verify_jwt = false`, so their key, never the role check, is their lock. One function calls another only through the helpers in `internal.ts`.

An agent holds no operator session, so the two doors built for agents are internal and take the pg_cron vault key `scheduler_service_role_key` through one `net.http_post` from the Supabase MCP: `internal-agent-enrich-start` starts Enrich, `internal-agent-place-create` adds up to 4 places by Google ID. Each writes an operator event with no actor, and nothing schedules them.

## Mesita Go's server

Go's browser never calls a function: its own server does, so the edge sees Vercel's address. Go sends the visitor's in `x-go-visitor` and proves itself with `x-go-secret` (`_shared/core/go-server.ts`). `edgeAddress`, which every limit by address reads, believes the visitor only with that proof; without it the header is ignored, and a proven call that names no address counts for nobody, so a start is refused. `GO_SERVER_SECRETS` takes two values separated by a comma, so a new one goes in before the old one leaves. A wrong secret logs `[go] secret_refused`.

A reservation is asked with the person's own session and the secret together: `consumer-reservation-create` lets an app's request through as always, and puts one that names Go behind its door and its two limits (`_shared/reservations/go-door.ts`). `consumer-go-code-send` answers Go alone.

The caller words themselves are on [Names and callers](callers.md).
