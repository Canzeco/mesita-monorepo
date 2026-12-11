# 8. Surviving a backend that changes daily

The web deploys with the backend. An installed app does not. Four layers, cheapest first.

## 1. Same-day JavaScript updates

Expo Update, checked on launch and on resume. Runtime version by fingerprint, so an update reaches only binaries with the same native code. A downloaded update is applied on the next cold start, or when the app returns after 30 minutes in the background with no task open (`AWAY_MS` in `src/lib/updates.ts`), and never in the middle of a task. The `update` screen applies it at once: no task is open there. If an update crashed and the app fell back to its built-in code, that screen shows the store button and does not apply the same update again. Production updates go out to a share of guests first.

## 2. Tolerant readers

Added fields and new kinds never break a screen ([7. Data](mobile-app-data.md)). An answer a screen still cannot read is that screen's error state. It checks for an update: if there is one it says the screen needs the newer version; if there is none it says something changed on Mesita's side and offers Try again. It does not take over the app.

## 3. The server can refuse an old app

- The app carries one integer, its contract number (`CONTRACT` in `src/lib/build.ts`, 2 today), and sends it on every call as `x-mesita-contract`.
- `serveJson` in `supabase/supabase/functions/_shared/core/http.ts` wraps every function of every actor; the check (`refuseOldApp`) runs only when the function's name starts with `consumer-`, and skips `OPTIONS`.
- It compares the header with the secret `MOBILE_MIN_CONTRACT` and answers HTTP 426 with `{ ok: false, code: "update_app", error, min_contract, seen_contract }` when the app's number is lower.
- No header (the web) means no check. A header that is not a whole number counts as 0.
- An unset or malformed `MOBILE_MIN_CONTRACT` means no check, so a bad secret can never lock every guest out; a malformed one also logs an error with the code `min_contract_malformed`.
- When the header is present `serveJson` logs `{ contract, request_id }`. The request id is Supabase's own `sb-request-id`, on every answer (a gateway 401 too).
- The header is for compatibility and is never used to grant or refuse access.
- `update_app` is the one thing that opens the app-wide `update` screen: apply a waiting update, and if there is none or it is still refused, show the store button. Until store release 1 (`STORE_RELEASED` in `src/lib/build.ts`) that button opens TestFlight on iOS and the Expo builds page on Android for every variant.
- Only a function that boots answers 426; one that fails at boot still fails outright. A test-guest refusal is 403 with code `test_guest`, which is not `update_app` and opens no app-wide screen.
- Raising the minimum is changing a secret; it needs no deploy. After every raise, two probes prove the secret is right: a call with the header set to 0 must answer 426, and a call with the number production runs must not. The second catches a typo that would lock every guest out.

Builds that sent contract 1 called the retired `consumer-web-*` function names; `MOBILE_MIN_CONTRACT=2` sends them to the `update` screen, and the release workflow's hold before store release 1 does not unset it.

## 4. One backend rule

Before the first store release there is no rule: only testers hold the app, and the backend changes freely. After it:

- A `consumer-*` answer may always gain fields and kinds.
- **The fast order.** A change that removes or retypes a field the app requires is made in one session: change the backend, publish the app update that reads the new shape and carries a higher contract number, raise `MOBILE_MIN_CONTRACT`. A guest still on the old JavaScript meets the `update` screen for the seconds the update takes.
- **The slow order** (an app update that reads both shapes ships first, then the minimum is raised, then the backend changes) applies to money functions and to a change that needs a new binary from the store.
- The sequence is one Expo Workflow, `release`, not a memory exercise. It confirms the backend change is live by calling the changed function and reading the new shape, publishes the update to `production`, confirms the update is listed, takes the new minimum from that published update (never from typed input), raises it and runs both probes. For the minutes the publish takes, a guest on the old code sees that one screen's error state; that window is the price of the fast order.
- Before raising, the workflow reads from Expo's update statistics how many installs are on a build that can receive this update. If too few are (`MIN_REACH_SHARE` in `scripts/release-order.mjs`), or the number cannot be read, it refuses the fast order and the slow one applies: a raised minimum must never send a guest to the store from a restaurant table.
- Two runs never race: `deliver` and `release` each run one at a time and check they are publishing the newest commit.

From store release 1 the rule is to be checked mechanically: a read-only probe signs in as the test guest after every backend change on `main`, and nightly, calls each read function the app uses and parses the live answer with the app's own schemas. A failure opens an issue before a guest meets it.
