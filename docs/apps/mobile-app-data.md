# 7. Data

## One way to call the backend

`src/lib/edge.ts` exports the app's only ways to call a function, one path under four names:

```ts
callEdge(name, body, schema, { signal }?): Promise<z.infer<typeof schema>>   // name: `consumer-${string}`
callBusiness(name, body, schema, opts?)      // `business-${string}`: the Business side (MESITA-6338)
callAdmin(name, body, schema, opts?)         // the two admin doors the Business side's Admin page calls (MESITA-6393)
callBusinessForm(name, formData, schema, opts?) // a `business-*` multipart upload, always a mutation
```

It posts to the function with `expo/fetch` and the session's access token, pins the region (`forceFunctionRegion=us-west-2`, as the web does), sends the app's contract number in the `x-mesita-contract` header (section 8), gives up after 15 seconds on a read and 30 on a mutation, unwraps the `{ ok, error, code }` envelope, parses the answer with the feature's zod schema, and throws one error type. Nothing outside these four calls a function; the Business three skip the anonymous gate, since Business is members only. An answer that is not the envelope at all (a gateway's 401, 429, 502 or 504, or plain text) is classified too: a gateway 401 takes the session path, and a 5xx or a timeout on a mutation is `reconcile-first`, because the server may still have done the work.

```ts
EdgeError {
  fn         // the function called
  kind       // "refusal" | "network" | "unreadable" | "server"
  retry      // "safe" | "after-fix" | "reconcile-first" | "never"
  code       // the server's code, or one of the app's own: "network", "timeout", "unreadable_answer", "http_<status>"
  status     // the HTTP status, or null
  message    // the server's sentence for the guest
  body       // a refusal's extra fields (too_many with max, setup_failed with ref)
  requestId  // the server's id for this call, when it sent one
}
```

`retry` tells the caller what is safe: a read that failed on the network is `safe`; a refusal is `after-fix`; a mutation whose answer was lost is `reconcile-first`; `update_app` and `suspended` are `never`. A 426 and a 401 are answered before any work is done, so nothing happened on the server. `requestId` is shown small on `ErrorState` and sent with the crash report, so one string ties a guest's screen to a backend log line. It is Supabase's own request id header when the platform sends one; only if it does not does `serveJson` add one. An answer that does not parse reports which keys failed and never their values.

Schemas are tolerant readers. Unknown keys are ignored. A value from a list the server may extend (a status, a kind) parses to an `unknown` case that the screen handles. Only the fields a screen cannot work without are required. So a backend that adds a field or a kind never breaks an installed app.

Types have two sources and never a third: the zod schema in `api.ts` for an answer the app reads directly, or a generated shared type when a shared mapper consumes the answer (the place: the schema checks the envelope and the id, and the shared `place-to-detail` mapper, which already tolerates missing fields on the web, produces `PlaceDetail`). The mapper is called inside a guard, so a throw becomes an `unreadable` error and not a crash, and place-profile gains a test that drops and nulls each key it reads.

Each feature's `api.ts` writes the Edge Function's name as a string literal, because `ef-caller-acl.test.ts` finds callers by searching for the literal. That test lists `mobile` as the one app allowed to call `consumer-*` functions, so the phone naming another caller's function fails CI, and `app-ef-calls-exist.test.ts` lists `mobile` in its `APPS`, so the phone's calls are checked against the function folders by the same name pattern as the web apps'. No Edge Function is renamed or copied.

## Server data

TanStack Query, set up once in `src/lib/query.ts` the way its React Native guide says: focus follows `AppState`, online follows `expo-network`. Requests use `expo/fetch`. Each feature's `queries.ts` owns a key factory and its hooks. Rules that hold everywhere:

- A failed first read shows the error state with Try again. A failed re-read keeps what is on screen (the web's MESITA-4903 rule, which is TanStack's default behavior).
- A mutation invalidates by key factory; it never patches another feature's cache by hand.
- A mutation is never retried automatically. If its answer is lost or does not parse, the outcome is unknown: the screen says so, re-reads the object it acted on (the wallet, the bill, the reservation) up to three times over ten seconds, and only then offers the action again. A charge is never sent twice because an answer was unreadable.
- A mutation the backend can recognise as a repeat carries its request id: buying, paying a bill, starting a payment, sending credit and creating a reservation all honour one today. The feature's `queries.ts` mints it once per attempt the guest started, saves it on the device until the outcome is known (an app killed mid-payment must come back with the same id, not a new one), and re-sends it if the guest tries again. The functions differ (one wants the same body replayed to settle, another wants a new id after a cancel), so each `api.ts` states its function's rule beside the call.
- **Pay Bill's money on the phone and the web (MESITA-5993).** A Prepay in the bill box that gets no answer, a 5xx, an unreadable answer or `in_progress` is sent again under the same request id, up to 3 times (`buyUntilAnswered` in `apps/mobile/src/features/pay/bill-offer.ts`). It never reads "card declined". Only a refusal that closes the purchase starts a new request id. On the phone, when the card says "succeeded" the box reads the purchase first and ends only on paid, failed or expired; `endPrepay` ends a Prepay once, so the poll and that read cannot both end it. The box stays on screen while a Prepay is processing. A paid bill replaces the QR screen with its receipt (`/me/visit?id=&lt;attemptId&gt;`, footer "See receipt") and refreshes the wallet and tickets. The QR re-mints a minute before the code expires by the server's clock, never sooner than 15 s after the last mint; the timer reads the clock skew without re-arming on it. Pending Tickets re-reads every 10 s while the Pay tab is in front and counts down from the ticket's `deadlineAt`. A failed saved-card read on Buy shows an error and Try again, not "add a card"; a gift claim keeps Take the credit under any failure but the four final refusals.
- **One wallet read on the phone (MESITA-5989).** `consumer-wallet-get` is read under one key, `["wallet"]`, with one schema (`walletQuery` and `readWallet` in `apps/mobile/src/features/wallet/api.ts`). The Loyalty Card, Send Gift, the picker, Pay's credit rows, Tickets › Vouchers and Gifts, the credit and gift tickets, Refunds and Delete account each derive their view from it through `select`; a change to money invalidates that one key. Each ledger line carries its `id`, and a credit ticket is found by it (an older kind-and-millisecond link still opens). Delete account shows every place's available plus pending credit, one total per currency. Tickets › Visits pages through every visit with Load more (`useInfiniteQuery`, asking for visits before the oldest one held while the server reports more).
- **One default card on the phone (MESITA-5989).** The server stores only "pay by card"; which saved card is the default is this phone's last pick (`pay/last-card.ts`, the web's lastCard), else the card in use, else the first unexpired (`@/lib/card`'s `cardExpired`). Payment methods lights that one card, and Buy (`payCard`) and the Prepay offer on an open bill (`firstSavedCard`) charge it. A pick is remembered only once the server takes the method, and it re-reads the Buy and Prepay cards.
- A mutation is never paused and never persisted: `networkMode` is `always`, so it is sent now or fails now and is never fired later by a reconnect, and the persister saves no mutation.
- A 401 gets one session refresh and one retry before the guest is signed out. Refreshes are single-flight: parallel 401s share one refresh. Only an explicit refusal from Auth, or a coded 401 after a successful refresh, signs a guest out; a network failure or a 5xx on refresh never does. Auto-refresh starts and stops with the app's foreground state.
- Waiting on the other side (the waiter confirms, the place answers a reservation) is `refetchInterval` while the state is pending, plus a push notification, plus Realtime: `src/lib/realtime/` (`provider.tsx`, `bill-channel.ts`, `live-channel.ts`) is the phone's client; the root layout mounts `useReservationsLive` and `useWalletLive` (MESITA-5814), and the QR screen follows its bill with `useLiveBill` (`features/pay/screens/code-screen.tsx`). A Realtime event triggers a re-read; the poll stays the floor (Realtime below).
- Member-only reads are `enabled` only for a member, and since MESITA-5511 `callEdge` also asks the web's anonymous call table (`packages/place-profile/src/lib/anonymous-gate.ts`, copied by `sync-shared`) before every call without a session: **open** calls go, **quiet** ones answer their empty shape unsent (or the server's own `sign_in` refusal, unsent), **actions** open the "Sign in to …" card and refuse `sign_in` unsent. So an anonymous visitor sends nothing that needs a session, no tracking and no paid Google call. Since MESITA-5522 an account mid-onboarding is anonymous too, as on the web: `useGate().member` means an account past onboarding (`signedIn` is the session alone), the `onboarding` gate no longer hides the app (the everyone group stays open and an app reopened mid-onboarding lands on Home), its calls go through the same table holding its token (`held`), and every "Sign in" (the card, the member walls, Pay, Location, the Sign tab) goes to `/onboarding` for it (`useSignInHref`). Right after a sign-in that still owes the profile, the root layout opens onboarding at once, as the web's Sign does; it has Back.
- A money button is disabled while its mutation is pending, and for no other reason. The phone's own report of "no connection" is often wrong, so it never disables a button: the tap tries, with the timeout above. A read the library has paused for being offline shows the offline state, not a skeleton forever.
- On sign-out, in-flight reads are cancelled before the cache is cleared, so a late answer cannot fill the next guest's cache.
- A list never calls a function per row.
- A short allowlist of reads (the wallet, my profile, my reservations) is persisted with TanStack's persister on `expo-sqlite/kv-store`, so a guest with no signal still sees their credits after a restart, labelled as last known. Persisted reads are at most 24 hours old (and kept in memory as long), are stored per guest in the encrypted store, are dropped whenever the app's update or its contract number changes (so old-shaped data never loads into new screens), and are cleared on sign-out, account deletion, suspension and an expired session. Money actions always need the network, and the guest QR cannot be shown offline: the server mints it with an expiry.

## Device state

React state and context for what lives in memory (the session, the active location, a draft being typed). `expo-sqlite/kv-store` for the little that must survive a restart (the chosen location, "seen" marks, a pending request id). No state library.

The web keeps a table of what a visitor without an account may call (no paid Google lookups, no social events). The app does not re-type it: the table moves into the shared rules in the step that first needs it, and both clients read the one copy.

Money on the phone (cents, the server's number, express pay, the generated rules): [7.1 Data: money](mobile-app-data-money.md).

Realtime, for every app: [Realtime](realtime.md) and [Realtime: the events and topics](realtime-topics.md).

History: the web guest app's kept QR and Prepay lock (MESITA-6057) and its Realtime client (MESITA-5731) went with that app (MESITA-6289).
