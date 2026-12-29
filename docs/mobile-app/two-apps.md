# The phone apps: Mesita, Mesita Mini and Mesita Business

`apps/mobile` is three store apps. **Mesita** and **Mesita Mini** are the guest's; **Mesita Business** is a place's. Mini is to be retired (MESITA-8124), since Mesita's bar is Wallet · Buy · Pay · Me too, with Discovery inside Me ([Mobile Discovery](mobile-discovery.md)). Mini is Mesita with only the guest's own places, made as the go-to-market (Pato, 2026-12-26, MESITA-8031): [Mesita Mini](../future/mesita-mini.md) says why, [below](#mesita-mini) says how it is built. Mesita and Mesita Business are two apps since 2026-12-13 (Pato, MESITA-6832: "we are going to have two apps"). **Mesita Business is in the MVP** (Pato, 2026-12-21, MESITA-7577: "return business app"): Mesita Business is the website's twin, [catching up with it](business-app-later.md) before it opens to places. All three share one account, one backend and every line of shared code. Mini draws Mesita's own screens; Mesita Business shares no screen with either. What Mesita Business shows, page by page, is [The Business side](business-side.md).

## Four folders, one install

`apps/mobile` is a pnpm workspace (Pato, 2026-12-15, MESITA-6935: "make the app split"), one lockfile and one hoisted `node_modules`, so every app runs the same React Native and the same native modules:

- `consumer/` is Mesita: its `package.json`, `app.config.ts`, `eas.json`, Expo Workflows (`.eas/`), Maestro flows, icon, permission strings (`locales/`) and route tree (`src/app`).
- `business/` is Mesita Business: its `package.json`, `app.config.ts`, `eas.json`, icon, route tree (`src/app`), the Business feature (`src/features/business`) and the Business console's words (`src/generated/business`).
- `mini/` is Mesita Mini: its `package.json`, `app.config.ts`, `eas.json`, icon, permission strings and route tree (`src/app`). It has no feature of its own: every screen it draws is in `shared/`.
- `shared/` is what all import, not a package of its own: `src/` (every other feature, components, lib, theme, generated), `assets/` (fonts, splash, icons, pictures), `plugins/`, and `app-config.js`, the Expo config each `app.config.ts` calls with what is their own.
- The workspace root holds the tooling all share: lint, the scripts, jest's tests across the app (`test/`), and the commands (`pnpm check` runs every app).

`@/` is `shared/src` in every app; in Mesita Business, `@/features/business` and `@/generated/business` are its own folder (each app's `tsconfig.json`). `APP_VARIANT` picks development, preview or production inside each app.

| | Mesita | Mesita Business | Mesita Mini |
| --- | --- | --- | --- |
| Name | Mesita (Mesita Dev for the development client) | Mesita Business (Mesita Business Dev) | Mesita Mini (Mesita Mini Dev) |
| Bundle id, package | `com.mesita.consumer` (`.dev`) | `com.mesita.business` (`.dev`) | `com.mesita.mini` (`.dev`) |
| Scheme | `mesita`, `mesita-dev` | `mesita-business`, `mesita-business-dev` | `mesita-mini`, `mesita-mini-dev` |
| Folder | `consumer/` | `business/` | `mini/` |
| Route tree | `consumer/src/app` | `business/src/app` | `mini/src/app` |
| EAS project | `mesita-mobile-consumer` | `mesita-business` | `mesita-mini` |
| EAS profiles | `development` · `simulator` · `preview` · `production` (`consumer/eas.json`) | the same four (`business/eas.json`) | the same four (`mini/eas.json`) |
| Icon | the white table mark on pink `#fb2b7b` | the white table mark on the console's wine `#940543` ([how they are drawn](../brand/system.md#the-app-icons)) | the white table mark on ink `#190607` |
| Sign in | Apple, Google, phone | Google or an email code | as Mesita |
| Its https links | `mesita.ai` (Android only for now) | none | `rewards.mesita.ai` |

Each app's expo-router root is its own route tree, so a bundle carries only its own screens and the features they import. `features/business` lives in `business/`, so no guest bundle can reach it; lint refuses an import of it from a guest app's routes, and an import of any app's routes from `shared/`. Mesita Business keeps the English permission strings and drops Sign in with Apple and app links.

## Mesita Mini

Mini is built from Mesita's screens and Mesita Business's pieces; a route in `mini/src/app` renders a shared screen and nothing under `mini/` draws one. Its pages, bar, header, links and words are in [Mesita Mini](mesita-mini.md).

## Mesita Business

- **Signed out** it is one screen, Sign in (`features/business/screens/sign-in-screen.tsx`): the wine band, then Sign in with Google (`signInAsBusiness`), "or", the email that gets an 8-digit code and then the code (`sendBusinessEmailCode`, `verifyBusinessEmailCode`; the web's words, MESITA-7582), and a quiet line that opens Mesita for a guest who opened the wrong app.
- **Signed in** it is the Business frame at `/business`, the web console's twin ([The Business side](business-side.md)). An account signed in some other way (Apple, phone) meets the Google door there.
- Its own root screens, each in one group of `BUSINESS_ROUTE_GROUPS` (`features/auth/routes.ts`, [who may open what](route-access.md)): `index` (a redirect), `sign-in`, `business/`, `delete-account` (the guest app's Delete account screen: one account, closed in either app), `update`, and `kit` in development and simulator builds.
- **Account** has Open Mesita (the guest app, else mesita.ai) and Delete account, which both stores ask of an app you can sign up in.
- **Links:** `mesita-business://business/...` and a business.mesita.ai page by its web name open that page (`readBusinessLink` in `features/auth/links.ts`); a mesita.ai page opens in the browser.
- **Push:** it registers this install for any signed-in account, a finished guest profile or not, so a team's bid push reaches a place's owner. Each app registers as itself (`app`, MESITA-6834): team pushes reach Mesita Business, guest notices reach Mesita, so a person with both apps gets each push once ([Notifications and push](../notifications/notifications-and-push.md)). A tapped bid push opens Bids on that bid, here; a guest's push tapped here opens Mesita, else mesita.ai (`tapOpens` in `features/notifications/push.ts`).

## Between the two

`shared/src/lib/other-app.ts`: from Mesita a Business link opens the page on business.mesita.ai in the in-app browser, installed or not, until Mesita Business [opens to places](business-app-later.md#what-opening-it-takes). From Mesita Business a guest's page opens in Mesita by its scheme (`extra.otherScheme`, the same variant's), else on the web.

- Mesita's **Business** tile on Me, **Claim this business** on a place and Upgrade's claim, a **Premier** notice and a team's **bid push** open business.mesita.ai.
- Mesita's sign-in has no Business line. A business.mesita.ai link opens in Mesita's browser.
- Business's Profile **Preview** opens the place in Mesita, else on mesita.ai.
- A Stripe return comes back through `landing.mesita.ai/app/return?to=…&app=<x>`, where `<x>` is the build's scheme after `mesita-` (`dev`, `business`, `business-dev`, `mini`, `mini-dev`), so each app gets its own return (`webReturnUrl`, and `apps/web-landing` `src/lib/app-return.ts`).

## Checks

`pnpm check`, from `apps/mobile`, is CI for every app. `pnpm typecheck` types each file against its own app's routes (`scripts/typecheck.mjs`): in `consumer/`, Mesita's tree for its routes, `shared/` and `test/`; in `business/`, Mesita Business's tree for its own files; in `mini/`, Mini's tree. `pnpm export` exports each app's bundle into its `dist/`. `pnpm install-check` runs `expo install --check` in each app. `lint/check-top-band.mjs` holds every tree. `pnpm start`, `pnpm start:business` and `pnpm start:mini` start each app's development server.

## Still to do outside the repo

Mesita Business has its EAS project (`@canzeco/mesita-business`, its id in `business/app.config.ts`) and its App Store Connect record (its id in `business/eas.json`); its first builds went to TestFlight on 2026-12-16. Its EAS `preview` environment has the Maps key; `production` still needs the Maps key and the Sentry DSN, and a production build stops without them (`shared/app-config.js`). The Play listing, the store text, and `mesita-business://**` and `mesita-business-dev://**` in the Supabase Auth redirect allow-list are Pato's.

Mesita Mini has its EAS project (`@canzeco/mesita-mini`, its id in `mini/app.config.ts`), the Maps key in its EAS `preview` environment, its App Store Connect record (its id in `mini/eas.json`) and Apple's push key; its first build for TestFlight was made on 2026-12-28. It still needs, from Pato: `com.mesita.mini` and `com.mesita.mini.dev` among Supabase's Apple client ids, for Sign in with Apple; `mesita-mini://**` and `mesita-mini-dev://**` in the Supabase Auth redirect allow-list, for Google; the Maps key, the Sentry DSN and the Apple Pay merchant id in its `production` environment; its Play listing and Google's push credentials; and an Apple Pay certificate for its merchant id in Stripe.
