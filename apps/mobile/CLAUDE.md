# apps/mobile — Mesita and Mesita Business, two apps for iPhone and Android

> Read root [`CLAUDE.md`](../../CLAUDE.md) first. Package law only; the architecture is [`docs/mobile-app/README.md`](../../docs/mobile-app/README.md).

- **Two apps** (docs/mobile-app/two-apps.md): `consumer/` Mesita, `business/` Mesita Business, `shared/` both. Mesita never imports Business.
- **Layers:** `app → features → components · theme · lib · generated`. A route renders one screen. A feature imports only features above it in `FEATURES` (`lint/layers.mjs`), through their `index.ts`, which never exports screens. No `eslint-disable`; a rule changes with its fixture in `lint/fixture/`.
- **Tokens:** a color or a font size is written only in `shared/src/theme.ts` or `shared/src/design-tokens.ts`.
- **Generated:** each `src/generated/` comes from `deno task sync-shared` (`shared/`) and `sync-brand` (`brand.ts`). Never re-type a rule from there or their sources.
- **Edge Functions:** `consumer-*`; `business-*`, `admin-place-enrichment-get`, `admin-place-reviews-reload` only under `features/business` (docs/mobile-app/business-side.md). Never the database. Amounts are the server's.
- **Commands:** the `package.json` scripts; `pnpm check` is CI. Add a package with `pnpm exec expo install` in both apps. An `eas` command carries `--non-interactive --json`; an SDK upgrade is its own issue.
- **Expo first:** read the SDK's docs before using an API.
- **Never:** a web target, Expo Go, `ios/` or `android/` in git, a secret in the bundle.
- **Looks:** this app sets the guest look; the web copies it; the bottom bar and headers are drawn, never the system's (MESITA-5102).
- **Business twin** (Rules §2): Business is the web's function in this app's look. A relevant change under `features/business` lands on `apps/web-business` too, in the same PR or a linked one under the issue; one side only says why in the PR.
