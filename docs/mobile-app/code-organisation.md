# How the code is organised

The phone code has five kinds of folder, each with one job, and one rule about who may import whom. Routes render screens; screens live in product folders called features; features use the design system and the plumbing. Three apps share all of it but their routes ([The phone apps](two-apps.md)). ESLint enforces the rule, so the tree keeps its shape as it grows.

## The folders

```txt
apps/mobile/               ONE pnpm workspace: one install, one lockfile, one hoisted node_modules
  package.json             the shared tooling; its scripts are the only commands (pnpm check is CI for every app)
  pnpm-workspace.yaml      the three app packages, the hoisted linker
  eslint.config.mjs        expo's rules plus the layer rule
  lint/                    layers.mjs (the rule and FEATURES), the wrong-on-purpose fixture, check-fixture, check-top-band, check-keys, check-exports, device, sim, shot
  scripts/                 typecheck.mjs, with-env.mjs, sync-icons.mjs, the release scripts
  test/                    jest setup and the tests that span the app
  CLAUDE.md                package law
  consumer/                MESITA, the guest's app
    package.json           its dependencies and its own scripts (start, export, install-check)
    app.config.ts          what is its own: ids, names, schemes, EAS project
    eas.json               build profiles, update channels, submit settings
    .eas/workflows/        the one Expo Workflow: release
    .maestro/              end-to-end flows
    assets/icon.png        its icon
    locales/               the system permission strings in Spanish
    src/app/               ROUTES ONLY. Each file reads its params and renders one screen
  wallet/                  MESITA WALLET, the guest's own places
    package.json · app.config.ts · eas.json · assets/icon.png · locales/   the same, its own
    src/app/               ROUTES ONLY, and nothing else: every screen is in shared/
  business/                MESITA BUSINESS, a place's app
    package.json · app.config.ts · eas.json · assets/icon.png   the same, its own
    src/app/               ROUTES ONLY
    src/features/business/ THE BUSINESS SIDE, imported only by business/src/app
    src/generated/business/ the Business console's words, copied by sync-shared
  shared/                  WHAT ALL IMPORT (no package of its own)
    app-config.js          the Expo config every app.config.ts calls: plugins, permissions, variants
    plugins/               config plugins of our own
    assets/                fonts, splash, the Android foreground, icons, pictures
    src/
      routes/              the routes Mesita and Mesita Wallet both have, each written once
      features/            THE PRODUCT. One folder per noun
      components/          THE DESIGN SYSTEM. Primitives that know nothing of Mesita's data
      lib/                 PLUMBING. supabase, edge, query, storage, realtime/, i18n/, toast, report
      generated/           shared/ (copied rules), brand.ts, design-system.ts. Written by generators, never by hand
      theme.ts             the tokens screens use
```

`@/` is `shared/src` in every app; in Mesita Business `@/features/business` and `@/generated/business` are its own folder. Below, `features/`, `components/`, `lib/` and `generated/` are `shared/src`'s, and `app` is any app's route tree. `shared/src/routes/` is a route layer too: the routes Mesita and Mesita Wallet both have, held to every route rule below ([The phone apps](two-apps.md)).

`app`, `components`, `lib` and `theme.ts` are the names Expo's template and guides use. The one addition is `features/`: folders by role (`components`, `screens`, `hooks`) would turn into hundreds of loose files at this size. File names are kebab-case.

## The layer rule

```txt
app  →  features  →  components · theme · lib · generated
```

- Imports only go down. A route imports a screen from `features/<name>/screens/` (or the feature's `index.ts`). A route file holds no logic and may not import `components`, `lib` or `generated`; layouts and Expo Router's `+` files may, for chrome and providers.
- A feature imports `components`, `theme`, `lib`, `generated`, and another feature only through that feature's `index.ts`, which exports hooks, types and rules, never screens.
- Features are ordered. A feature imports only features above it in `FEATURES` (`lint/layers.mjs`): `auth`, `identity`, `place`, `discovery`, `notifications`, `reservations`, `ask`, `offers`, `wallet`, `pay`, `tickets`, `social`, `settings`, `business`. So no cycle is possible. `offers` and `tickets` are names in the list with no folder yet. `business` is last, so no guest feature may import the Business side, and only Mesita Business's routes (`business/src/app`) import it ([Two apps](two-apps.md)). `shared/` imports no app's routes. Where the guest apps differ, a shared screen asks a switch of `lib/app-features.ts`, never which app it is in ([The phone apps](two-apps.md#mesita-wallet)).
- `components` imports only `theme` and the catalog's `lib/i18n/useT.ts`, for the words a part says itself (Back, Close, Try again); never a feature, `lib/supabase` or a query.
- `theme.ts` imports only `generated/design-system.ts` and `generated/brand.ts`.
- `lib` and `generated` import nothing from `app`, `features` or `components`. `lib` reaches upward only by being listened to: `lib/edge.ts` exposes `onRefusal(listener)`, and `auth` subscribes to move the gate.

ESLint enforces it with rules it ships: `import/no-restricted-paths` for the layers (generated from `FEATURES`), `no-restricted-imports` for "only through `index.ts`", `import/no-cycle`, `no-restricted-syntax` for a colour literal or raw font size outside `theme.ts` and `generated/`, and `no-restricted-properties` for a direct `Linking.openURL`, whose door is `openExternal` ([Screen states](screen-states.md)). Each message names the rule and the fix. A whole `business-*` function name in a string is refused outside `features/business`, and a `consumer-*` one inside it. Inline `eslint-disable` is off in every `src`. `pnpm lint` also lints `lint/fixture/`, deliberately wrong files that each name what must fire, so a rule that matches nothing or too much fails CI. These checks also run in `pnpm lint`: every route and layout exports `RouteError` as its `ErrorBoundary`, `lint/check-top-band.mjs` makes sure any route that hides the shared header pads the status bar itself, `scripts/sync-icons.mjs --check` fails when `icon-nodes.ts` is behind `shared/assets/icons/` or an icon there is named in no source, `lint/check-exports.mjs` refuses an export no other file imports (or only a test does, when its own file does not use it), a file nobody imports and a mock of a path that is gone, and `lint/check-keys.mjs` refuses a catalog key no source reads. Each finding ends with its repair. An export the check cannot see used stays through `KEEP`, the script's map from `path name` to a reason. An unread key is deleted from both languages, then `deno task sync-shared` runs; only a key that code builds from parts goes in the script's `FAMILIES` list instead, with the file that builds it.

## A feature

```txt
shared/src/features/reservations/
  api.ts          one function per Edge Function, with its zod schema and its request-id rule
  queries.ts      query keys and the useQuery / useMutation hooks
  slots.ts …      pure rules and types, one file per topic. No React, no I/O. Unit-tested
  screens/        what routes render
  components/     pieces only this feature uses
  index.ts        what other features may use: hooks, types, rules. Never screens
```

A file exists only when it has content; a small feature has `api.ts` and `screens/`, and an `index.ts` only once another feature or a route needs something of it (`ask` and `social` have none). Screens take props and never read router params, so they render in a test without a navigator. A view with no data hook is a component and lives in `components/` (`MoreSheet` in `place/components/more-sheet.tsx`); only a screen's own body, drawn from its state, stays in `screens/` (`HomeView` in `discovery/screens/home-view.tsx`).

## The twelve features

| Feature | Owns |
| --- | --- |
| `auth` | Sign-in, the session, my profile read, the gate and `member`, sign-out, the return target, incoming links, share codes; the `update` screen |
| `identity` | Onboarding and editing my profile |
| `discovery` | Home's catalog, families, Search, the active location and cities, Liked places |
| `place` | The place screen and its Menu, Contact, Offers, Upgrade and Report pages; Add a place |
| `reservations` | Reserve, a reservation, Reschedule, the reads behind Me › Reservations, calendar links |
| `ask` | Memo, the chat at `ask`, closed today (`MEMO_OPEN`) ([Chat agent](../chat-agent/README.md)) |
| `wallet` | The Wallet, one page for both guest apps (`my-wallet-screen.tsx`), Mesita Wallet's Add this card, Scan, a place's card (`place-card-screen.tsx`), Send Gift and the read behind its picker (the picker's screen is `pay`'s) |
| `pay` | Mesita's Pay tab and the Buy Credits list, Mesita Wallet's Buy and Pay tabs, the guest QR and the bill, the receipt, Buy, a gift link, Bid Credits |
| `social` | The feed, a person, a report |
| `notifications` | The list, push registration |
| `settings` | Me and its pages: settings, plan, tickets, cards, gifts, contact, integrations, feedback, delete |
| `business` | Mesita Business, in `business/src/features/business`: its routes `business/src/app` (`/business/*`, Sign in, `/kit`) |

Where a route's feature is not obvious:

| Route | Feature |
| --- | --- |
| `(tabs)/pay`, Mesita Wallet's `(tabs)/buy`, `pay/*` but the cards, `wallet/place/[id]/buy`, `tickets/bid`, `tickets/receipt` | `pay` |
| `(tabs)/(home)`, `(tabs)/search` | `discovery` |
| Mesita Wallet's `(tabs)/(wallet)` and `place/[id]/add`, `scan`, `wallet/place/[id]`, `wallet/place/[id]/send` | `wallet` |
| `wallet/send` | `pay`, reading `wallet` through its index |
| `me/saved` | `discovery` |
| `tickets` but bid and receipt | `settings`, reading `wallet` and `pay` through their index |
| `(tabs)/me/reservations` | `settings`, reading `reservations` through its index |
| `(tabs)/me` | `settings`' Me screen |
| `me/profile`, `onboarding` | `identity` |
| `me/notifications` | `notifications` |
| `sign-in/*`, `update` | `auth` |
| `business/src/app`: `business/*`, `sign-in`, `kit` | `business` |
