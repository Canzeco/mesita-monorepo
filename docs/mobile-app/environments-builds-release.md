# Environments, builds, release

There is one backend (no staging) and three variants of the app: a development client, a preview build for testers, and the production build for the stores. Builds run in Expo's cloud, never on a local Xcode. Until store release 1, testers install from TestFlight (iPhone) or an APK (Android), and JavaScript fixes reach them as Expo Updates on the `preview` channel. This page covers the variants, configuration, CI, the Expo Workflows, crash reports, rolling back and cutting a store release. Day-to-day building is [The builder's loop](dev-loop.md).

## Variants and profiles

Each app's `app.config.ts` (`consumer/`, `wallet/`, `business/`) defines three variants by `APP_VARIANT`, and hands the rest to the shared Expo config, `shared/app-config.js`. Mesita's:

| Variant | Name | Bundle id | Scheme |
| --- | --- | --- | --- |
| `development` | Mesita Dev | `com.mesita.consumer.dev` | `mesita-dev` |
| `preview` | Mesita | `com.mesita.consumer` | `mesita` |
| `production` | Mesita | `com.mesita.consumer` | `mesita` |

The development client has its own id and a "Dev" name so it installs beside the real app; preview and production are named exactly Mesita and Mesita Business (Pato, 2026-12-14, MESITA-6837). The EAS project is `canzeco`'s. Each app's `eas.json` has the same four build profiles:

- `development`: the dev client, for the iOS simulator and as an Android APK, channel `development`. Never for a physical iPhone, which would need device registration at a prompt.
- `simulator`: the preview variant built for the iOS simulator (and an APK), channel `preview`, so Maestro opens the app and not the dev launcher.
- `preview`: store-signed for TestFlight on iPhone, an installable APK on Android, channel `preview`.
- `production`: the stores, channel `production`, an Android app bundle.

`development` and `simulator` set `EXPO_PUBLIC_PAIR_STATES=1`; `preview` and `production` never do.

Mesita Wallet (`wallet/`) and Mesita Business (`business/`) are packages of their own ([The phone apps](two-apps.md)): each `app.config.ts` gives its own name, ids, schemes and EAS project, and each `eas.json` has the same four profiles. An EAS command for an app runs in its folder. The Expo Workflows (`consumer/.eas/workflows`) build and update Mesita only; the other two are built by an EAS command in their folder.

## Configuration

Only public config is in the bundle; no secret ever is. `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` live in each profile's `env` block in the app's `eas.json`, which local runs, CI, builds and updates all read; when a profile and the shell disagree, `scripts/with-env.mjs` lets the profile win. The Google Maps key (`EXPO_PUBLIC_GMP_KEY`, restricted to the app's ids), the Sentry DSN (`EXPO_PUBLIC_SENTRY_DSN`) and Apple Pay's merchant id (`EXPO_PUBLIC_APPLE_MERCHANT_ID`) live in each profile's EAS environment. Stripe's publishable key arrives with each money answer.

`shared/src/lib/env.ts` checks the Supabase values at startup and fails naming the missing one, so an update can never ship without its backend address. `shared/app-config.js` stops an EAS build of preview, simulator or production that has no Maps key, and a production build with no Sentry DSN; local runs, exports, updates and development builds never stop there.

No agent command may stop at a prompt: Pato stores the App Store Connect API key in Expo once, every `eas` command carries `--non-interactive --json`, and a preflight step at the start of a workflow fails naming the missing credential (`scripts/preflight.mjs`).

## CI

The required check `mobile · lint · typecheck · test · export` (`.github/workflows/mobile.yml`) runs when a PR touches `apps/mobile/**`: ESLint and the app's lint checks, `tsc`, jest, `expo export` for iOS and Android, for every app (it bundles the JavaScript, which catches what `tsc` cannot) and `expo install --check`. `expo-doctor` runs too but never blocks, because it calls the network.

## The Expo Workflows

Four workflows live in `apps/mobile/consumer/.eas/workflows/`. All run by hand (`workflow_dispatch`); builds are made only when Pato asks, so no Expo credits are spent on every merge.

- **`deliver`** compares the native fingerprint with the last builds. Unchanged, it publishes an update to the `preview` channel; changed, it builds the iOS `simulator` and Android `preview` builds.
- **`step-end`** is run by the building agent at the end of a step, through `pnpm step-end`, on a committed branch. It reuses the last `simulator` builds when the fingerprint is unchanged (repacking them with this JavaScript) and builds them otherwise, then runs the Maestro flows `smoke.yaml` (sign in with the test number, see the tabs, sign out) and `screens.yaml` (the sign-in, update and onboarding screens, screenshotted) on an iPhone simulator and an Android emulator, each retried once. `--testflight` also builds the store-signed iPhone app. Its preflight checks the test number still signs in and that the test account is refused by `consumer-gift-send` with 403 `test_guest`. The result is posted on the commit as a status; red means the PR is not merged.
- **`screens`** (`pnpm screens`) runs the screens flow on the last builds with this branch's JavaScript, in minutes, without building.
- **`release`** applies the release decision of [Surviving a backend that changes daily](surviving-backend-changes.md). Before store release 1 it holds and publishes nothing; run it with `MOBILE_STORE_RELEASE` unset.

`deliver` and `release` share one queue, so two publishes never race.

## Seeing it break

Sentry starts only when the build has a DSN (`shared/src/lib/report.ts`). It sends no default personal data, no screenshots, no breadcrumbs and no failed-request capture, and every event is scrubbed to an allowlist before it leaves. A failed call is reported with its function name, kind, code, status and request id, and the route's pattern (`/pay/gift/[token]`), never its path. So a phone number, a name, a session token, a pay code, a gift or join token and a Stripe client secret cannot appear. Each event is tagged with the contract, the update id and the variant. Source-map auto-upload is switched off in every profile (`SENTRY_DISABLE_AUTO_UPLOAD`), and no workflow uploads them yet, so a crash's stack is not yet symbolicated. Settings shows the contract number at its foot ("Mesita · 2"), and `serveJson` logs the contract it saw, so a backend log line says which client called.

## Rolling back

A bad update is taken back by publishing the one before it again; no server change is needed. It is a publish, so only when Pato asks. From `apps/mobile`:

1. **Find it.** `pnpm dlx eas-cli@27.11.0 update:list --branch preview --limit 10 --non-interactive --json`. Each entry has its commit message, `platforms` and `group`. iPhone and Android are separate groups with different runtime versions; take the last good one of each, with the runtime version of the bad one.
2. **Put it back**, once per group: `pnpm dlx eas-cli@27.11.0 update:republish --group <group> --message "Back to <commit>" --non-interactive --json`.
3. **Check it.** The list shows the new entry first. On a phone, close the app fully and open it twice (the first open downloads it): the change is gone.

It takes back everything merged since that update, not only the bad change; what must stay is sent again from a branch cut at the last good commit. A rollback does not touch `MOBILE_MIN_CONTRACT`: unset means old apps are still served. Lowering it lets older JavaScript back in, which is only safe if the backend change it could not read is reverted too. A bad binary is fixed forward. Rolling JavaScript back past the sealed-storage change signs guests out ([Stack](stack.md)).

## The test account

Store reviewers and the flows sign in as one test guest, whose phone code lives only in secret stores and the stores' review notes, never in the repo, a comment or a screenshot. The backend limits it (`consumers.is_test_guest`, one rule per `consumer-*` function in `_shared/core/test-guest.ts`): it cannot buy, pay, send or receive credit, show the guest QR, save a card or delete the account; it can reserve only at a test place (`places.is_test_place`); and it is left out of Social and view counts. Flows never tap Reserve, Buy or Pay at a real place. The code is changed after each store review.

## Cutting a store release

`submit.production` in each app's `eas.json` names both stores: iOS by `ascAppId`, Android on the `internal` track as a `draft`, so a submitted Android build waits until Pato promotes it in the Play Console. `eas submit` reads the App Store Connect API key and the Google service account key from EAS credentials, where Pato uploads them; neither is ever committed. The order:

1. **Listings ready (Pato).** The developer accounts, the App Store Connect record and the Play Console app exist, and the texts of [The store listings](store-listing.md) are pasted with current screenshots.
2. **Production builds (on Pato's ask).** `eas build -p ios --profile production --non-interactive --json`, then the same with `-p android`. The Maps key and Sentry DSN must be in the EAS `production` environment first.
3. **Submit.** `eas submit -p ios --profile production --latest --non-interactive --json`, then `-p android`. Google Play's first upload may have to be done by hand; if `eas submit` refuses for that reason, Pato uploads that one `.aab`.
4. **Review (Pato).** Apple answers in App Store Connect; Pato promotes the Android draft to production. Both stores must accept before step 5.
5. **Flip the release flags, in one PR.** `STORE_RELEASED` becomes `true` in `apps/mobile/shared/src/lib/build.ts`, and Pato sets `MOBILE_STORE_RELEASE=1` in the EAS `preview` environment that `release` reads. From then on the backend rule applies.
