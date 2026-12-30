# apps/mobile — the phone apps

> Read root [`CLAUDE.md`](../../CLAUDE.md) first. Package law only; the architecture is [`docs/mobile-app/README.md`](../../docs/mobile-app/README.md).

- **Three apps** (docs/mobile-app/two-apps.md): `consumer/` Mesita, `wallet/` Mesita Wallet (routes only), `business/` Mesita Business, `shared/` all. No guest app imports Business.
- **Layers:** `app → features → components · theme · lib · generated`. A route renders one screen. A feature imports only features above it in `FEATURES` (`lint/layers.mjs`), through their `index.ts`, which never exports screens. No `eslint-disable`; a rule changes with its fixture in `lint/fixture/`.
- **Tokens:** every value is the design system's (`shared/src/generated/design-system.ts`, from `deno task sync-design`); `shared/src/theme.ts` names them, and a color or font size is written nowhere else.
- **Generated:** each `src/generated/` comes from `deno task sync-shared` (`shared/`), `sync-brand` (`brand.ts`) and `sync-design` (`design-system.ts`). Never re-type a rule from there or their sources.
- **Edge Functions:** `consumer-*`; `business-*`, `admin-place-reviews-reload` only under `features/business` (docs/mobile-app/business-side.md). Never the database. Amounts are the server's.
- **Commands:** the `package.json` scripts; `pnpm check` is CI. Add a package with `pnpm exec expo install` in every app. An `eas` command carries `--non-interactive --json`; an SDK upgrade is its own issue.
- **Expo first:** read the SDK's docs before using an API.
- **Web** (docs/mobile-app/web.md): Mesita alone exports to app.mesita.ai (`pnpm export:web`); a browser's twin is `x.web.ts`; nothing web moves the phone's fingerprint.
- **Never:** another web target, Expo Go, `ios/` or `android/` in git, a secret in the bundle.
- **Looks:** the design system (docs/design/design-system.md); the guest web looks the same; the bottom bar and headers are drawn, never the system's (MESITA-5102).
- **Business twin** (Rules §2, MESITA-7577): a change under `business/src` lands on `apps/web-business` too, or its PR carries a `Business:` line. Catch-up: docs/mobile-app/business-app-later.md.
