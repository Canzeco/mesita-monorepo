# How a function serves

Every `index.ts` starts with `serveJson("<name>", handler)` from `_shared/core/http.ts`, the only `Deno.serve(` in `functions/`.

A thrown error is logged as `[<name>] unhandled <message>` and returned as a JSON 500 `{ ok: false, error: "Internal error" }` with CORS headers, so the browser can read it instead of seeing a network failure. `Deno.serve`'s `onError` is the runtime backstop.

Not covered: `runInBackground` work, and an error after a streamed body has started.

`_shared/guards/serve-json-guard.test.ts` fails on any other `Deno.serve(` and on any function that does not serve through `serveJson`.
