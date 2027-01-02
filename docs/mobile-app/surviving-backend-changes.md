# Surviving a backend that changes daily

The web apps deploy with the backend; an installed phone app does not. Four layers keep an old app working, or stop it cleanly, cheapest first: same-day JavaScript updates, tolerant readers, a contract number the server can refuse (`MOBILE_MIN_CONTRACT`), and one rule for changing a `consumer-*` answer after store release 1.

## 1. Same-day JavaScript updates

Expo Update checks on launch and on resume. The runtime version is the native fingerprint, so an update reaches only binaries with the same native code. A downloaded update applies on the next cold start, or when the app returns after 30 minutes in the background with no task open (`AWAY_MS` in `shared/src/lib/updates.ts`), never in the middle of a task. The `update` screen applies one at once, since no task is open there. If an update crashed and the app fell back to its built-in code, that screen shows the store button and does not apply the same update again.

## 2. Tolerant readers

Added fields and new kinds never break a screen ([Data](data.md)). An answer a screen still cannot read is that screen's error state, not the app's: it checks for an update, and says the screen needs the newer version if there is one, or that something changed on Mesita's side, with Try again, if there is none.

## 3. The contract: the server can refuse an old app

- The app carries one integer, its contract number (`CONTRACT` in `shared/src/lib/build.ts`, 2 today), and sends it on every call as the `x-mesita-contract` header.
- `serveJson` in `supabase/supabase/functions/_shared/core/http.ts` wraps every function. Its check, `refuseOldApp`, runs only for function names starting `consumer-` and skips `OPTIONS`.
- It compares the header with the secret `MOBILE_MIN_CONTRACT`. When the app's number is lower it answers HTTP 426 with `{ ok: false, code: "update_app", error, min_contract, seen_contract }`.
- No header (the web) means no check. A header that is not a whole number counts as 0.
- Each guest app has its own minimum, because their builds reach guests on different days: a call with `x-mesita-app: wallet` is held to `MOBILE_MIN_CONTRACT_WALLET`, and any other to `MOBILE_MIN_CONTRACT`. A build from before that header is Mesita's.
- An unset or malformed `MOBILE_MIN_CONTRACT` means no check, so a bad secret can never lock every guest out; a malformed one also logs `min_contract_malformed`.
- When the header is present, `serveJson` logs `{ contract, request_id }`, so a backend log line says which client called. The request id is Supabase's own `sb-request-id`.
- The header is for compatibility only; it never grants or refuses access.
- `update_app` is the one answer that opens the app-wide `update` screen: apply a waiting update, and if there is none or the app is still refused, show the store button. Until store release 1 (`STORE_RELEASED` in `shared/src/lib/build.ts` is `false`) that button opens TestFlight on iOS and the Expo builds page on Android.
- Only a function that boots can answer 426. The test guest's refusal is 403 `test_guest`, which opens no app-wide screen.
- Raising the minimum is changing a secret; it needs no deploy. After a raise, two probes prove it: a call with the header set to 0 must answer 426, and a call with the number production runs must not. The second catches a typo that would lock everyone out.

Builds that sent contract 1 (11, 14 and 15, testers only) call function names that no longer exist, so they get errors, not the `update` screen: only a deployed function can answer 426. The way out is to install the current TestFlight build.

## 4. The backend rule

Before store release 1 there is no rule: only testers hold the app, and the backend changes freely. One courtesy to them: `consumer-instagram-claim` stays as a stub that saves nothing and answers 410 `instagram_removed` with a plain line, so a build that still asks for an Instagram at sign-up shows it and finishes with Skip (MESITA-8233). It goes when no such build is in use. After release 1:

- A `consumer-*` answer may always gain fields and kinds.
- **The fast order.** A change that removes or retypes a field the app requires is made in one session: change the backend, publish the app update that reads the new shape with a higher contract number, raise `MOBILE_MIN_CONTRACT`. A guest still on the old JavaScript meets the `update` screen for the seconds the update takes.
- **The slow order** (an update that reads both shapes ships first, then the minimum is raised, then the backend changes) applies to money functions and to any change that needs a new binary from the store.
- The fast order may raise the minimum only when it equals the published update's own `CONTRACT` and at least 90 percent of installs can receive that update (`MIN_REACH_SHARE` in `scripts/release-order.mjs`). A raised minimum must never send a guest to the store from a restaurant table.

## The release workflow

`release` (`apps/mobile/consumer/.eas/workflows/release.yml`, run by hand) runs `scripts/release.mjs`, which applies that decision (`planRelease` in `release-order.mjs`, tested):

- Without `MOBILE_STORE_RELEASE=1` it **holds**: it logs `Store release 1 has not shipped. MOBILE_MIN_CONTRACT stays unset.`, publishes nothing and exits 0.
- With it, it **refuses** unless it has a published update id and a readable install count above the 90 percent share. Nothing reads Expo's install count yet, so today it always refuses after store release 1 and the slow order applies.

Publishing the update and raising the secret are not automated yet; until they are, whoever runs a fast order does those steps by hand in the order above, then runs both probes. Rolling back is [Environments, builds, release](environments-builds-release.md).
