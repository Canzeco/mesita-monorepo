# The builder's loop

How an agent builds, checks and tests the phone app without Xcode. There are three speeds: seconds (`pnpm check`, what CI runs), live (a remote iPhone simulator with Metro on this Mac and Fast Refresh) and minutes (the `screens` workflow on the last builds). Everything runs through `package.json` scripts. Builds and release are [Environments, builds, release](environments-builds-release.md).

## Three speeds

- **Seconds.** `pnpm check` runs lint, `tsc`, jest, `expo export` and `expo install --check`, the same commands as CI.
- **Live.** An Expo Simulators session (a remote iPhone simulator an agent can drive) holding the `development` or `simulator` build, with Metro on this Mac: an edit shows by Fast Refresh, and a screenshot is one command. Metro is a phone app's bundler and is allowed; the root rule bans local *web* dev servers.
- **Minutes.** `pnpm screens` runs the `screens` workflow: it reuses the last simulator build and APK with this branch's JavaScript and runs the Maestro screens flow without building. `pnpm step-end` closes a step ([Environments, builds, release](environments-builds-release.md)).

Expo Simulators and Expo Workflows' Maestro jobs need a paid Expo plan.

## Commands

The `package.json` scripts are the only commands: `check`, `lint`, `typecheck`, `test`, `export`, `install-check`, `icons`, `start` (Mesita's Metro, development variant), `start:business` (Mesita Business's), `sim`, `shot`, `pair`, `step-end`, `screens`. Packages are added with `pnpm exec expo install`, never by hand. The app runs on Node 22 like the web apps (`engines`, and pnpm's runtime in `devEngines`). `eas` runs through `pnpm dlx eas-cli` at a pinned version, as Expo advises, and every `eas` command carries `--non-interactive --json`.

## Pairs: phone beside web

Optional, never a gate: the phone's design is read from code, not screenshots. When a picture is wanted:

- `pnpm sim [--width 390|440]` starts an Expo Simulators phone holding the newest `simulator` build (it stops after 15 idle minutes).
- `pnpm pair <route> [--state main|loading|empty|error|long] [--out dir] [--web url]` writes the phone on the left and the web on the right (mesita.ai unless `--web` names another origin), with a sidecar JSON. Both sides are the test guest at the same pinned location and scale, compared inside the phone's safe areas. The test number and code are read from Expo's preview environment with `eas env:exec` and never printed. The routes a pair knows are the table at the top of `lint/pair.mjs`.
- `pnpm pair --judge <pair.png>` prints a judge's prompt (answer `PASS`, or rows of region, property, web value, phone value) to hand to a fresh agent.
- `pnpm shot` screenshots one route.

Errors are typed on stderr with the fixing command after them: `NO SIM SESSION`, `NO REUSABLE BUILD`, `WRONG WIDTH`, `SIGN-IN FAILED`, `WEB COOKIE MINT FAILED`, `WEB DID NOT ANSWER`, `NO BROWSER`, `ROUTE NOT FOUND`. Limits: Expo has no 430pt iPhone (the large one is 440) and no 360pt Android phone, so Android is not captured; the sidecar names the build, not the update running on it.

## Forced states

A link ending in `?pairState=` changes the backend's answers at the fetch layer (`shared/src/lib/pair-state.ts`): `loading` never answers, `error` answers 500, `empty` empties every list, `long` lengthens names and titles. `mesita://gate/<gate>` forces a gate. Both exist only in a bundle built with `EXPO_PUBLIC_PAIR_STATES=1` (the development and simulator profiles); preview and production never set it, and tests pin that.

## Upgrades

An SDK upgrade is its own issue: `expo install --fix`, `expo-doctor`, one `step-end` run. Dependabot ignores every package Expo pins and offers only the rest.

## End-to-end flows

Flows run against the one live backend, so they touch only Mesita's own data: the test guest and a test place Mesita owns. A flow never taps Reserve, Buy or Pay at a real place, and sign-in is screenshotted only before anything is typed. The test guest's limits are in [Environments, builds, release](environments-builds-release.md).

## Where things are written down

The package's `CLAUDE.md` holds law only (the layers, the commands, the nevers). Knowledge (this architecture, releasing, breaking changes, rolling back, the test account, adding a screen) lives in `docs/mobile-app/`.

## The repo wiring for this package

- The `mobile` job (`.github/workflows/mobile.yml`) and its name in `.github/required-checks.json`.
- `apps/mobile` in `.github/dependabot.yml`.
- `apps/mobile` in the package table of `scripts/sync-rules.ts`, which budgets its `CLAUDE.md`.
- `apps/mobile/shared/src/generated/**` and `apps/mobile/business/src/generated/**` in the paths of `shared.yml`, and `brand.ts` and the app icons in those of `brand.yml`.
- `mobile` in `ef-caller-acl.test.ts` and in the `APPS` list of `app-ef-calls-exist.test.ts`.
- The contract check in `supabase/supabase/functions/_shared/core/http.ts`.
