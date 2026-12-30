# How a function serves

Every function's `index.ts` serves through one call, `serveJson("<name>", handler)` from `supabase/supabase/functions/_shared/core/http.ts`. It is the only `Deno.serve(` in `functions/`, and `_shared/guards/serve-json-guard.test.ts` fails on any other and on any function that does not use it. Before the handler runs, the wrapper does three things in order: it answers a keep-warm ping, it refuses an outdated phone app, and it catches whatever the handler throws.

## 1. The keep-warm ping

Supabase drops an idle isolate a few minutes after it boots, and the next call waits for a new one. So the Business console stays fast: pg_cron's `keep-console-warm` job posts to its first-load functions (`business-*`) every 30 seconds with the header `x-mesita-warm: 1`. Admin, which only staff open, is not kept warm: its first page after a few idle minutes takes about a second more. The list of functions lives in the cron job itself (`cron.job`), not here.

`servedHandler` answers that header before anything else, with an empty 204: no door, no auth, no data, nothing written. It also opens one cheap request to the project's own gateway so the handler's first database call finds a warm connection. This is the one place a caller reaches a door that is not its own, and it is allowed because the ping never reaches the handler.

## 2. The app's contract number

An installed phone app outlives the backend it was built for. The phone sends a whole number in `x-mesita-contract`; the secret `MOBILE_MIN_CONTRACT` is the lowest one still served. On a `consumer-*` function, an app below the minimum gets a 426 with `code: "update_app"` ("Update Mesita to continue."), which the app turns into its update screen. The web sends no number and is never checked; an unset or malformed minimum refuses nobody. The phone also names itself in `x-mesita-app`; Mesita Wallet (`wallet`) has its own minimum, `MOBILE_MIN_CONTRACT_WALLET`, and reads "Update Mesita Wallet to continue." This is about compatibility, never access. The phone's side is [Mobile app › Surviving backend changes](../mobile-app/surviving-backend-changes.md).

## 3. Errors as JSON

The handler runs inside `withJsonErrors`. A thrown error is logged as `[<name>] unhandled <message>` and answered as a JSON 500, `{ ok: false, error: "Internal error" }`, with CORS headers, so a browser can read it instead of reporting a network failure. `Deno.serve`'s `onError` is the runtime's backstop. Two things happen after the wrapper returns and are not covered: work handed to `runInBackground` (`_shared/core/background.ts`), and an error after a streamed body has started.

A handler that catches its own failure answers through `failWithRequestId(name, userError, err)`: one `request_id` goes into the log line and into the 500 the screen shows, so a guest's error and the log meet on one id.

## The reply shapes

Every answer is JSON with CORS headers (`json`). Success is `{ ok: true, ... }` (`jsonOk`); an error is `{ ok: false, error }` (`jsonError`), often with a machine `code` the client branches on (`sign_in`, `google_only`, `update_app`). A required body is read with `readJson`, which answers 400 `Invalid JSON` for a missing, malformed or literal `null` body; an optional one with `readJsonOr(req, fallback)`. A webhook reads its body under a byte cap with `readTextCapped`.
