# Data

The app reads and writes only through Edge Functions, by one function in `src/lib/edge.ts`. Every answer is parsed by a tolerant zod schema, every failure becomes one error type that says whether a retry is safe, and server data is cached with TanStack Query. A mutation is never retried blindly: when its outcome is unknown, the app re-reads before it offers the action again. Money-specific rules are [Data: money](data-money.md).

## One way to call the backend

`src/lib/edge.ts` exports the only ways to call a function, one code path under four names:

```ts
callEdge(name, body, schema, { signal }?)      // `consumer-${string}`: the guest side
callBusiness(name, body, schema, opts?)        // `business-${string}`: the Business side
callAdmin(name, body, schema, opts?)           // the two admin doors the Business Admin page calls
callBusinessForm(name, formData, schema, opts?) // a business-* multipart upload
```

Each call posts with `expo/fetch` and the session's access token, pins the region (`forceFunctionRegion=us-west-2`), sends the contract number as `x-mesita-contract`, gives up after 15 seconds on a read and 30 on a mutation, unwraps the `{ ok, error, code }` envelope and parses the answer with the feature's schema. The Business three skip the anonymous gate below, since Business needs an account.

An answer that is not the envelope (a gateway's 401, 429, 502 or 504, or plain text) is classified too: a gateway 401 takes the session path, and a 5xx or timeout on a mutation means "reconcile first", because the server may have done the work.

```ts
EdgeError {
  fn         // the function called
  kind       // "refusal" | "network" | "unreadable" | "server"
  retry      // "safe" | "after-fix" | "reconcile-first" | "never"
  code       // the server's code, or "network", "timeout", "unreadable_answer", "http_<status>"
  status     // the HTTP status, or null
  message    // the server's sentence for the guest
  body       // a refusal's extra fields (too_many with max, setup_failed with ref)
  requestId  // the server's id for this call
}
```

`retry` tells the screen what is safe: a read that failed on the network is `safe`, a refusal is `after-fix`, a mutation whose answer was lost is `reconcile-first`, and `update_app` and `suspended` are `never`. A 426 and a 401 are answered before any work, so nothing happened on the server. `requestId` is Supabase's own request id; it is shown small on the error state and sent with the crash report, so one string ties a guest's screen to a log line. An answer that does not parse reports which keys failed, never their values.

## Tolerant readers

Schemas ignore unknown keys. A value from a list the server may extend (a status, a kind) parses to an `unknown` case the screen handles. Only fields a screen cannot work without are required. So a backend that adds a field or a kind never breaks an installed app.

Types have two sources: the zod schema in a feature's `api.ts` for an answer the app reads directly, or a generated shared type where a shared mapper reads the answer (the place: the schema checks the envelope and id, and the shared `place-to-detail` mapper makes `PlaceDetail`). The mapper runs inside a guard, so a throw is an `unreadable` error, not a crash.

Each `api.ts` writes the function's name as a string literal, because the repo's `ef-caller-acl.test.ts` finds callers by searching for literals. It lists `mobile` as the one app allowed to call `consumer-*` functions, and `app-ef-calls-exist.test.ts` checks each name the phone calls against the function folders ([Functions](../functions/README.md)).

## Server data

TanStack Query is set up once in `src/lib/query.ts`, as its React Native guide says: focus follows `AppState`, online follows `expo-network`. A feature keeps its keys and hooks in its `queries.ts`. The rules:

- A failed first read shows the error state with Try again. A failed re-read keeps what is on screen.
- A mutation invalidates by key; it never patches another feature's cache by hand.
- **A mutation is never retried automatically.** If its answer is lost or unreadable, the outcome is unknown: the screen says so, re-reads the object it acted on (the wallet, the bill, the reservation) up to three times over ten seconds, and only then offers the action again.
- **A repeatable mutation carries a request id.** Buying, paying a bill, starting a payment, sending credit and creating a reservation all honour one. The feature mints it once per attempt, saves it on the device until the outcome is known (an app killed mid-payment comes back with the same id), and re-sends it on a retry. Functions differ (one wants the same body replayed, another a new id after a cancel), so each `api.ts` states its function's rule beside the call.
- A mutation is never paused or persisted (`networkMode: "always"`): it is sent now or fails now, never fired later by a reconnect.
- A money button is disabled while its mutation is pending, and for no other reason. The phone's own "offline" flag is often wrong, so it never disables a button; the tap tries, with the timeout above. A read paused for being offline shows the offline state, not a skeleton forever.
- **A 401 gets one session refresh and one retry** before the guest is signed out. Parallel 401s share one refresh. Only an explicit refusal from Auth, or a coded 401 after a successful refresh, signs a guest out; a network failure or a 5xx on refresh never does. Auto-refresh runs only while the app is in front.
- On sign-out, in-flight reads are cancelled before the cache is cleared, so a late answer cannot fill the next guest's cache.
- A list never calls a function per row.
- **Waiting on the other side** (the waiter confirms, the place answers a reservation) is a `refetchInterval` while the state is pending, plus a push, plus Realtime. `src/lib/realtime/` is the phone's Realtime client; the root layout mounts `useReservationsLive` and `useWalletLive`, and the QR screen follows its bill with `useLiveBill`. An event triggers a re-read; the poll stays the floor ([Realtime](../realtime/README.md)).

## The anonymous gate

Member-only reads are `enabled` only for a member. `callEdge` also checks the shared anonymous call table (`anonymous-gate.ts`, copied from `packages/place-profile` into `src/generated/shared/`) before any call without a session: **open** calls go; **quiet** ones answer their empty shape unsent; **actions** open the "Sign in to …" card and refuse with `sign_in` unsent. So an anonymous visitor sends nothing that needs a session: no tracking, no paid Google call. An account mid-onboarding is treated as anonymous by this table, while holding its token.

## Offline and persisted reads

A short allowlist of reads (the wallet, my profile, my reservations) is persisted, marked `meta.persist` and written by `src/lib/query.ts`, so a guest with no signal still sees their credits after a restart, labelled as last known. Persisted reads are at most 24 hours old, stored per guest in the sealed store ([Stack](stack.md)), dropped whenever the app's update or contract number changes (so old-shaped data never loads into new screens), and cleared on sign-out, account deletion, suspension and an expired session. Money actions always need the network, and the guest QR cannot be shown offline: the server mints it with an expiry.

## Device state

React state and context hold what lives in memory (the session, the active location, a draft). `expo-sqlite/kv-store` holds the little that must survive a restart in the clear (the chosen location, "seen" marks, the last side). Personal values and pending request ids go through the sealed store. There is no state library.
